"""Restore a local backup into a disposable database and verify preserved records.

The active database is never replaced. Credentials and record contents stay private.
"""
import hashlib
import json
import os
import subprocess
import tempfile
import uuid
from pathlib import Path

import psycopg
from argon2 import PasswordHasher
from psycopg import sql
from psycopg.rows import dict_row

root = Path(__file__).resolve().parents[2]
for line in (root / '.env').read_text().splitlines():
    if line and not line.startswith('#') and '=' in line:
        key, value = line.split('=', 1)
        os.environ.setdefault(key, value)
url = os.environ['MIGRATION_DATABASE_URL'].replace('postgresql+psycopg://', 'postgresql://')
name = 'studio_restore_' + uuid.uuid4().hex[:16]
compose = ['docker', 'compose', '--env-file', str(root / '.env'), '-f',
           str(root / 'infra/docker-compose.yml'), 'exec', '-T', 'postgres']
with psycopg.connect(url, autocommit=True) as owner:
    owner.execute(sql.SQL('CREATE DATABASE {}').format(sql.Identifier(name)))
    try:
        with tempfile.TemporaryFile() as backup:
            subprocess.run([*compose, 'pg_dump', '-U', 'studio', '-Fc', 'context_studio'],
                           stdout=backup, stderr=subprocess.PIPE, check=True)
            backup.seek(0)
            subprocess.run([*compose, 'pg_restore', '-U', 'studio', '--exit-on-error', '-d', name],
                           stdin=backup, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=True)
        with psycopg.connect(url, dbname=name, row_factory=dict_row) as restored:
            tables = [row['tablename'] for row in restored.execute(
                "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'studio_%'"
            )]
            for table in tables:
                assert restored.execute(sql.SQL('SELECT count(*) AS n FROM {}').format(
                    sql.Identifier(table))).fetchone()['n'] >= 0
            assert restored.execute('SELECT count(*) AS n FROM studio_user').fetchone()['n'] > 0
            assert restored.execute('SELECT count(*) AS n FROM studio_context_version').fetchone()['n'] > 0
            admin = restored.execute("SELECT password_hash FROM studio_user WHERE email='admin@context.local'").fetchone()
            assert admin and PasswordHasher().verify(admin['password_hash'], os.environ['SEED_ADMIN_PASSWORD'])
            previous = '0' * 64
            count = 0
            for row in restored.execute('SELECT * FROM studio_audit_event ORDER BY id'):
                assert row['previous_hash'] == previous, 'Audit chain continuity failed'
                body = {'actor': row['actor'], 'action': row['action'], 'objectRef': row['object_ref'],
                        'domain': row['domain'], 'at': row['at'], 'previousHash': previous,
                        'detail': row['detail']}
                digest = hashlib.sha256(json.dumps(body, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
                assert digest == row['hash'], 'Audit digest failed'
                previous = digest
                count += 1
            # Saved packages must keep the exact version and run identity through backup/restore.
            for row in restored.execute('SELECT id,context_id,version,document FROM studio_run'):
                assert row['document']['package']['run_id'] == row['id']
                assert row['document']['package']['context']['id'] == row['context_id']
                assert row['document']['package']['context']['version'] == row['version']
        print(f'Restore drill passed: {len(tables)} tables, {count} verified audit records, preserved run identities.')
    finally:
        owner.execute(sql.SQL('DROP DATABASE {} WITH (FORCE)').format(sql.Identifier(name)))
