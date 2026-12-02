"""Versioned source metadata HTTP adapter; connector execution is separate."""

from typing import Annotated

from fastapi import Depends, FastAPI, Query
from sqlalchemy.orm import Session

from app.application.sources import SourceRegistry, public_source
from app.db import User
from app.types import GetDb, GetUser, JsonObject


def install_source_routes(app: FastAPI, get_db: GetDb, get_user: GetUser) -> None:
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    @app.get("/v2/source-scopes")
    def scopes(db: Db, user: CurrentUser) -> JsonObject:
        return SourceRegistry(db, user).scopes()

    @app.get("/v2/sources")
    def sources(db: Db, user: CurrentUser, limit: Annotated[int, Query(ge=1, le=100)] = 25,
                cursor: Annotated[str | None, Query(max_length=128)] = None,
                organization_id: Annotated[str | None, Query(alias="organizationId", max_length=80)] = None,
                business_unit_id: Annotated[str | None, Query(alias="businessUnitId", max_length=80)] = None,
                domain: Annotated[str | None, Query(max_length=80)] = None) -> JsonObject:
        return SourceRegistry(db, user).list(limit=limit, cursor=cursor, organization=organization_id,
                                             business_unit=business_unit_id, domain=domain)

    @app.post("/v2/sources", status_code=201)
    def register(body: JsonObject, db: Db, user: CurrentUser) -> JsonObject:
        return SourceRegistry(db, user).create(body)

    @app.get("/v2/sources/{source_id}")
    def source(source_id: str, db: Db, user: CurrentUser) -> JsonObject:
        return public_source(SourceRegistry(db, user).get(source_id))

    @app.post("/v2/sources/{source_id}:disable")
    def disable(source_id: str, db: Db, user: CurrentUser) -> JsonObject:
        return SourceRegistry(db, user).disable(source_id)
