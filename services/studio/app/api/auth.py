"""Persisted, authenticated Studio API. Rules execute exclusively in the Go runtime."""

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, FastAPI, Request
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.models import LoginBody, PasswordBody
from app.auth import (
    access_token,
    bearer,
    digest,
    fail,
    hash_password,
    login,
    public_user,
    session_user,
    verify_password,
)
from app.config import Settings
from app.db import (
    LoginSession,
    User,
    audit,
)
from app.types import GetDb, GetUser, Internal, JsonObject


def install_auth_routes(app: FastAPI, settings: Settings, get_db: GetDb, get_user: GetUser, internal: Internal,
                        verified_session: Callable[[Request, Session, bool], User]) -> None:
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    @app.post("/v1/auth/preview")
    def preview(body: JsonObject, db: Db, user: CurrentUser) -> JsonObject:
        from app.contracts import validate
        validate("PreviewRequest", body)
        if not {"admin", "domain_admin", "context_owner", "reviewer"} & set(user.roles):
            fail(403, "preview_forbidden", "Only a Context owner or authorized reviewer can preview an asker")
        subjects = list(db.scalars(select(User).where(User.employee_id == body["employeeId"], User.active.is_(True))))
        if len(subjects) != 1:
            fail(409 if subjects else 404, "preview_subject_unavailable", "Choose an employee linked to one active asker account")
        subject = subjects[0]
        token = access_token(user, settings, preview_subject=subject)
        audit(db, user.id, "auth.preview_issued", subject.id, next(iter(set(user.domains) & set(subject.domains)), ""),
              {"actorId": user.id, "subjectId": subject.id, "employeeId": subject.employee_id, "roles": ["asker"]})
        return {"access_token": token}

    @app.post("/v1/auth/login")
    def sign_in(body: LoginBody, request: Request, db: Db) -> JsonObject:
        return login(
            db, settings, body.email, body.password, request.client.host if request.client else "unknown"
        )

    @app.get("/v1/auth/me")
    def me(request: Request, db: Db) -> JsonObject:
        user = verified_session(request, db, True)
        return {
            "user": public_user(user),
            "access_token": None if user.must_change_password else access_token(user, settings),
        }

    @app.post("/v1/auth/logout")
    def logout(request: Request, db: Db) -> JsonObject:
        # Security operations remain available after quota exhaustion so a
        # verified person can revoke a session or change credentials promptly.
        user = session_user(request, db, allow_password_change=True)
        db.execute(delete(LoginSession).where(LoginSession.token_hash == digest(bearer(request))))
        audit(db, user.id, "auth.logout", user.id, "")
        return {"ok": True}

    @app.post("/v1/auth/change-password")
    def change_password(body: PasswordBody, request: Request, db: Db) -> JsonObject:
        user = session_user(request, db, allow_password_change=True)
        if not verify_password(body.currentPassword, user.password_hash):
            fail(401, "invalid_credentials", "The current password is incorrect")
        if body.currentPassword == body.newPassword:
            fail(422, "password_unchanged", "Choose a different password")
        user.password_hash, user.must_change_password = hash_password(body.newPassword), False
        current_hash = digest(bearer(request))
        db.execute(
            delete(LoginSession).where(
                LoginSession.user_id == user.id, LoginSession.token_hash != current_hash
            )
        )
        audit(db, user.id, "auth.password_changed", user.id, "")
        return {"user": public_user(user)}
