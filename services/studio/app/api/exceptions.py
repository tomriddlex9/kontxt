"""Missing-fact ownership and notifications backed by recorded runtime evidence."""

from typing import Annotated

from fastapi import Depends, FastAPI
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.models import AssignExceptionBody, FeedbackBody, ResolveExceptionBody
from app.application.contexts import document
from app.auth import fail, visible_domain
from app.db import ContextRecord, DocumentRecord, RunRecord, User, audit, now
from app.types import AddInbox, GetDb, GetUser, JsonObject


def install_exception_routes(app: FastAPI, get_db: GetDb, get_user: GetUser, add_inbox: AddInbox) -> None:
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    def record_for(db: Session, exception_key: str, user: User, *, resolve: bool=False) -> tuple[DocumentRecord, ContextRecord]:
        record = document(db, "exceptions", exception_key)
        context = db.get(ContextRecord, record.document["contextId"]) if record else None
        if not record or not context or not visible_domain(user, record.domain):
            fail(404, "exception_not_found", "This missing-fact case is unavailable")
        if not (
            "admin" in user.roles
            or "domain_admin" in user.roles
            or user.id == record.document.get("ownerId")
            or (not resolve and user.id == context.owner_id)
        ):
            fail(
                403, "exception_owner_required", "The assigned data owner must resolve this missing-fact case"
            )
        return record, context

    @app.get("/v1/exceptions")
    def list_exceptions(db: Db, user: CurrentUser) -> list[JsonObject]:
        result = []
        for record in db.scalars(select(DocumentRecord).where(DocumentRecord.kind == "exceptions")):
            row = db.get(ContextRecord, record.document["contextId"])
            if (
                row
                and visible_domain(user, row.domain)
                and (
                    {"admin", "domain_admin"} & set(user.roles)
                    or user.id in {row.owner_id, record.document.get("ownerId")}
                )
            ):
                result.append(record.document)
        return result

    @app.post("/v1/exceptions/{exception_key}:assign")
    def assign_exception(exception_key: str, request_body: AssignExceptionBody, db: Db, user: CurrentUser) -> JsonObject:
        body = request_body.model_dump()
        record, row = record_for(db, exception_key, user)
        owner = db.get(User, body.get("ownerId", ""))
        if (
            not owner
            or not owner.active
            or "data_owner" not in owner.roles
            or not visible_domain(owner, row.domain)
        ):
            fail(422, "invalid_data_owner", "Choose an active data owner in this domain")
        if not body.get("reason", "").strip():
            fail(422, "reason_required", "Explain why this owner should handle the missing fact")
        record.owner_id = owner.id
        record.document = {**record.document, "ownerId": owner.id, "status": "assigned"}
        add_inbox(
            db,
            owner.id,
            row.domain,
            "cant_decide",
            "A missing fact was assigned to you",
            record.document["fact"],
            f"/runs?exception={exception_key}",
        )
        audit(
            db,
            user.id,
            "exception.assigned",
            exception_key,
            row.domain,
            {"ownerId": owner.id, "reason": body["reason"]},
        )
        return record.document

    @app.post("/v1/exceptions/{exception_key}:resolve")
    def resolve_exception(exception_key: str, request_body: ResolveExceptionBody, db: Db, user: CurrentUser) -> JsonObject:
        body = request_body.model_dump()
        record, row = record_for(db, exception_key, user, resolve=True)
        run = db.get(RunRecord, body.get("runId", ""))
        if not body.get("reason", "").strip():
            fail(422, "reason_required", "Explain how this missing fact was fixed")
        if not run or run.context_id != row.id or run.domain != row.domain:
            fail(
                422,
                "resolution_evidence_required",
                "Provide a recorded run of this Context that verifies the missing fact",
            )
        previous = db.get(RunRecord, record.document["lastRunId"])
        if (
            not previous
            or run.employee_id != previous.employee_id
            or run.document["summary"]["mode"] != previous.document["summary"]["mode"]
        ):
            fail(
                422,
                "resolution_scope_mismatch",
                "Evidence must use the affected employee and the same live or test data environment",
            )
        if run.created_at <= previous.created_at:
            fail(422, "resolution_evidence_stale", "Use a new recorded run after the missing fact was fixed")
        package = run.document["package"]
        fact = record.document["fact"]
        if any(x["fact"] == fact for x in package["missing"]) or not any(
            x["term"] == fact and x.get("value") is not None for x in package["facts"]
        ):
            fail(
                409, "fact_still_missing", "The evidence run does not contain a resolved value for this fact"
            )
        record.document = {
            **record.document,
            "status": "fixed",
            "resolvedRunId": run.id,
            "resolution": body["reason"],
        }
        for subscription in db.scalars(select(DocumentRecord).where(DocumentRecord.kind == "subscriptions")):
            if subscription.document.get("status") != "active":
                continue
            original = db.get(RunRecord, subscription.document["runId"])
            if (
                not original
                or original.context_id != row.id
                or original.employee_id != run.employee_id
                or original.document["summary"]["mode"] != run.document["summary"]["mode"]
                or not any(x["fact"] == fact for x in original.document["package"]["missing"])
            ):
                continue
            add_inbox(
                db,
                subscription.owner_id,
                row.domain,
                "cant_decide",
                "A missing fact has been fixed",
                f"{fact} is present in a new recorded run",
                f"/contexts/{row.id}/runs/{run.id}",
            )
            subscription.document = {**subscription.document, "status": "notified", "resolvedRunId": run.id}
            audit(db, user.id, "exception.subscription_notified", subscription.object_id, row.domain,
                  {"exceptionId": record.object_id, "resolvedRunId": run.id})
        audit(
            db,
            user.id,
            "exception.resolved",
            exception_key,
            row.domain,
            {"runId": run.id, "reason": body["reason"]},
        )
        return record.document

    @app.post("/v1/feedback/{item_id}:resolve")
    def resolve_feedback(item_id: str, request_body: FeedbackBody, db: Db, user: CurrentUser) -> JsonObject:
        body = request_body.model_dump()
        record = document(db, "feedback", item_id)
        row = db.get(ContextRecord, record.document["contextId"]) if record else None
        if not record or not row or not visible_domain(user, row.domain):
            fail(404, "feedback_not_found", "This feedback item is unavailable")
        if user.id != row.owner_id and not {"admin", "domain_admin"} & set(user.roles):
            fail(403, "owner_required", "This Context's owner must resolve its feedback")
        if not body.get("reason", "").strip():
            fail(422, "reason_required", "Record what changed or why the existing answer is correct")
        record.document = {
            **record.document,
            "status": "resolved",
            "resolution": body["reason"],
            "resolvedAt": now(),
        }
        inbox = document(db, "inbox", item_id)
        if inbox:
            inbox.document = {**inbox.document, "group": "done"}
        audit(db, user.id, "feedback.resolved", item_id, row.domain, {"reason": body["reason"]})
        return {"resolved": True, "inboxId": item_id}
