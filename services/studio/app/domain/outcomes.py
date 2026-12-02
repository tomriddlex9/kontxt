"""Comparison and coverage rules for every governed Context output type."""

import json
from collections import Counter
from decimal import Decimal
from typing import Any


def normalized(value: Any) -> Any:
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return {"number": str(Decimal(str(value)).normalize())}
    return value


def outcome_key(outcome_type: str, value: Any, status: str = "answered", unit: str | None = None) -> str:
    return json.dumps(
        {"type": outcome_type, "status": status, "value": normalized(value), **({"unit": unit} if unit is not None else {})},
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )


def outcome_status(outcome: dict[str, Any]) -> str:
    return str(outcome.get("status", "cant_decide" if outcome.get("value") == "cant_decide" else "answered"))


def compare(expected: Any, actual: Any, expected_status: str | None = None, actual_status: str = "answered") -> bool:
    return bool(normalized(expected) == normalized(actual)) and (
        expected_status is None or expected_status == actual_status
    )


def coverage_complete(manifest: dict[str, Any], results: list[dict[str, Any]], rule_coverage: dict[str, set[str]]) -> tuple[bool, dict[str, int]]:
    counters: Counter[str] = Counter()
    classes: Counter[str] = Counter()
    expected_keys: set[str] = set()
    outcome_type = manifest["intent"]["outcome_type"]
    for result in results:
        status = result.get("actualStatus", "answered")
        counters[outcome_key(outcome_type, result["actual"], status, result.get("actualUnit"))] += 1
        classes[status] += 1
        expected_status = result.get(
            "expectedStatus", "cant_decide" if result["expected"] == "cant_decide" else "answered"
        )
        expected_keys.add(outcome_key(outcome_type, result["expected"], expected_status, result.get("expectedUnit")))
    all_rules = all({"met", "not_met"} <= rule_coverage[f"{rule['kp']}@{rule['kp_version']}#{rule['id']}"]
                    for rule in manifest["rules"])
    if outcome_type == "eligibility":
        values = {"yes", "yes_with_conditions", "no", "cant_decide"}
        if manifest.get("conditions") and all(
            not condition.get("when") for condition in manifest["conditions"]
        ):
            values.discard("yes")
        if not manifest.get("conditions"):
            values.discard("yes_with_conditions")
        if not manifest.get("data_products") and not manifest.get("chains"):
            values.discard("cant_decide")
        required = {
            outcome_key(outcome_type, value, "cant_decide" if value == "cant_decide" else "answered")
            for value in values
        }
        outcomes_covered = all(counters[key] >= 2 for key in required | expected_keys)
    else:
        statuses = {"answered", "not_applicable"}
        if manifest.get("data_products") or manifest.get("chains"):
            statuses.add("cant_decide")
        outcomes_covered = all(classes[status] >= 2 for status in statuses) and all(
            counters[key] >= 2 for key in expected_keys
        )
    return all_rules and outcomes_covered, dict(counters)
