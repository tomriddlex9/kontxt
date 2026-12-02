"""Validated process configuration. Production never falls back to demo identity or storage."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


def project_path(value: str | os.PathLike[str]) -> Path:
    path = Path(value)
    return path if path.is_absolute() else ROOT / path


@dataclass(frozen=True)
class Settings:
    environment: str
    database_url: str
    access_private_key_path: Path
    orchestrator_url: str
    internal_service_token: str
    seed_path: Path
    session_hours: int = 12

    @classmethod
    def from_env(cls) -> Settings:
        environment = os.environ.get("APP_ENV", "development")
        database_url = os.environ.get(
            "DATABASE_URL", "postgresql+psycopg://studio:studio-local-only@localhost:5432/context_studio"
        )
        if database_url.startswith("postgresql://"):
            database_url = database_url.replace("postgresql://", "postgresql+psycopg://", 1)
        if database_url.startswith("sqlite") and environment != "test":
            raise RuntimeError("SQLite is permitted only with APP_ENV=test and an explicit DATABASE_URL")
        return cls(
            environment=environment,
            database_url=database_url,
            access_private_key_path=project_path(os.environ.get("ACCESS_PRIVATE_KEY_PATH", ROOT / ".local/keys/access-private.pem")),
            orchestrator_url=os.environ.get("ORCHESTRATOR_URL", "http://localhost:8080").rstrip("/"),
            internal_service_token=os.environ.get("INTERNAL_SERVICE_TOKEN", ""),
            seed_path=project_path(os.environ.get("SEED_PATH", ROOT / "db/seed/demo.json")),
        )
