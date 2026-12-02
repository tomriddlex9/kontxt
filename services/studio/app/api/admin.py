"""Persisted, authenticated Studio API. Rules execute exclusively in the Go runtime."""

from typing import Annotated

from fastapi import Depends, FastAPI
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.api.models import CreateUserBody, ResetPasswordBody, SettingsBody, UpdateUserBody
from app.application.contexts import (
    docs,
    document,
    identity,
    put_document,
)
from app.auth import (
    ROLES,
    fail,
    hash_password,
    invalidate_sessions,
    public_user,
    require_admin,
    visible_domain,
)
from app.config import Settings
from app.db import (
    AuditEvent,
    RunRecord,
    User,
    audit,
)
from app.types import GetDb, GetUser, Internal, JsonObject


def install_admin_routes(app: FastAPI, settings: Settings, get_db: GetDb, get_user: GetUser, internal: Internal) -> None:
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    @app.get("/v1/settings")
    def get_settings(db: Db, user: CurrentUser) -> JsonObject:
        require_admin(user)
        record = document(db, "settings", "defaults")
        return record.document if record else {}

    @app.patch("/v1/settings")
    def settings_patch(request_body: SettingsBody, db: Db, user: CurrentUser) -> JsonObject:
        require_admin(user)
        body = request_body.model_dump(exclude_none=True)
        allowed = {
            "reviewDays",
            "maxChainDepth",
            "autoAcceptRegistryMappings",
            "agentsEnabled",
            "egressEnabled",
        }
        if set(body) - allowed:
            fail(422, "invalid_settings", "These configuration fields are not editable")
        if "maxChainDepth" in body and (
            not isinstance(body["maxChainDepth"], int) or not 0 <= body["maxChainDepth"] <= 2
        ):
            fail(422, "invalid_settings", "Context chain depth must be between zero and two")
        record = document(db, "settings", "defaults")
        value = {**(record.document if record else {}), **body}
        put_document(db, "settings", "defaults", value, "", user.id)
        audit(db, user.id, "settings.updated", "defaults", "", {"fields": sorted(body)})
        return value

    @app.get("/v1/health")
    def health_detail(db: Db, user: CurrentUser) -> JsonObject:
        require_admin(user)
        db.execute(text("SELECT 1"))
        from app.application.metrics import health_metrics
        return {
            "status": "ok",
            "storage": "connected",
            "agentAdapter": "deterministic-development",
            "productionIntegrations": False,
            "runsStored": db.scalar(select(func.count(RunRecord.id))),
            "metrics": health_metrics(db),
        }

    @app.get("/v1/audit")
    def get_audit(db: Db, user: CurrentUser) -> list[JsonObject]:
        if not ({"admin", "domain_admin"} & set(user.roles)):
            fail(403, "role_required", "An administrator must review audit events")
        return [
            {
                "id": r.id,
                "actor": r.actor,
                "action": r.action,
                "objectRef": r.object_ref,
                "at": r.at,
                "previousHash": r.previous_hash,
                "hash": r.hash,
                "detail": r.detail,
            }
            for r in db.scalars(select(AuditEvent).order_by(AuditEvent.id.desc()).limit(500))
            if "admin" in user.roles or (r.domain and visible_domain(user, r.domain))
        ]

    @app.get("/v1/egress/events")
    def egress_history(db: Db, user: CurrentUser) -> list[JsonObject]:
        require_admin(user)
        return [
            {
                "id": value["id"],
                "type": value.get("type", "unknown"),
                "status": value["status"],
                "at": value["receivedAt"],
                **({"kpId": value["kpId"]} if value.get("kpId") else {}),
                **({"version": value["version"]} if value.get("version") else {}),
            }
            for value in reversed(docs(db, "egress"))
        ]

    @app.get("/v1/admin/users")
    def list_users(db: Db, user: CurrentUser) -> list[JsonObject]:
        require_admin(user)
        return [{**public_user(u), "active": u.active} for u in db.scalars(select(User).order_by(User.email))]

    @app.post("/v1/admin/users", status_code=201)
    def create_user(request_body: CreateUserBody, db: Db, user: CurrentUser) -> JsonObject:
        require_admin(user)
        body = request_body.model_dump()
        if set(body) - {"email", "name", "password", "roles", "domains", "employeeId"}:
            fail(422, "invalid_user", "User fields do not match the API contract")
        email, name = body.get("email", "").strip().lower(), body.get("name", "").strip()
        roles, domains = body.get("roles", ["asker"]), body.get("domains", [])
        if "@" not in email or not name or not roles or set(roles) - ROLES or not isinstance(domains, list):
            fail(422, "invalid_user", "Provide an email, name, valid roles and domains")
        if db.scalar(select(User).where(User.email == email)):
            fail(409, "email_exists", "An account with this email already exists")
        record = User(
            id=identity("usr_"),
            email=email,
            name=name,
            employee_id=body.get("employeeId"),
            roles=roles,
            domains=domains,
            password_hash=hash_password(body.get("password", "")),
            active=True,
            must_change_password=True,
        )
        db.add(record)
        from app.application.machine_clients import sync_user_principal
        sync_user_principal(db, record)
        audit(db, user.id, "user.created", record.id, "", {"roles": roles, "domains": domains})
        return {**public_user(record), "active": record.active}

    @app.patch("/v1/admin/users/{user_id}")
    def update_user(user_id: str, request_body: UpdateUserBody, db: Db, user: CurrentUser) -> JsonObject:
        require_admin(user)
        body = request_body.model_dump(exclude_none=True)
        record = db.get(User, user_id)
        if not record:
            fail(404, "user_not_found", "This user does not exist")
        if set(body) - {"name", "roles", "domains", "active"}:
            fail(422, "invalid_user", "Only name, roles, domains and account status can be changed")
        roles = body.get("roles", record.roles)
        if not roles or set(roles) - ROLES:
            fail(422, "invalid_roles", "Choose at least one valid application role")
        if user_id == user.id and (body.get("active") is False or "admin" not in roles):
            fail(409, "self_lockout", "Another administrator must change your administrator access")
        for field in ("name", "roles", "domains", "active"):
            if field in body:
                setattr(record, field, body[field])
        invalidate_sessions(db, user_id)
        from app.application.machine_clients import sync_user_principal
        sync_user_principal(db, record)
        audit(db, user.id, "user.updated", user_id, "", {"fields": sorted(body)})
        return {**public_user(record), "active": record.active}

    @app.post("/v1/admin/users/{user_id}/reset-password")
    def reset_password(user_id: str, body: ResetPasswordBody, db: Db, user: CurrentUser) -> JsonObject:
        require_admin(user)
        record = db.get(User, user_id)
        if not record:
            fail(404, "user_not_found", "This user does not exist")
        record.password_hash = hash_password(body.password)
        record.must_change_password = True
        invalidate_sessions(db, user_id)
        audit(db, user.id, "user.password_reset", user_id, "")
        return {"ok": True}
