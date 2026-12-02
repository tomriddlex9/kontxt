"""Privacy-preserving structured request logs; content and credentials are never recorded."""
from __future__ import annotations

import json
import logging
import os
from datetime import UTC, datetime


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        body = {"timestamp": datetime.now(UTC).isoformat(), "severity": record.levelname,
                "service": os.environ.get("SERVICE_NAME", "studio-api"),
                "version": os.environ.get("SERVICE_VERSION", "0.1.0"),
                "environment": os.environ.get("APP_ENV", "development"), "event": record.getMessage()}
        for name in ("request_id", "trace_id", "span_id", "method", "route", "status", "duration_ms", "error_type"):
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
