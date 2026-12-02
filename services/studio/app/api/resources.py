"""Persisted, authenticated Studio API. Rules execute exclusively in the Go runtime."""

from typing import Annotated

from fastapi import Depends, FastAPI
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.application.contexts import (
    docs,
    document,
)
from app.application.read_models import glossary_list, inbox_list
from app.auth import (
    can_manage,
    fail,
    public_user,
    visible_domain,
)
from app.config import Settings
from app.db import (
    User,
    audit,
)
from app.types import GetDb, GetUser, Internal, JsonObject


def install_resources_routes(app: FastAPI, settings: Settings, get_db: GetDb, get_user: GetUser, internal: Internal) -> None:
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    @app.get("/v1/data-owners")
    def data_owners(db: Db, user: CurrentUser) -> list[JsonObject]:
        if "admin" not in user.roles and not any(can_manage(user, domain) for domain in user.domains):
            fail(403, "design_role_required", "A Context or data owner must select data owners")
        return [public_user(owner) for owner in db.scalars(select(User).where(User.active.is_(True)).order_by(User.name))
                if "data_owner" in owner.roles and ("admin" in user.roles or set(owner.domains) & set(user.domains))]

    @app.get("/v1/inbox")
    def get_inbox(db: Db, user: CurrentUser) -> list[JsonObject]:
        return inbox_list(db, user)

    @app.post("/v1/inbox/{item_id}:done")
    def complete_inbox(item_id: str, db: Db, user: CurrentUser) -> JsonObject:
        record = document(db, "inbox", item_id)
        if (
            not record
            or not visible_domain(user, record.domain)
            or ("admin" not in user.roles and record.owner_id != user.id)
        ):
            fail(404, "inbox_item_not_found", "This Inbox item is unavailable")
        record.document = {**record.document, "group": "done"}
        audit(db, user.id, "inbox.completed", item_id, record.domain)
        return record.document

    @app.get("/v1/knowledge")
    def knowledge(db: Db, user: CurrentUser) -> list[JsonObject]:
        return docs(db, "kps", user)

    @app.get("/v1/knowledge/{kp_id}")
    def knowledge_detail(kp_id: str, db: Db, user: CurrentUser, v: str | None = None) -> JsonObject:
        record = document(db, "kpVersions", f"{kp_id}@{v}") if v else document(db, "kps", kp_id)
        if not record or not visible_domain(user, record.domain):
            fail(404, "knowledge_not_found", "This Knowledge Product is unavailable")
        return record.document

    @app.get("/v1/data-products")
    def products(db: Db, user: CurrentUser) -> list[JsonObject]:
        return docs(db, "dataProducts", user)

    @app.get("/v1/data-products/{product_id}/fields")
    def fields(product_id: str, db: Db, user: CurrentUser) -> list[JsonObject]:
        record = document(db, "dataProducts", product_id)
        if not record or not visible_domain(user, record.domain):
            fail(404, "product_not_found", "This data product is unavailable")
        from app.application.catalog_views import mask_product
        return [field for table in mask_product(record.document)["tables"] for field in table["fields"]]

    @app.get("/v1/glossary")
    def glossary(db: Db, user: CurrentUser) -> list[JsonObject]:
        return glossary_list(db, user)
