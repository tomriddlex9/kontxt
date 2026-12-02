"""Bounded human amendments use the same domain commands as manual Assembly edits."""
import copy

from sqlalchemy.orm import Session

from app.application.contexts import check_revision, update_step
from app.auth import fail
from app.contracts import validate
from app.db import ContextRecord, User, VersionRecord
from app.publishing import load_template
from app.types import JsonObject


def source_id(rule: JsonObject) -> str:
    return str(rule.get("source_rule_id") or rule["id"].removeprefix("remote_").removeprefix("device_"))


def amend_proposal(db: Session, row: ContextRecord, version: VersionRecord, actor: User, proposal: JsonObject, amendment: JsonObject) -> JsonObject:
    amendment = copy.deepcopy(validate("ProposalChange", amendment))
    check_revision(version, amendment["revision"])
    payload, patch, step = proposal["payload"], amendment["patch"], amendment["step"]
    if not patch:
        fail(422, "proposal_change_required", "Provide an amendment before saving this proposal")
    if payload.get("step"):
        if step != payload["step"] or set(patch) - set(payload["patch"]):
            fail(422, "proposal_change_scope", "Amend only fields in this step's original proposal")
        applied = patch
    elif payload.get("kind") == "mapping":
        mappings = patch.get("mappings")
        if step != "data" or set(patch) != {"mappings"} or not isinstance(mappings, dict) or set(mappings) != {proposal["subject"]}:
            fail(422, "proposal_change_scope", "Amend only this proposal's mapped term")
        applied = {"mappings": {**version.assembly.get("mappings", {}), **mappings}}
    elif payload.get("kind") == "compiled_rule":
        rules = patch.get("compiledRules")
        if step != "knowledge" or set(patch) != {"compiledRules"} or not isinstance(rules, list) or len(rules) != 1:
            fail(422, "proposal_change_scope", "Amend exactly one source-backed compiled rule")
        candidate = copy.deepcopy(validate("ManifestRule", rules[0]))
        source = payload["source"]
        if (candidate["kp"], candidate["kp_version"], source_id(candidate)) != (source["kpId"], source["version"], source["ruleId"]):
            fail(422, "proposal_source_mismatch", "The amended CEL must retain this exact policy version and source rule")
        pin = next((pin for pin in version.document["pins"] if pin["kpId"] == source["kpId"]), None)
        if not pin or pin["version"] != source["version"] or source["ruleId"] not in pin["ruleIds"]:
            fail(409, "proposal_source_stale", "The policy pin changed. Generate a new proposal for the selected source")
        steps = version.assembly.get("steps", {})
        existing = steps.get("knowledge", {}).get("compiledRules")
        template = None
        if existing is None:
            template_id = steps.get("describe", {}).get("templateId", row.id)
            template = load_template(template_id)
            existing = template["rules"]
        merged = copy.deepcopy(existing)
        index = next((i for i, rule in enumerate(merged) if rule["kp"] == source["kpId"] and source_id(rule) == source["ruleId"]), None)
        candidate["source_rule_id"] = source["ruleId"]
        if index is not None:
            candidate["id"] = merged[index]["id"]
            merged[index] = candidate
        else:
            if any(rule["id"] == candidate["id"] for rule in merged):
                fail(422, "duplicate_rule_id", "Use a unique executable rule id for this source rule")
            merged.append(candidate)
        applied = {"compiledRules": merged,
                   "confirmedRules": sorted(set(version.assembly.get("confirmedRules", [])) | {proposal["subject"]})}
        amendment["patch"] = {"compiledRules": [candidate]}
    else:
        fail(422, "proposal_not_editable", "This metadata proposal can be acknowledged or rejected; it has no editable Assembly artifact")
    update_step(db, row, version, actor, step, applied, amendment["revision"])
    return amendment
