"""Signed CloudEvents intake with durable idempotency, quarantine and exact KP snapshots."""

import hashlib
import json
import os
from datetime import date, timedelta

import jwt
from packaging.version import InvalidVersion, Version
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.application.contexts import document, identity, initial_assembly, put_document
from app.auth import fail
from app.config import ROOT, Settings, project_path
from app.contracts import validate
from app.db import ContextRecord, User, VersionRecord, audit, now
from app.types import AddInbox, JsonObject


def require_egress_enabled(db: Session) -> None:
    configuration = document(db, "settings", "defaults")
    if not configuration or not configuration.document.get("egressEnabled", False):
        fail(503, "egress_disabled", "Enable KP egress in Settings before accepting new events or reconciling")


def accept_event(db: Session, settings: Settings, raw: bytes, signature: str, add_inbox: AddInbox) -> JsonObject:
    if len(raw) > 1_000_000:
        fail(413, "event_too_large", "KP events must be smaller than 1 MB")
    db.info["identity"] = {"app.is_admin": "true"}
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT set_config('app.is_admin', 'true', true)"))
    body_hash = hashlib.sha256(raw).hexdigest()

    def quarantine(reason: str) -> JsonObject:
        require_egress_enabled(db)
        key = "quarantine_" + hashlib.sha256((body_hash + reason).encode()).hexdigest()[:24]
        if document(db, "egress", key):
            return {"status": "quarantined", "reason": reason}
        put_document(
            db,
            "egress",
            key,
            {
                "id": key,
                "status": "quarantined",
                "reason": reason,
                "bodyHash": body_hash,
                "receivedAt": now(),
            },
            "",
            "usr_admin",
        )
        admin = db.scalar(
            select(User).where(
                User.active.is_(True), User.email == os.environ.get("SEED_ADMIN_EMAIL", "admin@context.local")
            )
        )
        if admin:
            add_inbox(
                db, admin.id, "", "review", "A KP event was quarantined", reason, "/settings?tab=egress"
            )
        audit(db, "ingest", "egress.quarantined", key, "", {"reason": reason, "bodyHash": body_hash})
        return {"status": "quarantined", "reason": reason}

    key_path = project_path(os.environ.get("EGRESS_PUBLIC_KEY_PATH", ROOT / ".local/keys/egress-public.pem"))
    try:
        public_key = key_path.read_bytes()
    except OSError:
        fail(503, "egress_key_unavailable", "The egress verification key is unavailable")
    try:
        header = jwt.get_unverified_header(signature)
        if header.get("kid") != "local-egress" or header.get("alg") != "EdDSA":
            return quarantine("Untrusted signing algorithm or key")
        claims = jwt.decode(signature, public_key, algorithms=["EdDSA"], options={"verify_aud": False})
        body = json.loads(raw)
        if claims != body:
            return quarantine("Signed payload does not match the event body")
    except (jwt.PyJWTError, ValueError, TypeError):
        return quarantine("Invalid event signature")
    try:
        validate("EgressEvent", body)
    except Exception as error:
        from fastapi import HTTPException

        if isinstance(error, HTTPException):
            return quarantine("Event does not match the canonical egress schema")
        raise
    # CloudEvent idempotency is semantic: harmless whitespace/key ordering changes
    # between HTTP delivery and signed snapshot replay are still the same event.
    body_hash = hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()
    if db.get_bind().dialect.name == "postgresql":
        key = int(hashlib.sha256(body["id"].encode()).hexdigest()[:15], 16)
        db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": key})
    existing_event = document(db, "egress", body["id"])
    if existing_event:
        previous = document(db, "outbox", "egress:" + body["id"])
        prior_event = previous.document.get("event") if previous else None
        prior_semantic = hashlib.sha256(json.dumps(prior_event, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest() if prior_event else None
        if existing_event.document.get("bodyHash") not in {body_hash, hashlib.sha256(raw).hexdigest()} and prior_semantic != body_hash:
            return quarantine("An existing event id was reused for a different payload")
        return {"status": "duplicate", "id": body["id"]}
    require_egress_enabled(db)
    event_type, data = body["type"], body["data"]
    kp_id = data.get("kp", {}).get("id") or data.get("kp_id", "")
    if kp_id and db.get_bind().dialect.name == "postgresql":
        key = int(hashlib.sha256(kp_id.encode()).hexdigest()[:15], 16)
        db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": key})
    current = document(db, "kps", kp_id) if kp_id else None
    domain = current.domain if current else data.get("kp", {}).get("domain", data.get("domain", ""))
    if event_type == "kp.version.published":
        kp = data["kp"]
        try:
            if current and Version(kp["version"]) <= Version(current.document["version"]):
                return quarantine("Published version is not newer than the mirrored version")
            Version(kp["version"])
        except InvalidVersion:
            return quarantine("KP version is not valid semantic version syntax")
        owner_id = current.owner_id if current else None
        if not owner_id:
            owner = db.scalar(select(User).where(User.email == kp["owner"].lower(), User.active.is_(True)))
            owner_id = owner.id if owner else None
        from app.application.knowledge import capture_anchor
        capture_anchor(db, kp, domain, owner_id, origin="signed-egress", event_id=body["id"])
        put_document(db, "kps", kp_id, kp, domain, owner_id)
        put_document(db, "kpVersions", f"{kp_id}@{kp['version']}", kp, domain, owner_id)
    elif event_type in {"kp.version.retired", "kp.review_by.changed"}:
        snapshot = document(db, "kpVersions", f"{kp_id}@{data['version']}")
        if not current or not snapshot:
            return quarantine("Referenced KP version is missing from the mirror")
        if event_type == "kp.version.retired":
            snapshot.document = {**snapshot.document, "state": "retired"}
            if current.document["version"] == data["version"]:
                current.document = {**current.document, "state": "retired"}
        else:
            try:
                date.fromisoformat(data["review_by"])
            except ValueError:
                return quarantine("Review date is invalid")
            snapshot.document = {**snapshot.document, "reviewBy": data["review_by"]}
            if current.document["version"] == data["version"]:
                current.document = {**current.document, "reviewBy": data["review_by"]}
    elif event_type == "handoff.created":
        for pin in data["pins"]:
            snapshot = document(db, "kpVersions", f"{pin['kpId']}@{pin['version']}")
            if not snapshot or snapshot.document["state"] != "live":
                return quarantine("Handoff must select mirrored Live KP versions")
            if set(pin["ruleIds"]) - {r["id"] for r in snapshot.document["rules"]}:
                return quarantine("Handoff includes a rule missing from the pinned KP")
        owner = db.scalar(select(User).where(User.active.is_(True), User.email == "owner@context.local"))
        if not owner or domain not in owner.domains:
            return quarantine("Assign a Context owner for this handoff domain first")
        value = {
            "id": identity("ctx_"),
            "name": data["name"],
            "question": f"What does {data['name']} allow?",
            "domain": domain,
            "owner": owner.name,
            "state": "suggested",
            "version": "0.1.0",
            "outcomeType": "eligibility",
            "outcomes": ["Yes", "Yes, with conditions", "No", "Can't decide"],
            "inputs": ["Employee"],
            "askers": [],
            "callers": [],
            "pins": data["pins"],
            "dataProducts": [],
            "examples": {"pass": 0, "total": 0},
            "cantDecideRate": 0,
            "answers7d": [0] * 7,
            "reviewBy": (date.today() + timedelta(days=90)).isoformat(),
            "suggestedFrom": "handoff",
            "suggestedReason": "Explicit Knowledge Products and rules selected in the signed Helio handoff",
        }
        row = ContextRecord(
            id=value["id"],
            domain=domain,
            owner_id=owner.id,
            current_version="0.1.0",
            live_version=None,
            document=value,
        )
        db.add(row)
        db.flush()
        db.add(
            VersionRecord(
                id=f"{row.id}@0.1.0",
                context_id=row.id,
                version="0.1.0",
                state="suggested",
                revision=1,
                document=value,
                assembly=initial_assembly(db, value),
            )
        )
        put_document(db, "handoffs", body["id"], {"contextId": row.id, "version": "0.1.0"}, domain, owner.id)
        add_inbox(
            db,
            owner.id,
            domain,
            "suggested",
            "A handoff proposed a Context",
            data["name"],
            f"/contexts/{row.id}",
        )
    if kp_id:
        for row in db.scalars(select(ContextRecord)):
            for v in db.scalars(
                select(VersionRecord).where(
                    VersionRecord.context_id == row.id,
                    VersionRecord.state.in_(["live", "needs_attention", "expiring"]),
                )
            ):
                affected = any(
                    pin["kpId"] == kp_id
                    and (
                        (Version(pin["version"]) < Version(data["kp"]["version"]))
                        if event_type == "kp.version.published"
                        else pin["kpId"] == kp_id and pin["version"] == data["version"]
                    )
                    for pin in v.document.get("pins", [])
                )
                if affected:
                    if event_type != "kp.review_by.changed":
                        if v.state != "needs_attention":
                            audit(db, "ingest", "context.policy_attention_marked", v.id, row.domain,
                                  {"eventId": body["id"], "kpId": kp_id})
                        v.state = "needs_attention"
                    add_inbox(
                        db,
                        row.owner_id,
                        row.domain,
                        "policy_changed",
                        "A pinned policy changed",
                        "Review the new mirrored KP version; the existing Manifest and pins remain unchanged",
                        f"/contexts/{row.id}",
                    )
    put_document(
        db,
        "egress",
        body["id"],
        {
            "id": body["id"],
            "type": event_type,
            "status": "applied",
            "eventTime": body["time"],
            "bodyHash": body_hash,
            "receivedAt": now(),
            **(
                {"kpId": kp_id, "version": data.get("version", data.get("kp", {}).get("version", ""))}
                if kp_id
                else {}
            ),
        },
        domain,
        None,
    )
    handoff = document(db, "handoffs", body["id"]) if event_type == "handoff.created" else None
    put_document(
        db,
        "outbox",
        "egress:" + body["id"],
        {
            "type": "egress.applied",
            "event": body,
            "status": "pending",
            "workflowId": "egress-" + body["id"],
            **(handoff.document if handoff else {}),
        },
        domain,
        None,
    )
    audit(db, "ingest", "egress.applied", body["id"], domain, {"type": event_type})
    return {"status": "applied", "id": body["id"]}
