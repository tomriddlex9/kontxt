"""Persisted, authenticated Studio API. Rules execute exclusively in the Go runtime."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, FastAPI, Request
from sqlalchemy.orm import Session

from app.api.models import FeedbackBody, RunCallbackBody
from app.application.contexts import (
    context,
    put_document,
    version,
)
from app.application.notifications import add_inbox
from app.application.read_models import get_run_record, run_list
from app.auth import (
    fail,
)
from app.config import Settings
from app.contracts import validate
from app.db import (
    ContextRecord,
    PrincipalRecord,
    RunRecord,
    User,
    audit,
    now,
)
from app.types import GetDb, GetUser, Internal, JsonObject


def install_runs_routes(app: FastAPI, settings: Settings, get_db: GetDb, get_user: GetUser, internal: Internal) -> None:
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    @app.get("/v1/runs")
    def get_runs(db: Db, user: CurrentUser) -> list[JsonObject]:
        return run_list(db, user)

    @app.post("/v1/runs", status_code=201)
    def persist_run(request_body: RunCallbackBody, request: Request, db: Db) -> JsonObject:
        body = request_body.model_dump()
        internal(request, db)
        package = validate("ContextPackage", body.get("package", {}))
        principal = db.get(PrincipalRecord, body.get("callerId", ""))
        if not principal:
            legacy_user = db.get(User, body.get("callerId", ""))
            if legacy_user:
                from app.application.machine_clients import sync_user_principal
                principal = sync_user_principal(db, legacy_user)
        if not principal:
            fail(422, "unknown_caller", "Run caller must be a known Studio identity")
        row = db.get(ContextRecord, package["context"]["id"])
        if not row:
            fail(422, "unknown_context", "Run must reference a known Context")
        v = version(db, row, package["context"]["version"])
        employee_id = body.get("employeeId", "")
        mode = body.get("mode", "live")
        if mode not in {"live", "test"} or not employee_id:
            fail(422, "invalid_run", "A run needs its employee identity and live or test mode")
        # Runtime authorization already happened when this package was produced.
        # Deactivation or retirement during durable callback replay must not erase
        # a historical record. The service identity is the write trust boundary;
        # browser reads still enforce the user's current session/domain/role.
        if package.get("caller_id", principal.id) != principal.id or package.get("mode", mode) != mode or package.get("caller_kind", principal.kind) != principal.kind:
            fail(422, "run_identity_mismatch", "The package identity and mode must match its callback metadata")
        if package["context"]["name"] != v.document["name"] or package["outcome"]["type"] != v.document["outcomeType"]:
            fail(422, "run_context_mismatch", "The package must match the exact known Context version")
        if principal.kind in {"app", "agent"}:
            epoch = package.get("principal_grant_version")
            from app.application.contexts import document
            snapshot = document(db, "principal_grant_versions", f"{principal.id}@{epoch}") if isinstance(epoch, int) else None
            grant = snapshot.document["grant"] if snapshot else None
            if not grant or not grant["active"] or grant["kind"] != principal.kind or row.id not in grant["allowed_contexts"] or employee_id not in grant["employee_ids"] or row.domain not in grant["domains"] or mode != "live":
                fail(422, "historical_grant_mismatch", "Machine runs must reference a known authorized grant version and its exact scopes")
            if v.manifest and principal.id not in v.manifest["governance"]["callers"]:
                fail(422, "historical_caller_mismatch", "This client is not named in the recorded Context Manifest")
        prior = db.get(RunRecord, package["run_id"])
        if prior:
            if prior.document["package"] != package or prior.caller_id != principal.id or prior.employee_id != employee_id or prior.document["summary"]["mode"] != mode:
                fail(409, "run_id_conflict", "A different package already uses this run id")
            return prior.document
        occurred_at = package.get("created_at", now())
        try:
            parsed_at = datetime.fromisoformat(occurred_at)
            if parsed_at.tzinfo is None:
                raise ValueError("timezone required")
            occurred_at = parsed_at.astimezone(UTC).isoformat()
        except (ValueError, TypeError):
            fail(422, "invalid_run_time", "Run timestamps must include an explicit timezone")
        summary = {
            "id": package["run_id"],
            "contextId": row.id,
            "version": v.version,
            "at": occurred_at,
            "caller": principal.name,
            "mode": mode,
            "question": body.get("question", ""),
            "outcome": package["outcome"]["value"],
            "outcomeType": package["outcome"]["type"],
            **({"outcomeStatus": package["outcome"]["status"]} if "status" in package["outcome"] else {}),
            "latencyMs": body.get("latencyMs", 0),
        }
        validate("Run", summary)
        result = {"summary": summary, "package": package}
        db.add(
            RunRecord(
                id=package["run_id"],
                context_id=row.id,
                version=v.version,
                caller_id=principal.id,
                employee_id=employee_id,
                domain=row.domain,
                created_at=occurred_at,
                document=result,
            )
        )
        from app.application.exceptions import record_missing

        if mode == "live":
            record_missing(db, row, v, package, package["run_id"], employee_id, add_inbox, occurred_at)
            if package["missing"]:
                from app.workflows.jobs import enqueue_system_triage
                operational_version = version(db, row, row.live_version or row.current_version)
                enqueue_system_triage(db, row, operational_version, db.get(User, row.owner_id), initiator="runtime")
        audit(
            db,
            principal.id,
            "run.recorded",
            package["run_id"],
            row.domain,
            {"contextId": row.id, "version": v.version, "mode": mode},
        )
        return result

    @app.get("/v1/runs/{run_id}")
    def get_run(run_id: str, db: Db, user: CurrentUser) -> JsonObject:
        return validate("ContextPackage", get_run_record(db, run_id, user).document["package"])

    @app.post("/v1/runs/{run_id}/feedback", status_code=201)
    def feedback(run_id: str, body: FeedbackBody, db: Db, user: CurrentUser) -> JsonObject:
        run = get_run_record(db, run_id, user)
        row = context(db, run.context_id, user)
        item = add_inbox(
            db,
            row.owner_id,
            row.domain,
            "feedback",
            "An answer needs review",
            body.reason,
            f"/contexts/{row.id}/runs/{run_id}",
        )
        audit(db, user.id, "run.feedback", run_id, row.domain, {"inboxId": item["id"]})
        put_document(
            db,
            "feedback",
            item["id"],
            {
                "id": item["id"],
                "runId": run_id,
                "contextId": row.id,
                "reason": body.reason,
                "status": "open",
                "submittedBy": user.id,
            },
            row.domain,
            row.owner_id,
        )
        from app.workflows.jobs import enqueue_system_triage
        operational_version = version(db, row, row.live_version or row.current_version)
        enqueue_system_triage(db, row, operational_version, db.get(User, row.owner_id), initiator="feedback")
        return item

    @app.post("/v1/runs/{run_id}/subscribe", status_code=201)
    def subscribe(run_id: str, db: Db, user: CurrentUser) -> JsonObject:
        run = get_run_record(db, run_id, user)
        if not run.document["package"]["missing"]:
            fail(422, "no_missing_facts", "This answer has no missing facts to watch")
        put_document(
            db,
            "subscriptions",
            f"{run_id}:{user.id}",
            {"runId": run_id, "userId": user.id, "status": "active", "notificationChannel": "inbox"},
            run.domain,
            user.id,
        )
        audit(db, user.id, "exception.subscribed", run_id, run.domain)
        return {"subscribed": True, "channel": "inbox"}
