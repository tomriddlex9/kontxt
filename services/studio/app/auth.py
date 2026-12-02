"""Local identities, Argon2id credentials and revocable opaque browser sessions."""
from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, NoReturn

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import HTTPException, Request
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.db import LoginSession, LoginThrottle, User, audit, now

ROLES = {"admin", "domain_admin", "context_owner", "policy_owner", "data_owner", "reviewer", "asker"}
PASSWORDS = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=4)
_DUMMY_HASH = PASSWORDS.hash(secrets.token_urlsafe(32))


def fail(status: int, code: str, message: str) -> NoReturn:
    raise HTTPException(status, {"code": code, "message": message})


def public_user(user: User) -> dict[str, Any]:
    return {"id": user.id, "email": user.email, "name": user.name, "employeeId": user.employee_id,
            "roles": user.roles, "domains": user.domains, "mustChangePassword": user.must_change_password}


def validate_password(password: str) -> None:
    if not 12 <= len(password) <= 256:
        fail(422, "invalid_password", "Use a password between 12 and 256 characters")


def hash_password(password: str) -> str:
    validate_password(password)
    return PASSWORDS.hash(password)


def verify_password(password: str, encoded: str) -> bool:
    try:
        return PASSWORDS.verify(encoded, password)
    except (VerificationError, InvalidHashError):
        return False


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def bearer(request: Request) -> str:
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        fail(401, "authentication_required", "Sign in to continue")
    return token


def session_user(request: Request, db: Session, *, allow_password_change: bool = False) -> User:
    token = bearer(request)
    session = db.get(LoginSession, digest(token))
    if not session or session.expires_at <= now():
        fail(401, "session_expired", "Your session expired. Sign in again")
    user = db.get(User, session.user_id)
    if not user or not user.active:
        fail(401, "session_expired", "This account is inactive. Contact an administrator")
    if user.must_change_password and not allow_password_change:
        fail(403, "password_change_required", "Change your temporary password before continuing")
    return user


def login(db: Session, settings: Settings, email: str, password: str, address: str) -> dict[str, Any]:
    normalized = email.strip().lower()
    # Do not persist email/address in throttle keys or authentication logs.
    key = digest(normalized + ":" + address)
    throttle = db.get(LoginThrottle, key)
    if throttle and throttle.blocked_until and throttle.blocked_until > now():
        fail(429, "too_many_attempts", "Too many sign-in attempts. Try again in 15 minutes")
    user = db.scalar(select(User).where(User.email == normalized))
    valid = verify_password(password, user.password_hash if user else _DUMMY_HASH)
    if not user or not user.active or not valid:
        if not throttle:
            throttle = LoginThrottle(key=key, failures=0)
            db.add(throttle)
        if throttle.blocked_until and throttle.blocked_until <= now():
            throttle.failures = 0
        throttle.failures += 1
        if throttle.failures >= 5:
            throttle.blocked_until = (datetime.now(UTC) + timedelta(minutes=15)).isoformat()
        audit(db, "anonymous", "auth.login_failed", "authentication", "", {"throttleKey": key})
        db.commit()  # Failed attempts must survive the error response rollback.
        fail(401, "invalid_credentials", "Email or password is incorrect")
    if throttle:
        db.delete(throttle)
    if PASSWORDS.check_needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
    token = secrets.token_urlsafe(48)
    db.add(LoginSession(token_hash=digest(token), user_id=user.id,
                        expires_at=(datetime.now(UTC) + timedelta(hours=settings.session_hours)).isoformat()))
    audit(db, user.id, "auth.login", user.id, "")
    return {"session_token": token, "user": public_user(user)}


def access_token(user: User, settings: Settings, *, mode: str | None = None, preview_subject: User | None = None) -> str:
    try:
        key = settings.access_private_key_path.read_bytes()
    except OSError:
        fail(503, "signing_key_unavailable", "Runtime signing key is unavailable. Run local setup")
    current = datetime.now(UTC)
    claims: dict[str, Any] = {"iss": "context-studio", "aud": "context-runtime", "sub": user.id,
              "email": user.email, "employee_id": user.employee_id, "roles": user.roles,
              "domains": user.domains, "iat": current, "nbf": current,
              "exp": current + timedelta(minutes=5), "jti": uuid.uuid4().hex}
    if mode:
        claims["mode"] = mode
    if preview_subject:
        if mode or not ({"admin", "domain_admin", "context_owner", "reviewer"} & set(user.roles)):
            fail(403, "preview_forbidden", "Only a Context owner or authorized reviewer can preview an asker")
        if not preview_subject.active or preview_subject.must_change_password or "asker" not in preview_subject.roles or not preview_subject.employee_id:
            fail(403, "preview_subject_unavailable", "Preview requires an active asker with a usable employee account")
        scopes = set(preview_subject.domains) if "admin" in user.roles else set(preview_subject.domains) & set(user.domains)
        if not scopes:
            fail(403, "preview_domain_forbidden", "The selected employee is outside your permitted domains")
        claims.update(employee_id=preview_subject.employee_id, roles=["asker"], domains=sorted(scopes),
                      preview_as=preview_subject.id, preview=True)
    return jwt.encode(claims, key, algorithm="EdDSA", headers={"kid": "local-access"})


def require_admin(user: User) -> None:
    if "admin" not in user.roles:
        fail(403, "role_required", "An administrator must perform this action")


def can_manage(user: User, domain: str) -> bool:
    return "admin" in user.roles or (domain in user.domains and bool(
        {"domain_admin", "context_owner", "policy_owner", "data_owner", "reviewer"} & set(user.roles)))


def can_preview(user: User, domain: str) -> bool:
    return visible_domain(user, domain) and bool({"admin", "domain_admin", "context_owner", "reviewer"} & set(user.roles))


def visible_domain(user: User, domain: str) -> bool:
    return "admin" in user.roles or domain in user.domains


def invalidate_sessions(db: Session, user_id: str) -> None:
    db.execute(delete(LoginSession).where(LoginSession.user_id == user_id))
