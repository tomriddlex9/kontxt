"""Candidate mapping checks never save bindings or policy test evidence."""

from typing import Annotated

from fastapi import Depends, FastAPI
from sqlalchemy.orm import Session

from app.application.mapping_samples import sample_mapping
from app.config import Settings
from app.db import User
from app.types import GetDb, GetUser, JsonObject


def install_mapping_sample_routes(app: FastAPI, settings: Settings, get_db: GetDb, get_user: GetUser) -> None:
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    @app.post("/v1/contexts/{context_id}/versions/{version_id}/bindings/{term_id}:sample")
    def sample(context_id: str, version_id: str, term_id: str, body: JsonObject, db: Db, user: CurrentUser) -> JsonObject:
        return sample_mapping(db, settings, user, context_id, version_id, term_id, body)
