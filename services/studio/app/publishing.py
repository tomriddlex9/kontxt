"""Compile supported local Contexts into signed artifacts; never infer rule meaning.

The checked-in runtime templates explicitly define executable rule composition.
New output types and arbitrary calculations need a compiler adapter, not a guess.
"""
from __future__ import annotations

import copy
import hashlib
import json
import os
import re
from datetime import date
from typing import Any, cast

import httpx
import jwt
from sqlalchemy.orm import Session

from app.application.contexts import document, valid_callers
from app.application.knowledge import anchored_payload
from app.auth import fail
from app.config import ROOT, Settings, project_path
from app.contracts import validate
from app.db import VersionRecord

TERM_VARS = {"g_tenure": "employee.service_days", "g_emptype": "employee.employment_type",
             "g_balance": "leave.pl_balance", "g_remote": "remote.days_used", "g_vpn": "device.vpn_enrolled",
             "g_approval": "leave.approval_status", "g_leavecat": "leave.leave_type",
             "g_cert": "leave.certificate_url"}


def load_template(template_id: str) -> dict[str, Any]:
    if template_id not in {"ctx_wfa", "ctx_pl_elig"}:
        fail(422, "compiler_inputs_required", "Supply reviewed CEL rules, typed input schema and fact bindings before running this Context")
    template_path = project_path(os.environ.get("MANIFEST_TEMPLATE_DIR", ROOT / "services/orchestrator/manifests"))
    try:
        return cast(dict[str, Any], json.loads((template_path / f"{template_id}.source.json").read_text()))
    except (OSError, ValueError):
        fail(503, "compiler_template_unavailable", "The runtime compiler template is unavailable")


def compile_manifest(db: Session, v: VersionRecord, settings: Settings, status: str, execution_version: str | None = None) -> dict[str, Any]:
    steps = v.assembly.get("steps", {})
    value = v.document
    template_id = steps.get("describe", {}).get("templateId", v.context_id)
    authored = steps.get("knowledge", {}).get("compiledRules")
    if authored is None:
        manifest = load_template(template_id)
    else:
        input_schema = steps.get("describe", {}).get("inputSchema")
        if template_id in {"ctx_wfa", "ctx_pl_elig"}:
            manifest = load_template(template_id)
            if input_schema is not None:
                manifest["intent"]["input_schema"] = input_schema
            if "bindings" in steps.get("data", {}):
                manifest["bindings"] = copy.deepcopy(steps["data"]["bindings"])
            manifest["rules"] = copy.deepcopy(authored)
            manifest["execution"]["order"] = [r["id"] for r in authored]
        else:
            if not isinstance(input_schema, dict):
                fail(422, "input_schema_required", "Provide the Context's typed input schema")
            manifest = {"intent": {"outcome_type": value["outcomeType"], "input_schema": input_schema},
                        "rules": copy.deepcopy(authored), "bindings": copy.deepcopy(steps.get("data", {}).get("bindings", [])),
                        "conditions": [], "data_products": [x.removeprefix("dp_") for x in value["dataProducts"]],
                        "execution": {"order": [r["id"] for r in authored]}, "relationships": [], "chains": []}
        if not authored:
            fail(422, "rules_required", "An executable Context needs reviewed policy rules")
    snapshots = {}
    for pin in value["pins"]:
        snapshot = document(db, "kpVersions", f"{pin['kpId']}@{pin['version']}")
        if not snapshot:
            fail(422, "pinned_snapshot_missing", "An exact pinned Knowledge Product snapshot is missing")
        if snapshot.document.get("state") != "live":
            fail(422, "pinned_snapshot_unavailable", "A pinned policy is retired or unavailable for new compilation")
        original, anchor_hash = anchored_payload(db, pin["kpId"], pin["version"])
        snapshots[pin["kpId"]] = (pin, original, anchor_hash)
    # Runtime templates include authored balance checks and conditions in addition to source rules.
    # Every authored rule must still be backed by the exact pin; original template expressions
    # are retained when the pin is identical, avoiding reinterpretation of a parameter/value rule.
    rules = []
    for original in manifest["rules"]:
        pair = snapshots.get(original["kp"])
        if not pair:
            fail(422, "template_pin_required", "This executable template requires all of its original policy pins")
        pin, source_snapshot, _ = pair
        rule = copy.deepcopy(original)
        source_rule_id = original.get("source_rule_id") or original["id"].removeprefix("remote_").removeprefix("device_")
        source = next((r for r in source_snapshot["rules"] if r["id"] == source_rule_id), None)
        if not source:
            fail(422, "source_rule_missing", "Every executable rule must reference a rule in its original policy payload")
        rule["source_rule_id"] = source_rule_id
        rule["text"], rule["page"] = source["then"], source["page"]
        if source_rule_id not in pin["ruleIds"]:
            fail(422, "rule_not_selected", "Every executable rule must be selected in its exact policy pin")
        if authored is not None and f"{pin['kpId']}:{source_rule_id}" not in v.assembly.get("confirmedRules", []):
            fail(422, "rule_not_confirmed", "Confirm every authored CEL rule against its policy source")
        if pin["version"] != original["kp_version"]:
            if not source or not source.get("cel"):
                fail(422, "rule_compile_required", "An upgraded pin needs a confirmed executable rule")
            rule["cel"] = source["cel"]
            rule["text"] = source["then"]
            rule["page"] = source["page"]
            rule["kp_version"] = pin["version"]
        rules.append(rule)
    mappings = v.assembly.get("mappings", {})
    for binding in manifest["bindings"]:
        term_id = next((term for term, var in TERM_VARS.items() if var == binding["var"]), None)
        if not term_id:
            continue
        mapping = mappings.get(term_id)
        if not mapping or mapping["status"] != "confirmed":
            fail(422, "mapping_unconfirmed", f"Confirm the mapping for {binding['fact']} before running this version")
        target = mapping["target"]
        if target["kind"] == "field":
            source, _, field = target["fieldId"].partition(".")
            binding.update(source=source, field=field.split(".")[-1])
            binding.pop("expr", None)
        elif target["kind"] == "derived" and term_id == "g_tenure":
            source, _, field = target["from"].partition(".")
            # Only the authored days-since calculation is supported locally.
            if target["expr"] not in {"today - date_of_joining", "days_since(hris.date_of_joining)",
                                      "days_since(hris.employee.date_of_joining)"}:
                fail(422, "unsupported_calculation", "This calculation needs a validated runtime adapter")
            binding.update(source="derived", expr=f"days_since({source}.{field.split('.')[-1]})")
            binding.pop("field", None)
        else:
            fail(422, "unsupported_binding", "This mapping cannot supply the fact required by the executable template")
        binding["term_id"] = term_id
    logic = v.assembly.get("steps", {}).get("logic", {})
    manifest["chains"] = logic.get("chains", manifest.get("chains", []))
    manifest["relationships"] = steps.get("data", {}).get("relationships", manifest.get("relationships", []))
    if "conditions" in logic:
        manifest["conditions"] = logic["conditions"]
    manifest["intent"]["outcome_type"] = value["outcomeType"]
    if value["outcomeType"] != "eligibility":
        output_expr = logic.get("outputExpression")
        if not output_expr:
            fail(422, "output_expression_required", "Provide a reviewed CEL output expression for this Context")
        manifest["intent"]["output_expr"] = output_expr
    if logic.get("outputUnit"):
        if value["outcomeType"] != "value":
            fail(422, "unit_not_applicable", "Only a value Context can specify an output unit")
        manifest["intent"]["output_unit"] = logic["outputUnit"]
    if logic.get("order"):
        if sorted(logic["order"]) != sorted(r["id"] for r in rules):
            fail(422, "invalid_rule_order", "Rule order must include every compiled rule exactly once")
        manifest["execution"]["order"] = logic["order"]
    signed_version = execution_version or v.version
    manifest.update(context_id=v.context_id, name=value["name"], version=signed_version, status=status, rules=rules)
    publish = v.assembly.get("steps", {}).get("publish", {})
    callers = value.get("callers", [])
    if status == "live" and not valid_callers(db, v.context_id, value["domain"], callers):
        fail(422, "caller_scope_required", "Choose valid roles or registered app and agent IDs scoped to this Context")
    manifest["governance"] = {"callers": callers if status == "live" else ["context_owner", "admin", "domain_admin", "reviewer"],
                               "domains": [value["domain"]],
                               "effective_from": publish.get("effectiveFrom", date.today().isoformat()),
                               "review_by": value["reviewBy"]}
    settings_record = document(db, "settings", "defaults")
    max_depth = settings_record.document.get("maxChainDepth", 2) if settings_record else 2
    if manifest["chains"] and max_depth == 0:
        fail(422, "chaining_disabled", "Context chaining is disabled in Configuration")
    for chain in manifest["chains"]:
        child = db.get(VersionRecord, f"{chain['context_id']}@{chain['version']}")
        if not child or child.state not in {"live", "needs_attention", "expiring"} or not child.manifest:
            fail(422, "chain_unavailable", "A chained Context must reference an exact published Manifest")
        if max_depth < 2 and child.manifest.get("chains"):
            fail(422, "chain_depth_exceeded", "This chain exceeds the configured maximum depth")
    needed_fields: dict[str, set[str]] = {}
    for binding in manifest["bindings"]:
        if binding["source"] == "question":
            continue
        if binding["source"] == "derived":
            match = re.fullmatch(r"(?:days_since|working_days_until)\(([a-z_]+)\.([a-z_]+)\)", binding["expr"])
            if not match:
                fail(422, "unsupported_calculation", "Use a supported typed calculation for a derived fact")
            source, field = match.groups()
            if source == "request":
                continue
        else:
            source, field = binding["source"], binding["field"]
        needed_fields.setdefault(source, set()).add(field)
    for relationship in manifest["relationships"]:
        for side in ("left", "right"):
            source, _, field = relationship[side].partition(".")
            needed_fields.setdefault(source, set()).add(field)
    grants = v.assembly.get("accessGrants", {})
    allowed = []
    pii_fields: dict[tuple[str, str | None], bool] = {}
    for source, fields in needed_fields.items():
        product_id = "dp_" + source
        if product_id not in value["dataProducts"]:
            fail(422, "data_product_not_selected", "Every source read must be selected in this Context's data products")
        product = document(db, "dataProducts", product_id)
        if not product:
            fail(422, "catalog_product_missing", "A selected data product is missing from the approved catalog")
        access = product.document.get("access")
        scope_grant = grants.get(product_id, {})
        permitted = access == "granted" or scope_grant.get(status) == "granted" or (
            status == "test" and (access == "test" or scope_grant.get("test") == "granted")
        )
        if not permitted:
            fail(403, "data_access_required", f"The data owner must grant {status} access to {product_id} before this Context runs")
        known_fields = {field["name"] for table in product.document["tables"] for field in table["fields"]}
        for table in product.document["tables"]:
            for field in table["fields"]:
                key = (source, field["name"])
                pii_fields[key] = pii_fields.get(key, False) or bool(field.get("pii"))
        if set(fields) - known_fields:
            fail(422, "catalog_field_missing", "A required binding or join field is missing from the approved data catalog")
        allowed.append({"data_product": source, "mode": status, "fields": sorted(fields)})
    manifest["governance"]["access"] = allowed
    for binding in manifest["bindings"]:
        source, field = binding["source"], binding.get("field")
        if source == "derived":
            match = re.fullmatch(r"(?:days_since|working_days_until)\(([a-z_]+)\.([a-z_]+)\)", binding["expr"])
            if match:
                source, field = match.groups()
        if pii_fields.get((source, field)) or binding.get("pii"):
            binding["pii"] = True
    manifest["knowledge_pins"] = [{"kp_id": pin["kpId"], "kp_version": pin["version"], "payload_hash": anchor_hash}
        for pin, _, anchor_hash in snapshots.values()]
    body = {k: x for k, x in manifest.items() if k not in {"manifest_hash", "signature"}}
    # The cross-language canonical body uses sorted keys and UTF-8, with no optional whitespace.
    digest = hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()
    manifest["manifest_hash"] = "sha256:" + digest
    key_path = project_path(os.environ.get("MANIFEST_PRIVATE_KEY_PATH", ROOT / ".local/keys/manifest-private.pem"))
    try:
        signing_key = key_path.read_bytes()
    except OSError:
        fail(503, "signing_key_unavailable", "Manifest signing key is unavailable. Run local setup")
    manifest["signature"] = jwt.encode({"context_id": v.context_id, "version": signed_version,
                                        "manifest_hash": manifest["manifest_hash"]}, signing_key,
                                       algorithm="EdDSA", headers={"kid": "local-manifest"})
    return validate("Manifest", manifest)


def register_manifest(manifest: dict[str, Any], settings: Settings) -> None:
    from opentelemetry.propagate import inject
    if not settings.internal_service_token:
        fail(503, "service_token_missing", "Configure the internal service token before running or publishing Contexts")
    headers = {"Authorization": "Bearer " + settings.internal_service_token}
    inject(headers)
    try:
        response = httpx.post(settings.orchestrator_url + "/v1/manifests", json=manifest,
                              headers=headers, timeout=15)
    except httpx.RequestError:
        fail(503, "runtime_unavailable", "The Orchestrator is unavailable. Start it and retry")
    if response.status_code >= 400:
        try:
            code = response.json().get("code")
        except (ValueError, AttributeError):
            code = None
        if code == "sensitive_output_restricted":
            fail(422, code, "Output expressions cannot expose sensitive facts; choose a non-sensitive output")
        fail(422 if response.status_code < 500 else 503, "manifest_rejected",
             "The Orchestrator rejected the compiled Manifest. Check its rule and mapping diagnostics")
