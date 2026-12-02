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

from app.application.contexts import artifact_hash
from app.config import ROOT, Settings
from app.db import AuditEvent, Base, ContextRecord, LoginSession, VersionRecord, database
from app.main import create_app
from app.seed import seed

PASSWORD = "Only-for-test-credentials-2026"


@pytest.fixture
def client(tmp_path, monkeypatch):
    key = Ed25519PrivateKey.generate()
    private = key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    )
    public = key.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    key_path, public_path = tmp_path / "access.pem", tmp_path / "public.pem"
    key_path.write_bytes(private)
    public_path.write_bytes(public)
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("SEED_ADMIN_PASSWORD", PASSWORD)
    monkeypatch.setenv("EGRESS_PUBLIC_KEY_PATH", str(public_path))
    monkeypatch.setenv("MANIFEST_PRIVATE_KEY_PATH", str(key_path))
    settings = Settings(
        "test",
        f"sqlite:///{tmp_path / 'studio.db'}",
        key_path,
        "http://runtime.invalid",
        "internal-test-token",
        ROOT / "db/seed/demo.json",
    )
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
    assert (
        client.post("/v1/auth/login", json={"email": "nobody@context.local", "password": "wrong"}).status_code
        == 401
    )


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
    assert (
        client.post("/v1/contexts", headers=headers, json={"name": "Bad", "question": "Can I?"}).status_code
        == 403
    )


def test_live_versions_cannot_be_edited_and_working_copies_persist(client):
    headers = login(client)
    original = client.patch(
        "/v1/contexts/ctx_wfa/versions/1.3.0/describe",
        headers=headers,
        json={"patch": {"question": "Should not change"}},
    )
    assert original.status_code == 409
    detail = working_copy(client, headers)
    route = f"/v1/contexts/ctx_wfa/versions/{detail['version']}/describe"
    saved = client.patch(
        route, headers=headers, json={"patch": {"question": "A persisted new question"}, "revision": 1}
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["assembly"]["revision"] == 2
    stale = client.patch(route, headers=headers, json={"patch": {"question": "Stale"}, "revision": 1})
    assert stale.status_code == 409
    assert (
        client.get("/v1/contexts/ctx_wfa?v=1.3.0", headers=headers).json()["question"]
        != "A persisted new question"
    )
    # A second app instance reads the same committed data.
    with TestClient(create_app(client.app.state.settings)) as restarted:
        assert (
            restarted.get("/v1/contexts/ctx_wfa", headers=headers).json()["question"]
            == "A persisted new question"
        )


def test_api_cannot_forge_tests_or_publish_and_access_request_is_not_a_grant(client):
    headers = login(client)
    detail = working_copy(client, headers)
    base = f"/v1/contexts/ctx_wfa/versions/{detail['version']}"
    assert (
        client.patch(
            base + "/test", headers=headers, json={"patch": {"tests": {"pass": 100, "total": 100}}}
        ).status_code
        == 422
    )
    response = client.patch(
        base + "/data", headers=headers, json={"patch": {"accessRequested": ["dp_device"]}}
    )
    assert response.status_code == 200, response.text
    blockers = client.get(base + "/readiness", headers=headers).json()["blockers"]
    assert any(b["id"] == "access:dp_device" for b in blockers)
    assert client.post(base + ":submit", headers=headers).status_code == 409
    assert client.post(base + ":publish", headers=headers).status_code == 409
    denied = client.post(
        base + "/access/dp_device:decide",
        headers=headers,
        json={"env": "live", "result": "granted", "reason": "Administrator bypass"},
    )
    assert denied.status_code == 403
    owner = login(client, "data@context.local")
    granted = client.post(
        base + "/access/dp_device:decide",
        headers=owner,
        json={"env": "test", "result": "granted", "reason": "Masked fixture access approved"},
    )
    assert granted.status_code == 200, granted.text
    assert any(
        b["id"] == "access:dp_device"
        for b in client.get(base + "/readiness", headers=headers).json()["blockers"]
    )


def test_admin_create_password_change_and_deactivation_revoke_sessions(client):
    admin = login(client)
    created = client.post(
        "/v1/admin/users",
        headers=admin,
        json={
            "email": "new@context.local",
            "name": "New user",
            "password": PASSWORD,
            "roles": ["asker"],
            "domains": ["HR"],
            "employeeId": "E1042",
        },
    )
    assert created.status_code == 201, created.text
    headers = login(client, "new@context.local")
    assert client.get("/v1/bootstrap", headers=headers).status_code == 403
    changed = client.post(
        "/v1/auth/change-password",
        headers=headers,
        json={"currentPassword": PASSWORD, "newPassword": PASSWORD + "changed"},
    )
    assert changed.status_code == 200
    assert client.get("/v1/bootstrap", headers=headers).status_code == 200
    assert (
        client.patch(
            "/v1/admin/users/" + created.json()["id"], headers=admin, json={"active": False}
        ).status_code
        == 200
    )
    assert client.get("/v1/auth/me", headers=headers).status_code == 401


def test_all_nine_development_agents_only_store_proposals_and_reconnectable_events(client):
    headers = login(client)
    detail = working_copy(client, headers)
    for agent in [
        "intake",
        "intent",
        "knowledge",
        "rule_compiler",
        "mapping",
        "logic",
        "test",
        "review",
        "triage",
    ]:
        response = client.post(
            f"/v1/contexts/ctx_wfa/versions/{detail['version']}/agents/{agent}:run", headers=headers
        )
        assert response.status_code == 202, response.text
        payload = response.json()
        assert payload["adapter"] == "deterministic-development"
        assert all(p["outcome"] == "open" for p in payload["proposals"])
        events = client.get(f"/v1/agent-runs/{payload['id']}/events", headers=headers)
        assert "event: done" in events.text
        last = [line.removeprefix("id: ") for line in events.text.splitlines() if line.startswith("id: ")][-1]
        assert not client.get(
            f"/v1/agent-runs/{payload['id']}/events", headers={**headers, "Last-Event-ID": last}
        ).text
    assert client.get("/v1/contexts/ctx_wfa", headers=headers).json()["assembly"]["tests"] is None


def test_jws_ingestion_quarantines_bad_payloads_and_deduplicates(client):
    admin = login(client)
    client.patch("/v1/settings", headers=admin, json={"egressEnabled": True})
    private = client.app.state.test_private_key
    fixture = json.loads((ROOT / "db/seed/demo.json").read_text())
    kp = copy.deepcopy(next(k for k in fixture["kps"] if k["id"] == "kp_remote_002"))
    kp["version"] = "1.5"
    event = {
        "specversion": "1.0",
        "id": "evt_publish",
        "type": "kp.version.published",
        "source": "helio-kp",
        "time": "2026-12-02T12:00:00Z",
        "data": {"kp": kp},
    }

    def post(value):
        signature = jwt.encode(value, private, algorithm="EdDSA", headers={"kid": "local-egress"})
        return client.post("/v1/egress/events", json=value, headers={"x-signature": signature})

    assert client.post("/v1/egress/events", json=event).json()["status"] == "quarantined"
    assert post(event).json()["status"] == "applied"
    assert post(event).json()["status"] == "duplicate"
    client.patch("/v1/settings", headers=admin, json={"egressEnabled": False})
    assert post(event).json()["status"] == "duplicate"
    disabled = post({**event, "id": "evt_disabled"})
    assert disabled.status_code == 503 and disabled.json()["code"] == "egress_disabled"
    assert client.post("/v1/egress/events", json=event).status_code == 503
    assert client.post("/v1/settings/egress:reconcile", headers=admin).json()["code"] == "egress_disabled"
    client.patch("/v1/settings", headers=admin, json={"egressEnabled": True})
    replay_signature = jwt.encode(event, private, algorithm="EdDSA", headers={"kid": "local-egress"})
    assert client.post("/v1/egress/events", content=json.dumps(event, sort_keys=True, indent=2),
                       headers={"x-signature": replay_signature, "content-type": "application/json"}).json()["status"] == "duplicate"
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
            body = {
                "actor": event.actor,
                "action": event.action,
                "objectRef": event.object_ref,
                "domain": event.domain,
                "at": event.at,
                "previousHash": event.previous_hash,
                "detail": event.detail,
            }
            assert event.previous_hash == previous
            assert (
                event.hash
                == hashlib.sha256(
                    json.dumps(body, sort_keys=True, separators=(",", ":")).encode()
                ).hexdigest()
            )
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
    created = client.post(
        "/v1/contexts",
        headers=admin,
        json={
            "name": "Owned by administrator",
            "question": "Can an administrator own this Context?",
            "source": "template",
            "templateId": "ctx_pl_elig",
        },
    ).json()
    context_id = created["id"]
    # Isolate the authorization command from readiness tests: seed pending scoped
    # approvals directly into this test database, never through a public bypass.
    with client.app.state.session_factory.begin() as db:
        row = db.get(ContextRecord, context_id)
        v = db.get(VersionRecord, context_id + "@0.1.0")
        approvals = [
            {
                "id": "ap_admin_owner",
                "contextId": context_id,
                "version": v.version,
                "approverId": row.owner_id,
                "approverName": "Context administrator",
                "role": "context_owner",
                "scope": [context_id],
                "result": "pending",
                "artifactHash": artifact_hash(v),
            },
            {
                "id": "ap_policy",
                "contextId": context_id,
                "version": v.version,
                "approverId": "usr_reviewer",
                "approverName": "Policy reviewer",
                "role": "policy_owner",
                "scope": ["kp_7a1cfee662e4@1.0"],
                "result": "pending",
                "artifactHash": artifact_hash(v),
            },
        ]
        v.state = "in_review"
        v.assembly = {**v.assembly, "submitted": True, "approvals": approvals}
    approved = client.post("/v1/approvals/ap_admin_owner:decide", headers=admin, json={"result": "approved"})
    assert approved.status_code == 200, approved.text
    forbidden = client.post("/v1/approvals/ap_policy:decide", headers=admin, json={"result": "approved"})
    assert forbidden.status_code == 403
    reviewer = login(client, "reviewer@context.local")
    assert (
        client.post(
            "/v1/approvals/ap_policy:decide", headers=reviewer, json={"result": "approved"}
        ).status_code
        == 200
    )


def test_zero_null_and_checklist_examples_are_valid_and_compare_by_type_and_status(client):
    from app.testing import compare, outcome_key

    admin = login(client)
    detail = working_copy(client, admin)
    examples = [
        {"id": "zero", "label": "Zero is an answer", "input": {}, "expected": 0},
        {
            "id": "null",
            "label": "Missing fact",
            "input": {},
            "expected": None,
            "expectedStatus": "cant_decide",
        },
        {"id": "list", "label": "Checklist", "input": {}, "expected": ["Manager approval"]},
    ]
    saved = client.patch(
        f"/v1/contexts/ctx_wfa/versions/{detail['version']}/test",
        headers=admin,
        json={"patch": {"examples": examples}},
    )
    assert saved.status_code == 200, saved.text
    assert compare(0, 0.0)
    assert not compare("0", 0)
    assert compare(None, None, "cant_decide", "cant_decide")
    assert not compare(None, None, "not_applicable", "cant_decide")
    assert outcome_key("value", 45) == outcome_key("value", 45.0)
    assert outcome_key("classification", "45") != outcome_key("value", 45)
    assert outcome_key("value", 45, unit="USD") != outcome_key("value", 45, unit="EUR")


def test_clone_retire_and_template_output_type_preserve_governance(client, monkeypatch):
    import httpx

    admin = login(client)
    cloned = client.post(
        "/v1/contexts/ctx_wfa:clone", headers=admin, json={"name": "A separate governed Context"}
    )
    assert cloned.status_code == 201, cloned.text
    value = cloned.json()
    assert value["state"] == "draft" and "liveVersion" not in value
    assert value["assembly"]["tests"] is None and not value["assembly"]["approvals"]
    assert value["assembly"]["steps"]["describe"]["templateId"] == "ctx_wfa"
    monkeypatch.setattr(
        "app.application.lifecycle.httpx.post",
        lambda *args, **kwargs: httpx.Response(200, json={"status": "retired"}),
    )
    retired = client.post(
        f"/v1/contexts/{value['id']}:retire", headers=admin, json={"reason": "This duplicate is not needed"}
    )
    assert retired.status_code == 200, retired.text
    assert retired.json()["state"] == "retired" and "liveVersion" not in retired.json()
    assert (
        client.post(f"/v1/contexts/{value['id']}/versions/0.1.0:working-copy", headers=admin).status_code
        == 409
    )
    assert client.post(f"/v1/contexts/{value['id']}:clone", headers=admin, json={}).status_code == 201


def package_fixture(run_id, *, missing=True, value=None):
    return {
        "run_id": run_id,
        "context": {"id": "ctx_wfa", "name": "Work from abroad after leave", "version": "1.3.0"},
        "outcome": {"type": "eligibility", "value": "cant_decide" if missing else "yes_with_conditions"},
        "conditions": [],
        "rules": [],
        "facts": []
        if missing
        else [
            {
                "term": "Company laptop with VPN",
                "value": value,
                "source": "device.vpn_enrolled",
                "as_of": "2026-12-02T12:00:00Z",
                "cached": False,
            }
        ],
        "missing": [{"fact": "Company laptop with VPN", "owner": "ISG"}] if missing else [],
        "citations": [],
        "trace_id": "test-trace",
        "steps": [],
        "inputs": {},
    }


def test_missing_fact_resolution_requires_same_employee_and_notifies_subscriber(client):
    service = {"Authorization": "Bearer internal-test-token"}

    def record(run_id, employee, missing, value=None):
        response = client.post(
            "/v1/runs",
            headers=service,
            json={
                "package": package_fixture(run_id, missing=missing, value=value),
                "callerId": "usr_" + employee,
                "employeeId": employee,
                "mode": "live",
            },
        )
        assert response.status_code == 201, response.text

    record("run_missing_meera", "E1301", True)
    meera = login(client, "meera@context.local")
    assert client.post("/v1/runs/run_missing_meera/subscribe", headers=meera).status_code == 201
    admin = login(client)
    cases = client.get("/v1/exceptions", headers=admin).json()
    case = next(c for c in cases if c["lastRunId"] == "run_missing_meera")
    record("run_priya_already_known", "E1042", False, True)
    wrong = client.post(
        f"/v1/exceptions/{case['id']}:resolve",
        headers=admin,
        json={"runId": "run_priya_already_known", "reason": "Different employee is not evidence"},
    )
    assert wrong.status_code == 422
    record("run_meera_fixed", "E1301", False, False)
    owner = login(client, "data@context.local")
    fixed = client.post(
        f"/v1/exceptions/{case['id']}:resolve",
        headers=owner,
        json={"runId": "run_meera_fixed", "reason": "Device inventory now supplies the actual VPN status"},
    )
    assert fixed.status_code == 200, fixed.text
    assert fixed.json()["status"] == "fixed"
    inbox = client.get("/v1/inbox", headers=meera).json()
    assert any(item["title"] == "A missing fact has been fixed" for item in inbox)
    record("run_meera_missing_again", "E1301", True)
    with client.app.state.session_factory() as db:
        actions = {event.action for event in db.scalars(select(AuditEvent))}
        assert {"exception.created", "exception.resolved", "exception.subscription_notified", "exception.reopened"} <= actions


def test_generic_compiler_pins_sources_and_enforces_actual_test_and_live_grants(client):
    from app.publishing import compile_manifest

    admin = login(client)
    clone = client.post("/v1/contexts/ctx_wfa:clone", headers=admin, json={}).json()
    context_id = clone["id"]
    # Set explicit accepted draft data to exercise compiler behavior independently
    # of proposal UI; it is still required to validate grants and exact source pins.
    with client.app.state.session_factory.begin() as db:
        v = db.get(VersionRecord, context_id + "@0.1.0")
        assembly = copy.deepcopy(v.assembly)
        for mapping in assembly["mappings"].values():
            if mapping["target"]["kind"] != "none":
                mapping["status"] = "confirmed"
        assembly["accessGrants"] = {"dp_device": {"test": "granted"}}
        v.assembly = assembly
        manifest = compile_manifest(db, v, client.app.state.settings, "test", "0.1.0-test.0123456789ab")
        assert all(x["mode"] == "test" for x in manifest["governance"]["access"])
        assert (
            next(p for p in manifest["knowledge_pins"] if p["kp_id"] == "kp_remote_002")["kp_version"]
            == "1.3"
        )
        assert next(r for r in manifest["rules"] if r["id"] == "remote_R2")["cel"].endswith("<= 30")
        v.document = {**v.document, "callers": ["asker"]}
        from fastapi import HTTPException

        with pytest.raises(HTTPException) as denied:
            compile_manifest(db, v, client.app.state.settings, "live")
        assert denied.value.status_code == 403


def test_catalog_metadata_cannot_grant_access_and_directory_is_scoped(client):
    admin = login(client)
    owner = login(client, "data@context.local")
    directory = client.get("/v1/data-owners", headers=owner)
    assert directory.status_code == 200
    assert [u["id"] for u in directory.json()] == ["usr_data"]
    asker = login(client, "priya@context.local")
    assert client.get("/v1/data-owners", headers=asker).status_code == 403
    product = {"id": "dp_explicit", "name": "Explicit catalog", "system": "Fixture only", "owner": "Data owner",
               "access": "none", "freshness": "Test fixture", "tables": []}
    envelope = {"product": product, "domain": "HR", "ownerId": "usr_data"}
    response = client.post("/v1/data-products", headers=admin, json=envelope)
    assert response.status_code == 201, response.text
    forged = client.put("/v1/data-products/dp_explicit", headers=owner,
                        json={**envelope, "product": {**product, "access": "granted"}})
    assert forged.status_code == 422
    assert client.get("/v1/data-products/dp_explicit", headers=owner).json()["access"] == "none"
    term = {"id": "g_typed", "name": "A typed employment term", "type": "bool", "sourceKps": ["kp_7a1cfee662e4"],
            "target": {"kind": "field", "fieldId": "hris.employee.employment_type"}, "status": "confirmed",
            "reason": "Explicitly reviewed", "reuse": 0}
    assert client.post("/v1/glossary", headers=owner, json={"term": term, "domain": "HR"}).status_code == 422
    assert not any(t["id"] == "g_typed" for t in client.get("/v1/glossary", headers=owner).json())
    assert client.post("/v1/glossary", headers=owner, json={"term": {**term, "type": "enum"}, "domain": "HR"}).status_code == 201


def test_reconcile_requires_configured_signed_snapshot_and_advances_only_valid_cursor(client, monkeypatch):
    from contextlib import contextmanager

    import httpx

    admin = login(client)
    monkeypatch.delenv("EGRESS_SNAPSHOT_URL", raising=False)
    client.patch("/v1/settings", headers=admin, json={"egressEnabled": True})
    assert client.get("/v1/settings/egress", headers=admin).json()["configured"] is False
    assert client.post("/v1/settings/egress:reconcile", headers=admin).status_code == 503
    fixture = json.loads((ROOT / "db/seed/demo.json").read_text())
    kp = {**next(k for k in fixture["kps"] if k["id"] == "kp_remote_002"), "version": "1.5"}
    event = {"specversion": "1.0", "id": "evt_snapshot", "type": "kp.version.published", "source": "helio-kp",
             "time": "2026-12-02T12:00:00Z", "data": {"kp": kp}}
    signature = jwt.encode(event, client.app.state.test_private_key, algorithm="EdDSA", headers={"kid": "local-egress"})
    payload = {"events": [{"event": event, "signature": signature}], "nextSince": "2026-12-02T12:00:00Z"}

    @contextmanager
    def snapshot(*args, **kwargs):
        yield httpx.Response(200, request=httpx.Request("GET", "http://signed-snapshot.test"), json=payload)

    monkeypatch.setenv("EGRESS_SNAPSHOT_URL", "http://signed-snapshot.test")
    monkeypatch.setattr("app.application.reconciliation.httpx.stream", snapshot)
    first = client.post("/v1/settings/egress:reconcile", headers=admin)
    assert first.status_code == 200, first.text
    assert first.json()["applied"] == 1
    assert client.post("/v1/settings/egress:reconcile", headers=admin).json()["duplicates"] == 1
    payload["events"] = [{"event": {**event, "id": "evt_invalid_snapshot"}, "signature": "not-a-signature"}]
    payload["nextSince"] = "2026-12-03T12:00:00Z"
    bad = client.post("/v1/settings/egress:reconcile", headers=admin).json()
    assert bad["status"] == "partial" and bad["quarantined"] == 1
    assert bad["cursor"] == "2026-12-02T12:00:00Z"


def test_domain_policies_have_no_database_http_or_workflow_dependencies():
    import ast

    for path in (ROOT / "services/studio/app/domain").glob("*.py"):
        for node in ast.walk(ast.parse(path.read_text())):
            if isinstance(node, ast.ImportFrom):
                assert not (node.module or "").startswith(("app.db", "app.api", "app.infrastructure", "app.workflows", "fastapi", "sqlalchemy"))


def test_delayed_callback_survives_user_revocation_and_context_retirement(client):
    admin = login(client)
    meera = login(client, "meera@context.local")
    assert client.patch("/v1/admin/users/usr_E1301", headers=admin, json={"active": False, "domains": []}).status_code == 200
    with client.app.state.session_factory.begin() as db:
        row = db.get(ContextRecord, "ctx_wfa")
        row.live_version = None
        db.get(VersionRecord, "ctx_wfa@1.3.0").state = "retired"
    package = {**package_fixture("run_delayed"), "caller_id": "usr_E1301", "mode": "live"}
    body = {"package": package, "callerId": "usr_E1301", "employeeId": "E1301", "mode": "live"}
    service = {"Authorization": "Bearer internal-test-token"}
    assert client.post("/v1/runs", headers=service, json=body).status_code == 201
    assert client.post("/v1/runs", headers=service, json=body).status_code == 201
    assert client.post("/v1/runs", headers=service, json={**body, "callerId": "usr_E1042"}).status_code == 422
    assert client.get("/v1/runs/run_delayed", headers=meera).status_code == 401
    assert client.get("/v1/runs/run_delayed", headers=admin).status_code == 200


def test_health_and_context_counters_derive_from_actual_live_evidence(client):
    from datetime import UTC, datetime, timedelta

    service = {"Authorization": "Bearer internal-test-token"}
    for name, mode, missing, latency in [("one", "live", False, 10), ("two", "live", True, 30), ("test", "test", False, 900)]:
        package = package_fixture("run_metric_" + name, missing=missing, value=True)
        package["caller_id"], package["mode"] = "usr_admin", mode
        package["steps"] = [{"n": 5, "label": "Fetch data", "req": 4, "ms": latency / 2,
                              "status": "warn" if missing else "ok", "detail": "Fixture source read"}]
        if package["facts"]:
            package["facts"][0]["as_of"] = (datetime.now(UTC) - timedelta(seconds=60)).isoformat()
            package["facts"][0]["cached"] = True
        response = client.post("/v1/runs", headers=service,
                               json={"package": package, "callerId": "usr_admin", "employeeId": "E1042", "mode": mode, "latencyMs": latency})
        assert response.status_code == 201, response.text
    admin = login(client)
    metrics = client.get("/v1/health", headers=admin).json()["metrics"]
    assert metrics["liveRuns"] == 2 and metrics["testRuns"] == 1
    assert metrics["p50Ms"] == 10 and metrics["p95Ms"] == 30
    assert metrics["cantDecideRate"] == 50
    assert metrics["stepLatency"][0]["warningCount"] == 1
    assert metrics["missingReasons"][0]["count"] == 1
    assert metrics["freshness"][0]["cachedCount"] == 1
    context = client.get("/v1/contexts/ctx_wfa", headers=admin).json()
    assert sum(context["answers7d"]) == 2 and context["cantDecideRate"] == 50
    assert context["examples"]["pass"] == 0


def test_preview_token_attenuates_rights_preserves_actor_and_blocks_spoofing(client):
    owner = login(client, "owner@context.local")
    response = client.post("/v1/auth/preview", headers=owner, json={"employeeId": "E1042"})
    assert response.status_code == 200, response.text
    claims = jwt.decode(response.json()["access_token"], options={"verify_signature": False})
    assert claims["sub"] == "usr_owner"
    assert claims["employee_id"] == "E1042" and claims["preview_as"] == "usr_E1042"
    assert claims["roles"] == ["asker"] and claims["domains"] == ["HR"]
    assert claims["preview"] is True and claims["aud"] == "context-runtime"
    assert claims["exp"] - claims["iat"] == 300
    assert client.post("/v1/auth/preview", headers=owner,
                       json={"employeeId": "E1042", "roles": ["admin"]}).status_code == 422
    asker = login(client, "priya@context.local")
    assert client.post("/v1/auth/preview", headers=asker, json={"employeeId": "E1301"}).status_code == 403
    data_owner = login(client, "data@context.local")
    assert client.post("/v1/auth/preview", headers=data_owner, json={"employeeId": "E1042"}).status_code == 403
    admin = login(client)
    assert client.patch("/v1/admin/users/usr_owner", headers=admin, json={"domains": ["Finance"]}).status_code == 200
    owner = login(client, "owner@context.local")
    assert client.post("/v1/auth/preview", headers=owner, json={"employeeId": "E1042"}).status_code == 403


def test_human_mapping_confirmation_updates_reusable_registry(client):
    admin = login(client)
    detail = working_copy(client, admin)
    mapping = detail["assembly"]["mappings"]["g_tenure"]
    response = client.patch(f"/v1/contexts/ctx_wfa/versions/{detail['version']}/data", headers=admin,
                            json={"patch": {"mappings": {**detail["assembly"]["mappings"],
                                                        "g_tenure": {**mapping, "status": "confirmed"}}}})
    assert response.status_code == 200, response.text
    term = next(t for t in client.get("/v1/glossary", headers=admin).json() if t["id"] == "g_tenure")
    assert term["status"] == "confirmed" and term["reuse"] >= 1
    assert term["target"] == mapping["target"]


def test_live_triage_groups_metadata_without_modifying_frozen_assembly(client):
    admin = login(client)
    before = client.get("/v1/contexts/ctx_wfa", headers=admin).json()["assembly"]
    service = {"Authorization": "Bearer internal-test-token"}
    response = client.post("/v1/runs", headers=service, json={"package": package_fixture("run_triage_missing"),
                           "callerId": "usr_E1301", "employeeId": "E1301", "mode": "live"})
    assert response.status_code == 201
    agent = client.post("/v1/contexts/ctx_wfa/versions/1.3.0/agents/triage:run", headers=admin)
    assert agent.status_code == 202, agent.text
    proposal = agent.json()["proposals"][0]
    assert proposal["payload"]["missingGroups"][0]["fact"] == "Company laptop with VPN"
    assert "employeeId" not in json.dumps(proposal["payload"])
    accepted = client.post(f"/v1/proposals/{proposal['id']}:accept", headers=admin)
    assert accepted.status_code == 200, accepted.text
    with client.app.state.session_factory() as db:
        stored = db.get(VersionRecord, "ctx_wfa@1.3.0").assembly
        assert stored["proposals"] == before["proposals"]
        assert stored["tests"] == before["tests"]
    after = client.get("/v1/contexts/ctx_wfa", headers=admin).json()
    assert any(p["id"] == proposal["id"] and p["outcome"] == "accepted" for p in after["assembly"]["proposals"])


def test_expected_missing_test_examples_do_not_create_operational_incidents(client):
    response = client.post("/v1/runs", headers={"Authorization": "Bearer internal-test-token"},
                           json={"package": {**package_fixture("run_expected_missing"), "mode": "test"},
                                 "callerId": "usr_admin", "employeeId": "E1301", "mode": "test"})
    assert response.status_code == 201, response.text
    assert client.get("/v1/exceptions", headers=login(client)).json() == []


def test_machine_credentials_are_scoped_hashed_rotatable_and_have_no_user_rights(client, monkeypatch):
    import httpx

    from app.db import ApiClientRecord, PrincipalRecord
    monkeypatch.setattr("app.application.machine_clients.httpx.post", lambda *a, **k: httpx.Response(200))
    admin = login(client)
    request = {"name": "Scoped HR agent", "kind": "agent", "domains": ["HR"], "contextIds": ["ctx_wfa"],
               "employeeIds": ["E1042"], "rateLimitPerSecond": 5}
    created = client.post("/v1/admin/api-clients", headers=admin, json=request)
    assert created.status_code == 201, created.text
    assert created.headers["cache-control"] == "no-store" and created.headers["pragma"] == "no-cache"
    grant, secret = created.json()["client"], created.json()["clientSecret"]
    client_id = grant["id"]
    assert grant["syncStatus"] == "synced" and grant["grantVersion"] == 1
    with client.app.state.session_factory() as db:
        row = db.get(ApiClientRecord, client_id)
        assert row.secret_hash.startswith("$argon2id$") and secret not in row.secret_hash
        assert db.get(PrincipalRecord, client_id).kind == "agent"
        assert db.get(__import__("app.db", fromlist=["User"]).User, client_id) is None
    listing = client.get("/v1/admin/api-clients", headers=admin).json()
    assert "clientSecret" not in json.dumps(listing) and "secret_hash" not in json.dumps(listing)
    token = client.post("/v1/oauth/token", data={"grant_type": "client_credentials", "client_id": client_id, "client_secret": secret})
    assert token.status_code == 200, token.text
    assert token.headers["cache-control"] == "no-store" and token.headers["pragma"] == "no-cache"
    import base64
    basic = base64.b64encode(f"{client_id}:{secret}".encode()).decode()
    assert client.post("/v1/oauth/token", data={"grant_type": "client_credentials"}, headers={"Authorization": "Basic " + basic}).status_code == 200
    assert client.post("/v1/oauth/token", data={"grant_type": "client_credentials", "client_id": client_id,
                       "client_secret": secret, "scope": "admin"}).json()["error"] == "invalid_scope"
    claims = jwt.decode(token.json()["access_token"], options={"verify_signature": False})
    assert claims["sub"] == client_id and claims["caller_kind"] == "agent" and claims["roles"] == []
    assert claims["allowed_contexts"] == ["ctx_wfa"] and claims["employee_ids"] == ["E1042"]
    assert claims["domains"] == ["HR"] and "preview_as" not in claims and "mode" not in claims
    assert client.get("/v1/admin/users", headers={"Authorization": "Bearer " + token.json()["access_token"]}).status_code == 401
    rotated = client.post(f"/v1/admin/api-clients/{client_id}:rotate", headers=admin).json()
    assert rotated["client"]["grantVersion"] == 2 and rotated["clientSecret"] != secret
    assert client.post("/v1/oauth/token", data={"grant_type": "client_credentials", "client_id": client_id, "client_secret": secret}).status_code == 401
    renamed = client.patch(f"/v1/admin/api-clients/{client_id}", headers=admin, json={"name": "Renamed agent"}).json()
    assert renamed["grantVersion"] == 2
    disabled = client.patch(f"/v1/admin/api-clients/{client_id}", headers=admin, json={"active": False}).json()
    assert disabled["active"] is False and disabled["grantVersion"] == 3
    assert client.post("/v1/oauth/token", data={"grant_type": "client_credentials", "client_id": client_id,
                       "client_secret": rotated["clientSecret"]}).status_code == 401


def test_machine_scope_and_grant_sync_fail_closed_and_delayed_history_survives_disable(client, monkeypatch):
    import httpx

    from app.application.machine_clients import sync_pending
    monkeypatch.setattr("app.application.machine_clients.httpx.post", lambda *a, **k: httpx.Response(503))
    admin = login(client)
    request = {"name": "HR app", "kind": "app", "domains": ["HR"], "contextIds": ["ctx_wfa"], "employeeIds": ["E1042"]}
    assert client.post("/v1/admin/api-clients", headers=admin, json={**request, "employeeIds": ["TEST_VPN_FALSE"]}).status_code == 422
    assert client.post("/v1/admin/api-clients", headers=admin, json={**request, "domains": ["Finance"]}).status_code == 422
    grant = client.post("/v1/admin/api-clients", headers=admin, json=request).json()
    client_id, secret = grant["client"]["id"], grant["clientSecret"]
    assert grant["client"]["syncStatus"] == "pending"
    assert client.post("/v1/oauth/token", data={"grant_type": "client_credentials", "client_id": client_id, "client_secret": secret}).status_code == 503
    monkeypatch.setattr("app.application.machine_clients.httpx.post", lambda *a, **k: httpx.Response(200))
    assert sync_pending(client.app.state.session_factory, client.app.state.settings)["synced"] == 1
    snapshot = client.get("/v1/internal/principals", headers={"Authorization": "Bearer internal-test-token"})
    assert snapshot.json()[0]["allowed_contexts"] == ["ctx_wfa"]
    detail = working_copy(client, admin)
    saved = client.patch(f"/v1/contexts/ctx_wfa/versions/{detail['version']}/publish", headers=admin,
                         json={"patch": {"callers": [client_id]}})
    assert saved.status_code == 200, saved.text
    assert client.patch(f"/v1/contexts/ctx_wfa/versions/{detail['version']}/publish", headers=admin,
                        json={"patch": {"callers": ["app_unknown"]}}).status_code == 422
    client.patch(f"/v1/admin/api-clients/{client_id}", headers=admin, json={"active": False})
    package = {**package_fixture("run_disabled_app", missing=False, value=True), "caller_id": client_id, "caller_kind": "app", "mode": "live", "principal_grant_version": 1}
    result = client.post("/v1/runs", headers={"Authorization": "Bearer internal-test-token"},
                         json={"package": package, "callerId": client_id, "employeeId": "E1042", "mode": "live"})
    assert result.status_code == 201, result.text

    for changes in ({"principal_grant_version": 2}, {"principal_grant_version": 99}):
        denied = client.post("/v1/runs", headers={"Authorization": "Bearer internal-test-token"},
                             json={"package": {**package, **changes, "run_id": "run_bad_grant"},
                                   "callerId": client_id, "employeeId": "E1042", "mode": "live"})
        assert denied.status_code == 422
        assert denied.json()["code"] == "historical_grant_mismatch"


def test_machine_grant_counter_preserves_json_integer_precision():
    from fastapi import HTTPException

    from app.application.machine_clients import next_grant_version
    assert next_grant_version(9_007_199_254_740_990) == 9_007_199_254_740_991
    with pytest.raises(HTTPException) as failure:
        next_grant_version(9_007_199_254_740_991)
    assert failure.value.status_code == 409


def test_sensitive_output_rejection_surfaces_only_safe_policy_diagnostic(client, monkeypatch):
    import httpx
    from fastapi import HTTPException

    from app.publishing import register_manifest
    monkeypatch.setattr("app.publishing.httpx.post", lambda *a, **k: httpx.Response(422, json={
        "code": "sensitive_output_restricted", "message": "unsafe source diagnostics must not leak"}))
    with pytest.raises(HTTPException) as failure:
        register_manifest({}, client.app.state.settings)
    assert failure.value.status_code == 422
    assert "unsafe source" not in str(failure.value.detail)
    assert "sensitive_output_restricted" in str(failure.value.detail)


def test_pii_catalog_samples_are_masked_on_write_and_read_with_authoritative_metadata(client):
    admin = login(client)
    product = {"id": "dp_sensitive", "name": "Sensitive fixture", "system": "Synthetic", "owner": "Data owner", "access": "none",
               "freshness": "Test only", "tables": [{"name": "people", "fields": [{"id": "sensitive.people.name", "name": "name",
               "type": "text", "pii": True, "samples": ["Private Person"], "description": "Sensitive name"}]}]}
    created = client.post("/v1/data-products", headers=admin, json={"product": product, "domain": "HR", "ownerId": "usr_data"})
    assert created.status_code == 201, created.text
    assert created.json()["domain"] == "HR" and created.json()["ownerId"] == "usr_data"
    assert created.json()["tables"][0]["fields"][0]["samples"] == ["***"]
    assert client.get("/v1/data-products/dp_sensitive/fields", headers=admin).json()[0]["samples"] == ["***"]
    with client.app.state.session_factory() as db:
        from app.db import DocumentRecord
        assert "Private Person" not in json.dumps(db.get(DocumentRecord, "dataProducts:dp_sensitive").document)
