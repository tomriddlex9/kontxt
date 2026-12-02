"""HTTP boundary for the reusable signed egress application service."""

from typing import Annotated

from fastapi import Depends, FastAPI, Request
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.application.egress import accept_event
from app.config import Settings
from app.types import AddInbox, GetDb, Internal, JsonObject


def install_ingest_routes(app: FastAPI, settings: Settings, get_db: GetDb, internal: Internal, add_inbox: AddInbox) -> None:
    Db = Annotated[Session, Depends(get_db, scope="function")]

    @app.post("/v1/egress/events", status_code=202)
    async def egress(request: Request, db: Db) -> JsonObject:
        raw = await request.body()
        # Signature verification and transactional audit waits are synchronous.
        return await run_in_threadpool(accept_event, db, settings, raw, request.headers.get("x-signature", ""), add_inbox)
