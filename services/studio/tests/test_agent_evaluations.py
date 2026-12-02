"""Semantic goldens for the nine explicitly local, deterministic agent adapters."""
import copy

from test_studio import login, working_copy

pytest_plugins = ["test_studio"]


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
