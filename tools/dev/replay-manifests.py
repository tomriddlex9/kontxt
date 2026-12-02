"""Re-register persisted signed artifacts after upgrading an older in-memory runtime."""
import os
from pathlib import Path

from sqlalchemy import select

for line in Path('.env').read_text().splitlines():
    if line and not line.startswith('#') and '=' in line:
        key, value = line.split('=', 1)
        os.environ.setdefault(key, value)

from app.config import Settings  # noqa: E402
from app.db import VersionRecord, audit, database  # noqa: E402
from app.publishing import register_manifest  # noqa: E402
from app.workflows.activities import trusted  # noqa: E402

settings = Settings.from_env()
engine, sessions = database(settings.database_url)
try:
    with sessions.begin() as db:
        trusted(db)
        versions = list(db.scalars(select(VersionRecord).where(
            VersionRecord.state.in_(['live', 'needs_attention', 'expiring', 'test']),
            VersionRecord.manifest.is_not(None),
        ).order_by(VersionRecord.id)))
        for version in versions:
            register_manifest(version.manifest, settings)
        audit(db, 'system:recovery', 'runtime.manifests_replayed', 'runtime', 'HR',
              {'count': len(versions)})
    print(f'Registered {len(versions)} original signed artifacts; no versions were recompiled.')
finally:
    engine.dispose()
