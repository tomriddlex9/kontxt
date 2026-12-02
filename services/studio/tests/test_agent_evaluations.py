"""Semantic goldens for the nine explicitly local, deterministic agent adapters."""
import copy
import hashlib
import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator
from sqlalchemy import select
from test_studio import login, working_copy

from app.agents.development import NAMES
from app.contracts import validate
from app.db import ContextRecord, DocumentRecord, RunRecord, VersionRecord

pytest_plugins = ["test_studio"]
EVALS = Path(__file__).resolve().parents[1] / "evals"
DATASET = json.loads((EVALS / "agent-proposals.json").read_text())


def test_evaluation_dataset_validates_and_covers_every_local_adapter():
    schema = json.loads((EVALS / "agent-proposals.schema.json").read_text())
    Draft202012Validator.check_schema(schema)
    Draft202012Validator(schema).validate(DATASET)
    assert {case["agent"] for case in DATASET["cases"]} == NAMES
    assert len({case["id"] for case in DATASET["cases"]}) == len(DATASET["cases"])


def accepted_authority(client):
    """Capture actual authority, excluding only the proposal storage being tested."""
    def fingerprint(value):
        # A failure must report changed authority, never dump catalog samples or
        # retained business values into test/CI logs.
        return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()

    with client.app.state.session_factory() as db:
        versions = []
        for row in db.scalars(select(VersionRecord).order_by(VersionRecord.id)):
            assembly = copy.deepcopy(row.assembly)
            assembly.pop("proposals", None)
            versions.append((row.id, row.state, row.revision, fingerprint(row.document),
                             fingerprint(row.manifest), fingerprint(assembly)))
        contexts = [(row.id, row.owner_id, row.current_version, row.live_version,
                     fingerprint(row.document)) for row in db.scalars(
                         select(ContextRecord).order_by(ContextRecord.id))]
        documents = [(row.id, row.kind, row.domain, row.owner_id, fingerprint(row.document)) for row in db.scalars(
            select(DocumentRecord).where(DocumentRecord.kind != "operational_proposals")
            .order_by(DocumentRecord.id))]
        runs = [(row.id, fingerprint(row.document)) for row in db.scalars(
            select(RunRecord).order_by(RunRecord.id))]
        return {"contexts": contexts, "versions": versions, "documents": documents, "runs": runs}


def setup_evaluation(client, case):
    setup = case.get("setup", {})
    with client.app.state.session_factory.begin() as db:
        for key in setup.get("remove_mirrors", []):
            mirror = db.get(DocumentRecord, "kpVersions:" + key)
            assert mirror is not None, "The missing-mirror regression requires an existing exact mirror"
            # The other version remains available, making accidental substitution observable.
            assert db.get(DocumentRecord, "kpVersions:kp_remote_002@1.4") is not None
            db.delete(mirror)
        for value in setup.get("exception_cases", []):
            document = {**value, "ownerId": None, "firstSeen": "2026-12-01T00:00:00Z",
                        "lastSeen": "2026-12-01T00:00:00Z", "lastRunId": "run_synthetic_eval"}
            validate("ExceptionCase", document)
            db.add(DocumentRecord(id="exceptions:" + value["id"], kind="exceptions",
                                  object_id=value["id"], domain="HR", document=document))
        for value in setup.get("feedback", []):
            document = {**value, "runId": "run_synthetic_eval", "submittedBy": "u_owner"}
            db.add(DocumentRecord(id="feedback:" + value["id"], kind="feedback",
                                  object_id=value["id"], domain="HR", document=document))


def at_path(value, path):
    for key in path.split("/"):
        value = value[key]
    return value


@pytest.mark.parametrize("case", DATASET["cases"], ids=lambda case: case["id"])
def test_dataset_proposals_match_authored_semantics_without_acquiring_authority(request, case):
    client = request.getfixturevalue("client")
    headers = login(client)
    initial = working_copy(client, headers, DATASET["contextId"], DATASET["sourceVersion"])
    setup_evaluation(client, case)
    authority = accepted_authority(client)
    base = f"/v1/contexts/{initial['id']}/versions/{initial['version']}"
    response = client.post(base + f"/agents/{case['agent']}:run", headers=headers)
    assert response.status_code == 202
    assert response.json()["adapter"] == DATASET["adapter"]
    proposals = response.json()["proposals"]
    assert proposals, "An empty response cannot satisfy a proposal evaluation"
    for proposal in proposals:
        validate("Proposal", proposal)
        assert proposal["agent"] == case["agent"] and proposal["outcome"] == "open"
        assert proposal["reason"].startswith("Deterministic development adapter:")
    assert not set(case.get("forbidden_subjects", [])) & {p["subject"] for p in proposals}
    encoded = json.dumps(proposals, sort_keys=True)
    assert not any(fragment in encoded for fragment in case.get("forbidden_output_fragments", []))
    for expected in case["assertions"]:
        selected = [p for p in proposals if p["subject"] == expected["subject"]] if "subject" in expected else proposals
        assert len(selected) == 1, "Evaluation must select exactly one independently observable proposal"
        actual = at_path(selected[0], expected["path"])
        operation = expected["op"]
        if operation == "same_as_snapshot":
            assert actual == at_path(initial, expected["snapshot"])
        elif operation == "min_items":
            assert len(actual) >= expected["value"]
        elif operation == "unordered_equal":
            assert sorted(json.dumps(item, sort_keys=True) for item in actual) == sorted(
                json.dumps(item, sort_keys=True) for item in expected["value"])
        else:
            assert operation == "equal" and actual == expected["value"]
    # Producing a proposal may append proposals/events/audit. It cannot confirm
    # mappings/rules, alter a draft, create approvals, publish or fabricate runs.
    assert accepted_authority(client) == authority


def test_authored_proposal_goldens_preserve_pins_and_require_human_action(request):
    client = request.getfixturevalue("client")
    headers = login(client)
    detail = working_copy(client,headers)
    base = f"/v1/contexts/ctx_wfa/versions/{detail['version']}"
    initial = copy.deepcopy(detail)
    proposals = {}
    for agent in ["intake","intent","knowledge","rule_compiler","mapping","logic","test","review","triage"]:
        response = client.post(base+f"/agents/{agent}:run",headers=headers)
        assert response.status_code == 202
        proposals[agent] = response.json()["proposals"]
        assert all(item["agent"]==agent and item["outcome"]=="open" for item in proposals[agent])
        assert all(item["reason"].startswith("Deterministic development adapter:") for item in proposals[agent])
    assert {p["subject"] for p in proposals["intake"]} >= {"g_vpn","g_tenure"}
    intent = proposals["intent"][0]["payload"]
    assert intent["patch"]["question"] == initial["question"]
    assert len(intent["patch"]["sampleQuestions"]) >= 3
    assert proposals["knowledge"][0]["payload"]["patch"]["pins"] == initial["pins"]
    historical = next(p for p in proposals["rule_compiler"] if p["subject"]=="kp_remote_002:R2")
    assert historical["payload"]["source"]["version"] == "1.3"
    assert historical["payload"]["cel"] == "remote.days_used + request.abroad_days <= 30"
    vpn = next(p for p in proposals["mapping"] if p["subject"]=="g_vpn")
    assert vpn["payload"]["mapping"]["target"] == {"kind":"field","fieldId":"device.device.vpn_enrolled"}
    assert proposals["logic"][0]["payload"]["step"] == "logic"
    assert proposals["test"][0]["payload"]["patch"]["examples"] == initial["assembly"]["examples"]
    assert proposals["review"][0]["payload"]["summary"]["requiresHumanApproval"] is True
    triage = proposals["triage"][0]["payload"]
    assert triage["missingGroups"] == [] and triage["feedbackCount"] == 0
    after = client.get('/v1/contexts/ctx_wfa',headers=headers).json()
    for key in ["confirmedRules","mappings","tests","approvals","submitted"]:
        assert after["assembly"][key] == initial["assembly"][key]
    assert after["state"] == "draft"
