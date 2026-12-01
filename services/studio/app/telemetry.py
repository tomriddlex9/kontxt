"""Privacy-preserving structured request logs; content and credentials are never recorded."""
from __future__ import annotations

import json
import logging
from datetime import UTC, datetime


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        body = {"timestamp": datetime.now(UTC).isoformat(), "severity": record.levelname,
                "service": "studio-api", "event": record.getMessage()}
        for name in ("request_id", "trace_id", "method", "route", "status", "duration_ms", "error_type"):
            value = getattr(record, name, None)
            if value is not None:
                body[name] = value
        return json.dumps(body, separators=(",", ":"))


def logger() -> logging.Logger:
    log = logging.getLogger("studio")
    if not log.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(JsonFormatter())
        log.addHandler(handler)
        log.setLevel(logging.INFO)
        log.propagate = False
    return log
