"""HTTP boundary for the reusable signed egress application service."""

from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.application.egress import accept_event


def install_ingest_routes(app, settings, get_db, internal, add_inbox):
    Db = Annotated[Session, Depends(get_db, scope="function")]

    @app.post("/v1/egress/events", status_code=202)
    async def egress(request: Request, db: Db):
        raw = await request.body()
        # Signature verification and transactional audit waits are synchronous.
        return await run_in_threadpool(accept_event, db, settings, raw, request.headers.get("x-signature", ""), add_inbox)
