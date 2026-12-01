"""Behavioral checks use explicit SQLite test storage, never an implicit local fallback."""
import copy
import hashlib
import json

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.config import ROOT, Settings
from app.db import AuditEvent, Base, ContextRecord, LoginSession, VersionRecord, database
from app.domain import artifact_hash
from app.main import create_app
from app.seed import seed

PASSWORD = "Only-for-test-credentials-2026"


@pytest.fixture
def client(tmp_path, monkeypatch):
    key = Ed25519PrivateKey.generate()
    private = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    public = key.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
    key_path, public_path = tmp_path / "access.pem", tmp_path / "public.pem"
    key_path.write_bytes(private)
    public_path.write_bytes(public)
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("SEED_ADMIN_PASSWORD", PASSWORD)
    monkeypatch.setenv("EGRESS_PUBLIC_KEY_PATH", str(public_path))
    settings = Settings("test", f"sqlite:///{tmp_path / 'studio.db'}", key_path,
                        "http://runtime.invalid", "internal-test-token", ROOT / "db/seed/demo.json")
    engine, _ = database(settings.database_url)
    Base.metadata.create_all(engine)
    seed(settings)
    app = create_app(settings)
    app.state.test_private_key = private
    with TestClient(app) as test_client:
        yield test_client
    engine.dispose()
    app.state.engine.dispose()


def login(client, email="admin@context.local"):
    response = client.post("/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert response.status_code == 200, response.text
    return {"Authorization": "Bearer " + response.json()["session_token"]}


def working_copy(client, headers, context_id="ctx_wfa", source="1.3.0"):
    response = client.post(f"/v1/contexts/{context_id}/versions/{source}:working-copy", headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def test_authentication_is_required_and_errors_are_consistent(client):
    response = client.get("/v1/bootstrap")
    assert response.status_code == 401
    assert response.json()["code"] == "authentication_required"
    assert response.json()["trace_id"]
    assert client.post("/v1/auth/login", json={"email": "nobody@context.local", "password": "wrong"}).status_code == 401


def test_opaque_sessions_are_hashed_and_runtime_jwt_has_scoped_claims(client):
    headers = login(client, "priya@context.local")
    token = headers["Authorization"].split()[1]
    with client.app.state.session_factory() as db:
        assert db.get(LoginSession, token) is None
        assert db.get(LoginSession, hashlib.sha256(token.encode()).hexdigest()) is not None
    response = client.get("/v1/auth/me", headers=headers)
    claims = jwt.decode(response.json()["access_token"], options={"verify_signature": False})
    assert claims["employee_id"] == "E1042"
    assert claims["roles"] == ["asker"]
    assert claims["aud"] == "context-runtime"
    assert claims["exp"] - claims["iat"] == 300


def test_bootstrap_limits_employee_data_and_role_permissions(client):
    headers = login(client, "priya@context.local")
    data = client.get("/v1/bootstrap", headers=headers).json()
    assert [x["id"] for x in data["employees"]] == ["E1042"]
    assert all(x.get("liveVersion") for x in data["contexts"])
    assert client.get("/v1/admin/users", headers=headers).status_code == 403
    assert client.post("/v1/contexts", headers=headers, json={"name": "Bad", "question": "Can I?"}).status_code == 403


def test_live_versions_cannot_be_edited_and_working_copies_persist(client):
    headers = login(client)
    original = client.patch("/v1/contexts/ctx_wfa/versions/1.3.0/describe", headers=headers,
                            json={"patch": {"question": "Should not change"}})
    assert original.status_code == 409
    detail = working_copy(client, headers)
    route = f"/v1/contexts/ctx_wfa/versions/{detail['version']}/describe"
    saved = client.patch(route, headers=headers, json={"patch": {"question": "A persisted new question"}, "revision": 1})
    assert saved.status_code == 200, saved.text
    assert saved.json()["assembly"]["revision"] == 2
    stale = client.patch(route, headers=headers, json={"patch": {"question": "Stale"}, "revision": 1})
    assert stale.status_code == 409
    assert client.get("/v1/contexts/ctx_wfa?v=1.3.0", headers=headers).json()["question"] != "A persisted new question"
    # A second app instance reads the same committed data.
    with TestClient(create_app(client.app.state.settings)) as restarted:
        assert restarted.get("/v1/contexts/ctx_wfa", headers=headers).json()["question"] == "A persisted new question"


def test_api_cannot_forge_tests_or_publish_and_access_request_is_not_a_grant(client):
    headers = login(client)
    detail = working_copy(client, headers)
    base = f"/v1/contexts/ctx_wfa/versions/{detail['version']}"
    assert client.patch(base + "/test", headers=headers, json={"patch": {"tests": {"pass": 100, "total": 100}}}).status_code == 422
    response = client.patch(base + "/data", headers=headers, json={"patch": {"accessRequested": ["dp_device"]}})
    assert response.status_code == 200, response.text
    blockers = client.get(base + "/readiness", headers=headers).json()["blockers"]
    assert any(b["id"] == "access:dp_device" for b in blockers)
    assert client.post(base + ":submit", headers=headers).status_code == 409
    assert client.post(base + ":publish", headers=headers).status_code == 409
    denied = client.post(base + "/access/dp_device:decide", headers=headers,
                         json={"env": "live", "result": "granted", "reason": "Administrator bypass"})
    assert denied.status_code == 403
    owner = login(client, "data@context.local")
    granted = client.post(base + "/access/dp_device:decide", headers=owner,
                          json={"env": "test", "result": "granted", "reason": "Masked fixture access approved"})
    assert granted.status_code == 200, granted.text
    assert any(b["id"] == "access:dp_device" for b in client.get(base + "/readiness", headers=headers).json()["blockers"])


def test_admin_create_password_change_and_deactivation_revoke_sessions(client):
    admin = login(client)
    created = client.post("/v1/admin/users", headers=admin, json={"email": "new@context.local", "name": "New user",
                          "password": PASSWORD, "roles": ["asker"], "domains": ["HR"], "employeeId": "E1042"})
    assert created.status_code == 201, created.text
    headers = login(client, "new@context.local")
    assert client.get("/v1/bootstrap", headers=headers).status_code == 403
    changed = client.post("/v1/auth/change-password", headers=headers,
                          json={"currentPassword": PASSWORD, "newPassword": PASSWORD + "changed"})
    assert changed.status_code == 200
    assert client.get("/v1/bootstrap", headers=headers).status_code == 200
    assert client.patch("/v1/admin/users/" + created.json()["id"], headers=admin, json={"active": False}).status_code == 200
    assert client.get("/v1/auth/me", headers=headers).status_code == 401


def test_all_nine_development_agents_only_store_proposals_and_reconnectable_events(client):
    headers = login(client)
    detail = working_copy(client, headers)
    for agent in ["intake", "intent", "knowledge", "rule_compiler", "mapping", "logic", "test", "review", "triage"]:
        response = client.post(f"/v1/contexts/ctx_wfa/versions/{detail['version']}/agents/{agent}:run", headers=headers)
        assert response.status_code == 202, response.text
        payload = response.json()
        assert payload["adapter"] == "deterministic-development"
        assert all(p["outcome"] == "open" for p in payload["proposals"])
        events = client.get(f"/v1/agent-runs/{payload['id']}/events", headers=headers)
        assert "event: done" in events.text
        last = [line.removeprefix("id: ") for line in events.text.splitlines() if line.startswith("id: ")][-1]
        assert not client.get(f"/v1/agent-runs/{payload['id']}/events", headers={**headers, "Last-Event-ID": last}).text
    assert client.get("/v1/contexts/ctx_wfa", headers=headers).json()["assembly"]["tests"] is None


def test_jws_ingestion_quarantines_bad_payloads_and_deduplicates(client):
    private = client.app.state.test_private_key
    fixture = json.loads((ROOT / "db/seed/demo.json").read_text())
    kp = copy.deepcopy(next(k for k in fixture["kps"] if k["id"] == "kp_remote_002"))
    kp["version"] = "1.5"
    event = {"specversion": "1.0", "id": "evt_publish", "type": "kp.version.published", "source": "helio-kp",
             "time": "2026-12-02T12:00:00Z", "data": {"kp": kp}}

    def post(value):
        signature = jwt.encode(value, private, algorithm="EdDSA", headers={"kid": "local-egress"})
        return client.post("/v1/egress/events", json=value, headers={"x-signature": signature})

    assert client.post("/v1/egress/events", json=event).json()["status"] == "quarantined"
    assert post(event).json()["status"] == "applied"
    assert post(event).json()["status"] == "duplicate"
    older = {**event, "id": "evt_old", "data": {"kp": {**kp, "version": "1.4"}}}
    assert post(older).json()["status"] == "quarantined"
    headers = login(client)
    detail = client.get("/v1/contexts/ctx_wfa", headers=headers).json()
    assert detail["state"] == "needs_attention"
    assert detail["pins"][1]["version"] == "1.3"


def test_audit_chain_hashes_are_verifiable_and_no_passwords_are_recorded(client):
    headers = login(client)
    client.post("/v1/auth/logout", headers=headers)
    with client.app.state.session_factory() as db:
        previous = "0" * 64
        for event in db.scalars(select(AuditEvent).order_by(AuditEvent.id)):
            body = {"actor": event.actor, "action": event.action, "objectRef": event.object_ref,
                    "domain": event.domain, "at": event.at, "previousHash": event.previous_hash, "detail": event.detail}
            assert event.previous_hash == previous
            assert event.hash == hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
            assert PASSWORD not in json.dumps(body)
            previous = event.hash


def test_asker_cannot_read_draft_bindings_readiness_manifest_or_agent_output(client):
    admin = login(client)
    detail = working_copy(client, admin)
    draft = detail["version"]
    run = client.post(f"/v1/contexts/ctx_wfa/versions/{draft}/agents/intent:run", headers=admin).json()
    asker = login(client, "priya@context.local")
    assert client.get(f"/v1/contexts/ctx_wfa?v={draft}", headers=asker).status_code == 403
    for suffix in ("readiness", "bindings", "manifest"):
        assert client.get(f"/v1/contexts/ctx_wfa/versions/{draft}/{suffix}", headers=asker).status_code == 403
    assert client.get(f"/v1/agent-runs/{run['id']}/events", headers=asker).status_code == 403
    live = client.get("/v1/contexts/ctx_wfa", headers=asker).json()
    assert live["version"] == "1.3.0"
    assert all(v["version"] != draft for v in live["versions"])
    data_owner = login(client, "data@context.local")
    assert client.get("/v1/bootstrap", headers=data_owner).json()["employees"] == []


def test_named_admin_context_owner_can_approve_without_overriding_policy_owner(client):
    admin = login(client)
    created = client.post("/v1/contexts", headers=admin, json={"name": "Owned by administrator",
                          "question": "Can an administrator own this Context?", "source": "template",
                          "templateId": "ctx_pl_elig"}).json()
    context_id = created["id"]
    # Isolate the authorization command from readiness tests: seed pending scoped
    # approvals directly into this test database, never through a public bypass.
    with client.app.state.session_factory.begin() as db:
        row = db.get(ContextRecord, context_id)
        v = db.get(VersionRecord, context_id + "@0.1.0")
        approvals = [{"id": "ap_admin_owner", "contextId": context_id, "version": v.version,
                      "approverId": row.owner_id, "approverName": "Context administrator", "role": "context_owner",
                      "scope": [context_id], "result": "pending", "artifactHash": artifact_hash(v)},
                     {"id": "ap_policy", "contextId": context_id, "version": v.version,
                      "approverId": "usr_reviewer", "approverName": "Policy reviewer", "role": "policy_owner",
                      "scope": ["kp_7a1cfee662e4@1.0"], "result": "pending", "artifactHash": artifact_hash(v)}]
        v.state = "in_review"
        v.assembly = {**v.assembly, "submitted": True, "approvals": approvals}
    approved = client.post("/v1/approvals/ap_admin_owner:decide", headers=admin, json={"result": "approved"})
    assert approved.status_code == 200, approved.text
    forbidden = client.post("/v1/approvals/ap_policy:decide", headers=admin, json={"result": "approved"})
    assert forbidden.status_code == 403
    reviewer = login(client, "reviewer@context.local")
    assert client.post("/v1/approvals/ap_policy:decide", headers=reviewer, json={"result": "approved"}).status_code == 200
