"""Authored local example candidates. These never count as executed test evidence."""
import copy
import json

from app.config import Settings
from app.contracts import validate
from app.types import JsonObject


def authored_examples(settings: Settings, template_id: str) -> list[JsonObject]:
    if settings.environment not in {"development", "test"}:
        return []
    try:
        payload: JsonObject = json.loads(settings.seed_path.read_text())
    except (OSError, ValueError):
        return []
    examples: list[JsonObject] = copy.deepcopy(payload.get("examples", {}).get(template_id, []))
    for example in examples:
        validate("Example", example)
    return examples


def match_handoff_template(settings: Settings, pins: object, domain: str) -> JsonObject | None:
    """Only an exact, local, authored profile may supply a handoff baseline."""
    if settings.environment not in {"development", "test"}:
        return None

    def identity(items: object) -> dict[str, tuple[str, frozenset[str]]] | None:
        if not isinstance(items, list):
            return None
        result: dict[str, tuple[str, frozenset[str]]] = {}
        for item in items:
            if not isinstance(item, dict) or not isinstance(item.get("kpId"), str) or not isinstance(item.get("version"), str):
                return None
            rules = item.get("ruleIds")
            if not isinstance(rules, list) or not all(isinstance(rule, str) for rule in rules) or item["kpId"] in result:
                return None
            result[item["kpId"]] = (item["version"], frozenset(rules))
        return result

    selected = identity(pins)
    if not selected:
        return None
    try:
        payload = json.loads(settings.seed_path.read_text())
    except (OSError, ValueError):
        return None
    for candidate in payload.get("contexts", []):
        if candidate.get("id") not in {"ctx_wfa", "ctx_pl_elig"} or candidate.get("domain") != domain:
            continue
        if identity(candidate.get("pins")) != selected:
            continue
        validate("Context", candidate)
        examples = copy.deepcopy(payload.get("examples", {}).get(candidate["id"], []))
        for example in examples:
            validate("Example", example)
        return {"templateId": candidate["id"], "dataProducts": copy.deepcopy(candidate["dataProducts"]),
                "examples": examples}
    return None
