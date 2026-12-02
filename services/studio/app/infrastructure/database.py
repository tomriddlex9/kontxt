"""Persistence model and transaction boundaries for the local Studio implementation.

Rich versioned product documents remain JSON; identity, sessions, lifecycle,
permissions and audit metadata are relational and checked by the application.
Schema creation is an explicit CLI operation, never an application boot side effect.
"""

from __future__ import annotations

import hashlib
import json
from contextlib import closing
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    String,
    Text,
    UniqueConstraint,
    create_engine,
    event,
    select,
    text,
)
from sqlalchemy.engine import Connection, Engine
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, SessionTransaction, mapped_column, sessionmaker

from app.config import Settings


def now() -> str:
    return datetime.now(UTC).isoformat()


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "studio_user"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(160))
    employee_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    password_hash: Mapped[str] = mapped_column(Text)
    roles: Mapped[list[str]] = mapped_column(JSON)
    domains: Mapped[list[str]] = mapped_column(JSON)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[str] = mapped_column(String(40), default=now)


class OrganizationRecord(Base):
    __tablename__ = "studio_organization"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    name: Mapped[str] = mapped_column(String(160))


class BusinessUnitRecord(Base):
    __tablename__ = "studio_business_unit"
    __table_args__ = (UniqueConstraint("id", "organization_id"),)
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    organization_id: Mapped[str] = mapped_column(ForeignKey("studio_organization.id"))
    name: Mapped[str] = mapped_column(String(160))


class SourceMembershipRecord(Base):
    __tablename__ = "studio_source_membership"
    __table_args__ = (ForeignKeyConstraint(
        ["business_unit_id", "organization_id"], ["studio_business_unit.id", "studio_business_unit.organization_id"]
    ),)
    user_id: Mapped[str] = mapped_column(ForeignKey("studio_user.id"), primary_key=True)
    organization_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    business_unit_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    domain: Mapped[str] = mapped_column(String(80), primary_key=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class SourceConnectionRecord(Base):
    __tablename__ = "studio_source_connection"
    __table_args__ = (ForeignKeyConstraint(
        ["business_unit_id", "organization_id"], ["studio_business_unit.id", "studio_business_unit.organization_id"]
    ),)
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    organization_id: Mapped[str] = mapped_column(String(80), index=True)
    business_unit_id: Mapped[str] = mapped_column(String(80), index=True)
    domain: Mapped[str] = mapped_column(String(80), index=True)
    name: Mapped[str] = mapped_column(String(160))
    kind: Mapped[str] = mapped_column(String(40))
    owner_id: Mapped[str] = mapped_column(ForeignKey("studio_user.id"))
    configuration: Mapped[dict[str, Any]] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(40), default="unconfigured")
    created_by: Mapped[str] = mapped_column(ForeignKey("studio_user.id"))
    created_at: Mapped[str] = mapped_column(String(40), default=now)
    updated_at: Mapped[str] = mapped_column(String(40), default=now)


class PrincipalRecord(Base):
    __tablename__ = "studio_principal"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    kind: Mapped[str] = mapped_column(String(16))
    name: Mapped[str] = mapped_column(String(160))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[str] = mapped_column(String(40), default=now)


class ApiClientRecord(Base):
    __tablename__ = "studio_api_client"
    id: Mapped[str] = mapped_column(ForeignKey("studio_principal.id"), primary_key=True)
    secret_hash: Mapped[str] = mapped_column(Text)
    domains: Mapped[list[str]] = mapped_column(JSON)
    context_ids: Mapped[list[str]] = mapped_column(JSON)
    employee_ids: Mapped[list[str]] = mapped_column(JSON)
    rate_limit_per_s: Mapped[int] = mapped_column(Integer, default=20)
    grant_version: Mapped[int] = mapped_column(BigInteger, default=1)
    sync_status: Mapped[str] = mapped_column(String(20), default="pending")
    created_by: Mapped[str] = mapped_column(ForeignKey("studio_user.id"))
    last_used_at: Mapped[str | None] = mapped_column(String(40), nullable=True)


class LoginSession(Base):
    __tablename__ = "studio_session"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("studio_user.id"), index=True)
    expires_at: Mapped[str] = mapped_column(String(40))
    created_at: Mapped[str] = mapped_column(String(40), default=now)


class LoginThrottle(Base):
    __tablename__ = "studio_login_throttle"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    failures: Mapped[int] = mapped_column(Integer, default=0)
    blocked_until: Mapped[str | None] = mapped_column(String(40), nullable=True)


class ContextRecord(Base):
    __tablename__ = "studio_context"
    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    domain: Mapped[str] = mapped_column(String(80), index=True)
    owner_id: Mapped[str] = mapped_column(ForeignKey("studio_user.id"))
    live_version: Mapped[str | None] = mapped_column(String(80), nullable=True)
    current_version: Mapped[str] = mapped_column(String(80))
    document: Mapped[dict[str, Any]] = mapped_column(JSON)


class VersionRecord(Base):
    __tablename__ = "studio_context_version"
    __table_args__ = (UniqueConstraint("context_id", "version"),)
    id: Mapped[str] = mapped_column(String(180), primary_key=True)
    context_id: Mapped[str] = mapped_column(ForeignKey("studio_context.id"), index=True)
    version: Mapped[str] = mapped_column(String(80))
    state: Mapped[str] = mapped_column(String(40))
    revision: Mapped[int] = mapped_column(Integer, default=1)
    document: Mapped[dict[str, Any]] = mapped_column(JSON)
    assembly: Mapped[dict[str, Any]] = mapped_column(JSON)
    manifest: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)


class DocumentRecord(Base):
    __tablename__ = "studio_document"
    __table_args__ = (UniqueConstraint("kind", "object_id"),)
    id: Mapped[str] = mapped_column(String(200), primary_key=True)
    kind: Mapped[str] = mapped_column(String(40), index=True)
    object_id: Mapped[str] = mapped_column(String(150))
    domain: Mapped[str] = mapped_column(String(80), index=True)
    owner_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    document: Mapped[dict[str, Any]] = mapped_column(JSON)


class RunRecord(Base):
    __tablename__ = "studio_run"
    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    context_id: Mapped[str] = mapped_column(ForeignKey("studio_context.id"), index=True)
    version: Mapped[str] = mapped_column(String(80))
    caller_id: Mapped[str] = mapped_column(ForeignKey("studio_principal.id"), index=True)
    employee_id: Mapped[str] = mapped_column(String(80))
    domain: Mapped[str] = mapped_column(String(80), index=True)
    created_at: Mapped[str] = mapped_column(String(40), default=now)
    document: Mapped[dict[str, Any]] = mapped_column(JSON)


class AgentEvent(Base):
    __tablename__ = "studio_agent_event"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[str] = mapped_column(String(100), index=True)
    context_id: Mapped[str] = mapped_column(ForeignKey("studio_context.id"))
    version: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(40))
    document: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_at: Mapped[str] = mapped_column(String(40), default=now)


class AuditEvent(Base):
    __tablename__ = "studio_audit_event"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    actor: Mapped[str] = mapped_column(String(100))
    action: Mapped[str] = mapped_column(String(100))
    object_ref: Mapped[str] = mapped_column(String(200))
    domain: Mapped[str] = mapped_column(String(80))
    at: Mapped[str] = mapped_column(String(40), default=now)
    previous_hash: Mapped[str] = mapped_column(String(64))
    hash: Mapped[str] = mapped_column(String(64))
    detail: Mapped[dict[str, Any]] = mapped_column(JSON)


def database(url: str) -> tuple[Engine, sessionmaker[Session]]:
    options = {"check_same_thread": False} if url.startswith("sqlite") else {}
    engine = create_engine(url, pool_pre_ping=True, connect_args=options)
    if url in {"sqlite://", "sqlite:///:memory:"}:
        from sqlalchemy.pool import StaticPool

        engine = create_engine(url, connect_args=options, poolclass=StaticPool)
    return engine, sessionmaker(engine, expire_on_commit=False)


@event.listens_for(Session, "after_begin")
def set_transaction_identity(session: Session, _transaction: SessionTransaction, connection: Connection) -> None:
    if connection.dialect.name == "postgresql":
        for key, value in session.info.get("identity", {}).items():
            connection.execute(text("SELECT set_config(:key, :value, true)"), {"key": key, "value": value})


def migrate(settings: Settings) -> None:
    from app.config import ROOT

    engine, _ = database(settings.database_url)
    if engine.dialect.name == "sqlite":
        if settings.environment != "test":
            raise RuntimeError("SQLite migrations are only available to explicit tests")
        Base.metadata.create_all(engine)
        return
    # Raw psycopg accepts SQL function bodies and multiple statements without
    # splitting on semicolons, which would corrupt trigger definitions.
    with engine.raw_connection() as raw:
        with closing(raw.cursor()) as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(1953719669)")
            cursor.execute(
                "CREATE TABLE IF NOT EXISTS studio_schema_migration (name text PRIMARY KEY, checksum text NOT NULL)"
            )
            cursor.execute("SELECT name, checksum FROM studio_schema_migration")
            applied = dict(cursor.fetchall())
            for path in sorted((ROOT / "db/migrations").glob("*.sql")):
                source = path.read_text()
                checksum = hashlib.sha256(source.encode()).hexdigest()
                if path.name in applied:
                    if applied[path.name] != checksum:
                        raise RuntimeError(f"Previously applied migration changed: {path.name}")
                    continue
                cursor.execute(source)
                cursor.execute(
                    "INSERT INTO studio_schema_migration(name, checksum) VALUES (%s, %s)",
                    (path.name, checksum),
                )
        raw.commit()


def audit(db: Session, actor: str, action: str, object_ref: str, domain: str, detail: dict[str, Any] | None = None) -> AuditEvent:
    # Serialize the chain head across processes. Audit and state commit together.
    if db.bind is not None and db.bind.dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(1953719668)"))
    db.flush()
    prior = db.scalar(select(AuditEvent).order_by(AuditEvent.id.desc()).limit(1))
    previous_hash = prior.hash if prior else "0" * 64
    at = now()
    body = {
        "actor": actor,
        "action": action,
        "objectRef": object_ref,
        "domain": domain,
        "at": at,
        "previousHash": previous_hash,
        "detail": detail or {},
    }
    digest = hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    record = AuditEvent(
        actor=actor,
        action=action,
        object_ref=object_ref,
        domain=domain,
        at=at,
        previous_hash=previous_hash,
        hash=digest,
        detail=detail or {},
    )
    db.add(record)
    db.flush()
    return record


if __name__ == "__main__":
    import sys

    from app.config import Settings

    if sys.argv[1:] != ["migrate"]:
        raise SystemExit("Usage: python -m app.db migrate")
    migrate(Settings.from_env())
    print("Studio schema ready")
