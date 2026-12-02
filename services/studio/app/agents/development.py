"""All nine deterministic local adapters. These are labelled proposals, never model claims.

They operate on mirrored policy/catalog metadata and authored examples. They
neither read production data nor accept proposals, approve or publish Contexts.
"""
import copy

from sqlalchemy.orm import Session

from app.application.contexts import docs, document, identity, terms_for, update_step
from app.auth import fail
from app.db import ContextRecord, User, VersionRecord
from app.types import JsonObject

NAMES = {"intake", "intent", "knowledge", "rule_compiler", "mapping", "logic", "test", "review", "triage"}


def propose(agent: str, db: Session, row: ContextRecord, v: VersionRecord) -> list[JsonObject]:
    if agent not in NAMES:
        fail(404, "agent_not_found", "Choose one of the nine registered Assembly agents")
    value = v.document

    def proposal(subject: str, payload: JsonObject, reason: str, confidence: str = "medium") -> JsonObject:
        return {"id": identity("prop_"), "agent": agent, "subject": subject, "payload": payload,
                "reason": "Deterministic development adapter: " + reason,
                "confidence": confidence, "outcome": "open"}

    terms = terms_for(db, value)
    if agent == "intake":
        return [proposal(t["id"], {"kind": "glossary", "term": t},
                         "the term is explicitly linked to a pinned Knowledge Product") for t in terms]
    if agent == "intent":
        questions = [value["question"], "Which conditions apply to this request?",
                     "Which missing facts would prevent an answer?"]
        return [proposal(row.id, {"step": "describe", "patch": {"name": value["name"], "question": value["question"],
                         "sampleQuestions": questions, "describeAccepted": True}},
                         "reuses the supplied question and asks for explicit human confirmation")]
    if agent == "knowledge":
        return [proposal(row.id, {"step": "knowledge", "patch": {"pins": copy.deepcopy(value["pins"])}},
                         "preserves the explicitly selected exact policy versions; it does not infer relevance")]
    if agent == "rule_compiler":
        output = []
        for pin in value["pins"]:
            snapshot = document(db, "kpVersions", f"{pin['kpId']}@{pin['version']}")
            if not snapshot:
                output.append(proposal(pin["kpId"], {"kind": "compilation_required", "source": pin},
                                       "the exact pinned snapshot is unavailable; no newer rules were substituted", "low"))
                continue
            from app.application.knowledge import anchored_payload
            original, _ = anchored_payload(db, pin["kpId"], pin["version"])
            for rule in original.get("rules", []):
                if rule["id"] not in pin["ruleIds"]:
                    continue
                key = f"{pin['kpId']}:{rule['id']}"
                if rule.get("cel"):
                    output.append(proposal(key, {"kind": "compiled_rule", "cel": rule["cel"],
                                           "source": {"kpId": pin["kpId"], "version": pin["version"], "ruleId": rule["id"]}},
                                           "reuses an authored CEL candidate; accepting confirms the source sentence, not generated code"))
                else:
                    output.append(proposal(key, {"kind": "compilation_required", "source": rule["then"]},
                                           "no authored CEL exists; a human or approved compiler must supply it", "low"))
        return output
    if agent == "mapping":
        return [proposal(t["id"], {"kind": "mapping", "mapping": {"termId": t["id"], "target": t["target"],
                         "status": "confirmed" if t["status"] == "confirmed" else "suggested"}},
                         t["reason"], "high" if t["status"] == "confirmed" else "low") for t in terms]
    if agent == "logic":
        return [proposal(row.id, {"step": "logic", "patch": {"chainAccepted": True}},
                         "retains authored runtime order; unresolved policy conflicts still need a named precedence and reason")]
    if agent == "test":
        return [proposal(row.id, {"step": "test", "patch": {"examples": copy.deepcopy(v.assembly.get("examples", []))}},
                         "reuses authored boundary and missing-data examples; only the Orchestrator can execute them")]
    if agent == "review":
        return [proposal(row.id, {"kind": "review_summary", "summary": {
            "context": value["name"], "policies": value["pins"], "dataProducts": value["dataProducts"],
            "tests": v.assembly.get("tests"), "requiresHumanApproval": True}},
            "summarizes the exact pinned draft and current test evidence for scoped approvers")]
    cases = [case for case in docs(db, "exceptions") if case["contextId"] == row.id and case["status"] != "fixed"]
    feedback = [item for item in docs(db, "feedback") if item["contextId"] == row.id and item["status"] == "open"]
    groups: dict[tuple[str, str], JsonObject] = {}
    for case in cases:
        group_key = (case["fact"], case["owner"])
        group = groups.setdefault(group_key, {"fact": case["fact"], "owner": case["owner"], "count": 0, "caseIds": []})
        group["count"] += case["count"]
        group["caseIds"].append(case["id"])
    return [proposal(row.id, {"kind": "triage_summary", "contextId": row.id,
                     "unmappedTerms": [t["id"] for t in terms if t["status"] == "unmapped"],
                     "missingGroups": list(groups.values()), "feedbackCount": len(feedback),
                     "feedbackIds": [item["id"] for item in feedback]},
                     "groups recorded missing-fact cases and owner feedback without reading employee fact values")]


def accept_proposal(db: Session, row: ContextRecord, v: VersionRecord, user: User, proposal: JsonObject) -> None:
    payload = proposal["payload"]
    if payload.get("step"):
        update_step(db, row, v, user, payload["step"], payload["patch"], v.revision)
    elif payload.get("kind") == "mapping":
        mapping = copy.deepcopy(payload["mapping"])
        if mapping["target"]["kind"] == "none":
            fail(422, "mapping_required", "Choose a source before accepting this unmapped proposal")
        mapping["status"] = "confirmed"
        mappings = {**v.assembly["mappings"], mapping["termId"]: mapping}
        update_step(db, row, v, user, "data", {"mappings": mappings}, v.revision)
    elif payload.get("kind") == "compiled_rule":
        confirmed = sorted(set(v.assembly.get("confirmedRules", [])) | {proposal["subject"]})
        update_step(db, row, v, user, "knowledge", {"confirmedRules": confirmed}, v.revision)
    elif payload.get("kind") == "compilation_required":
        fail(422, "compilation_required", "Supply and test an exact CEL expression before confirming this rule")
    elif payload.get("kind") == "triage_summary":
        from app.application.notifications import add_inbox
        add_inbox(db, row.owner_id, row.domain, "review", "Review grouped operational feedback",
                  f"{len(payload.get('missingGroups', []))} missing-fact causes and {payload.get('feedbackCount', 0)} feedback items need review",
                  "/inbox")
    # Glossary/review/triage proposals acknowledge metadata. They cannot alter
    # readiness gates or grant themselves permissions.
