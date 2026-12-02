"""Durable SSE progress backed by event IDs, with authorization on every poll."""
import asyncio
import json
from collections.abc import AsyncIterator

from fastapi import Request
from sqlalchemy import select, text
from sqlalchemy.orm import Session, sessionmaker

from app.auth import bearer, can_manage, digest
from app.db import AgentEvent, ContextRecord, LoginSession, User, now
from app.types import JsonObject


def page(factory: sessionmaker[Session], run_id: str, cursor: int, user_id: str, session_hash: str) -> tuple[list[tuple[int, str, JsonObject]], bool]:
    with factory() as db:
        session = db.get(LoginSession,session_hash)
        if not session or session.user_id != user_id or session.expires_at <= now():
            return [], True
        user = db.get(User, user_id)
        if not user or not user.active or user.must_change_password:
            return [], True
        db.info["identity"] = {"app.user_id": user.id, "app.domains": ",".join(user.domains),
                               "app.is_admin": str("admin" in user.roles).lower()}
        if db.get_bind().dialect.name == "postgresql":
            for key,value in db.info["identity"].items():
                db.execute(text("SELECT set_config(:key,:value,true)"), {"key":key,"value":value})
        first = db.scalar(select(AgentEvent).where(AgentEvent.run_id == run_id).order_by(AgentEvent.id).limit(1))
        if not first:
            return [], True
        context = db.get(ContextRecord, first.context_id)
        if not context or not can_manage(user, context.domain):
            return [], True
        events = list(db.scalars(select(AgentEvent).where(AgentEvent.run_id == run_id, AgentEvent.id > cursor)
                                  .order_by(AgentEvent.id).limit(100)))
        payloads = [(event.id,event.kind,event.document) for event in events]
        terminal = db.scalar(select(AgentEvent.id).where(AgentEvent.run_id == run_id,
                              AgentEvent.kind.in_(["done","failed"])).limit(1))
        return payloads, bool(terminal) and (not payloads or payloads[-1][1] in {"done","failed"})


async def events(factory: sessionmaker[Session], request: Request, run_id: str, cursor: int, user_id: str) -> AsyncIterator[str]:
    session_hash = digest(bearer(request))
    idle = 0
    while not await request.is_disconnected():
        payloads, finished = await asyncio.to_thread(page, factory, run_id, cursor, user_id, session_hash)
        for event_id,kind,payload in payloads:
            cursor = event_id
            yield f"id: {event_id}\nevent: {kind}\ndata: {json.dumps(payload)}\n\n"
        if finished:
            return
        idle = 0 if payloads else idle+1
        if idle and idle % 20 == 0:
            yield ": heartbeat\n\n"
        await asyncio.sleep(.25)
