"""Versioned Context use cases. Server-side gates own readiness and publication."""

from __future__ import annotations

import copy
import hashlib
import json
import os
import uuid
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.orm import Session

from app.auth import ROLES, can_manage, fail, visible_domain
from app.config import ROOT, project_path
from app.contracts import validate, validate_field
from app.db import (
    ApiClientRecord,
    ContextRecord,
    DocumentRecord,
    PrincipalRecord,
    RunRecord,
    User,
    VersionRecord,
    audit,
)
from app.types import JsonObject

LIVE_STATES = {"live", "needs_attention", "expiring"}
EDIT_ROLES = {"admin", "domain_admin", "context_owner"}
STEPS = {"describe", "knowledge", "data", "logic", "test", "publish"}


def valid_callers(db: Session, context_id: str, domain: str, callers: list[str]) -> bool:
    if not callers:
        return False
    for caller in callers:
        if caller in ROLES:
            continue
        client = db.get(ApiClientRecord, caller)
        principal = db.get(PrincipalRecord, caller)
        if not client or not principal or principal.kind not in {"app", "agent"} or context_id not in client.context_ids or domain not in client.domains:
            return False
    return True


def identity(prefix: str) -> str:
    return prefix + uuid.uuid4().hex[:16]


def docs(db: Session, kind: str, user: User | None = None) -> list[JsonObject]:
    rows = db.scalars(select(DocumentRecord).where(DocumentRecord.kind == kind).order_by(DocumentRecord.id))
    from app.application.catalog_views import public_catalog
    return [(public_catalog(r) if kind in {"dataProducts", "glossary"} else copy.deepcopy(r.document))
            for r in rows if user is None or visible_domain(user, r.domain)]


def document(db: Session, kind: str, object_id: str) -> DocumentRecord | None:
    return db.get(DocumentRecord, f"{kind}:{object_id}")


def put_document(
    db: Session, kind: str, object_id: str, value: JsonObject, domain: str, owner_id: str | None = None
) -> DocumentRecord:
    row = document(db, kind, object_id)
    if row:
        row.document = copy.deepcopy(value)
    else:
        row = DocumentRecord(
            id=f"{kind}:{object_id}",
            kind=kind,
            object_id=object_id,
            domain=domain,
            owner_id=owner_id,
            document=copy.deepcopy(value),
        )
        db.add(row)
    return row


def context(db: Session, context_id: str, user: User, *, edit: bool = False) -> ContextRecord:
    statement = select(ContextRecord).where(ContextRecord.id == context_id)
    if edit:
        statement = statement.with_for_update()
    row = db.scalar(statement)
    if not row or not visible_domain(user, row.domain):
        fail(404, "context_not_found", "This Context is unavailable in your domains")
    if edit and not (
        "admin" in user.roles
        or (
            row.domain in user.domains
            and ("domain_admin" in user.roles or ("context_owner" in user.roles and row.owner_id == user.id))
        )
    ):
        fail(403, "owner_required", "Only this Context's owner or a domain administrator can change it")
    if not can_manage(user, row.domain) and not row.live_version:
        fail(404, "context_not_found", "This Context has no Live version available to ask")
    return row


def version(
    db: Session, row: ContextRecord, value: str | None = None, *, edit: bool = False
) -> VersionRecord:
    value = value or row.current_version
    statement = select(VersionRecord).where(
        VersionRecord.context_id == row.id, VersionRecord.version == value
    )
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


def terms_for(db: Session, value: JsonObject) -> list[JsonObject]:
    pins = {p["kpId"] for p in value.get("pins", [])}
    return [t for t in docs(db, "glossary") if pins & set(t.get("sourceKps", []))]


def initial_assembly(db: Session, value: JsonObject, examples: list[JsonObject] | None = None) -> JsonObject:
    configuration = document(db, "settings", "defaults")
    accept_registry = bool(configuration and configuration.document.get("autoAcceptRegistryMappings", False))
    return {
        "revision": 1,
        "describeAccepted": value.get("state") != "suggested",
        "confirmedRules": [],
        "mappings": {
            t["id"]: {"termId": t["id"], "target": t["target"],
                      "status": "suggested" if t["status"] == "confirmed" and not accept_registry else t["status"]}
            for t in terms_for(db, value)
        },
        "accessRequested": [],
        "accessGrants": {},
        "conflict": None if value["id"] == "ctx_wfa" else "none",
        "chainAccepted": False,
        "tests": None,
        "submitted": False,
        "steps": {},
        "examples": examples or [],
        "approvals": [],
        "proposals": [],
    }


def artifact_hash(v: VersionRecord) -> str:
    # Test/approval evidence and presentation state cannot change the artifact they attest to.
    assembly = {
        k: v.assembly.get(k)
        for k in (
            "describeAccepted",
            "confirmedRules",
            "mappings",
            "conflict",
            "chainAccepted",
            "steps",
            "examples",
        )
    }
    value = {k: x for k, x in v.document.items() if k not in {"state", "examples", "liveVersion"}}
    template_id = v.assembly.get("steps", {}).get("describe", {}).get("templateId", v.context_id)
    compiler = {}
    if template_id in {"ctx_wfa", "ctx_pl_elig"}:
        path = project_path(os.environ.get("MANIFEST_TEMPLATE_DIR", ROOT / "services/orchestrator/manifests"))
        try:
            compiler["templateHash"] = hashlib.sha256((path / f"{template_id}.source.json").read_bytes()).hexdigest()
        except OSError:
            fail(503, "compiler_template_unavailable", "The runtime compiler template is unavailable")
    return hashlib.sha256(
        json.dumps({"context": value, "assembly": assembly, "compiler": compiler}, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def readiness(db: Session, row: ContextRecord, v: VersionRecord) -> JsonObject:
    value, assembly = v.document, v.assembly
    blockers: list[JsonObject] = []

    def block(key: str, step: str, text: str, fix: str = "Review") -> None:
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
        kp = document(db, "kpVersions", f"{pin['kpId']}@{pin['version']}")
        if not kp or kp.document.get("state") != "live":
            block(f"pin:{pin['kpId']}", "knowledge", "A pinned Knowledge Product is unavailable or retired")
            continue
        from fastapi import HTTPException

        from app.application.knowledge import anchored_payload
        try:
            original, _ = anchored_payload(db, pin["kpId"], pin["version"])
        except HTTPException:
            block(f"anchor:{pin['kpId']}", "knowledge", "Verify the original policy payload before compiling this pin")
            continue
        by_id = {r["id"]: r for r in original.get("rules", [])}
        authored = assembly.get("steps", {}).get("knowledge", {}).get("compiledRules", [])
        authored_by_source = {
            (r.get("source_rule_id") or r["id"].removeprefix("remote_").removeprefix("device_")): r
            for r in authored
            if r["kp"] == pin["kpId"] and r["kp_version"] == pin["version"]
        }
        for rule_id in pin.get("ruleIds", []):
            rule = by_id.get(rule_id)
            key = f"{pin['kpId']}:{rule_id}"
            if not rule or not (rule.get("cel") or authored_by_source.get(rule_id, {}).get("cel")):
                block(f"compile:{key}", "knowledge", f"Compile {key} to an exact CEL expression")
            elif rule.get("compile") != "confirmed" and key not in confirmed:
                block(
                    f"confirm:{key}", "knowledge", f"Confirm {key} against its source sentence", "Check rule"
                )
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
            block(
                f"access:{product_id}",
                "data",
                f"Production access to {product.document['name']} is required",
                "Request access",
            )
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
    if not valid_callers(db, row.id, row.domain, value.get("callers", [])):
        block("callers", "publish", "Choose valid roles or registered app and agent IDs scoped to this Context")
    try:
        if date.fromisoformat(value.get("reviewBy", "")) <= date.today():
            block("review-date", "publish", "Choose a future review date")
    except ValueError:
        block("review-date", "publish", "Choose a valid review date")
    return {"ready": not blockers, "blockers": blockers}


def serialize_context(
    db: Session, row: ContextRecord, user: User, *, detail: bool = False, requested_version: str | None = None
) -> JsonObject:
    chosen = requested_version or (row.current_version if can_manage(user, row.domain) else row.live_version)
    v = version(db, row, chosen)
    value = {**copy.deepcopy(v.document), "state": v.state, "version": v.version}
    evidence = v.assembly.get("tests")
    value["examples"] = {"pass": evidence["pass"], "total": evidence["total"]} if evidence and evidence.get("artifactHash") == artifact_hash(v) else {"pass": 0, "total": len(v.assembly.get("examples", []))}
    today = datetime.now(UTC).date()
    days = [(today - timedelta(days=6 - offset)).isoformat() for offset in range(7)]
    summary = RunRecord.document["summary"]
    status = summary["outcomeStatus"].as_string()
    cant = or_(status == "cant_decide", and_(status.is_(None), summary["outcome"].as_string() == "cant_decide"))
    day = func.substr(RunRecord.created_at, 1, 10)
    counts = {d: (total, missing) for d, total, missing in db.execute(
        select(day, func.count(), func.sum(case((cant, 1), else_=0)))
        .where(RunRecord.context_id == row.id, RunRecord.created_at >= datetime.combine(today - timedelta(days=6), time.min, UTC).isoformat(),
               summary["mode"].as_string() == "live").group_by(day))}
    value["answers7d"] = [counts.get(day, (0, 0))[0] for day in days]
    total_runs = sum(value["answers7d"])
    value["cantDecideRate"] = round(sum(counts.get(day, (0, 0))[1] for day in days) / total_runs * 100, 2) if total_runs else 0
    value.pop("liveVersion", None)
    if v.state in LIVE_STATES and v.state != "needs_attention":
        try:
            remaining = (date.fromisoformat(value["reviewBy"]) - date.today()).days
            if remaining < 0:
                value["state"] = "needs_attention"
                value["needsAttention"] = "The review date has passed; review this approved version"
            elif remaining <= 14:
                value["state"] = "expiring"
        except ValueError:
            value["state"] = "needs_attention"
    if row.live_version:
        value["liveVersion"] = row.live_version
    if v.state in LIVE_STATES:
        for pin in value.get("pins", []):
            snapshot = document(db, "kpVersions", f"{pin['kpId']}@{pin['version']}")
            if not snapshot:
                continue
            try:
                days_left = (date.fromisoformat(snapshot.document["reviewBy"]) - date.today()).days
            except (ValueError, KeyError):
                continue
            if days_left < 0:
                value["state"] = "needs_attention"
                value["needsAttention"] = "A pinned policy's review date has passed"
            elif days_left <= 14 and value["state"] != "needs_attention":
                value["state"] = "expiring"
    if detail:
        value["assembly"] = {**copy.deepcopy(v.assembly), "revision": v.revision}
        if can_manage(user, row.domain):
            value["assembly"]["proposals"] += [record.document["proposal"] for record in db.scalars(
                select(DocumentRecord).where(DocumentRecord.kind == "operational_proposals"))
                if record.document["contextId"] == row.id and record.document["version"] == v.version]
        value["assembly"]["readiness"] = readiness(db, row, v)
        value["versions"] = [
            {"version": x.version, "state": x.state}
            for x in db.scalars(
                select(VersionRecord).where(VersionRecord.context_id == row.id, VersionRecord.state != "test")
            )
            if can_manage(user, row.domain) or x.version == row.live_version
        ]
    return validate("ContextDetail" if detail else "Context", value)


def check_revision(v: VersionRecord, revision: int | None) -> None:
    if revision is not None and revision != v.revision:
        fail(409, "stale_revision", "This working copy changed. Refresh before saving again")


def changed(db: Session, row: ContextRecord, v: VersionRecord, user: User, action: str) -> None:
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
    audit(db, user.id, action, f"{row.id}@{v.version}", row.domain,
          {"revision": v.revision, "artifactHash": artifact_hash(v)})


def validate_mappings(db: Session, value: JsonObject, mappings: JsonObject) -> None:
    terms = {t["id"]: t for t in terms_for(db, value)}
    fields = {
        f["id"]: f
        for dp in docs(db, "dataProducts")
        for table in dp.get("tables", [])
        for f in table.get("fields", [])
    }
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


def update_step(
    db: Session,
    row: ContextRecord,
    v: VersionRecord,
    user: User,
    step: str,
    patch: JsonObject,
    revision: int | None,
) -> None:
    if step not in STEPS:
        fail(404, "step_not_found", "Choose Describe, Knowledge, Data, Logic, Test or Publish")
    check_revision(v, revision)
    allowed = {
        "describe": {
            "describeAccepted",
            "name",
            "question",
            "outcomeType",
            "outcomes",
            "inputs",
            "askers",
            "sampleQuestions",
            "inputSchema",
        },
        "knowledge": {"confirmedRules", "pins", "compiledRules"},
        "data": {"mappings", "accessRequested", "bindings", "dataProducts", "relationships"},
            "logic": {"conflict", "reason", "chainAccepted", "order", "chains", "outputExpression", "outputUnit", "conditions"},
        "test": {"examples"},
        "publish": {"effectiveFrom", "reviewBy", "callers"},
    }[step]
    if set(patch) - allowed:
        fail(422, "invalid_step_fields", "This step contains fields it cannot change")
    for field in {"reason", "outputExpression", "outputUnit"} & set(patch):
        if not isinstance(patch[field], str) or (field == "reason" and len(patch[field]) > 2000):
            fail(422, "invalid_step_fields", "Reasons and expressions must be text; reasons cannot exceed 2000 characters")
    for field in {"sampleQuestions", "order"} & set(patch):
        if not isinstance(patch[field], list) or not all(isinstance(item, str) for item in patch[field]):
            fail(422, "invalid_step_fields", "Sample questions and rule order must be lists of text")
    if "compiledRules" in patch and not isinstance(patch["compiledRules"], list):
        fail(422, "invalid_step_fields", "Compiled rules must be a list of reviewed rule documents")
    for field in ("bindings", "relationships", "chains", "conditions"):
        if field in patch:
            validate_field("Manifest", field, patch[field])
    for field in ("dataProducts", "pins", "outcomes", "inputs", "askers", "callers"):
        if field in patch:
            validate_field("Context", field, patch[field])
    for field in ("mappings", "accessRequested", "confirmedRules", "describeAccepted", "chainAccepted", "conflict"):
        if field in patch:
            validate_field("AssemblyState", field, patch[field])
    if "inputSchema" in patch:
        from jsonschema import Draft202012Validator, SchemaError
        try:
            Draft202012Validator.check_schema(patch["inputSchema"])
        except SchemaError:
            fail(422, "invalid_input_schema", "Provide a valid JSON Schema for Context inputs")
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
        previous_mappings = v.assembly.get("mappings", {})
        for term_id, mapping in mappings.items():
            previous = previous_mappings.get(term_id, {})
            if mapping["status"] == "confirmed" and (
                previous.get("status") != "confirmed" or previous.get("target") != mapping["target"]
            ):
                term = document(db, "glossary", term_id)
                if term:
                    term.document = {**term.document, "target": copy.deepcopy(mapping["target"]),
                                     "status": "confirmed", "reason": "Confirmed by a Context owner against the typed data catalog"}
                    audit(db, user.id, "glossary.mapping_confirmed", term_id, row.domain,
                          {"contextId": row.id, "version": v.version, "target": mapping["target"]})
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
    if step == "logic" and patch.get("conflict") not in {None, "keep_pinned", "none"}:
        fail(
            422,
            "explicit_resolution_required",
            "Keep the exact pinned policies or change the pin and reviewed CEL explicitly",
        )
    if step == "publish" and "callers" in patch and not valid_callers(db, row.id, row.domain, patch["callers"]):
        fail(422, "caller_scope_required", "Choose valid roles or registered app and agent IDs scoped to this Context")
    if step == "test" and "examples" in patch:
        examples = patch["examples"]
        if not isinstance(examples, list) or len(examples) > 200:
            fail(422, "invalid_examples", "Provide no more than 200 test examples")
        for example in examples:
            if not isinstance(example, dict) or "input" not in example or "expected" not in example:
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
