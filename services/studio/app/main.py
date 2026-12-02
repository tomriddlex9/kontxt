"""Persisted, authenticated Studio API. Rules execute exclusively in the Go runtime."""

import secrets
import time
import uuid
from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.exceptions import HTTPException
from starlette.middleware.base import RequestResponseEndpoint
from starlette.responses import Response

from app.application.notifications import add_inbox
from app.auth import (
    bearer,
    fail,
    session_user,
)
from app.config import Settings
from app.db import (
    ApiClientRecord,
    User,
    database,
)
from app.rate_limiting import HumanRatePolicy, SubjectLimiter, enforce
from app.request_limits import MAX_REQUEST_BYTES, RequestBodyLimitMiddleware
from app.telemetry import logger


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    human_policy = HumanRatePolicy.from_env()
    request_limiter = SubjectLimiter()
    engine, factory = database(settings.database_url)
    app = FastAPI(title="Context Studio API", version="0.2.0")
    app.state.settings, app.state.engine, app.state.session_factory = settings, engine, factory
    app.add_middleware(RequestBodyLimitMiddleware)
    app.state.request_limiter = request_limiter
    log = logger()

    def get_db() -> Iterator[Session]:
        with factory() as db:
            try:
                yield db
                db.commit()
            except BaseException:
                db.rollback()
                raise

    Db = Annotated[Session, Depends(get_db, scope="function")]

    def set_identity(db: Session, user: User) -> None:
        db.info["identity"] = {
            "app.user_id": user.id,
            "app.domains": ",".join(user.domains),
            "app.is_admin": str("admin" in user.roles).lower(),
        }
        if db.get_bind().dialect.name == "postgresql":
            for key, value in db.info["identity"].items():
                db.execute(text("SELECT set_config(:key, :value, true)"), {"key": key, "value": value})

    def verified_session(request: Request, db: Session, allow_password_change: bool = False) -> User:
        user = session_user(request, db, allow_password_change=allow_password_change)
        enforce(request_limiter, "human", user.id, rate=human_policy.rate, burst=human_policy.burst)
        set_identity(db, user)
        return user

    def get_user(request: Request, db: Db) -> User:
        return verified_session(request, db)

    def machine_read_limit(client: ApiClientRecord) -> None:
        enforce(request_limiter, "client", client.id, rate=client.rate_limit_per_s, burst=client.rate_limit_per_s)

    def internal(request: Request, db: Session) -> None:
        token = request.headers.get("x-service-token") or bearer(request)
        if not settings.internal_service_token or not secrets.compare_digest(
            token, settings.internal_service_token
        ):
            fail(401, "invalid_service_identity", "A valid internal service identity is required")
        db.info["identity"] = {"app.is_admin": "true"}
        if db.get_bind().dialect.name == "postgresql":
            db.execute(text("SELECT set_config('app.is_admin', 'true', true)"))

    @app.middleware("http")
    async def request_context(request: Request, call_next: RequestResponseEndpoint) -> Response:
        from app.observability import correlation

        start = time.perf_counter()
        request.state.request_id = uuid.uuid4().hex
        request.state.trace_id = correlation().get("trace_id", request.state.request_id)
        response: Response | None = None
        try:
            length = int(request.headers.get("content-length", "0") or 0)
            if length < 0:
                raise ValueError("negative request length")
        except ValueError:
            response = JSONResponse(
                {"code": "invalid_length", "message": "Invalid request content length",
                 "trace_id": request.state.trace_id}, status_code=400
            )
        else:
            if length > MAX_REQUEST_BYTES:
                response = JSONResponse(
                    {"code": "body_too_large", "message": "Request body exceeds 2 MB",
                     "trace_id": request.state.trace_id}, status_code=413
                )
        if response is None:
            try:
                response = await call_next(request)
            except Exception as error:
                # Keep exception messages/tracebacks out of operational logs;
                # they can contain a request value or upstream credential.
                log.error("request.failed", extra={"request_id": request.state.request_id,
                          "trace_id": request.state.trace_id, "error_type": type(error).__name__})
                response = JSONResponse(
                    {"code": "internal_error", "message": "Studio could not complete this request. Retry or contact an administrator with the trace ID",
                     "trace_id": request.state.trace_id}, status_code=500,
                )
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
    async def http_error(request: Request, exc: HTTPException) -> JSONResponse:
        value = (
            exc.detail
            if isinstance(exc.detail, dict)
            else {"code": {400: "invalid_request", 404: "not_found", 405: "method_not_allowed"}.get(exc.status_code, "request_failed"),
                  "message": str(exc.detail)}
        )
        return JSONResponse({**value, "trace_id": request.state.trace_id}, status_code=exc.status_code, headers=exc.headers)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, _exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(
            {
                "code": "invalid_request",
                "message": "Request fields do not match the API contract",
                "trace_id": request.state.trace_id,
            },
            status_code=422,
        )

    @app.exception_handler(IntegrityError)
    async def integrity_error(request: Request, _exc: IntegrityError) -> JSONResponse:
        return JSONResponse(
            {
                "code": "conflict",
                "message": "This record already exists or changed concurrently. Refresh and retry",
                "trace_id": request.state.trace_id,
            },
            status_code=409,
        )

    @app.exception_handler(SQLAlchemyError)
    async def database_error(request: Request, exc: SQLAlchemyError) -> JSONResponse:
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
    def health() -> dict[str, str]:
        return {"status": "ok", "service": "studio-api"}

    @app.get("/readyz")
    def ready(db: Db) -> dict[str, str]:
        db.execute(select(User.id).limit(1))
        return {"status": "ready"}

    from app.api.auth import install_auth_routes

    install_auth_routes(app, settings, get_db, get_user, internal, verified_session)
    from app.api.machine_clients import install_machine_routes
    install_machine_routes(app, settings, get_db, get_user, internal, machine_read_limit)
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
    from app.api.sources import install_source_routes

    install_source_routes(app, get_db, get_user)
    from app.api.reconciliation import install_reconciliation_routes

    install_reconciliation_routes(app, settings, get_db, get_user, add_inbox)
    from app.observability import configure

    configure(app, settings.environment)
    return app


app = create_app()
