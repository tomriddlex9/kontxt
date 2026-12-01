"""Persisted, authenticated Studio API. Rules execute exclusively in the Go runtime."""
import copy
import secrets
import time
import uuid
from datetime import date, timedelta
from typing import Annotated, Any

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from packaging.version import InvalidVersion, Version
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, select, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth import (
    ROLES,
    access_token,
    bearer,
    can_manage,
    can_preview,
    digest,
    fail,
    hash_password,
    invalidate_sessions,
    login,
    public_user,
    require_admin,
    session_user,
    verify_password,
    visible_domain,
)
from app.config import Settings
from app.contracts import validate
from app.db import (
    AuditEvent,
    ContextRecord,
    DocumentRecord,
    LoginSession,
    RunRecord,
    User,
    VersionRecord,
    audit,
    database,
    now,
)
from app.domain import (
    context,
    docs,
    document,
    identity,
    initial_assembly,
    put_document,
    readiness,
    serialize_context,
    update_step,
    version,
)
from app.telemetry import logger


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class LoginBody(StrictModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=256)


class PasswordBody(StrictModel):
    currentPassword: str = Field(min_length=1, max_length=256)
    newPassword: str = Field(min_length=12, max_length=256)


class StepBody(StrictModel):
    patch: dict[str, Any]
    revision: int | None = Field(default=None, ge=1)


class CreateBody(StrictModel):
    name: str = Field(min_length=1, max_length=160)
    question: str = Field(min_length=3, max_length=2000)
    domain: str = "HR"
    source: str = "question"
    kpIds: list[str] = Field(default_factory=list, max_length=20)
    templateId: str | None = None


class FeedbackBody(StrictModel):
    reason: str = Field(min_length=1, max_length=2000)


class CreateUserBody(StrictModel):
    email: str = Field(min_length=3, max_length=320)
    name: str = Field(min_length=1, max_length=160)
    password: str = Field(min_length=12, max_length=256)
    roles: list[str] = Field(default_factory=lambda: ["asker"], min_length=1, max_length=10)
    domains: list[str] = Field(default_factory=list, max_length=20)
    employeeId: str | None = Field(default=None, max_length=100)


class UpdateUserBody(StrictModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    roles: list[str] | None = Field(default=None, min_length=1, max_length=10)
    domains: list[str] | None = Field(default=None, max_length=20)
    active: bool | None = None


class ResetPasswordBody(StrictModel):
    password: str = Field(min_length=12, max_length=256)


class SettingsBody(StrictModel):
    reviewDays: int | None = Field(default=None, ge=1, le=3650)
    maxChainDepth: int | None = Field(default=None, ge=0, le=2)
    autoAcceptRegistryMappings: bool | None = None
    agentsEnabled: bool | None = None
    egressEnabled: bool | None = None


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
        db.info["identity"] = {"app.user_id": user.id, "app.domains": ",".join(user.domains),
                                "app.is_admin": str("admin" in user.roles).lower()}
        if db.bind.dialect.name == "postgresql":
            for key, value in db.info["identity"].items():
                db.execute(text("SELECT set_config(:key, :value, true)"), {"key": key, "value": value})

    def get_user(request: Request, db: Db) -> User:
        user = session_user(request, db)
        set_identity(db, user)
        return user

    CurrentUser = Annotated[User, Depends(get_user)]

    def internal(request: Request, db: Session):
        token = request.headers.get("x-service-token") or bearer(request)
        if not settings.internal_service_token or not secrets.compare_digest(token, settings.internal_service_token):
            fail(401, "invalid_service_identity", "A valid internal service identity is required")
        db.info["identity"] = {"app.is_admin": "true"}
        if db.bind.dialect.name == "postgresql":
            db.execute(text("SELECT set_config('app.is_admin', 'true', true)"))

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        start = time.perf_counter()
        request.state.request_id = uuid.uuid4().hex
        try:
            length = int(request.headers.get("content-length", "0") or 0)
        except ValueError:
            return JSONResponse({"code": "invalid_length", "message": "Invalid request content length"}, status_code=400)
        if length > 2_000_000:
            return JSONResponse({"code": "body_too_large", "message": "Request body exceeds 2 MB"}, status_code=413)
        response = await call_next(request)
        response.headers.update({"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
                                 "X-Request-ID": request.state.request_id,
                                 "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'"})
        route = getattr(request.scope.get("route"), "path", "unmatched")
        log.info("http.request", extra={"request_id": request.state.request_id, "method": request.method,
                                       "route": route, "status": response.status_code,
                                       "duration_ms": round((time.perf_counter() - start) * 1000, 2)})
        return response

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException):
        value = exc.detail if isinstance(exc.detail, dict) else {"code": "request_failed", "message": str(exc.detail)}
        return JSONResponse({**value, "trace_id": request.state.request_id}, status_code=exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, _exc: RequestValidationError):
        return JSONResponse({"code": "invalid_request", "message": "Request fields do not match the API contract",
                             "trace_id": request.state.request_id}, status_code=422)

    @app.exception_handler(IntegrityError)
    async def integrity_error(request: Request, _exc: IntegrityError):
        return JSONResponse({"code": "conflict", "message": "This record already exists or changed concurrently. Refresh and retry",
                             "trace_id": request.state.request_id}, status_code=409)

    @app.exception_handler(SQLAlchemyError)
    async def database_error(request: Request, exc: SQLAlchemyError):
        log.error("database.unavailable", extra={"request_id": request.state.request_id, "error_type": type(exc).__name__})
        return JSONResponse({"code": "storage_unavailable", "message": "Studio storage is unavailable. Check migrations and database health",
                             "trace_id": request.state.request_id}, status_code=503)

    @app.get("/healthz")
    def health():
        return {"status": "ok", "service": "studio-api"}

    @app.get("/readyz")
    def ready(db: Db):
        db.execute(select(User.id).limit(1))
        return {"status": "ready"}

    @app.post("/v1/auth/login")
    def sign_in(body: LoginBody, request: Request, db: Db):
        return login(db, settings, body.email, body.password, request.client.host if request.client else "unknown")

    @app.get("/v1/auth/me")
    def me(request: Request, db: Db):
        user = session_user(request, db, allow_password_change=True)
        return {"user": public_user(user), "access_token": None if user.must_change_password else access_token(user, settings)}

    @app.post("/v1/auth/logout")
    def logout(request: Request, db: Db):
        user = session_user(request, db, allow_password_change=True)
        db.execute(delete(LoginSession).where(LoginSession.token_hash == digest(bearer(request))))
        audit(db, user.id, "auth.logout", user.id, "")
        return {"ok": True}

    @app.post("/v1/auth/change-password")
    def change_password(body: PasswordBody, request: Request, db: Db):
        user = session_user(request, db, allow_password_change=True)
        if not verify_password(body.currentPassword, user.password_hash):
            fail(401, "invalid_credentials", "The current password is incorrect")
        if body.currentPassword == body.newPassword:
            fail(422, "password_unchanged", "Choose a different password")
        user.password_hash, user.must_change_password = hash_password(body.newPassword), False
        current_hash = digest(bearer(request))
        db.execute(delete(LoginSession).where(LoginSession.user_id == user.id, LoginSession.token_hash != current_hash))
        audit(db, user.id, "auth.password_changed", user.id, "")
        return {"user": public_user(user)}

    def context_list(db: Session, user: User, state: str | None = None, domain: str | None = None, q: str = ""):
        result = []
        for row in db.scalars(select(ContextRecord).order_by(ContextRecord.id)):
            if not visible_domain(user, row.domain) or (not can_manage(user, row.domain) and not row.live_version):
                continue
            value = serialize_context(db, row, user)
            if state and state != "all" and value["state"] != state:
                continue
            if domain and value["domain"] != domain:
                continue
            if q and q.casefold() not in (value["name"] + " " + value["question"]).casefold():
                continue
            result.append(value)
        return result

    def inbox_list(db: Session, user: User):
        result = []
        for row in db.scalars(select(DocumentRecord).where(DocumentRecord.kind == "inbox")):
            if visible_domain(user, row.domain) and ("admin" in user.roles or row.owner_id == user.id):
                result.append(copy.deepcopy(row.document))
        return result

    def run_visible(row: RunRecord, user: User) -> bool:
        return visible_domain(user, row.domain) and (row.caller_id == user.id or can_preview(user, row.domain))

    def run_list(db: Session, user: User):
        return [r.document["summary"] for r in db.scalars(select(RunRecord).order_by(RunRecord.created_at.desc()).limit(500))
                if run_visible(r, user)]

    @app.get("/v1/bootstrap")
    def bootstrap(db: Db, user: CurrentUser):
        employees = docs(db, "employees", user)
        if not can_preview(user, "HR"):
            employees = [x for x in employees if x["id"] == user.employee_id]
        value = {"contexts": context_list(db, user), "kps": docs(db, "kps", user),
                 "dataProducts": docs(db, "dataProducts", user), "glossary": docs(db, "glossary", user),
                 "employees": employees, "inbox": inbox_list(db, user), "runs": run_list(db, user), "user": public_user(user)}
        return validate("Bootstrap", value)

    @app.get("/v1/contexts")
    def list_contexts(db: Db, user: CurrentUser, state: str | None = None, domain: str | None = None, q: str = ""):
        return context_list(db, user, state, domain, q)

    @app.post("/v1/contexts", status_code=201)
    def create_context(body: CreateBody, db: Db, user: CurrentUser):
        if body.source not in {"question", "knowledge", "template"}:
            fail(422, "invalid_source", "Start from a question, Knowledge Products or a template")
        if not visible_domain(user, body.domain) or not ({"admin", "domain_admin", "context_owner"} & set(user.roles)):
            fail(403, "owner_required", "A Context owner in this domain must create the Context")
        pins, products = [], []
        template = None
        if body.source == "template":
            if not body.templateId:
                fail(422, "template_required", "Choose a Context template")
            template = context(db, body.templateId, user)
            template_value = version(db, template).document
            pins, products = copy.deepcopy(template_value["pins"]), template_value["dataProducts"]
        else:
            for kp_id in body.kpIds:
                kp = document(db, "kps", kp_id)
                if not kp or not visible_domain(user, kp.domain) or kp.document["state"] != "live":
                    fail(422, "invalid_pin", "Choose accessible Live Knowledge Products")
                pins.append({"kpId": kp_id, "version": kp.document["version"],
                             "ruleIds": [r["id"] for r in kp.document["rules"]]})
        value = {"id": identity("ctx_"), "name": body.name.strip(), "question": body.question.strip(),
                 "domain": body.domain, "owner": user.name, "state": "draft", "version": "0.1.0",
                 "outcomeType": "eligibility", "outcomes": ["Yes", "Yes, with conditions", "No", "Can't decide"],
                 "inputs": ["Employee"], "askers": ["Employees (about themselves)"], "callers": [],
                 "pins": pins, "dataProducts": products, "examples": {"pass": 0, "total": 0},
                 "cantDecideRate": 0, "answers7d": [0] * 7, "reviewBy": (date.today() + timedelta(days=90)).isoformat()}
        validate("Context", value)
        row = ContextRecord(id=value["id"], domain=body.domain, owner_id=user.id,
                            current_version=value["version"], live_version=None, document=value)
        db.add(row)
        db.flush()
        assembly = initial_assembly(db, value)
        assembly["describeAccepted"] = False
        assembly["steps"]["describe"] = {"sampleQuestions": [body.question],
                                             **({"templateId": body.templateId} if template else {})}
        proposal = {"id": identity("prop_"), "agent": "intent-development", "subject": row.id,
                    "payload": {"name": value["name"], "question": value["question"]},
                    "reason": "Prepared by the explicit deterministic development adapter from your supplied question",
                    "confidence": "low", "outcome": "open"}
        assembly["proposals"] = [proposal]
        db.add(VersionRecord(id=f"{row.id}@0.1.0", context_id=row.id, version="0.1.0", state="draft",
                             revision=1, document=value, assembly=assembly))
        audit(db, user.id, "context.created", row.id, row.domain, {"source": body.source})
        db.flush()
        return serialize_context(db, row, user, detail=True)

    @app.get("/v1/contexts/{context_id}")
    def get_context(context_id: str, db: Db, user: CurrentUser, v: str | None = None):
        row = context(db, context_id, user)
        if v and not can_manage(user, row.domain) and v != row.live_version:
            fail(403, "version_forbidden", "Only a Live version is available to your role")
        return serialize_context(db, row, user, detail=True, requested_version=v)

    @app.post("/v1/contexts/{context_id}/versions/{version_id}:working-copy", status_code=201)
    def working_copy(context_id: str, version_id: str, db: Db, user: CurrentUser):
        row = context(db, context_id, user, edit=True)
        source = version(db, row, version_id)
        current = version(db, row)
        if current.state in {"draft", "suggested", "in_review"}:
            return serialize_context(db, row, user, detail=True)
        try:
            parsed = Version(source.version)
            number = f"{parsed.major}.{parsed.minor + 1}.0"
        except InvalidVersion:
            fail(422, "invalid_version", "The published Context version must use semantic versioning")
        while db.get(VersionRecord, f"{row.id}@{number}"):
            parsed = Version(number)
            number = f"{parsed.major}.{parsed.minor + 1}.0"
        value = {**copy.deepcopy(source.document), "version": number, "state": "draft"}
        assembly = copy.deepcopy(source.assembly)
        assembly.update(revision=1, tests=None, submitted=False, approvals=[], proposals=[])
        db.add(VersionRecord(id=f"{row.id}@{number}", context_id=row.id, version=number, state="draft",
                             revision=1, document=value, assembly=assembly))
        row.current_version = number
        audit(db, user.id, "context.working_copy_created", f"{row.id}@{number}", row.domain)
        db.flush()
        return serialize_context(db, row, user, detail=True)

    @app.patch("/v1/contexts/{context_id}/versions/{version_id}/{step}")
    def patch_step(context_id: str, version_id: str, step: str, body: StepBody, db: Db, user: CurrentUser):
        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id, edit=True)
        update_step(db, row, v, user, step, body.patch, body.revision)
        db.flush()
        return serialize_context(db, row, user, detail=True, requested_version=v.version)

    @app.get("/v1/contexts/{context_id}/versions/{version_id}/readiness")
    def get_readiness(context_id: str, version_id: str, db: Db, user: CurrentUser):
        row = context(db, context_id, user)
        if not can_manage(user, row.domain):
            fail(403, "design_role_required", "A Context owner or scoped reviewer must inspect Assembly readiness")
        return readiness(db, row, version(db, row, version_id))

    @app.get("/v1/contexts/{context_id}/versions/{version_id}/bindings")
    def get_bindings(context_id: str, version_id: str, db: Db, user: CurrentUser):
        row = context(db, context_id, user)
        if not can_manage(user, row.domain):
            fail(403, "design_role_required", "A Context owner or scoped reviewer must inspect draft bindings")
        return list(version(db, row, version_id).assembly["mappings"].values())

    @app.put("/v1/contexts/{context_id}/versions/{version_id}/bindings")
    def set_bindings(context_id: str, version_id: str, body: dict, db: Db, user: CurrentUser):
        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id, edit=True)
        bindings = body.get("bindings", [])
        if not isinstance(bindings, list):
            fail(422, "invalid_bindings", "Bindings must be a list of mappings")
        mappings = {m.get("termId", ""): m for m in bindings}
        update_step(db, row, v, user, "data", {"mappings": mappings}, body.get("revision"))
        return serialize_context(db, row, user, detail=True, requested_version=v.version)

    @app.get("/v1/inbox")
    def get_inbox(db: Db, user: CurrentUser):
        return inbox_list(db, user)

    @app.post("/v1/inbox/{item_id}:done")
    def complete_inbox(item_id: str, db: Db, user: CurrentUser):
        record = document(db, "inbox", item_id)
        if not record or not visible_domain(user, record.domain) or ("admin" not in user.roles and record.owner_id != user.id):
            fail(404, "inbox_item_not_found", "This Inbox item is unavailable")
        record.document = {**record.document, "group": "done"}
        audit(db, user.id, "inbox.completed", item_id, record.domain)
        return record.document

    @app.get("/v1/knowledge")
    def knowledge(db: Db, user: CurrentUser):
        return docs(db, "kps", user)

    @app.get("/v1/knowledge/{kp_id}")
    def knowledge_detail(kp_id: str, db: Db, user: CurrentUser, v: str | None = None):
        record = document(db, "kpVersions", f"{kp_id}@{v}") if v else document(db, "kps", kp_id)
        if not record or not visible_domain(user, record.domain):
            fail(404, "knowledge_not_found", "This Knowledge Product is unavailable")
        return record.document

    @app.get("/v1/data-products")
    def products(db: Db, user: CurrentUser):
        return docs(db, "dataProducts", user)

    @app.get("/v1/data-products/{product_id}/fields")
    def fields(product_id: str, db: Db, user: CurrentUser):
        record = document(db, "dataProducts", product_id)
        if not record or not visible_domain(user, record.domain):
            fail(404, "product_not_found", "This data product is unavailable")
        return [field for table in record.document["tables"] for field in table["fields"]]

    @app.get("/v1/glossary")
    def glossary(db: Db, user: CurrentUser):
        return docs(db, "glossary", user)

    @app.get("/v1/runs")
    def get_runs(db: Db, user: CurrentUser):
        return run_list(db, user)

    @app.post("/v1/runs", status_code=201)
    def persist_run(body: dict, request: Request, db: Db):
        internal(request, db)
        package = validate("ContextPackage", body.get("package", {}))
        principal = db.get(User, body.get("callerId", ""))
        if not principal or not principal.active:
            fail(422, "unknown_caller", "Run caller must be an active Studio identity")
        row = context(db, package["context"]["id"], principal)
        v = version(db, row, package["context"]["version"])
        employee_id = body.get("employeeId", "")
        mode = body.get("mode", "live")
        if mode not in {"live", "test"} or not employee_id:
            fail(422, "invalid_run", "A run needs its employee identity and live or test mode")
        if mode == "test" and not can_manage(principal, row.domain):
            fail(403, "test_mode_forbidden", "A Context owner or reviewer must run tests")
        if mode == "live" and (v.state not in {"live", "needs_attention", "expiring"} or not row.live_version):
            fail(409, "version_not_live", "Only a published Context version can serve live runs")
        if employee_id != principal.employee_id and not can_preview(principal, row.domain):
            fail(403, "employee_forbidden", "This caller cannot run a Context for another employee")
        prior = db.get(RunRecord, package["run_id"])
        if prior:
            if prior.document["package"] != package:
                fail(409, "run_id_conflict", "A different package already uses this run id")
            return prior.document
        summary = {"id": package["run_id"], "contextId": row.id, "version": v.version, "at": now(),
                   "caller": principal.name, "mode": mode, "question": body.get("question", ""),
                   "outcome": package["outcome"]["value"], "latencyMs": body.get("latencyMs", 0)}
        validate("Run", summary)
        result = {"summary": summary, "package": package}
        db.add(RunRecord(id=package["run_id"], context_id=row.id, version=v.version, caller_id=principal.id,
                         employee_id=employee_id, domain=row.domain, document=result))
        audit(db, principal.id, "run.recorded", package["run_id"], row.domain,
              {"contextId": row.id, "version": v.version, "mode": mode})
        return result

    def get_run_record(db: Session, run_id: str, user: User) -> RunRecord:
        row = db.get(RunRecord, run_id)
        if not row or not run_visible(row, user):
            fail(404, "run_not_found", "This run is unavailable to your identity and domain")
        return row

    @app.get("/v1/runs/{run_id}")
    def get_run(run_id: str, db: Db, user: CurrentUser):
        return get_run_record(db, run_id, user).document["package"]

    def add_inbox(db: Session, owner_id: str, domain: str, kind: str, title: str, reason: str, href: str):
        value = {"id": identity("ib_"), "group": "needs", "kind": kind, "title": title,
                 "reason": reason, "action": "Review", "href": href, "at": now()}
        put_document(db, "inbox", value["id"], value, domain, owner_id)
        return value

    @app.post("/v1/runs/{run_id}/feedback", status_code=201)
    def feedback(run_id: str, body: FeedbackBody, db: Db, user: CurrentUser):
        run = get_run_record(db, run_id, user)
        row = context(db, run.context_id, user)
        item = add_inbox(db, row.owner_id, row.domain, "feedback", "An answer needs review", body.reason,
                         f"/contexts/{row.id}/runs/{run_id}")
        audit(db, user.id, "run.feedback", run_id, row.domain, {"inboxId": item["id"]})
        return item

    @app.post("/v1/runs/{run_id}/subscribe", status_code=201)
    def subscribe(run_id: str, db: Db, user: CurrentUser):
        run = get_run_record(db, run_id, user)
        put_document(db, "subscriptions", f"{run_id}:{user.id}", {"runId": run_id, "userId": user.id,
                     "status": "active", "notificationChannel": "inbox"}, run.domain, user.id)
        audit(db, user.id, "exception.subscribed", run_id, run.domain)
        return {"subscribed": True, "channel": "inbox"}

    @app.get("/v1/settings")
    def get_settings(db: Db, user: CurrentUser):
        require_admin(user)
        record = document(db, "settings", "defaults")
        return record.document if record else {}

    @app.patch("/v1/settings")
    def settings_patch(body: SettingsBody, db: Db, user: CurrentUser):
        require_admin(user)
        body = body.model_dump(exclude_none=True)
        allowed = {"reviewDays", "maxChainDepth", "autoAcceptRegistryMappings", "agentsEnabled", "egressEnabled"}
        if set(body) - allowed:
            fail(422, "invalid_settings", "These configuration fields are not editable")
        if "maxChainDepth" in body and (not isinstance(body["maxChainDepth"], int) or not 0 <= body["maxChainDepth"] <= 2):
            fail(422, "invalid_settings", "Context chain depth must be between zero and two")
        record = document(db, "settings", "defaults")
        value = {**(record.document if record else {}), **body}
        put_document(db, "settings", "defaults", value, "", user.id)
        audit(db, user.id, "settings.updated", "defaults", "", {"fields": sorted(body)})
        return value

    @app.get("/v1/health")
    def health_detail(db: Db, user: CurrentUser):
        require_admin(user)
        db.execute(text("SELECT 1"))
        return {"status": "ok", "storage": "connected", "agentAdapter": "deterministic-development",
                "productionIntegrations": False, "runsStored": len(run_list(db, user))}

    @app.get("/v1/audit")
    def get_audit(db: Db, user: CurrentUser):
        if not ({"admin", "domain_admin"} & set(user.roles)):
            fail(403, "role_required", "An administrator must review audit events")
        return [{"id": r.id, "actor": r.actor, "action": r.action, "objectRef": r.object_ref,
                 "at": r.at, "previousHash": r.previous_hash, "hash": r.hash, "detail": r.detail}
                for r in db.scalars(select(AuditEvent).order_by(AuditEvent.id.desc()).limit(500))
                if "admin" in user.roles or (r.domain and visible_domain(user, r.domain))]

    @app.get("/v1/egress/events")
    def egress_history(db: Db, user: CurrentUser):
        require_admin(user)
        return [{"id": value["id"], "type": value.get("type", "unknown"), "status": value["status"],
                 "at": value["receivedAt"], **({"kpId": value["kpId"]} if value.get("kpId") else {}),
                 **({"version": value["version"]} if value.get("version") else {})}
                for value in reversed(docs(db, "egress"))]

    @app.get("/v1/admin/users")
    def list_users(db: Db, user: CurrentUser):
        require_admin(user)
        return [{**public_user(u), "active": u.active} for u in db.scalars(select(User).order_by(User.email))]

    @app.post("/v1/admin/users", status_code=201)
    def create_user(body: CreateUserBody, db: Db, user: CurrentUser):
        require_admin(user)
        body = body.model_dump()
        if set(body) - {"email", "name", "password", "roles", "domains", "employeeId"}:
            fail(422, "invalid_user", "User fields do not match the API contract")
        email, name = body.get("email", "").strip().lower(), body.get("name", "").strip()
        roles, domains = body.get("roles", ["asker"]), body.get("domains", [])
        if "@" not in email or not name or not roles or set(roles) - ROLES or not isinstance(domains, list):
            fail(422, "invalid_user", "Provide an email, name, valid roles and domains")
        if db.scalar(select(User).where(User.email == email)):
            fail(409, "email_exists", "An account with this email already exists")
        record = User(id=identity("usr_"), email=email, name=name, employee_id=body.get("employeeId"),
                      roles=roles, domains=domains, password_hash=hash_password(body.get("password", "")),
                      active=True, must_change_password=True)
        db.add(record)
        audit(db, user.id, "user.created", record.id, "", {"roles": roles, "domains": domains})
        return {**public_user(record), "active": record.active}

    @app.patch("/v1/admin/users/{user_id}")
    def update_user(user_id: str, body: UpdateUserBody, db: Db, user: CurrentUser):
        require_admin(user)
        body = body.model_dump(exclude_none=True)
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
        audit(db, user.id, "user.updated", user_id, "", {"fields": sorted(body)})
        return {**public_user(record), "active": record.active}

    @app.post("/v1/admin/users/{user_id}/reset-password")
    def reset_password(user_id: str, body: ResetPasswordBody, db: Db, user: CurrentUser):
        require_admin(user)
        record = db.get(User, user_id)
        if not record:
            fail(404, "user_not_found", "This user does not exist")
        record.password_hash = hash_password(body.password)
        record.must_change_password = True
        invalidate_sessions(db, user_id)
        audit(db, user.id, "user.password_reset", user_id, "")
        return {"ok": True}

    from app.assembly_api import install_assembly_routes
    install_assembly_routes(app, settings, factory, get_db, get_user, internal, add_inbox)
    from app.ingest import install_ingest_routes
    install_ingest_routes(app, settings, get_db, internal, add_inbox)
    return app


app = create_app()
