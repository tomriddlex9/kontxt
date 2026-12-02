"""Admin client lifecycle and standards-based local client_credentials exchange."""

import base64
import hashlib
import secrets
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Annotated
from urllib.parse import parse_qs

from fastapi import Depends, FastAPI, Path, Request
from fastapi.responses import JSONResponse
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.application.machine_clients import (
    create_client,
    issue_client_token,
    principal_grant,
    public_client,
    rotate_client,
    update_client,
)
from app.auth import PASSWORDS, bearer, require_admin, verify_password
from app.config import Settings
from app.contracts import validate
from app.db import ApiClientRecord, LoginThrottle, PrincipalRecord, User, audit, now
from app.types import GetDb, GetUser, Internal, JsonObject

_DUMMY = PASSWORDS.hash(secrets.token_urlsafe(48))


def install_machine_routes(app: FastAPI, settings: Settings, get_db: GetDb, get_user: GetUser, internal: Internal,
                           before_read: Callable[[ApiClientRecord], None]) -> None:
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    @app.get("/v1/machine/runs/{run_id}")
    def saved_run(request: Request, db: Db,
                  run_id: Annotated[str, Path(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9_-]+$")]) -> JsonObject:
        from app.application.machine_reads import machine_run
        return machine_run(db, settings, bearer(request), run_id, before_read=before_read)

    @app.get("/v1/admin/api-clients")
    def clients(db: Db, user: CurrentUser) -> list[JsonObject]:
        require_admin(user)
        return [public_client(db, client) for client in db.scalars(select(ApiClientRecord).order_by(ApiClientRecord.id))]

    @app.post("/v1/admin/api-clients", status_code=201)
    def create(body: JsonObject, db: Db, user: CurrentUser) -> JsonObject:
        require_admin(user)
        return create_client(db, settings, user, body)

    @app.patch("/v1/admin/api-clients/{client_id}")
    def update(client_id: str, body: JsonObject, db: Db, user: CurrentUser) -> JsonObject:
        require_admin(user)
        return update_client(db, settings, user, client_id, body)

    @app.post("/v1/admin/api-clients/{client_id}:rotate")
    def rotate(client_id: str, db: Db, user: CurrentUser) -> JsonObject:
        require_admin(user)
        return rotate_client(db, settings, user, client_id)

    @app.get("/v1/internal/principals")
    def grants(request: Request, db: Db) -> list[JsonObject]:
        internal(request, db)
        return [principal_grant(db, client) for client in db.scalars(select(ApiClientRecord).order_by(ApiClientRecord.id))]

    @app.post("/v1/oauth/token", response_model=None)
    async def token(request: Request, db: Db) -> JsonObject | JSONResponse:
        raw = await request.body()

        # Crypto, synchronous SQLAlchemy and runtime registration all belong on
        # a worker. An audit-lock waiter here must not block dependency commits
        # or unrelated ASGI requests on the event loop.
        def execute() -> JsonObject | JSONResponse:
            def error(code: str, message: str, status: int=400) -> JSONResponse:
                return JSONResponse({"error": code, "error_description": message}, status_code=status,
                                    headers={"Cache-Control": "no-store", **({"WWW-Authenticate": 'Basic realm="context-studio"'} if status == 401 else {})})
            if request.headers.get("content-type", "").split(";")[0] != "application/x-www-form-urlencoded":
                return error("invalid_request", "Use application/x-www-form-urlencoded client_credentials")
            if len(raw) > 8192:
                return error("invalid_request", "Token requests must be smaller than 8 KB")
            try:
                fields = parse_qs(raw.decode("utf-8"), keep_blank_values=True, strict_parsing=True)
                if any(len(values) != 1 for values in fields.values()) or set(fields) - {"grant_type", "client_id", "client_secret", "scope"}:
                    return error("invalid_request", "Provide one supported value for each token request field")
                form = {key: values[0] for key, values in fields.items()}
            except (UnicodeError, ValueError):
                return error("invalid_request", "The form body could not be parsed")
            if form.get("grant_type") != "client_credentials":
                return error("unsupported_grant_type", "Only client_credentials is supported")
            if form.get("scope"):
                return error("invalid_scope", "Client scopes are explicitly administered; requested scope expansion is not supported")
            client_id, secret = form.get("client_id", ""), form.get("client_secret", "")
            scheme, _, authorization = request.headers.get("authorization", "").partition(" ")
            if scheme:
                if scheme.lower() != "basic" or client_id or secret:
                    return error("invalid_request", "Use one client authentication method")
                try:
                    client_id, separator, secret = base64.b64decode(authorization, validate=True).decode().partition(":")
                    if not separator:
                        raise ValueError("missing secret")
                except (ValueError, UnicodeError):
                    return error("invalid_client", "Client credentials are invalid", 401)
            if not client_id or not secret or len(client_id) > 100 or len(secret) > 256:
                return error("invalid_client", "Client credentials are invalid", 401)
            client = db.scalar(select(ApiClientRecord).where(ApiClientRecord.id == client_id).with_for_update())
            principal = db.get(PrincipalRecord, client_id) if client else None
            address = request.client.host if request.client else "unknown"
            key = hashlib.sha256(f"oauth:{client_id}:{address}".encode()).hexdigest()
            throttle = db.get(LoginThrottle, key)
            if throttle and throttle.blocked_until and throttle.blocked_until > now():
                return error("temporarily_unavailable", "Too many invalid attempts. Try again in 15 minutes", 429)
            valid = verify_password(secret, client.secret_hash if client else _DUMMY)
            if not client or not principal or not principal.active or not valid:
                if client:
                    if not throttle:
                        throttle = LoginThrottle(key=key, failures=0)
                        db.add(throttle)
                    if throttle.blocked_until and throttle.blocked_until <= now():
                        throttle.failures = 0
                    throttle.failures += 1
                    if throttle.failures >= 5:
                        throttle.blocked_until = (datetime.now(UTC) + timedelta(minutes=15)).isoformat()
                audit(db, "anonymous", "oauth.invalid_client", "authentication", "", {"clientFingerprint": key})
                return error("invalid_client", "Client credentials are invalid", 401)
            if throttle:
                db.delete(throttle)
            # Authenticated machine issuance only performs trusted grant/audit writes.
            # It does not become an administrative user session or receive user roles.
            db.info["identity"] = {"app.is_admin": "true"}
            if db.get_bind().dialect.name == "postgresql":
                db.execute(text("SELECT set_config('app.is_admin','true',true)"))
            value = issue_client_token(db, settings, client)
            if value is None:
                return error("temporarily_unavailable", "Runtime grant registration or signing is unavailable. Retry after it recovers", 503)
            return validate("OAuthToken", value)

        return await run_in_threadpool(execute)
