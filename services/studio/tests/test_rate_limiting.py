"""Verified identity quotas share sessions/tokens and never evict active limits."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from test_studio import PASSWORD, login, package_fixture

from app.db import AuditEvent
from app.main import create_app
from app.rate_limiting import HumanRatePolicy, SubjectLimiter

pytest_plugins = ["test_studio"]


@dataclass
class Clock:
    now: float = 0

    def __call__(self) -> float:
        return self.now


def test_refill_burst_clock_reversal_and_scoped_subjects():
    clock = Clock()
    limiter = SubjectLimiter(clock=clock)
    assert limiter.acquire("human", "same-subject", rate=2, burst=2).allowed
    assert limiter.acquire("human", "same-subject", rate=2, burst=2).allowed
    assert limiter.acquire("human", "same-subject", rate=2, burst=2).retry_after == 1
    clock.now = .25
    assert not limiter.acquire("human", "same-subject", rate=2, burst=2).allowed
    clock.now = 0  # Never issue free tokens for a backwards test clock.
    assert not limiter.acquire("human", "same-subject", rate=2, burst=2).allowed
    clock.now = .5
    assert limiter.acquire("human", "same-subject", rate=2, burst=2).allowed
    clock.now = 100
    assert sum(limiter.acquire("human", "same-subject", rate=2, burst=2).allowed for _ in range(3)) == 2
    assert limiter.acquire("client", "same-subject", rate=1, burst=1).allowed
    assert not limiter.acquire("client", "same-subject", rate=10, burst=10).allowed
    assert limiter.subject_count == 2


def test_capacity_reclaims_only_idle_entries_and_does_not_reset_active_quotas():
    clock = Clock()
    limiter = SubjectLimiter(maximum_subjects=2, clock=clock)
    assert limiter.acquire("human", "active", rate=1, burst=1).allowed
    assert limiter.acquire("human", "idle", rate=1, burst=1).allowed
    assert not limiter.acquire("human", "new", rate=1, burst=1).allowed
    clock.now = .5
    assert not limiter.acquire("human", "active", rate=1, burst=1).allowed
    for number in range(100):
        assert not limiter.acquire("human", "churn-" + str(number), rate=1, burst=1).allowed
    assert limiter.subject_count == 2
    clock.now = 900
    assert limiter.acquire("human", "new", rate=1, burst=1).allowed
    assert limiter.subject_count == 2
    assert limiter.acquire("human", "active", rate=1, burst=1).allowed
    assert not limiter.acquire("human", "active", rate=1, burst=1).allowed


def test_threaded_requests_share_one_atomic_quota():
    limiter = SubjectLimiter(clock=lambda: 0)
    with ThreadPoolExecutor(max_workers=16) as pool:
        results = list(pool.map(lambda _: limiter.acquire("human", "actor", rate=1, burst=5).allowed, range(100)))
    assert sum(results) == 5 and limiter.subject_count == 1


@pytest.mark.parametrize("environment", [
    {"HUMAN_RATE_LIMIT_PER_SECOND": "0"}, {"HUMAN_RATE_LIMIT_PER_SECOND": "1001"},
    {"HUMAN_RATE_LIMIT_PER_SECOND": "1.5"}, {"HUMAN_RATE_LIMIT_PER_SECOND": "NaN"},
    {"HUMAN_RATE_BURST": "0"}, {"HUMAN_RATE_BURST": "2001"}, {"HUMAN_RATE_BURST": "-1"},
])
def test_invalid_process_rate_configuration_fails_startup(environment):
    with pytest.raises(ValueError):
        HumanRatePolicy.from_env(environment)


def test_default_and_explicit_rate_configuration():
    assert HumanRatePolicy.from_env({}) == HumanRatePolicy(100, 200)
    assert HumanRatePolicy.from_env({"HUMAN_RATE_LIMIT_PER_SECOND": "", "HUMAN_RATE_BURST": ""}) == HumanRatePolicy(100, 200)
    assert HumanRatePolicy.from_env({"HUMAN_RATE_LIMIT_PER_SECOND": "2", "HUMAN_RATE_BURST": "3"}) == HumanRatePolicy(2, 3)


def test_real_human_sessions_share_quota_me_cannot_bypass_and_security_operations_remain_available(client, monkeypatch):
    monkeypatch.setenv("HUMAN_RATE_LIMIT_PER_SECOND", "1")
    monkeypatch.setenv("HUMAN_RATE_BURST", "2")
    app = create_app(client.app.state.settings)
    clock = Clock()
    monkeypatch.setattr(app.state.request_limiter, "_clock", clock)
    try:
        with TestClient(app) as api:
            first, second = login(api), login(api)
            assert app.state.request_limiter.subject_count == 0
            for _ in range(3):
                assert api.get("/v1/inbox", headers={"Authorization": "Bearer invalid-session"}).status_code == 401
                assert api.get("/v1/auth/me", headers={"Authorization": "Bearer invalid-session"}).status_code == 401
            assert app.state.request_limiter.subject_count == 0
            assert api.get("/v1/auth/me", headers=first).status_code == 200
            assert api.get("/v1/inbox", headers=second).status_code == 200
            third = login(api)
            limited = api.get("/v1/inbox", headers=third)
            assert limited.status_code == 429 and limited.json()["code"] == "rate_limited"
            assert limited.headers["retry-after"] == "1"
            assert api.get("/v1/auth/me", headers=third).status_code == 429
            assert app.state.request_limiter.subject_count == 1
            replacement = "Synthetic-Replacement-Password-2026"
            assert api.post("/v1/auth/change-password", headers=third,
                            json={"currentPassword": PASSWORD, "newPassword": replacement}).status_code == 200
            assert api.post("/v1/auth/logout", headers=third).status_code == 200
            assert api.get("/v1/inbox", headers=first).status_code == 401
            other = login(api, "priya@context.local")
            assert api.get("/v1/inbox", headers=other).status_code == 200
            assert app.state.request_limiter.subject_count == 2
            clock.now = 1
            fresh = api.post("/v1/auth/login", json={"email": "admin@context.local", "password": replacement}).json()
            headers = {"Authorization": "Bearer " + fresh["session_token"]}
            assert api.get("/v1/inbox", headers=headers).status_code == 200
            assert api.get("/v1/inbox", headers=headers).status_code == 429
    finally:
        app.state.engine.dispose()


def test_actual_machine_read_limit_is_current_subject_bound_and_denial_does_not_audit(client, monkeypatch):
    monkeypatch.setattr("app.application.machine_clients.httpx.post", lambda *a, **k: httpx.Response(200))
    clock = Clock()
    monkeypatch.setattr(client.app.state.request_limiter, "_clock", clock)
    admin = login(client)
    grant = client.post("/v1/admin/api-clients", headers=admin, json={"name": "Bounded history reader", "kind": "app", "domains": ["HR"],
                        "contextIds": ["ctx_wfa"], "employeeIds": ["E1042"], "rateLimitPerSecond": 1}).json()
    client_id = grant["client"]["id"]
    def token():
        response = client.post("/v1/oauth/token", data={"grant_type": "client_credentials", "client_id": client_id,
                               "client_secret": grant["clientSecret"]})
        assert response.status_code == 200
        return {"Authorization": "Bearer " + response.json()["access_token"]}
    first = token()
    package = {**package_fixture("run_limited_machine", missing=False, value=True), "caller_id": client_id,
               "caller_kind": "app", "mode": "live", "principal_grant_version": 1}
    assert client.post("/v1/runs", headers={"Authorization": "Bearer internal-test-token"},
                       json={"package": package, "callerId": client_id, "employeeId": "E1042", "mode": "live"}).status_code == 201
    path = "/v1/machine/runs/" + package["run_id"]
    assert client.get(path, headers=first).status_code == 200
    second = token()  # Different JWTs do not create new client quotas.
    with client.app.state.session_factory() as db:
        before = db.scalar(select(func.count(AuditEvent.id)))
    limited = client.get(path, headers=second)
    assert limited.status_code == 429 and limited.headers["retry-after"] == "1"
    with client.app.state.session_factory() as db:
        assert db.scalar(select(func.count(AuditEvent.id))) == before
    grant = client.post(f"/v1/admin/api-clients/{client_id}:rotate", headers=admin).json()
    assert client.get(path, headers=first).status_code == 403  # Revocation precedes quota evaluation.
    rotated = token()
    assert client.get(path, headers=rotated).status_code == 429
    clock.now = 1
    assert client.get(path, headers=rotated).status_code == 200
