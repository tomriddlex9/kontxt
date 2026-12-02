"""Persisted, authenticated Studio API. Rules execute exclusively in the Go runtime."""

import copy

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.application.contexts import (
    docs,
    serialize_context,
)
from app.auth import (
    can_manage,
    can_preview,
    fail,
    visible_domain,
)
from app.db import (
    ContextRecord,
    DocumentRecord,
    RunRecord,
    User,
    VersionRecord,
)
from app.types import JsonObject


def glossary_list(db: Session, user: User) -> list[JsonObject]:
    contexts = {row.id: row for row in db.scalars(select(ContextRecord)) if visible_domain(user, row.domain)}
    usages: dict[str, set[str]] = {}
    for version in db.scalars(select(VersionRecord).where(VersionRecord.state != "test")):
        row = contexts.get(version.context_id)
        if not row or row.current_version != version.version:
            continue
        for term_id, mapping in version.assembly.get("mappings", {}).items():
            if mapping["status"] == "confirmed":
                usages.setdefault(term_id, set()).add(row.id)
    return [{**term, "reuse": len(usages.get(term["id"], set()))} for term in docs(db, "glossary", user)]


def context_list(db: Session, user: User, state: str | None = None, domain: str | None = None, q: str = "") -> list[JsonObject]:
    result = []
    for row in db.scalars(select(ContextRecord).order_by(ContextRecord.id)):
        if not visible_domain(user, row.domain) or (
            not can_manage(user, row.domain) and not row.live_version
        ):
            continue
        value = serialize_context(db, row, user)
        if state and state != "all" and value["state"] != state:
            continue
        if domain and value["domain"] != domain:
            continue
        if q and q.casefold() not in (value["name"] + " " + value["question"]).casefold():
            continue
        result.append(value)
    return result


def get_run_record(db: Session, run_id: str, user: User) -> RunRecord:
    row = db.get(RunRecord, run_id)
    if not row or not run_visible(row, user):
        fail(404, "run_not_found", "This run is unavailable to your identity and domain")
    return row


def run_visible(row: RunRecord, user: User) -> bool:
    return visible_domain(user, row.domain) and (row.caller_id == user.id or can_preview(user, row.domain))


def inbox_list(db: Session, user: User) -> list[JsonObject]:
    result = []
    for row in db.scalars(select(DocumentRecord).where(DocumentRecord.kind == "inbox")):
        if visible_domain(user, row.domain) and ("admin" in user.roles or row.owner_id == user.id):
            result.append(copy.deepcopy(row.document))
    return result


def run_list(db: Session, user: User) -> list[JsonObject]:
    return [
        r.document["summary"]
        for r in db.scalars(select(RunRecord).order_by(RunRecord.created_at.desc()).limit(500))
        if run_visible(r, user)
    ]
