"""Inbox notifications share the transaction that caused them."""

from app.application.contexts import identity, put_document
from app.db import now


def add_inbox(db, owner_id, domain, kind, title, reason, href):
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
