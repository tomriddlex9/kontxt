"""Original policy payload anchors are separate from mutable lifecycle metadata."""
import copy
import hashlib
import json

from app.application.contexts import document, put_document
from app.auth import fail
from app.contracts import validate


def payload_hash(value):
    return "sha256:" + hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def capture_anchor(db, payload, domain, owner_id, *, origin, event_id=None):
    validate("Kp", payload)
    key = f"{payload['id']}@{payload['version']}"
    digest = payload_hash(payload)
    existing = document(db, "kpAnchors", key)
    if existing:
        if existing.document.get("payloadHash") != digest or existing.document.get("payload") != payload:
            fail(409, "knowledge_anchor_conflict", "This policy version already has a different immutable source payload")
        return existing
    value = {"payloadHash": digest, "payload": copy.deepcopy(payload), "origin": origin,
             **({"eventId": event_id} if event_id else {})}
    return put_document(db, "kpAnchors", key, value, domain, owner_id)


def anchored_payload(db, kp_id, version):
    anchor = document(db, "kpAnchors", f"{kp_id}@{version}")
    if not anchor:
        fail(422, "provenance_anchor_missing", "This policy has no verified original payload. Import the signed publication or explicitly backfill an exact trusted seed before compiling")
    value = anchor.document
    payload = value.get("payload")
    if not isinstance(payload, dict) or payload.get("id") != kp_id or payload.get("version") != version or payload_hash(payload) != value.get("payloadHash"):
        fail(409, "provenance_anchor_invalid", "The stored original policy payload does not match its immutable hash")
    return payload, value["payloadHash"]
