"""Idempotent delivery of an already-authorized durable retirement intent."""

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.application.contexts import document
from app.auth import fail
from app.config import Settings
from app.db import ContextRecord, VersionRecord, audit, now
from app.types import JsonObject


def deliver_retirement(db: Session, settings: Settings, intent_id: str) -> JsonObject:
    """Caller owns the transaction; accepted intents survive network/worker failure."""
    row = db.scalar(select(ContextRecord).where(ContextRecord.id == intent_id).with_for_update())
    if not row:
        fail(404, "context_not_found", "This retirement Context is unavailable")
    intent = document(db, "retirements", intent_id)
    if not intent:
        fail(404, "retirement_not_found", "This retirement request is unavailable")
    db.refresh(intent, with_for_update=True)
    if intent.document.get("status") == "delivered":
        return {"status": "delivered", "contextId": intent_id}
    if not settings.internal_service_token:
        fail(503, "service_token_missing", "Configure the internal service token before retiring a Context")
    headers = {"Authorization": "Bearer " + settings.internal_service_token}
    from opentelemetry.propagate import inject
    inject(headers)
    try:
        response = httpx.post(settings.orchestrator_url + f"/v1/contexts/{row.id}:retire",
                              json={"reason": intent.document["reason"]}, headers=headers, timeout=15)
    except httpx.RequestError:
        fail(503, "runtime_unavailable", "The retirement request was saved. Restore the Orchestrator and retry")
    if response.status_code != 200:
        fail(503, "retirement_pending", "The runtime has not acknowledged retirement. Retry after checking its health")
    for version in db.scalars(select(VersionRecord).where(
        VersionRecord.context_id == row.id, VersionRecord.state != "test"
    )):
        version.state = "retired"
    row.live_version = None
    row.document = {**row.document, "state": "retired"}
    intent.document = {**intent.document, "status": "delivered", "deliveredAt": now()}
    audit(db, intent.document["actor"], "context.retired", row.id, row.domain,
          {"reason": intent.document["reason"]})
    return {"status": "delivered", "contextId": row.id}
