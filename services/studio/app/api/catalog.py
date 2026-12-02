"""Catalog metadata commands; a metadata edit never grants runtime data access."""

from typing import Annotated

from fastapi import Depends, FastAPI
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.application.contexts import document, put_document, validate_mappings
from app.auth import fail, visible_domain
from app.contracts import validate
from app.db import ContextRecord, User, VersionRecord, audit
from app.types import AddInbox, GetDb, GetUser, JsonObject


def install_catalog_routes(app: FastAPI, get_db: GetDb, get_user: GetUser, add_inbox: AddInbox) -> None:
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    def allowed(user: User, domain: str, owner_id: str | None=None) -> None:
        if not visible_domain(user, domain) or not (
            {"admin", "domain_admin"} & set(user.roles)
            or ("data_owner" in user.roles and owner_id in {None, user.id})
        ):
            fail(
                403,
                "catalog_owner_required",
                "A data owner or domain administrator must maintain this catalog metadata",
            )

    def product_write(body: JsonObject, db: Session, user: User, product_id: str | None=None) -> JsonObject:
        validate("DataProductWrite", body)
        if set(body) - {"product", "domain", "ownerId"}:
            fail(422, "invalid_catalog_request", "Provide product metadata, domain and its data owner")
        value = validate("DataProduct", body.get("product", {}))
        from app.application.catalog_views import mask_product
        value = mask_product({key: item for key, item in value.items() if key not in {"domain", "ownerId"}})
        domain: str = validate("Domain", body["domain"])
        existing = document(db, "dataProducts", product_id or value["id"])
        if product_id and (not existing or product_id != value["id"]):
            fail(404, "product_not_found", "This data product is unavailable")
        if not product_id and existing:
            fail(409, "product_exists", "This data product already exists")
        allowed(user, domain, existing.owner_id if existing else body.get("ownerId"))
        owner = db.get(User, body.get("ownerId", ""))
        if (
            not owner
            or not owner.active
            or "data_owner" not in owner.roles
            or not visible_domain(owner, domain)
        ):
            fail(422, "data_owner_required", "Assign an active data owner in this domain")
        if existing and domain != existing.domain:
            fail(422, "domain_immutable", "Create a new catalog entry to move a data product between domains")
        if value["access"] != (existing.document["access"] if existing else "none"):
            fail(
                422,
                "access_command_required",
                "Catalog metadata cannot grant access. Use a scoped access request and data owner decision",
            )
        field_ids = [field["id"] for table in value["tables"] for field in table["fields"]]
        if len(field_ids) != len(set(field_ids)):
            fail(422, "duplicate_fields", "Each catalog field needs a unique field id")
        record = put_document(db, "dataProducts", value["id"], value, domain, owner.id)
        record.owner_id = owner.id
        if existing:
            for row in db.scalars(select(ContextRecord)):
                for version in db.scalars(
                    select(VersionRecord).where(
                        VersionRecord.context_id == row.id,
                        VersionRecord.state.in_(["live", "needs_attention", "expiring"]),
                    )
                ):
                    if value["id"] in version.document.get("dataProducts", []):
                        if version.state != "needs_attention":
                            audit(db, user.id, "context.catalog_attention_marked", version.id, row.domain,
                                  {"productId": value["id"]})
                        version.state = "needs_attention"
                        add_inbox(
                            db,
                            row.owner_id,
                            row.domain,
                            "review",
                            "A linked data catalog changed",
                            f"Re-check mappings and access for {value['name']}",
                            f"/contexts/{row.id}",
                        )
        audit(
            db,
            user.id,
            "data_product.updated" if existing else "data_product.created",
            value["id"],
            domain,
            {"ownerId": owner.id},
        )
        from app.application.catalog_views import public_catalog
        return public_catalog(record)

    @app.get("/v1/data-products/{product_id}")
    def product_detail(product_id: str, db: Db, user: CurrentUser) -> JsonObject:
        record = document(db, "dataProducts", product_id)
        if not record or not visible_domain(user, record.domain):
            fail(404, "product_not_found", "This data product is unavailable")
        from app.application.catalog_views import public_catalog
        return public_catalog(record)

    @app.post("/v1/data-products", status_code=201)
    def create_product(body: JsonObject, db: Db, user: CurrentUser) -> JsonObject:
        return product_write(body, db, user)

    @app.put("/v1/data-products/{product_id}")
    def update_product(product_id: str, body: JsonObject, db: Db, user: CurrentUser) -> JsonObject:
        return product_write(body, db, user, product_id)

    def glossary_write(body: JsonObject, db: Session, user: User, term_id: str | None=None) -> JsonObject:
        validate("GlossaryWrite", body)
        if set(body) - {"term", "domain"}:
            fail(422, "invalid_glossary_request", "Provide a glossary term and its domain")
        value = validate("GlossaryTerm", body.get("term", {}))
        value = {key: item for key, item in value.items() if key not in {"domain", "ownerId"}}
        domain: str = validate("Domain", body["domain"])
        existing = document(db, "glossary", term_id or value["id"])
        allowed(user, domain)
        if term_id and (not existing or term_id != value["id"]):
            fail(404, "term_not_found", "This glossary term is unavailable")
        if not term_id and existing:
            fail(409, "term_exists", "This glossary term already exists")
        if existing and (domain != existing.domain or value["type"] != existing.document["type"]):
            fail(422, "term_identity_immutable", "Create a new term to change its type or domain")
        for kp_id in value["sourceKps"]:
            kp = document(db, "kps", kp_id)
            if not kp or not visible_domain(user, kp.domain):
                fail(
                    422,
                    "source_policy_unavailable",
                    "Glossary sources must be accessible mirrored Knowledge Products",
                )
        record = put_document(db, "glossary", value["id"], value, domain, user.id)
        db.flush()
        validate_mappings(
            db,
            {"pins": [{"kpId": kp_id} for kp_id in value["sourceKps"]]},
            {value["id"]: {"termId": value["id"], "target": value["target"], "status": value["status"]}},
        )
        audit(db, user.id, "glossary.updated" if existing else "glossary.created", value["id"], domain)
        from app.application.catalog_views import public_catalog
        return public_catalog(record)

    @app.post("/v1/glossary", status_code=201)
    def create_term(body: JsonObject, db: Db, user: CurrentUser) -> JsonObject:
        return glossary_write(body, db, user)

    @app.put("/v1/glossary/{term_id}")
    def update_term(term_id: str, body: JsonObject, db: Db, user: CurrentUser) -> JsonObject:
        return glossary_write(body, db, user, term_id)
