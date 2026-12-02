"""Regression evidence for bounded gaps found by the implementation audit."""
import copy

import httpx
import pytest
from sqlalchemy import func, select
from test_studio import login, package_fixture, working_copy

from app.application.contexts import artifact_hash, document, initial_assembly
from app.application.lifecycle import deliver_retirement
from app.db import AuditEvent, ContextRecord, DocumentRecord, User, VersionRecord

pytest_plugins = ["test_studio"]


def test_named_policy_owner_is_revalidated_after_submission(client):
    admin = login(client)
    detail = working_copy(client, admin)
    with client.app.state.session_factory.begin() as db:
        version = db.get(VersionRecord, f"ctx_wfa@{detail['version']}")
        scope = [f"{pin['kpId']}@{pin['version']}" for pin in version.document["pins"]]
        approval = {"id": "ap_ownership", "contextId": "ctx_wfa", "version": version.version,
                    "approverId": "usr_reviewer", "approverName": "Original policy owner",
                    "role": "policy_owner", "scope": scope, "result": "pending", "artifactHash": artifact_hash(version)}
        version.assembly = {**version.assembly, "approvals": [approval], "submitted": True}
        version.state = "in_review"
        document(db, "kps", version.document["pins"][0]["kpId"]).owner_id = "usr_owner"
    reviewer = login(client, "reviewer@context.local")
    refused = client.post("/v1/approvals/ap_ownership:decide", headers=reviewer, json={"result": "approved"})
    assert refused.status_code == 409 and refused.json()["code"] == "approval_owner_changed"
    # The recorded reviewer can still return a stale assignment for resubmission.
    assert client.post("/v1/approvals/ap_ownership:decide", headers=reviewer,
                       json={"result": "changes_requested", "comment": "Submit to the current named owner"}).status_code == 200


def test_publish_requires_the_complete_current_owner_scope_not_old_approvals(client, monkeypatch):
    admin = login(client)
    detail = working_copy(client, admin)
    with client.app.state.session_factory.begin() as db:
        version = db.get(VersionRecord, f"ctx_wfa@{detail['version']}")
        version.document = {**version.document, "callers": ["asker"]}
        roles = [("usr_owner", "context_owner", ["ctx_wfa"]),
                 ("usr_reviewer", "policy_owner", [f"{p['kpId']}@{p['version']}" for p in version.document["pins"]]),
                 ("usr_data", "data_owner", version.document["dataProducts"])]
        approvals = [{"id": "approval_" + role, "contextId": "ctx_wfa", "version": version.version,
                      "approverId": owner, "approverName": owner, "role": role, "scope": scope,
                      "result": "approved", "artifactHash": artifact_hash(version)} for owner, role, scope in roles]
        version.assembly = {**version.assembly, "approvals": approvals, "submitted": True}
        version.state = "in_review"
        replacement = db.get(User, "usr_owner")
        replacement.roles = [*replacement.roles, "data_owner"]
        document(db, "dataProducts", version.document["dataProducts"][0]).owner_id = replacement.id
    monkeypatch.setattr("app.api.assembly.readiness", lambda *args: {"ready": True, "blockers": []})
    monkeypatch.setattr("app.api.assembly.compile_manifest", lambda *args: pytest.fail("stale approval reached compilation"))
    refused = client.post(f"/v1/contexts/ctx_wfa/versions/{detail['version']}:publish", headers=admin)
    assert refused.status_code == 409 and refused.json()["code"] == "approval_required"


def test_registry_auto_accept_setting_only_affects_new_assemblies(client):
    with client.app.state.session_factory.begin() as db:
        source = db.get(VersionRecord, "ctx_wfa@1.3.0")
        term = document(db, "glossary", "g_tenure")
        term.document = {**term.document, "status": "confirmed"}
        defaults = document(db, "settings", "defaults")
        defaults.document = {**defaults.document, "autoAcceptRegistryMappings": False}
        existing = copy.deepcopy(source.assembly)
        assert initial_assembly(db, source.document)["mappings"]["g_tenure"]["status"] == "suggested"
        defaults.document = {**defaults.document, "autoAcceptRegistryMappings": True}
        assert initial_assembly(db, source.document)["mappings"]["g_tenure"]["status"] == "confirmed"
        assert source.assembly == existing
        assembly = copy.deepcopy(source.assembly)
        assembly["mappings"]["g_tenure"]["status"] = "confirmed"
        source.assembly = assembly
        defaults.document = {**defaults.document, "autoAcceptRegistryMappings": False}
    admin = login(client)
    clone = client.post("/v1/contexts/ctx_wfa:clone", headers=admin, json={}).json()
    assert clone["assembly"]["mappings"]["g_tenure"]["status"] == "suggested"
    template = client.post("/v1/contexts", headers=admin, json={"name": "New template instance",
                           "question": "Which rules apply?", "source": "template", "templateId": "ctx_wfa"}).json()
    assert template["assembly"]["mappings"]["g_tenure"]["status"] == "suggested"
    assert working_copy(client, admin)["assembly"]["mappings"]["g_tenure"]["status"] == "confirmed"


def test_retirement_recovers_persisted_intent_and_delivers_only_once(client, monkeypatch):
    admin = login(client)
    monkeypatch.setattr("app.application.lifecycle.httpx.post", lambda *a, **k: httpx.Response(503))
    response = client.post("/v1/contexts/ctx_wfa:retire", headers=admin, json={"reason": "Withdraw this policy"})
    assert response.status_code == 503
    with client.app.state.session_factory() as db:
        assert document(db, "retirements", "ctx_wfa").document["status"] == "pending"
        assert db.get(ContextRecord, "ctx_wfa").live_version == "1.3.0"
    retry = client.post("/v1/contexts/ctx_wfa:retire", headers=admin, json={"reason": "A different retry explanation"})
    assert retry.status_code == 503
    with client.app.state.session_factory() as db:
        assert document(db, "retirements", "ctx_wfa").document["reason"] == "Withdraw this policy"
        assert len(list(db.scalars(select(AuditEvent).where(AuditEvent.action == "retirement.requested")))) == 1
    sent = []
    monkeypatch.setattr("app.application.lifecycle.httpx.post", lambda *a, **k: sent.append(a[0]) or httpx.Response(200))
    for _ in range(2):
        with client.app.state.session_factory.begin() as db:
            assert deliver_retirement(db, client.app.state.settings, "ctx_wfa")["status"] == "delivered"
    assert len(sent) == 1
    with client.app.state.session_factory() as db:
        assert db.get(ContextRecord, "ctx_wfa").live_version is None
        assert all(v.state == "retired" for v in db.scalars(select(VersionRecord).where(VersionRecord.context_id == "ctx_wfa")))
        assert len(list(db.scalars(select(AuditEvent).where(AuditEvent.action == "context.retired")))) == 1


def test_health_counts_connector_error_separately_from_expected_missing_warning(client):
    service = {"Authorization": "Bearer internal-test-token"}
    for status in ("error", "warn"):
        package = package_fixture("run_step_" + status)
        package["steps"] = [{"n": 5, "label": "Fetch data", "req": 4, "ms": 10,
                             "status": status, "detail": "Safe fixture diagnostic"}]
        response = client.post("/v1/runs", headers=service, json={"package": package, "callerId": "usr_admin",
                               "employeeId": "E1042", "mode": "live", "latencyMs": 10})
        assert response.status_code == 201
    metrics = client.get("/v1/health", headers=login(client)).json()["metrics"]
    assert metrics["stepLatency"][0]["errorCount"] == 1
    assert metrics["stepLatency"][0]["warningCount"] == 1


def test_disabled_agents_do_not_enqueue_create_or_clone_workflows(client, monkeypatch):
    from dataclasses import replace

    from fastapi.testclient import TestClient

    from app.main import create_app
    admin = login(client)
    client.patch("/v1/settings", headers=admin, json={"agentsEnabled": False})
    monkeypatch.setenv("WORKFLOWS_ENABLED", "true")
    monkeypatch.setattr("app.workflows.jobs.enqueue", lambda *a, **k: pytest.fail("disabled agents were queued"))
    # Exercise production route selection against the fixture's explicit isolated
    # database; no environment fallback or external worker is involved.
    app = create_app(replace(client.app.state.settings, environment="development"))
    with TestClient(app) as api:
        created = api.post("/v1/contexts", headers=admin, json={"name": "No automatic agents",
                           "question": "Can this be authored manually?", "source": "question"})
        assert created.status_code == 201
        assert api.post("/v1/contexts/ctx_wfa:clone", headers=admin, json={}).status_code == 201
        assert api.post(f"/v1/contexts/{created.json()['id']}/versions/0.1.0/agents/intent:run", headers=admin).status_code == 409
    app.state.engine.dispose()


def test_proposal_changes_are_scoped_revision_checked_and_preserve_original_payload(client):
    admin = login(client)
    detail = working_copy(client, admin)
    base = f"/v1/contexts/ctx_wfa/versions/{detail['version']}"
    proposal = client.post(base + "/agents/intent:run", headers=admin).json()["proposals"][0]
    change = {"revision": detail["assembly"]["revision"], "step": "describe", "patch": {"name": "A human amended name"}}
    forbidden = client.post(f"/v1/proposals/{proposal['id']}:change", headers=admin,
                            json={**change, "patch": {"tests": {"pass": 100}}})
    assert forbidden.status_code == 422
    stale = client.post(f"/v1/proposals/{proposal['id']}:change", headers=admin, json={**change, "revision": 999})
    assert stale.status_code == 409
    asker = login(client, "priya@context.local")
    assert client.post(f"/v1/proposals/{proposal['id']}:change", headers=asker, json=change).status_code == 403
    response = client.post(f"/v1/proposals/{proposal['id']}:change", headers=admin, json=change)
    assert response.status_code == 200, response.text
    assert response.json()["outcome"] == "changed" and response.json()["payload"] == proposal["payload"]
    assert response.json()["amendment"] == change
    saved = client.get("/v1/contexts/ctx_wfa", headers=admin).json()
    assert saved["name"] == "A human amended name" and saved["assembly"]["revision"] == change["revision"] + 1
    assert saved["assembly"]["tests"] is None and not saved["assembly"]["approvals"]
    mappings = client.post(base + "/agents/mapping:run", headers=admin).json()["proposals"]
    mapping = next(item for item in mappings if item["subject"] == "g_vpn")
    changed = client.post(f"/v1/proposals/{mapping['id']}:change", headers=admin, json={"revision": saved["assembly"]["revision"],
                          "step": "data", "patch": {"mappings": {"g_vpn": {"termId": "g_vpn", "status": "confirmed", "target": {"kind": "question"}}}}})
    assert changed.status_code == 200, changed.text
    after = client.get("/v1/contexts/ctx_wfa", headers=admin).json()
    assert after["assembly"]["mappings"]["g_vpn"]["target"] == {"kind": "question"}
    assert set(after["assembly"]["mappings"]) == set(saved["assembly"]["mappings"])


def test_compiled_rule_amendment_keeps_complete_template_and_exact_source(client):
    from app.application.proposal_changes import source_id
    from app.publishing import compile_manifest, load_template
    admin = login(client)
    detail = working_copy(client, admin)
    base = f"/v1/contexts/ctx_wfa/versions/{detail['version']}"
    proposal = next(p for p in client.post(base + "/agents/rule_compiler:run", headers=admin).json()["proposals"]
                    if p["subject"] == "kp_remote_002:R2")
    template = load_template("ctx_wfa")
    rule = copy.deepcopy(next(r for r in template["rules"] if r["id"] == "remote_R2"))
    rule.update(id="R2", source_rule_id="R2", cel="request.abroad_days + remote.days_used <= 30")
    change = {"revision": detail["assembly"]["revision"], "step": "knowledge", "patch": {"compiledRules": [rule]}}
    bad = copy.deepcopy(change)
    bad["patch"]["compiledRules"][0]["kp_version"] = "1.4"
    assert client.post(f"/v1/proposals/{proposal['id']}:change", headers=admin, json=bad).status_code == 422
    result = client.post(f"/v1/proposals/{proposal['id']}:change", headers=admin, json=change)
    assert result.status_code == 200, result.text
    assert result.json()["amendment"]["patch"]["compiledRules"][0]["id"] == "remote_R2"
    with client.app.state.session_factory.begin() as db:
        version = db.get(VersionRecord, f"ctx_wfa@{detail['version']}")
        assembly = copy.deepcopy(version.assembly)
        assembly["confirmedRules"] = [f"{r['kp']}:{source_id(r)}" for r in template["rules"]]
        for mapping in assembly["mappings"].values():
            if mapping["target"]["kind"] != "none":
                mapping["status"] = "confirmed"
        assembly["accessGrants"] = {"dp_device": {"test": "granted"}}
        version.assembly = assembly
        manifest = compile_manifest(db, version, client.app.state.settings, "test")
        assert len(manifest["rules"]) == len(template["rules"]) == 6
        assert manifest["conditions"] == template["conditions"]
        assert len(manifest["conditions"]) >= 2
        assert manifest["intent"]["input_schema"] == template["intent"]["input_schema"]
        assert len(manifest["bindings"]) == len(template["bindings"])
        assert manifest["relationships"] == template["relationships"] and manifest["chains"] == template["chains"]
        assert next(r for r in manifest["rules"] if r["id"] == "remote_R2")["cel"] == rule["cel"]


def test_owner_can_withdraw_orphaned_review_without_erasing_test_evidence(client):
    admin = login(client)
    detail = working_copy(client, admin)
    with client.app.state.session_factory.begin() as db:
        version = db.get(VersionRecord, f"ctx_wfa@{detail['version']}")
        evidence = {"pass": 0, "total": 0, "results": [], "coverage": {"complete": False, "rules": {}, "outcomes": {}},
                    "artifactHash": artifact_hash(version)}
        version.state = "in_review"
        version.assembly = {**version.assembly, "tests": evidence, "submitted": False, "approvals": []}
    base = f"/v1/contexts/ctx_wfa/versions/{detail['version']}:withdraw"
    reviewer = login(client, "reviewer@context.local")
    assert client.post(base, headers=reviewer, json={"reason": "No owner rights"}).status_code == 403
    assert client.post(base, headers=admin, json={"reason": ""}).status_code == 422
    response = client.post(base, headers=admin, json={"reason": "Reassign the unavailable reviewer"})
    assert response.status_code == 200
    assert response.json()["state"] == "draft"
    assert response.json()["assembly"]["tests"] == evidence
    with client.app.state.session_factory.begin() as db:
        from app.application.contexts import put_document
        version = db.get(VersionRecord, f"ctx_wfa@{detail['version']}")
        version.state = "in_review"
        put_document(db, "publications", f"ctx_wfa@{version.version}", {"status": "pending"}, "HR", "usr_owner")
    blocked = client.post(base, headers=admin, json={"reason": "Too late to withdraw accepted activation"})
    assert blocked.status_code == 409 and blocked.json()["code"] == "publication_in_progress"


def test_template_byte_changes_invalidate_queued_tests_saved_evidence_and_approvals(client, monkeypatch, tmp_path):
    import json

    from fastapi import HTTPException

    from app.application.contexts import readiness
    from app.application.test_execution import run_examples
    from app.config import ROOT
    admin = login(client)
    detail = working_copy(client, admin)
    template = json.loads((ROOT / "services/orchestrator/manifests/ctx_wfa.source.json").read_text())
    path = tmp_path / "ctx_wfa.source.json"
    path.write_text(json.dumps(template))
    monkeypatch.setenv("MANIFEST_TEMPLATE_DIR", str(tmp_path))
    with client.app.state.session_factory.begin() as db:
        version = db.get(VersionRecord, f"ctx_wfa@{detail['version']}")
        before = artifact_hash(version)
        evidence = {"pass": 0, "total": 0, "results": [], "coverage": {"complete": False, "rules": {}, "outcomes": {}}, "artifactHash": before}
        approval = {"id": "ap_template", "contextId": "ctx_wfa", "version": version.version,
                    "approverId": "usr_owner", "approverName": "Context owner", "role": "context_owner",
                    "scope": ["ctx_wfa"], "result": "pending", "artifactHash": before}
        version.assembly = {**version.assembly, "tests": evidence, "submitted": True, "approvals": [approval]}
        template["rules"][0]["cel"] += " && true"
        path.write_text(json.dumps(template))
        assert artifact_hash(version) != before
        assert any(item["id"] == "tests" for item in readiness(db, db.get(ContextRecord, "ctx_wfa"), version)["blockers"])
    with pytest.raises(HTTPException) as failure:
        run_examples(client.app.state.session_factory, client.app.state.settings, "usr_admin", "ctx_wfa", detail["version"], expected_hash=before)
    assert failure.value.status_code == 409
    with client.app.state.session_factory.begin() as db:
        db.get(VersionRecord, f"ctx_wfa@{detail['version']}").state = "in_review"
    stale = client.post("/v1/approvals/ap_template:decide", headers=login(client, "owner@context.local"), json={"result": "approved"})
    assert stale.status_code == 409 and stale.json()["code"] == "approval_stale"


def test_policy_anchor_survives_lifecycle_changes_and_blocks_tamper_or_unknown_legacy(client):
    import jwt
    from fastapi import HTTPException

    from app.application.knowledge import anchored_payload, capture_anchor
    from app.publishing import compile_manifest
    from app.seed import seed
    admin = login(client)
    detail = working_copy(client, admin)
    client.patch("/v1/settings", headers=admin, json={"egressEnabled": True})
    with client.app.state.session_factory() as db:
        original, digest = anchored_payload(db, "kp_remote_002", "1.3")
        original = copy.deepcopy(original)
    for event_type, data in [("kp.review_by.changed", {"review_by": "2027-09-01"}), ("kp.version.retired", {})]:
        event = {"specversion": "1.0", "id": "audit_" + event_type, "type": event_type, "source": "helio-kp",
                 "time": "2026-12-02T12:00:00Z", "data": {"kp_id": "kp_remote_002", "version": "1.3", **data}}
        signature = jwt.encode(event, client.app.state.test_private_key, algorithm="EdDSA", headers={"kid": "local-egress"})
        response = client.post("/v1/egress/events", json=event, headers={"x-signature": signature})
        assert response.status_code == 202 and response.json()["status"] == "applied", response.text
        with client.app.state.session_factory() as db:
            payload, current_digest = anchored_payload(db, "kp_remote_002", "1.3")
            assert payload == original and current_digest == digest
        with client.app.state.session_factory.begin() as db:
            version = db.get(VersionRecord, f"ctx_wfa@{detail['version']}")
            assembly = copy.deepcopy(version.assembly)
            for mapping in assembly["mappings"].values():
                if mapping["target"]["kind"] != "none":
                    mapping["status"] = "confirmed"
            assembly["accessGrants"] = {"dp_device": {"test": "granted"}}
            version.assembly = assembly
            if event_type == "kp.review_by.changed":
                compiled = compile_manifest(db, version, client.app.state.settings, "test")
                assert next(pin for pin in compiled["knowledge_pins"] if pin["kp_id"] == "kp_remote_002")["payload_hash"] == digest
                source = next(rule for rule in original["rules"] if rule["id"] == "R2")
                assert next(rule for rule in compiled["rules"] if rule["source_rule_id"] == "R2")["text"] == source["then"]
            else:
                with pytest.raises(HTTPException) as retired:
                    compile_manifest(db, version, client.app.state.settings, "test")
                assert retired.value.detail["code"] == "pinned_snapshot_unavailable"
    with client.app.state.session_factory.begin() as db:
        tampered = {**original, "name": "Forged source"}
        with pytest.raises(HTTPException) as failure:
            capture_anchor(db, tampered, "HR", "usr_reviewer", origin="seed")
        assert failure.value.status_code == 409
        # Explicit seed cannot infer the old original after lifecycle metadata changed.
        db.delete(document(db, "kpAnchors", "kp_remote_002@1.3"))
        snapshot = document(db, "kpVersions", "kp_remote_002@1.3")
        snapshot.document = {**snapshot.document, "state": "live"}
    seed(client.app.state.settings)
    with client.app.state.session_factory() as db:
        with pytest.raises(HTTPException) as missing:
            anchored_payload(db, "kp_remote_002", "1.3")
        assert missing.value.detail["code"] == "provenance_anchor_missing"
        with pytest.raises(HTTPException) as blocked:
            compile_manifest(db, db.get(VersionRecord, f"ctx_wfa@{detail['version']}"), client.app.state.settings, "test")
        assert blocked.value.detail["code"] == "provenance_anchor_missing"


def test_rule_coverage_keeps_policy_versions_and_exception_predicates_separate():
    from fastapi import HTTPException

    from app.application.test_execution import coverage_identity
    manifest = {"rules": [{"kp": "kp_policy", "kp_version": "1.3", "id": "R5", "source_rule_id": "R5"},
                           {"kp": "kp_policy", "kp_version": "1.3", "id": "E_R5", "source_rule_id": "R5"}]}
    parent = {"kp": "kp_policy", "kp_version": "1.3", "id": "R5", "source_rule_id": "R5"}
    child = {**parent, "kp_version": "1.4"}
    exception = {**parent, "id": "E_R5"}
    assert len({coverage_identity(rule, manifest) for rule in [parent, child, exception]}) == 3
    assert coverage_identity({"kp": "kp_policy", "id": "R5"}, manifest) == "kp_policy@1.3#R5"
    assert coverage_identity({"kp": "kp_policy@1.4", "id": "R5"}, manifest) == "kp_policy@1.4#R5"
    with pytest.raises(HTTPException):
        coverage_identity({**parent, "source_rule_id": "R6"}, manifest)
    with pytest.raises(HTTPException):
        coverage_identity({"kp": "kp_policy", "id": "child_only"}, manifest)


def test_malformed_public_commands_fail_without_audit_or_intent_mutations(client):
    admin = login(client)
    detail = working_copy(client, admin)
    base = f"/v1/contexts/ctx_wfa/versions/{detail['version']}"
    cases = [
        ("POST", "/v1/contexts/ctx_wfa:retire", {"reason": 123}),
        ("POST", "/v1/contexts/ctx_wfa:retire", {"reason": "x" * 2001}),
        ("POST", "/v1/contexts/ctx_wfa:retire", {"reason": "Valid reason", "unknown": True}),
        ("POST", "/v1/contexts/ctx_wfa:clone", {"name": 123}),
        ("POST", "/v1/contexts/ctx_wfa:clone", {"name": None}),
        ("POST", "/v1/contexts/ctx_wfa:clone", {"version": {}}),
        ("POST", base + ":upgrade", {"kpId": "kp_remote_002", "version": "1.4", "reason": []}),
        ("POST", base + ":upgrade", {"kpId": {}, "version": "1.4", "reason": "Valid reason"}),
        ("POST", base + ":withdraw", {"reason": 123}),
        ("POST", "/v1/approvals/not_found:decide", {"result": {}}),
        ("POST", "/v1/approvals/not_found:decide", {"result": "approved", "comment": 123}),
        ("POST", "/v1/approvals/not_found:decide", {"result": "approved", "comment": "x" * 2001}),
        ("POST", "/v1/approvals/not_found:decide", {"result": "approved", "unknown": True}),
        ("POST", base + "/access/dp_device:decide", {"env": {}, "result": "granted", "reason": "Valid reason"}),
        ("POST", base + "/access/dp_device:decide", {"env": "test", "result": "granted", "reason": 123}),
        ("POST", "/v1/exceptions/not_found:assign", {"ownerId": {}, "reason": "Valid reason"}),
        ("POST", "/v1/exceptions/not_found:resolve", {"runId": [], "reason": "Valid reason"}),
        ("POST", "/v1/feedback/not_found:resolve", {"reason": 123}),
        ("PUT", base + "/bindings", {"bindings": [False]}),
        ("PUT", base + "/bindings", {"bindings": [{"termId": [], "target": {"kind": "none"}, "status": "unmapped"}]}),
        ("PATCH", base + "/logic", {"patch": {"conflict": "none", "reason": 123}}),
        ("PATCH", base + "/logic", {"patch": {"order": {"R1": True}}}),
        ("PATCH", base + "/knowledge", {"patch": {"compiledRules": {}}}),
        ("PATCH", base + "/describe", {"patch": {"sampleQuestions": {"one": "question"}}}),
    ]
    def persisted_state():
        with client.app.state.session_factory() as db:
            version = db.get(VersionRecord, f"ctx_wfa@{detail['version']}")
            return (db.scalar(select(func.count(AuditEvent.id))), db.scalar(select(func.count(DocumentRecord.id))),
                    copy.deepcopy(version.assembly), copy.deepcopy(version.document), version.state)
    before = persisted_state()
    for method, path, body in cases:
        response = client.request(method, path, headers=admin, json=body)
        assert response.status_code == 422, (method, path, response.status_code)
        assert persisted_state() == before
    for body in [{"package": {}, "callerId": [], "employeeId": "E1042"},
                 {"package": {}, "callerId": "usr_admin", "employeeId": "E1042", "mode": {}},
                 {"package": {}, "callerId": "usr_admin", "employeeId": "E1042", "unknown": True}]:
        assert client.post("/v1/runs", headers={"Authorization": "Bearer internal-test-token"}, json=body).status_code == 422
        assert persisted_state() == before
