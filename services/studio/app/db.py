"""Stable CLI/import boundary for Studio persistence adapters."""

from app.infrastructure.database import (
    AgentEvent,
    ApiClientRecord,
    AuditEvent,
    Base,
    ContextRecord,
    DocumentRecord,
    LoginSession,
    LoginThrottle,
    PrincipalRecord,
    RunRecord,
    User,
    VersionRecord,
    audit,
    database,
    migrate,
    now,
)

__all__ = [
    "AgentEvent",
    "ApiClientRecord",
    "AuditEvent",
    "Base",
    "ContextRecord",
    "DocumentRecord",
    "LoginSession",
    "LoginThrottle",
    "PrincipalRecord",
    "RunRecord",
    "User",
    "VersionRecord",
    "audit",
    "database",
    "migrate",
    "now",
]

if __name__ == "__main__":
    import sys

    from app.config import Settings

    if sys.argv[1:] != ["migrate"]:
        raise SystemExit("Usage: python -m app.db migrate")
    migrate(Settings.from_env())
    print("Studio schema ready")
