"""Missing-fact ownership and notifications backed by recorded runtime evidence."""

import hashlib

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.application.contexts import document, put_document
from app.db import ContextRecord, DocumentRecord, VersionRecord, audit, now
from app.types import AddInbox, JsonObject


def exception_id(context_id: str, employee_id: str, fact: str) -> str:
    return "exc_" + hashlib.sha256(f"{context_id}:{employee_id}:{fact}".encode()).hexdigest()[:20]


def record_missing(db: Session, context: ContextRecord, version: VersionRecord, package: JsonObject, run_id: str, employee_id: str, add_inbox: AddInbox, occurred_at: str | None = None) -> None:
    occurred_at = occurred_at or now()
    for missing in package["missing"]:
        key = exception_id(context.id, employee_id, missing["fact"])
        existing = document(db, "exceptions", key)
        if existing:
            prior = existing.document
            existing.document = {
                **prior,
                "count": prior["count"] + 1,
                **({"lastSeen": occurred_at, "lastRunId": run_id,
                    "status": "open" if prior["status"] == "fixed" else prior["status"]}
                   if occurred_at > prior["lastSeen"] else {}),
            }
            audit(db, "system:runtime", "exception.reopened" if prior["status"] == "fixed" and occurred_at > prior["lastSeen"] else "exception.observed",
                  key, context.domain, {"runId": run_id, "count": existing.document["count"]})
            continue
        owner_id = None
        if version.manifest:
            binding = next((b for b in version.manifest["bindings"] if b["fact"] == missing["fact"]), None)
            source = binding["source"] if binding else None
            product = (
                document(db, "dataProducts", "dp_" + source)
                if source not in {None, "derived", "question"}
                else None
            )
            owner_id = product.owner_id if product else None
        if not owner_id:
            owner_label = missing["owner"].casefold()
            for product in db.scalars(select(DocumentRecord).where(DocumentRecord.kind == "dataProducts")):
                if (
                    product.domain == context.domain
                    and owner_label
                    and owner_label
                    in (
                        product.document.get("name", "").casefold(),
                        product.document.get("owner", "").casefold(),
                    )
                ):
                    owner_id = product.owner_id
                    break
        value = {
            "id": key,
            "contextId": context.id,
            "employeeId": employee_id,
            "fact": missing["fact"],
            "owner": missing["owner"],
            "ownerId": owner_id,
            "status": "assigned" if owner_id else "open",
            "count": 1,
            "firstSeen": occurred_at,
            "lastSeen": occurred_at,
            "lastRunId": run_id,
        }
        put_document(db, "exceptions", key, value, context.domain, owner_id or context.owner_id)
        audit(db, "system:runtime", "exception.created", key, context.domain,
              {"runId": run_id, "ownerId": owner_id})
        add_inbox(
            db,
            owner_id or context.owner_id,
            context.domain,
            "cant_decide",
            "A fact needed for an answer is missing",
            f"{missing['fact']} · Owner: {missing['owner']}",
            f"/runs?exception={key}",
        )
