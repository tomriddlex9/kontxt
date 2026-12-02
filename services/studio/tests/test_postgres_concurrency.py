"""Real PostgreSQL lock contention must never block the ASGI event loop.

Run with STUDIO_TEST_POSTGRES_URL pointing to a local test owner connection.
Tables live in disposable UUID schemas; no existing application rows are changed.
The real audit advisory lock is held briefly in this database during each case.
"""
import os
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app.application.contexts import put_document
from app.config import ROOT, Settings
from app.db import Base
from app.main import create_app

pytestmark = pytest.mark.skipif(not os.environ.get("STUDIO_TEST_POSTGRES_URL"), reason="Explicit PostgreSQL test owner URL required")


@pytest.mark.parametrize("command", ["oauth", "egress"])
def test_database_audit_contention_does_not_freeze_health_requests(command, tmp_path, monkeypatch):
    base_url = make_url(os.environ["STUDIO_TEST_POSTGRES_URL"])
    if base_url.get_backend_name() != "postgresql":
        pytest.fail("This concurrency regression requires real PostgreSQL")
    schema = "studio_loop_" + uuid.uuid4().hex
    owner = create_engine(base_url, pool_pre_ping=True)
    held, release = threading.Event(), threading.Event()
    app = None
    with owner.begin() as db:
        db.execute(text(f'CREATE SCHEMA "{schema}"'))
    try:
        test_url = base_url.update_query_dict({"options": f"-csearch_path={schema}", "application_name": schema})
        key = Ed25519PrivateKey.generate()
        public_path = tmp_path / "egress-public.pem"
        public_path.write_bytes(key.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo))
        monkeypatch.setenv("EGRESS_PUBLIC_KEY_PATH", str(public_path))
        app = create_app(Settings("test", test_url.render_as_string(hide_password=False), tmp_path / "unused-private.pem",
                                  "http://runtime.invalid", "isolated-concurrency-token", ROOT / "db/seed/demo.json"))
        Base.metadata.create_all(app.state.engine)
        with app.state.session_factory.begin() as db:
            put_document(db, "settings", "defaults", {"egressEnabled": True}, "")

        def hold_audit_lock():
            with owner.begin() as db:
                db.execute(text("SELECT pg_advisory_xact_lock(1953719668)"))
                held.set()
                release.wait(4)  # Bounded failsafe also lets the unfixed implementation fail without hanging pytest.

        with ThreadPoolExecutor(max_workers=2) as pool, TestClient(app) as api:
            holder = pool.submit(hold_audit_lock)
            assert held.wait(3), "Audit lock holder did not start"
            if command == "oauth":
                pending = pool.submit(api.post, "/v1/oauth/token", data={"grant_type": "client_credentials",
                                      "client_id": "unregistered-test-client", "client_secret": "synthetic-invalid-secret"})
            else:
                pending = pool.submit(api.post, "/v1/egress/events", json={}, headers={"x-signature": "invalid-test-signature"})
            try:
                deadline = time.monotonic() + 2
                waiting = False
                with owner.connect() as observer:
                    while time.monotonic() < deadline:
                        waiting = bool(observer.execute(text("""
                            SELECT EXISTS (
                              SELECT 1 FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid
                              WHERE l.locktype='advisory' AND l.objid=1953719668
                                AND NOT l.granted AND a.application_name=:application
                            )
                        """), {"application": schema}).scalar())
                        if waiting:
                            break
                        time.sleep(.01)
                assert waiting, "The real command did not reach PostgreSQL audit-lock contention"
                started = time.monotonic()
                ready = api.get("/readyz")
                elapsed = time.monotonic() - started
                assert ready.status_code == 200
                assert elapsed < .5, "A database waiter blocked the ASGI event loop"
                assert not pending.done(), "Health response arrived only after the contended command finished"
            finally:
                release.set()
            response = pending.result(timeout=5)
            assert response.status_code == (401 if command == "oauth" else 202)
            holder.result(timeout=5)
    finally:
        release.set()
        if app:
            app.state.engine.dispose()
        with owner.begin() as db:
            db.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        owner.dispose()
