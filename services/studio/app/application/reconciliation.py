"""Explicit signed HTTP snapshot adapter. No configured upstream means unavailable."""

import json
import os

import httpx
from sqlalchemy.orm import Session

from app.application.contexts import document, put_document
from app.application.egress import accept_event, require_egress_enabled
from app.auth import fail
from app.config import Settings
from app.contracts import validate
from app.db import audit, now
from app.types import AddInbox, JsonObject


def egress_status(db: Session) -> JsonObject:
    state = document(db, "egress_sync", "snapshot")
    value = state.document if state else {}
    return {
        "configured": bool(os.environ.get("EGRESS_SNAPSHOT_URL")),
        "transport": "signed-http-snapshot",
        **{key: value[key] for key in ("lastReconcileAt", "cursor", "lastError") if value.get(key)},
    }


def reconcile(db: Session, settings: Settings, add_inbox: AddInbox, actor: str = "snapshot-reconciler") -> JsonObject:
    require_egress_enabled(db)
    url = os.environ.get("EGRESS_SNAPSHOT_URL", "")
    if not url:
        fail(503, "integration_unconfigured", "Configure a signed KP snapshot endpoint before reconciling")
    if not url.startswith("https://") and not (
        settings.environment in {"development", "test"} and url.startswith("http://")
    ):
        fail(503, "insecure_egress_endpoint", "The KP snapshot endpoint must use HTTPS")
    previous = document(db, "egress_sync", "snapshot")
    state = previous.document if previous else {}
    headers = {"Accept": "application/json"}
    token = os.environ.get("EGRESS_SNAPSHOT_TOKEN")
    if token:
        headers["Authorization"] = "Bearer " + token
    from opentelemetry.propagate import inject

    inject(headers)
    try:
        with httpx.stream(
            "GET", url, params={"since": state.get("cursor", "")}, headers=headers, timeout=15
        ) as response:
            response.raise_for_status()
            raw = bytearray()
            for chunk in response.iter_bytes():
                raw.extend(chunk)
                if len(raw) > 4_000_000:
                    raise ValueError("snapshot too large")
        payload = json.loads(raw)
        validate("EgressSnapshot", payload)
    except Exception:
        # URLs, authentication headers, upstream bodies and parser internals are
        # never returned to clients or captured in diagnostic records.
        put_document(
            db,
            "egress_sync",
            "snapshot",
            {**state, "lastError": "The signed snapshot endpoint could not be read or validated"},
            "",
        )
        audit(db, actor, "egress.reconcile_failed", "snapshot", "")
        db.commit()
        fail(
            503,
            "snapshot_unavailable",
            "The signed KP snapshot could not be loaded. Check the connector and retry",
        )
    counts = {"applied": 0, "duplicates": 0, "quarantined": 0}
    for entry in payload["events"]:
        event_raw = json.dumps(entry["event"], separators=(",", ":"), ensure_ascii=False).encode()
        result = accept_event(db, settings, event_raw, entry["signature"], add_inbox)
        key = {"applied": "applied", "duplicate": "duplicates", "quarantined": "quarantined"}[
            result["status"]
        ]
        counts[key] += 1
    value: JsonObject = {"lastReconcileAt": now(), "cursor": state.get("cursor", "")}
    if not counts["quarantined"] and payload.get("nextSince"):
        value["cursor"] = payload["nextSince"]
    if counts["quarantined"]:
        value["lastError"] = "Some events were quarantined; the snapshot cursor was not advanced"
    put_document(db, "egress_sync", "snapshot", value, "")
    audit(db, actor, "egress.reconciled", "snapshot", "", counts)
    return {
        "status": "partial" if counts["quarantined"] else "complete",
        **counts,
        **({"cursor": value["cursor"]} if value["cursor"] else {}),
    }
