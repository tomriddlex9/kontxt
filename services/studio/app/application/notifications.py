"""Inbox notifications share the transaction that caused them."""

from sqlalchemy.orm import Session

from app.application.contexts import identity, put_document
from app.db import now
from app.types import JsonObject


def add_inbox(db: Session, owner_id: str | None, domain: str, kind: str, title: str, reason: str, href: str) -> JsonObject:
    value = {
        "id": identity("ib_"),
        "group": "needs",
        "kind": kind,
        "title": title,
        "reason": reason,
        "action": "Review",
        "href": href,
        "at": now(),
    }
    put_document(db, "inbox", value["id"], value, domain, owner_id)
    return value
