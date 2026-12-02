"""Persisted, authenticated Studio API. Rules execute exclusively in the Go runtime."""

import secrets
import time
import uuid
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.application.notifications import add_inbox
from app.auth import (
    bearer,
    fail,
    session_user,
)
from app.config import Settings
from app.db import (
    User,
    database,
)
from app.telemetry import logger


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    engine, factory = database(settings.database_url)
    app = FastAPI(title="Context Studio API", version="0.2.0")
    app.state.settings, app.state.engine, app.state.session_factory = settings, engine, factory
    log = logger()

    def get_db():
        with factory() as db:
            try:
                yield db
                db.commit()
            except BaseException:
                db.rollback()
                raise

    Db = Annotated[Session, Depends(get_db, scope="function")]

    def set_identity(db: Session, user: User):
        db.info["identity"] = {
            "app.user_id": user.id,
            "app.domains": ",".join(user.domains),
            "app.is_admin": str("admin" in user.roles).lower(),
        }
        if db.bind.dialect.name == "postgresql":
            for key, value in db.info["identity"].items():
                db.execute(text("SELECT set_config(:key, :value, true)"), {"key": key, "value": value})

    def get_user(request: Request, db: Db) -> User:
        user = session_user(request, db)
        set_identity(db, user)
        return user

    def internal(request: Request, db: Session):
        token = request.headers.get("x-service-token") or bearer(request)
        if not settings.internal_service_token or not secrets.compare_digest(
            token, settings.internal_service_token
        ):
            fail(401, "invalid_service_identity", "A valid internal service identity is required")
        db.info["identity"] = {"app.is_admin": "true"}
        if db.bind.dialect.name == "postgresql":
            db.execute(text("SELECT set_config('app.is_admin', 'true', true)"))

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        from app.observability import correlation

        start = time.perf_counter()
        request.state.request_id = uuid.uuid4().hex
        request.state.trace_id = correlation().get("trace_id", request.state.request_id)
        try:
            length = int(request.headers.get("content-length", "0") or 0)
        except ValueError:
            return JSONResponse(
                {"code": "invalid_length", "message": "Invalid request content length"}, status_code=400
            )
        if length > 2_000_000:
            return JSONResponse(
                {"code": "body_too_large", "message": "Request body exceeds 2 MB"}, status_code=413
            )
        response = await call_next(request)
        response.headers.update(
            {
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "no-store",
                "Pragma": "no-cache",
                "X-Request-ID": request.state.request_id,
                "X-Trace-ID": request.state.trace_id,
                "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
            }
        )
        route = getattr(request.scope.get("route"), "path", "unmatched")
        log.info(
            "http.request",
            extra={
                "request_id": request.state.request_id,
                **correlation(),
                "method": request.method,
                "route": route,
                "status": response.status_code,
                "duration_ms": round((time.perf_counter() - start) * 1000, 2),
            },
        )
        return response

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException):
        value = (
            exc.detail
            if isinstance(exc.detail, dict)
            else {"code": "request_failed", "message": str(exc.detail)}
        )
        return JSONResponse({**value, "trace_id": request.state.trace_id}, status_code=exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, _exc: RequestValidationError):
        return JSONResponse(
            {
                "code": "invalid_request",
                "message": "Request fields do not match the API contract",
                "trace_id": request.state.trace_id,
            },
            status_code=422,
        )

    @app.exception_handler(IntegrityError)
    async def integrity_error(request: Request, _exc: IntegrityError):
        return JSONResponse(
            {
                "code": "conflict",
                "message": "This record already exists or changed concurrently. Refresh and retry",
                "trace_id": request.state.trace_id,
            },
            status_code=409,
        )

    @app.exception_handler(SQLAlchemyError)
    async def database_error(request: Request, exc: SQLAlchemyError):
        log.error(
            "database.unavailable",
            extra={
                "request_id": request.state.request_id,
                "trace_id": request.state.trace_id,
                "error_type": type(exc).__name__,
            },
        )
        return JSONResponse(
            {
                "code": "storage_unavailable",
                "message": "Studio storage is unavailable. Check migrations and database health",
                "trace_id": request.state.trace_id,
            },
            status_code=503,
        )

    @app.get("/healthz")
    def health():
        return {"status": "ok", "service": "studio-api"}

    @app.get("/readyz")
    def ready(db: Db):
        db.execute(select(User.id).limit(1))
        return {"status": "ready"}

    from app.api.auth import install_auth_routes

    install_auth_routes(app, settings, get_db, get_user, internal)
    from app.api.machine_clients import install_machine_routes
    install_machine_routes(app, settings, get_db, get_user, internal)
    from app.api.contexts import install_contexts_routes

    install_contexts_routes(app, settings, get_db, get_user, internal)
    from app.api.mapping_samples import install_mapping_sample_routes
    install_mapping_sample_routes(app, settings, get_db, get_user)
    from app.api.bootstrap import install_bootstrap_routes

    install_bootstrap_routes(app, settings, get_db, get_user, internal)
    from app.api.resources import install_resources_routes

    install_resources_routes(app, settings, get_db, get_user, internal)
    from app.api.runs import install_runs_routes

    install_runs_routes(app, settings, get_db, get_user, internal)
    from app.api.admin import install_admin_routes

    install_admin_routes(app, settings, get_db, get_user, internal)
    from app.api.assembly import install_assembly_routes

    install_assembly_routes(app, settings, factory, get_db, get_user, internal, add_inbox)
    from app.api.ingest import install_ingest_routes

    install_ingest_routes(app, settings, get_db, internal, add_inbox)
    from app.api.lifecycle import install_lifecycle_routes

    install_lifecycle_routes(app, settings, get_db, get_user)
    from app.api.exceptions import install_exception_routes

    install_exception_routes(app, get_db, get_user, add_inbox)
    from app.api.catalog import install_catalog_routes

    install_catalog_routes(app, get_db, get_user, add_inbox)
    from app.api.reconciliation import install_reconciliation_routes

    install_reconciliation_routes(app, settings, get_db, get_user, add_inbox)
    from app.observability import configure

    configure(app, settings.environment)
    return app


app = create_app()
