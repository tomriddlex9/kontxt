"""Real PostgreSQL security invariants, each mutation rolled back."""
import os
from pathlib import Path
import psycopg
for line in Path('.env').read_text().splitlines():
    if line and not line.startswith('#') and '=' in line:
        key,value=line.split('=',1)
        os.environ.setdefault(key,value)
url=os.environ['DATABASE_URL'].replace('postgresql+psycopg://','postgresql://')
with psycopg.connect(url) as connection:
    with connection.cursor() as cursor:
        cursor.execute('SELECT current_user')
        assert cursor.fetchone()[0]=='studio_app'
        cursor.execute('SELECT count(*) FROM studio_context')
        assert cursor.fetchone()[0]==0, 'No identity must see no domain Contexts'
        cursor.execute("SELECT set_config('app.domains','HR',true),set_config('app.is_admin','false',true)")
        cursor.execute('SELECT count(*) FROM studio_context')
        assert cursor.fetchone()[0]>0
        cursor.execute("SELECT count(*) FROM studio_document WHERE domain='IT'")
        assert cursor.fetchone()[0]==0, 'HR transaction must not see IT data'
    connection.rollback()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT set_config('app.is_admin','true',true)")
            cursor.execute("UPDATE studio_context_version SET document=jsonb_set(document::jsonb,'{name}','\"Tampered\"')::json WHERE id='ctx_wfa@1.3.0'")
    except psycopg.Error:
        connection.rollback()
    else:
        connection.rollback()
        raise AssertionError('Published versions must reject content modification')
    try:
        with connection.cursor() as cursor:
            cursor.execute('DELETE FROM studio_audit_event')
    except psycopg.errors.InsufficientPrivilege:
        connection.rollback()
    else:
        connection.rollback()
        raise AssertionError('Application role must not delete audit records')
    with connection.cursor() as cursor:
        cursor.execute("SELECT set_config('app.is_admin','true',true)")
        cursor.execute("SELECT count(*) FROM studio_document WHERE kind='kpAnchors'")
        assert cursor.fetchone()[0]>0, 'Seed trusted policy anchors before this check'
    connection.rollback()
    for statement in ["UPDATE studio_document SET document=document WHERE kind='kpAnchors'",
                      "DELETE FROM studio_document WHERE kind='kpAnchors'"]:
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT set_config('app.is_admin','true',true)")
                cursor.execute(statement)
        except psycopg.Error as error:
            connection.rollback()
            assert error.sqlstate=='P0001', 'Expected the immutable policy-anchor trigger'
        else:
            connection.rollback()
            raise AssertionError('Original policy anchors must reject updates and deletion')
print('PostgreSQL integration passed: restricted role, anonymous/domain RLS, immutable publication/anchors, append-only audit.')
