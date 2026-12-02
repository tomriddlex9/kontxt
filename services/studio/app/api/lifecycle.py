"""Context lifecycle commands and the runtime retirement boundary."""

import copy
from typing import Annotated

import httpx
from fastapi import Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.application.contexts import context, identity, put_document, serialize_context, version
from app.auth import fail
from app.db import ContextRecord, User, VersionRecord, audit, now


def install_lifecycle_routes(app, settings, get_db, get_user):
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    @app.post("/v1/contexts/{context_id}:clone", status_code=201)
    def clone_context(context_id: str, body: dict, db: Db, user: CurrentUser):
        if not {"admin", "domain_admin", "context_owner"} & set(user.roles):
            fail(403, "owner_required", "A Context owner must create a cloned Context")
        source = context(db, context_id, user)
        original = version(db, source, body.get("version"))
        value = copy.deepcopy(original.document)
        value.update(
            id=identity("ctx_"),
            name=body.get("name", value["name"] + " copy"),
            question=body.get("question", value["question"]),
            owner=user.name,
            state="draft",
            version="0.1.0",
            callers=[],
            examples={"pass": 0, "total": 0},
        )
        for key in ("liveVersion", "needsAttention", "suggestedFrom", "suggestedReason"):
            value.pop(key, None)
        assembly = copy.deepcopy(original.assembly)
        assembly.update(
            revision=1,
            describeAccepted=False,
            confirmedRules=[],
            tests=None,
            submitted=False,
            approvals=[],
            proposals=[],
            accessRequested=[],
            accessGrants={},
        )
        assembly.setdefault("steps", {}).setdefault("describe", {})["templateId"] = (
            original.assembly.get("steps", {}).get("describe", {}).get("templateId", context_id)
        )
        if not assembly.get("examples"):
            from app.application.templates import authored_examples
            assembly["examples"] = authored_examples(settings, assembly["steps"]["describe"]["templateId"])
        row = ContextRecord(
            id=value["id"],
            domain=source.domain,
            owner_id=user.id,
            current_version="0.1.0",
            live_version=None,
            document=value,
        )
        db.add(row)
        db.flush()
        new_version = VersionRecord(
                id=f"{row.id}@0.1.0",
                context_id=row.id,
                version="0.1.0",
                state="draft",
                revision=1,
                document=value,
                assembly=assembly,
            )
        db.add(new_version)
        audit(
            db,
            user.id,
            "context.cloned",
            row.id,
            row.domain,
            {"source": context_id, "version": original.version},
        )
        db.flush()
        import os
        if settings.environment != "test" and os.environ.get("WORKFLOWS_ENABLED", "false").lower() == "true":
            from app.workflows.jobs import enqueue
            enqueue(db, row, new_version, user)
        return serialize_context(db, row, user, detail=True)

    @app.post("/v1/contexts/{context_id}:retire")
    def retire_context(context_id: str, body: dict, db: Db, user: CurrentUser):
        row = context(db, context_id, user, edit=True)
        reason = body.get("reason", "").strip()
        if not reason:
            fail(422, "reason_required", "Explain why this Context is being retired")
        if version(db, row).state == "retired" and not row.live_version:
            return serialize_context(db, row, user, detail=True)
        intent = put_document(
            db,
            "retirements",
            row.id,
            {
                "status": "pending",
                "contextId": row.id,
                "reason": reason,
                "actor": user.id,
                "requestedAt": now(),
            },
            row.domain,
            user.id,
        )
        audit(db, user.id, "retirement.requested", row.id, row.domain, {"reason": reason})
        db.commit()
        if not settings.internal_service_token:
            fail(
                503, "service_token_missing", "Configure the internal service token before retiring a Context"
            )
        try:
            response = httpx.post(
                settings.orchestrator_url + f"/v1/contexts/{row.id}:retire",
                json={"reason": reason},
                headers={"Authorization": "Bearer " + settings.internal_service_token},
                timeout=15,
            )
        except httpx.RequestError:
            fail(
                503,
                "runtime_unavailable",
                "The retirement request was saved. Restore the Orchestrator and retry",
            )
        if response.status_code >= 400:
            fail(
                503,
                "retirement_pending",
                "The runtime has not acknowledged retirement. Retry after checking its health",
            )
        row = context(db, context_id, user, edit=True)
        for v in db.scalars(
            select(VersionRecord).where(VersionRecord.context_id == row.id, VersionRecord.state != "test")
        ):
            v.state = "retired"
        row.live_version = None
        row.document = {**row.document, "state": "retired"}
        intent.document = {**intent.document, "status": "delivered", "deliveredAt": now()}
        audit(db, user.id, "context.retired", row.id, row.domain, {"reason": reason})
        return serialize_context(db, row, user, detail=True)

    @app.post("/v1/contexts/{context_id}/versions/{version_id}:upgrade")
    def upgrade_pin(context_id: str, version_id: str, body: dict, db: Db, user: CurrentUser):
        from app.application.contexts import document, update_step

        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id, edit=True)
        kp_id, target = body.get("kpId"), body.get("version")
        if not body.get("reason", "").strip():
            fail(422, "reason_required", "Explain why this pinned policy version is changing")
        snapshot = document(db, "kpVersions", f"{kp_id}@{target}")
        if not snapshot or snapshot.document.get("state") != "live":
            fail(422, "snapshot_unavailable", "Choose a mirrored Live policy version")
        pins = copy.deepcopy(v.document["pins"])
        pin = next((pin for pin in pins if pin["kpId"] == kp_id), None)
        if not pin:
            fail(422, "pin_not_selected", "This policy is not pinned by the Context")
        pin["version"] = target
        update_step(db, row, v, user, "knowledge", {"pins": pins}, body.get("revision"))
        audit(
            db,
            user.id,
            "context.pin_upgraded",
            f"{row.id}@{v.version}",
            row.domain,
            {"kpId": kp_id, "version": target, "reason": body["reason"]},
        )
        return serialize_context(db, row, user, detail=True)
