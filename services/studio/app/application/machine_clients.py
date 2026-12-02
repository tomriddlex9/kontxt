"""Local machine identities and durable, versioned runtime grants.

Secret material is hashed immediately and never enters grants, audit records,
workflow metadata or ordinary client representations.
"""
import secrets
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import jwt
from sqlalchemy import select, text
from sqlalchemy.orm import Session, sessionmaker

from app.application.contexts import document, identity, put_document
from app.auth import fail, hash_password
from app.config import Settings
from app.contracts import validate
from app.db import ApiClientRecord, ContextRecord, PrincipalRecord, User, audit, now
from app.types import JsonObject


def next_grant_version(current: int) -> int:
    if current >= 9_007_199_254_740_991:
        fail(409, "grant_version_exhausted", "Register a new client before changing this authorization grant")
    return current + 1


def sync_user_principal(db: Session, user: User) -> PrincipalRecord:
    db.flush()
    principal = db.get(PrincipalRecord, user.id)
    if principal and principal.kind != "user":
        fail(409, "principal_collision", "This identity is already registered as a machine principal")
    if not principal:
        principal = PrincipalRecord(id=user.id, kind="user", name=user.name, active=user.active, created_at=user.created_at)
        db.add(principal)
    else:
        principal.name, principal.active = user.name, user.active
    return principal


def public_client(db: Session, client: ApiClientRecord) -> JsonObject:
    principal = db.get(PrincipalRecord, client.id)
    if not principal:
        fail(404, "client_not_found", "This registered client principal is unavailable")
    return validate("ApiClient", {"id": client.id, "name": principal.name, "kind": principal.kind,
        "active": principal.active, "domains": client.domains, "contextIds": client.context_ids,
        "employeeIds": client.employee_ids, "rateLimitPerSecond": client.rate_limit_per_s,
        "grantVersion": client.grant_version, "createdAt": principal.created_at, "syncStatus": client.sync_status,
        **({"lastUsedAt": client.last_used_at} if client.last_used_at else {})})


def principal_grant(db: Session, client: ApiClientRecord) -> JsonObject:
    principal = db.get(PrincipalRecord, client.id)
    if not principal:
        fail(409, "client_principal_unavailable", "A registered client requires an existing principal")
    return validate("MachinePrincipalGrant", {"id": principal.id, "kind": principal.kind, "active": principal.active,
        "domains": client.domains, "allowed_contexts": client.context_ids, "employee_ids": client.employee_ids,
        "rate_limit_per_second": client.rate_limit_per_s, "grant_version": client.grant_version})


def validate_scopes(db: Session, value: JsonObject) -> None:
    domains = set(value["domains"])
    for context_id in value["contextIds"]:
        context = db.get(ContextRecord, context_id)
        if not context or context.domain not in domains:
            fail(422, "invalid_client_scope", "Every allowed Context must exist in one of the client's explicit domains")
    for employee_id in value["employeeIds"]:
        employee = document(db, "employees", employee_id)
        if employee_id.startswith("TEST_") or not employee or employee.domain not in domains:
            fail(422, "invalid_employee_scope", "Select known employees in the client's domains; test-only identities are not machine scopes")


def pending_grant(db: Session, client: ApiClientRecord, actor: str) -> None:
    client.sync_status = "pending"
    snapshot_id = f"{client.id}@{client.grant_version}"
    grant = principal_grant(db, client)
    previous = document(db, "principal_grant_versions", snapshot_id)
    if previous and previous.document["grant"] != grant:
        fail(409, "grant_version_conflict", "A different authorization grant already uses this version")
    if not previous:
        put_document(db, "principal_grant_versions", snapshot_id, {"grant": grant, "recordedAt": now()}, "", actor)
    put_document(db, "client_grants", client.id, {"clientId": client.id, "grantVersion": client.grant_version,
                 "status": "pending", "updatedAt": now()}, "", actor)


def sync_client(db: Session, settings: Settings, client_id: str) -> bool:
    client = db.scalar(select(ApiClientRecord).where(ApiClientRecord.id == client_id).with_for_update())
    if not client or not settings.internal_service_token:
        return False
    headers = {"Authorization": "Bearer " + settings.internal_service_token}
    from opentelemetry.propagate import inject
    inject(headers)
    try:
        response = httpx.post(settings.orchestrator_url + "/v1/principals", json=principal_grant(db, client),
                              headers=headers, timeout=3)
    except httpx.RequestError:
        return False
    if response.status_code != 200:
        return False
    client.sync_status = "synced"
    intent = document(db, "client_grants", client.id)
    if intent:
        intent.document = {**intent.document, "status": "delivered", "deliveredAt": now()}
    return True


def sync_pending(factory: sessionmaker[Session], settings: Settings, *, limit: int = 10) -> dict[str, int]:
    with factory() as db:
        ids = list(db.scalars(select(ApiClientRecord.id).where(ApiClientRecord.sync_status == "pending").limit(limit)))
    synced = 0
    for client_id in ids:
        with factory.begin() as db:
            db.info["identity"] = {"app.is_admin": "true"}
            if db.get_bind().dialect.name == "postgresql":
                db.execute(text("SELECT set_config('app.is_admin','true',true)"))
            synced += bool(sync_client(db, settings, client_id))
    return {"attempted": len(ids), "synced": synced}


def create_client(db: Session, settings: Settings, actor: User, value: JsonObject) -> JsonObject:
    value = validate("CreateApiClient", value)
    validate_scopes(db, value)
    if not value["name"].strip():
        fail(422, "client_name_required", "Provide a name for this registered client")
    client_id, secret = identity(value["kind"] + "_"), secrets.token_urlsafe(48)
    principal = PrincipalRecord(id=client_id, kind=value["kind"], name=value["name"].strip(), active=True)
    db.add(principal)
    db.flush()
    client = ApiClientRecord(id=client_id, secret_hash=hash_password(secret), domains=value["domains"],
        context_ids=value["contextIds"], employee_ids=value["employeeIds"],
        rate_limit_per_s=value.get("rateLimitPerSecond", 20), grant_version=1, sync_status="pending", created_by=actor.id)
    db.add(client)
    pending_grant(db, client, actor.id)
    audit(db, actor.id, "api_client.created", client.id, "", {"kind": principal.kind, "grantVersion": 1})
    db.commit()
    sync_client(db, settings, client.id)
    return {"client": public_client(db, client), "clientSecret": secret}


def update_client(db: Session, settings: Settings, actor: User, client_id: str, changes: JsonObject) -> JsonObject:
    changes = validate("UpdateApiClient", changes)
    client = db.scalar(select(ApiClientRecord).where(ApiClientRecord.id == client_id).with_for_update())
    if not client:
        fail(404, "client_not_found", "This registered client does not exist")
    principal = db.get(PrincipalRecord, client_id)
    if not principal:
        fail(404, "client_not_found", "This registered client principal is unavailable")
    previous = public_client(db, client)
    merged = {**previous, **changes}
    if not merged["name"].strip():
        fail(422, "client_name_required", "Provide a name for this registered client")
    validate_scopes(db, merged)
    principal.name, principal.active = merged["name"].strip(), merged["active"]
    authorization_changed = any(previous[key] != merged[key] for key in {"active", "domains", "contextIds", "employeeIds", "rateLimitPerSecond"})
    for field, key in {"domains": "domains", "context_ids": "contextIds", "employee_ids": "employeeIds", "rate_limit_per_s": "rateLimitPerSecond"}.items():
        setattr(client, field, merged[key])
    if authorization_changed:
        client.grant_version = next_grant_version(client.grant_version)
        pending_grant(db, client, actor.id)
    audit(db, actor.id, "api_client.updated", client_id, "", {"fields": sorted(changes), "grantVersion": client.grant_version})
    db.commit()
    if client.sync_status == "pending":
        sync_client(db, settings, client_id)
    return public_client(db, client)


def rotate_client(db: Session, settings: Settings, actor: User, client_id: str) -> JsonObject:
    client = db.scalar(select(ApiClientRecord).where(ApiClientRecord.id == client_id).with_for_update())
    if not client:
        fail(404, "client_not_found", "This registered client does not exist")
    secret = secrets.token_urlsafe(48)
    client.secret_hash = hash_password(secret)
    client.grant_version = next_grant_version(client.grant_version)
    pending_grant(db, client, actor.id)
    audit(db, actor.id, "api_client.secret_rotated", client_id, "", {"grantVersion": client.grant_version})
    db.commit()
    sync_client(db, settings, client_id)
    return {"client": public_client(db, client), "clientSecret": secret}


def issue_client_token(db: Session, settings: Settings, client: ApiClientRecord) -> JsonObject | None:
    principal = db.get(PrincipalRecord, client.id)
    if not principal or not principal.active or not sync_client(db, settings, client.id):
        return None
    current = datetime.now(UTC)
    claims = {"iss": "context-studio", "aud": "context-runtime", "sub": principal.id,
        "caller_kind": principal.kind, "roles": [], "domains": client.domains,
        "allowed_contexts": client.context_ids, "employee_ids": client.employee_ids,
        "grant_version": client.grant_version, "iat": current, "nbf": current,
        "exp": current + timedelta(minutes=5), "jti": uuid.uuid4().hex}
    try:
        key = settings.access_private_key_path.read_bytes()
    except OSError:
        return None
    token = jwt.encode(claims, key, algorithm="EdDSA", headers={"kid": "local-access"})
    client.last_used_at = now()
    audit(db, principal.id, "oauth.token_issued", principal.id, "", {"grantVersion": client.grant_version})
    return {"access_token": token, "token_type": "Bearer", "expires_in": 300}
