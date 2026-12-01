"""Versioned Context use cases. Server-side gates own readiness and publication."""
from __future__ import annotations

import copy
import hashlib
import json
import uuid
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import can_manage, fail, visible_domain
from app.contracts import validate
from app.db import ContextRecord, DocumentRecord, User, VersionRecord, audit

LIVE_STATES = {"live", "needs_attention", "expiring"}
EDIT_ROLES = {"admin", "domain_admin", "context_owner"}
STEPS = {"describe", "knowledge", "data", "logic", "test", "publish"}


def identity(prefix: str) -> str:
    return prefix + uuid.uuid4().hex[:16]


def docs(db: Session, kind: str, user: User | None = None) -> list[dict]:
    rows = db.scalars(select(DocumentRecord).where(DocumentRecord.kind == kind).order_by(DocumentRecord.id))
    return [copy.deepcopy(r.document) for r in rows if user is None or visible_domain(user, r.domain)]


def document(db: Session, kind: str, object_id: str) -> DocumentRecord | None:
    return db.get(DocumentRecord, f"{kind}:{object_id}")


def put_document(db: Session, kind: str, object_id: str, value: dict, domain: str, owner_id: str | None = None):
    row = document(db, kind, object_id)
    if row:
        row.document = copy.deepcopy(value)
    else:
        row = DocumentRecord(id=f"{kind}:{object_id}", kind=kind, object_id=object_id,
                             domain=domain, owner_id=owner_id, document=copy.deepcopy(value))
        db.add(row)
    return row


def context(db: Session, context_id: str, user: User, *, edit: bool = False) -> ContextRecord:
    statement = select(ContextRecord).where(ContextRecord.id == context_id)
    if edit:
        statement = statement.with_for_update()
    row = db.scalar(statement)
    if not row or not visible_domain(user, row.domain):
        fail(404, "context_not_found", "This Context is unavailable in your domains")
    if edit and not ("admin" in user.roles or (
        row.domain in user.domains and ("domain_admin" in user.roles or (
            "context_owner" in user.roles and row.owner_id == user.id
        ))
    )):
        fail(403, "owner_required", "Only this Context's owner or a domain administrator can change it")
    if not can_manage(user, row.domain) and not row.live_version:
        fail(404, "context_not_found", "This Context has no Live version available to ask")
    return row


def version(db: Session, row: ContextRecord, value: str | None = None, *, edit: bool = False) -> VersionRecord:
    value = value or row.current_version
    statement = select(VersionRecord).where(VersionRecord.context_id == row.id, VersionRecord.version == value)
    if edit:
        statement = statement.with_for_update()
    result = db.scalar(statement)
    if not result:
        fail(404, "version_not_found", "This Context version does not exist")
    if edit and result.state in LIVE_STATES | {"retired"}:
        fail(409, "immutable_version", "Open a working copy before changing a published Context")
    if edit and result.state == "in_review":
        fail(409, "version_in_review", "Request changes before editing a version awaiting approval")
    return result


def terms_for(db: Session, value: dict) -> list[dict]:
    pins = {p["kpId"] for p in value.get("pins", [])}
    return [t for t in docs(db, "glossary") if pins & set(t.get("sourceKps", []))]


def initial_assembly(db: Session, value: dict, examples: list | None = None) -> dict:
    return {
        "revision": 1, "describeAccepted": value.get("state") != "suggested", "confirmedRules": [],
        "mappings": {t["id"]: {"termId": t["id"], "target": t["target"], "status": t["status"]}
                     for t in terms_for(db, value)},
        "accessRequested": [], "accessGrants": {}, "conflict": None if value["id"] == "ctx_wfa" else "none",
        "chainAccepted": False, "tests": None, "submitted": False,
        "steps": {}, "examples": examples or [], "approvals": [], "proposals": [],
    }


def artifact_hash(v: VersionRecord) -> str:
    # Test/approval evidence and presentation state cannot change the artifact they attest to.
    assembly = {k: v.assembly.get(k) for k in (
        "describeAccepted", "confirmedRules", "mappings", "conflict", "chainAccepted", "steps", "examples"
    )}
    value = {k: x for k, x in v.document.items() if k not in {"state", "examples", "liveVersion"}}
    return hashlib.sha256(json.dumps({"context": value, "assembly": assembly},
                                     sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def readiness(db: Session, row: ContextRecord, v: VersionRecord) -> dict:
    value, assembly = v.document, v.assembly
    blockers: list[dict] = []

    def block(key: str, step: str, text: str, fix: str = "Review"):
        blockers.append({"id": key, "step": step, "text": text, "fix": fix, "action": step})

    if not assembly.get("describeAccepted"):
        block("describe", "describe", "Review the proposed question and outcome", "Review draft")
    if not value.get("name", "").strip() or not value.get("question", "").strip():
        block("identity", "describe", "A name and question are required")
    sample_questions = assembly.get("steps", {}).get("describe", {}).get("sampleQuestions", [])
    if len(sample_questions) < 3:
        block("questions", "describe", "Add at least three sample questions")
    pins = value.get("pins", [])
    if not pins:
        block("pins", "knowledge", "Pin at least one Live Knowledge Product")
    confirmed = set(assembly.get("confirmedRules", []))
    for pin in pins:
        kp = document(db, "kps", pin["kpId"])
        if not kp or kp.document.get("state") != "live":
            block(f"pin:{pin['kpId']}", "knowledge", "A pinned Knowledge Product is unavailable or retired")
            continue
        versions = {x["version"] for x in kp.document.get("versions", [])} | {kp.document["version"]}
        if pin["version"] not in versions:
            block(f"kp-version:{pin['kpId']}", "knowledge", "The pinned Knowledge Product version is unavailable")
        by_id = {r["id"]: r for r in kp.document.get("rules", [])}
        for rule_id in pin.get("ruleIds", []):
            rule = by_id.get(rule_id)
            key = f"{pin['kpId']}:{rule_id}"
            if not rule or not rule.get("cel"):
                block(f"compile:{key}", "knowledge", f"Compile {key} to an exact CEL expression")
            elif rule.get("compile") != "confirmed" and key not in confirmed:
                block(f"confirm:{key}", "knowledge", f"Confirm {key} against its source sentence", "Check rule")
    mappings = assembly.get("mappings", {})
    for term in terms_for(db, value):
        mapping = mappings.get(term["id"], {})
        if mapping.get("status") != "confirmed" or mapping.get("target", {}).get("kind") == "none":
            block(f"mapping:{term['id']}", "data", f"Confirm a mapping for {term['name']}", "Map it")
    grants = assembly.get("accessGrants", {})
    for product_id in value.get("dataProducts", []):
        product = document(db, "dataProducts", product_id)
        if not product:
            block(f"product:{product_id}", "data", f"Data product {product_id} is unavailable")
            continue
        # Requested access is deliberately not a grant. Production access is distinct from test access.
        granted = grants.get(product_id, {})
        if product.document.get("access") != "granted" and granted.get("live") != "granted":
            block(f"access:{product_id}", "data", f"Production access to {product.document['name']} is required", "Request access")
    if assembly.get("conflict") is None:
        block("conflict", "logic", "Resolve the policy conflict with a reason")
    logic = assembly.get("steps", {}).get("logic", {})
    if logic.get("cycles") or logic.get("chainDepth", 0) > 2:
        block("chains", "logic", "Remove cycles and keep chain depth within two")
    tests = assembly.get("tests")
    if not tests or tests.get("artifactHash") != artifact_hash(v):
        block("tests", "test", "Run examples against this exact working version", "Run examples")
    elif tests.get("total", 0) == 0 or tests.get("pass") != tests.get("total"):
        block("failed-tests", "test", "All examples must pass before approval", "Open results")
    elif not tests.get("coverage", {}).get("complete", False):
        block("coverage", "test", "Cover both sides of every rule and at least two examples per outcome")
    try:
        if date.fromisoformat(value.get("reviewBy", "")) <= date.today():
            block("review-date", "publish", "Choose a future review date")
    except ValueError:
        block("review-date", "publish", "Choose a valid review date")
    return {"ready": not blockers, "blockers": blockers}


def serialize_context(db: Session, row: ContextRecord, user: User, *, detail: bool = False,
                      requested_version: str | None = None) -> dict:
    chosen = requested_version or (row.current_version if can_manage(user, row.domain) else row.live_version)
    v = version(db, row, chosen)
    value = {**copy.deepcopy(v.document), "state": v.state, "version": v.version}
    if row.live_version:
        value["liveVersion"] = row.live_version
    if detail:
        value["assembly"] = {**copy.deepcopy(v.assembly), "revision": v.revision}
        value["assembly"]["readiness"] = readiness(db, row, v)
        value["versions"] = [{"version": x.version, "state": x.state} for x in db.scalars(
            select(VersionRecord).where(VersionRecord.context_id == row.id, VersionRecord.state != "test"))
            if can_manage(user, row.domain) or x.version == row.live_version]
    return validate("ContextDetail" if detail else "Context", value)


def check_revision(v: VersionRecord, revision: int | None):
    if revision is not None and revision != v.revision:
        fail(409, "stale_revision", "This working copy changed. Refresh before saving again")


def changed(db: Session, row: ContextRecord, v: VersionRecord, user: User, action: str):
    v.revision += 1
    assembly = copy.deepcopy(v.assembly)
    assembly["revision"] = v.revision
    assembly["tests"] = None
    assembly["approvals"] = []
    assembly["submitted"] = False
    v.assembly = assembly
    if v.state == "suggested":
        v.state = "draft"
    row.document = copy.deepcopy(v.document)
    audit(db, user.id, action, f"{row.id}@{v.version}", row.domain, {"revision": v.revision})


def validate_mappings(db: Session, value: dict, mappings: dict):
    terms = {t["id"]: t for t in terms_for(db, value)}
    fields = {f["id"]: f for dp in docs(db, "dataProducts") for table in dp.get("tables", [])
              for f in table.get("fields", [])}
    for term_id, mapping in mappings.items():
        validate("Mapping", mapping)
        if term_id not in terms or mapping.get("termId") != term_id:
            fail(422, "unknown_term", "Mappings must reference a term used by this Context")
        if mapping.get("status") not in {"confirmed", "suggested", "unmapped"}:
            fail(422, "invalid_mapping", "Choose confirmed, suggested or unmapped for each mapping")
        target = mapping.get("target", {})
        kind = target.get("kind")
        if kind == "field":
            field = fields.get(target.get("fieldId"))
            if not field or field["type"] != terms[term_id]["type"]:
                fail(422, "mapping_type_mismatch", "Choose an available field with the same type as the term")
        elif kind == "derived":
            if not target.get("expr") or target.get("from") not in fields:
                fail(422, "invalid_calculation", "A calculation needs an expression and a valid source field")
        elif kind not in {"question", "none"}:
            fail(422, "invalid_mapping", "Choose a field, calculation, question input or unmapped target")
        if kind == "none" and mapping["status"] == "confirmed":
            fail(422, "invalid_mapping", "An unmapped term cannot be marked confirmed")


def update_step(db: Session, row: ContextRecord, v: VersionRecord, user: User, step: str,
                patch: dict, revision: int | None):
    if step not in STEPS:
        fail(404, "step_not_found", "Choose Describe, Knowledge, Data, Logic, Test or Publish")
    check_revision(v, revision)
    allowed = {
        "describe": {"describeAccepted", "name", "question", "outcomeType", "outcomes", "inputs", "askers", "sampleQuestions", "inputSchema"},
        "knowledge": {"confirmedRules", "pins", "compiledRules"},
        "data": {"mappings", "accessRequested", "bindings", "dataProducts", "relationships"},
        "logic": {"conflict", "reason", "chainAccepted", "order", "chains", "outputExpression", "conditions"},
        "test": {"examples"},
        "publish": {"effectiveFrom", "reviewBy", "callers"},
    }[step]
    if set(patch) - allowed:
        fail(422, "invalid_step_fields", "This step contains fields it cannot change")
    assembly = copy.deepcopy(v.assembly)
    value = copy.deepcopy(v.document)
    if step == "data":
        if "dataProducts" in patch:
            for product_id in patch["dataProducts"]:
                product = document(db, "dataProducts", product_id)
                if not product or not visible_domain(user, product.domain):
                    fail(422, "product_unavailable", "Choose data products accessible in your domains")
            value["dataProducts"] = patch["dataProducts"]
        mappings = patch.get("mappings", assembly.get("mappings", {}))
        validate_mappings(db, value, mappings)
        assembly["mappings"] = mappings
        if "accessRequested" in patch:
            if set(patch["accessRequested"]) - set(value.get("dataProducts", [])):
                fail(422, "invalid_access_request", "Access requests must use this Context's data products")
            assembly["accessRequested"] = patch["accessRequested"]
    if step == "knowledge" and "pins" in patch:
        for pin in patch["pins"]:
            kp = document(db, "kps", pin.get("kpId", ""))
            if not kp or not visible_domain(user, kp.domain) or kp.document.get("state") != "live":
                fail(422, "invalid_pin", "Only accessible Live Knowledge Products can be pinned")
        value["pins"] = patch["pins"]
    if step == "knowledge" and "compiledRules" in patch:
        for rule in patch["compiledRules"]:
            validate("ManifestRule", rule)
    if step == "logic" and patch.get("conflict") and not patch.get("reason", "").strip():
        fail(422, "resolution_reason_required", "Explain why this policy takes precedence")
    if step == "test" and "examples" in patch:
        examples = patch["examples"]
        if not isinstance(examples, list) or len(examples) > 200:
            fail(422, "invalid_examples", "Provide no more than 200 test examples")
        for example in examples:
            if not isinstance(example, dict) or not example.get("input") or not example.get("expected"):
                fail(422, "invalid_example", "Each example needs inputs and an expected outcome")
            validate("Example", example)
        assembly["examples"] = examples
    for key in ("describeAccepted", "confirmedRules", "conflict", "chainAccepted"):
        if key in patch:
            assembly[key] = patch[key]
    for key in ("name", "question", "outcomeType", "outcomes", "inputs", "askers", "reviewBy", "callers"):
        if key in patch:
            value[key] = patch[key]
    assembly.setdefault("steps", {})[step] = {**assembly.get("steps", {}).get(step, {}), **patch}
    validate("Context", value)
    validate("AssemblyState", assembly)
    v.document, v.assembly = value, assembly
    changed(db, row, v, user, f"assembly.{step}.updated")
