"""Exercise migrations 007/008 and real RLS inside disposable PostgreSQL schemas.

Requires an explicit local test-owner URL. Existing application schemas, roles,
and rows are never modified; each case drops only its own UUID test schema.
"""

from __future__ import annotations

import json
import os
import uuid
from contextlib import contextmanager

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError

from app.config import ROOT
from app.infrastructure.database import Base, ContextRecord, DocumentRecord, User, VersionRecord

pytestmark = pytest.mark.skipif(
    not os.environ.get("STUDIO_TEST_POSTGRES_URL"),
    reason="Explicit PostgreSQL test owner URL required",
)

NEW_TABLES = {
    "studio_organization",
    "studio_business_unit",
    "studio_source_membership",
    "studio_source_connection",
}


@pytest.fixture
def migrated_sources():
    url = make_url(os.environ["STUDIO_TEST_POSTGRES_URL"])
    if url.get_backend_name() != "postgresql":
        pytest.fail("Source RLS requires real PostgreSQL")
    schema = "studio_source_test_" + uuid.uuid4().hex
    owner = create_engine(url, pool_pre_ping=True)
    engine = None
    with owner.begin() as db:
        assert db.execute(
            text(
                "SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='studio_app' AND NOT rolsuper AND NOT rolbypassrls)"
            )
        ).scalar(), "Provision the existing local studio_app role before this test"
        db.execute(text(f'CREATE SCHEMA "{schema}"'))
    try:
        engine = create_engine(
            url.update_query_dict({"options": f"-csearch_path={schema}", "application_name": schema}),
            pool_pre_ping=True,
        )
        Base.metadata.create_all(
            engine, tables=[table for table in Base.metadata.sorted_tables if table.name not in NEW_TABLES]
        )
        with engine.begin() as db:
            for user_id, roles, domains, active in [
                ("owner", ["data_owner"], ["HR", "HR"], True),
                ("reviewer", ["reviewer"], ["HR"], True),
                ("admin", ["admin"], ["HR"], True),
                ("outside", ["data_owner"], ["HR"], True),
                ("finance", ["data_owner"], ["Finance"], True),
                ("inactive", ["data_owner"], ["HR"], False),
            ]:
                db.execute(
                    User.__table__.insert().values(
                        id=user_id,
                        email=user_id + "@example.test",
                        name=user_id,
                        password_hash="unused-test-hash",
                        roles=roles,
                        domains=domains,
                        active=active,
                        must_change_password=False,
                        created_at="2026-12-02T00:00:00Z",
                    )
                )
            document = {
                "id": "legacy_context",
                "state": "live",
                "version": "1.0.0",
                "sentinel": {"preserve": True},
            }
            manifest = {
                "context_id": "legacy_context",
                "version": "1.0.0",
                "signature": "synthetic-historical-signature",
            }
            db.execute(
                ContextRecord.__table__.insert().values(
                    id="legacy_context",
                    domain="HR",
                    owner_id="owner",
                    live_version="1.0.0",
                    current_version="1.0.0",
                    document=document,
                )
            )
            db.execute(
                VersionRecord.__table__.insert().values(
                    id="legacy_context@1.0.0",
                    context_id="legacy_context",
                    version="1.0.0",
                    state="live",
                    revision=1,
                    document=document,
                    assembly={"existing": ["approved"]},
                    manifest=manifest,
                )
            )
            db.execute(
                DocumentRecord.__table__.insert().values(
                    id="legacy_product",
                    kind="data_product",
                    object_id="legacy_product",
                    domain="HR",
                    owner_id="owner",
                    document={"id": "legacy_product", "fields": ["employee_id"]},
                )
            )
        with engine.raw_connection() as raw:
            with raw.cursor() as cursor:
                cursor.execute("GRANT SELECT ON studio_user TO studio_app")
                cursor.execute((ROOT / "db/migrations/007_source_registry.sql").read_text())
                cursor.execute((ROOT / "db/migrations/008_source_registry_hardening.sql").read_text())
                cursor.execute(f'GRANT USAGE ON SCHEMA "{schema}" TO studio_app')
            raw.commit()
        with engine.begin() as db:
            db.execute(
                text("INSERT INTO studio_business_unit VALUES ('bu_secondary','org_local','Secondary')")
            )
            db.execute(text("DELETE FROM studio_source_membership WHERE user_id='outside'"))
            db.execute(
                text(
                    "INSERT INTO studio_source_membership VALUES ('outside','org_local','bu_secondary','HR',true)"
                )
            )
            for source_id, bu, domain, user in [
                ("source_hr", "bu_default", "HR", "owner"),
                ("source_other", "bu_secondary", "HR", "outside"),
                ("source_finance", "bu_default", "Finance", "finance"),
            ]:
                _insert_source(db, source_id, user, bu=bu, domain=domain)
        yield engine
    finally:
        if engine is not None:
            engine.dispose()
        with owner.begin() as db:
            db.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        owner.dispose()


def _insert_source(db, source_id, user, *, bu="bu_default", domain="HR", creator=None):
    db.execute(
        text("""INSERT INTO studio_source_connection
        (id,organization_id,business_unit_id,domain,name,kind,owner_id,configuration,status,created_by,created_at,updated_at)
        VALUES (:id,'org_local',:bu,:domain,'Synthetic test source','upload',:owner,CAST(:configuration AS json),'unconfigured',:creator,'2026-12-02T00:00:00Z','2026-12-02T00:00:00Z')"""),
        {
            "id": source_id,
            "bu": bu,
            "domain": domain,
            "owner": user,
            "creator": creator or user,
            "configuration": json.dumps({}),
        },
    )


@contextmanager
def _as_app(engine, user=None, *, legacy_admin=False):
    with engine.begin() as db:
        db.execute(text("SET LOCAL ROLE studio_app"))
        for key, value in {
            "app.user_id": user or "",
            "app.is_admin": str(legacy_admin).lower(),
            "app.domains": "HR,Finance,IT",
        }.items():
            db.execute(text("SELECT set_config(:key,:value,true)"), {"key": key, "value": value})
        yield db


def _visible_sources(db):
    return set(db.execute(text("SELECT id FROM studio_source_connection")).scalars())


def test_backfill_deduplicates_memberships_and_preserves_v1_documents(migrated_sources):
    with migrated_sources.connect() as db:
        assert (
            db.execute(
                text("SELECT count(*) FROM studio_source_membership WHERE user_id='owner' AND domain='HR'")
            ).scalar()
            == 1
        )
        assert (
            db.execute(text("SELECT active FROM studio_source_membership WHERE user_id='inactive'")).scalar()
            is False
        )
        document, assembly, manifest = db.execute(
            text(
                "SELECT document,assembly,manifest FROM studio_context_version WHERE id='legacy_context@1.0.0'"
            )
        ).one()
        assert document == {
            "id": "legacy_context",
            "state": "live",
            "version": "1.0.0",
            "sentinel": {"preserve": True},
        }
        assert assembly == {"existing": ["approved"]}
        assert manifest == {
            "context_id": "legacy_context",
            "version": "1.0.0",
            "signature": "synthetic-historical-signature",
        }
        assert db.execute(
            text("SELECT document FROM studio_document WHERE id='legacy_product'")
        ).scalar() == {"id": "legacy_product", "fields": ["employee_id"]}


def test_identity_and_current_bu_membership_are_required_even_for_admin(migrated_sources):
    with _as_app(migrated_sources, legacy_admin=True) as db:
        assert _visible_sources(db) == set()
    with _as_app(migrated_sources, "owner") as db:
        assert _visible_sources(db) == {"source_hr"}
    with _as_app(migrated_sources, "admin", legacy_admin=True) as db:
        assert _visible_sources(db) == {"source_hr"}
    with migrated_sources.begin() as db:
        db.execute(text("DELETE FROM studio_source_membership WHERE user_id='admin'"))
    with _as_app(migrated_sources, "admin", legacy_admin=True) as db:
        assert _visible_sources(db) == set()


@pytest.mark.parametrize("revocation", ["membership", "domain", "role", "user"])
def test_current_revocations_hide_previously_visible_sources(migrated_sources, revocation):
    with _as_app(migrated_sources, "owner") as db:
        assert _visible_sources(db) == {"source_hr"}
    command = {
        "membership": "UPDATE studio_source_membership SET active=false WHERE user_id='owner'",
        "domain": "UPDATE studio_user SET domains='[]' WHERE id='owner'",
        "role": "UPDATE studio_user SET roles='[\"asker\"]' WHERE id='owner'",
        "user": "UPDATE studio_user SET active=false WHERE id='owner'",
    }[revocation]
    with migrated_sources.begin() as db:
        db.execute(text(command))
    with _as_app(migrated_sources, "owner", legacy_admin=True) as db:
        assert _visible_sources(db) == set()


def test_scope_metadata_and_owner_memberships_do_not_cross_business_units(migrated_sources):
    with _as_app(migrated_sources, "owner") as db:
        assert set(db.execute(text("SELECT id FROM studio_business_unit")).scalars()) == {"bu_default"}
        memberships = set(db.execute(text("SELECT user_id FROM studio_source_membership")).scalars())
        assert "outside" not in memberships
        assert "finance" not in memberships
        assert "owner" in memberships
        assert db.execute(text("SELECT count(*) FROM studio_organization")).scalar() == 1
    with _as_app(migrated_sources, "outside") as db:
        assert _visible_sources(db) == {"source_other"}
        assert set(db.execute(text("SELECT id FROM studio_business_unit")).scalars()) == {"bu_secondary"}


def test_source_write_and_disable_enforce_roles_scope_and_immutability(migrated_sources):
    with _as_app(migrated_sources, "owner") as db:
        _insert_source(db, "source_created", "owner")
        assert "source_created" in _visible_sources(db)
    for user, bu, owner in [
        ("reviewer", "bu_default", "reviewer"),
        ("owner", "bu_secondary", "owner"),
        ("owner", "bu_default", "outside"),
        ("admin", "bu_default", "outside"),
        ("admin", "bu_default", "inactive"),
    ]:
        with pytest.raises(DBAPIError), _as_app(migrated_sources, user) as db:
            _insert_source(db, "source_forbidden", owner, bu=bu, creator=user)
    with _as_app(migrated_sources, "reviewer") as db:
        assert (
            db.execute(
                text("UPDATE studio_source_connection SET status='disabled' WHERE id='source_hr'")
            ).rowcount
            == 0
        )
    with _as_app(migrated_sources, "owner") as db:
        assert (
            db.execute(
                text(
                    "UPDATE studio_source_connection SET status='disabled',updated_at='2026-12-02T01:00:00Z' WHERE id='source_hr'"
                )
            ).rowcount
            == 1
        )
    with pytest.raises(DBAPIError), _as_app(migrated_sources, "owner") as db:
        db.execute(text("UPDATE studio_source_connection SET status='unconfigured' WHERE id='source_hr'"))
    with pytest.raises(DBAPIError), _as_app(migrated_sources, "owner") as db:
        db.execute(text("UPDATE studio_source_connection SET name='Changed' WHERE id='source_created'"))


def test_application_cannot_mutate_membership_or_trust_tables(migrated_sources):
    for table, statement in [
        ("studio_source_membership", "UPDATE studio_source_membership SET active=true"),
        (
            "studio_business_unit",
            "INSERT INTO studio_business_unit VALUES ('bu_escalated','org_local','Forbidden')",
        ),
        ("studio_organization", "INSERT INTO studio_organization VALUES ('org_escalated','Forbidden')"),
    ]:
        with _as_app(migrated_sources, "admin") as db:
            for privilege in ["INSERT", "UPDATE", "DELETE", "TRUNCATE"]:
                assert (
                    db.execute(
                        text("SELECT has_table_privilege(current_user,:table,:privilege)"),
                        {"table": table, "privilege": privilege},
                    ).scalar()
                    is False
                )
        with pytest.raises(DBAPIError), _as_app(migrated_sources, "admin") as db:
            db.execute(text(statement))


def test_definer_helpers_pin_search_path_and_are_not_public(migrated_sources):
    with migrated_sources.connect() as db:
        rows = db.execute(
            text("""SELECT p.proname,p.prosecdef,p.proconfig,
            EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')
            FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
            WHERE n.nspname=current_schema() AND p.proname IN ('studio_source_scope_allowed','studio_source_manage_allowed')""")
        ).all()
        assert len(rows) == 2
        for _name, definer, config, public_execute in rows:
            assert definer is True
            assert any(
                value.startswith("search_path=pg_catalog, studio_source_test_")
                and value.endswith(", pg_temp")
                for value in config
            )
            assert public_execute is False


def test_definer_helpers_cannot_trust_caller_temporary_identity_tables(migrated_sources):
    with _as_app(migrated_sources, "outside") as db:
        db.execute(
            text(
                "CREATE TEMP TABLE studio_user(id text,active boolean,domains jsonb,roles jsonb) ON COMMIT DROP"
            )
        )
        db.execute(
            text(
                "CREATE TEMP TABLE studio_source_membership(user_id text,organization_id text,business_unit_id text,domain text,active boolean) ON COMMIT DROP"
            )
        )
        db.execute(text("""INSERT INTO pg_temp.studio_user VALUES ('outside',true,'["HR"]','["admin"]')"""))
        db.execute(
            text(
                "INSERT INTO pg_temp.studio_source_membership VALUES ('outside','org_local','bu_default','HR',true)"
            )
        )
        assert _visible_sources(db) == {"source_other"}, (
            "A caller temp table changed authoritative source authorization"
        )
