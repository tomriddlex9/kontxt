"""Bounded process-local quotas keyed only by already-verified identity subjects."""
import hashlib
import math
import os
import re
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass

from fastapi import HTTPException


@dataclass(frozen=True)
class HumanRatePolicy:
    rate: int = 100
    burst: int = 200

    @classmethod
    def from_env(cls, environment: Mapping[str, str] | None = None) -> "HumanRatePolicy":
        values = os.environ if environment is None else environment

        def integer(name: str, default: int, maximum: int) -> int:
            raw = values.get(name) or str(default)
            if not re.fullmatch(r"[0-9]+", raw):
                raise ValueError(f"{name} must be an integer between 1 and {maximum}")
            value = int(raw)
            if not 1 <= value <= maximum:
                raise ValueError(f"{name} must be an integer between 1 and {maximum}")
            return value

        return cls(integer("HUMAN_RATE_LIMIT_PER_SECOND", 100, 1000), integer("HUMAN_RATE_BURST", 200, 2000))


@dataclass(frozen=True)
class RateDecision:
    allowed: bool
    retry_after: int = 0


@dataclass
class _Bucket:
    tokens: float
    seen_at: float
    rate: int


class SubjectLimiter:
    """Never evicts active quotas to admit churn; identity storage has a hard bound.

    The caller supplies authority-validated policy values, never token JTI, IP,
    session ID, employee ID or caller-controlled quota settings. Idle buckets are
    reclaimed after 15 minutes when capacity is needed. Replicas need a shared
    enforcement store; this implementation deliberately claims process scope.
    """

    def __init__(self, *, maximum_subjects: int = 10_000, idle_seconds: float = 900,
                 clock: Callable[[], float] = time.monotonic) -> None:
        if not 1 <= maximum_subjects <= 10_000 or not math.isfinite(idle_seconds) or idle_seconds <= 0:
            raise ValueError("Identity quota storage must have a positive finite lifetime and at most 10000 entries")
        self._maximum = maximum_subjects
        self._idle = idle_seconds
        self._clock = clock
        self._subjects: dict[bytes, _Bucket] = {}
        self._lock = threading.Lock()
        self._last_time = float("-inf")

    @property
    def subject_count(self) -> int:
        with self._lock:
            return len(self._subjects)

    def acquire(self, scope: str, subject: str, *, rate: int, burst: int) -> RateDecision:
        if type(rate) is not int or type(burst) is not int or not 1 <= rate <= 1000 or not 1 <= burst <= 2000:
            raise ValueError("Rate must be 1..1000 requests/second and burst 1..2000")
        if not scope or not subject:
            return RateDecision(False, 1)
        key = hashlib.sha256((scope + "\0" + subject).encode()).digest()
        with self._lock:
            now = max(self._clock(), self._last_time)
            self._last_time = now
            bucket = self._subjects.get(key)
            if bucket is None:
                if len(self._subjects) >= self._maximum:
                    stale = [key for key, previous in self._subjects.items() if now - previous.seen_at >= self._idle]
                    for stale_key in stale:
                        del self._subjects[stale_key]
                    if len(self._subjects) >= self._maximum:
                        wait = min(self._idle - (now - previous.seen_at) for previous in self._subjects.values())
                        return RateDecision(False, max(1, math.ceil(wait)))
                bucket = _Bucket(float(burst), now, rate)
            else:
                # A policy update/rotation never replenishes a full new bucket.
                bucket.tokens = min(float(burst), bucket.tokens + (now - bucket.seen_at) * min(bucket.rate, rate))
            bucket.seen_at, bucket.rate = now, rate
            allowed = bucket.tokens >= 1
            if allowed:
                bucket.tokens -= 1
            self._subjects[key] = bucket
            return RateDecision(allowed, 0 if allowed else max(1, math.ceil((1 - bucket.tokens) / rate)))


def enforce(limiter: SubjectLimiter, scope: str, subject: str, *, rate: int, burst: int) -> None:
    decision = limiter.acquire(scope, subject, rate=rate, burst=burst)
    if not decision.allowed:
        raise HTTPException(429, {"code": "rate_limited", "message": "This identity has reached the Studio request limit; retry shortly"},
                            headers={"Retry-After": str(decision.retry_after)})
