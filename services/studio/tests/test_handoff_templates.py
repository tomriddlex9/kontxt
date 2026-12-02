"""Known handoff reuse is an exact local authoring profile, never test evidence."""
import copy
import json
from dataclasses import replace

from test_studio import login

from app.application.templates import match_handoff_template

pytest_plugins = ["test_studio"]


def test_handoff_profiles_require_exact_pin_versions_rules_domain_and_local_environment(client):
    settings = client.app.state.settings
    payload = json.loads(settings.seed_path.read_text())
    for template_id, count in [("ctx_wfa", 11), ("ctx_pl_elig", 7)]:
        original = next(context for context in payload["contexts"] if context["id"] == template_id)
        pins = copy.deepcopy(original["pins"])
        pins.reverse()
        for pin in pins:
            pin["ruleIds"].reverse()
        matched = match_handoff_template(settings, pins, original["domain"])
        assert matched["templateId"] == template_id and len(matched["examples"]) == count
        assert matched["dataProducts"] == original["dataProducts"]
        assert set(matched) == {"templateId", "dataProducts", "examples"}
        assert match_handoff_template(settings, pins, "Finance") is None
        assert match_handoff_template(replace(settings, environment="production"), pins, original["domain"]) is None
        changed = copy.deepcopy(pins)
        changed[0]["version"] = "999.0"
        assert match_handoff_template(settings, changed, original["domain"]) is None
        changed = copy.deepcopy(pins)
        changed[0]["ruleIds"] = changed[0]["ruleIds"][:-1]
        assert match_handoff_template(settings, changed, original["domain"]) is None
        assert match_handoff_template(settings, pins + [pins[0]], original["domain"]) is None
    assert match_handoff_template(settings, [], "HR") is None
    assert match_handoff_template(settings, [{"kpId": [], "version": "1", "ruleIds": []}], "HR") is None
    # A read does not create Contexts, grant access or mark examples as executed.
    assert client.get("/v1/contexts", headers=login(client)).status_code == 200
