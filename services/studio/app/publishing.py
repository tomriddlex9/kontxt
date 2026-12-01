"""Compile supported local Contexts into signed artifacts; never infer rule meaning.

The checked-in runtime templates explicitly define executable rule composition.
New output types and arbitrary calculations need a compiler adapter, not a guess.
"""
from __future__ import annotations

import copy
import hashlib
import json
import os
from datetime import date

import httpx
import jwt

from app.auth import fail
from app.config import ROOT, Settings, project_path
from app.contracts import validate
from app.db import VersionRecord
from app.domain import document

TERM_VARS = {"g_tenure": "employee.service_days", "g_emptype": "employee.employment_type",
             "g_balance": "leave.pl_balance", "g_remote": "remote.days_used", "g_vpn": "device.vpn_enrolled",
             "g_approval": "leave.approval_status", "g_leavecat": "leave.leave_type",
             "g_cert": "leave.certificate_url"}


def compile_manifest(db, v: VersionRecord, settings: Settings, status: str, execution_version: str | None = None) -> dict:
    steps = v.assembly.get("steps", {})
    value = v.document
    template_id = steps.get("describe", {}).get("templateId", v.context_id)
    authored = steps.get("knowledge", {}).get("compiledRules")
    if authored is None:
        if template_id not in {"ctx_wfa", "ctx_pl_elig"}:
            fail(422, "compiler_inputs_required", "Supply reviewed CEL rules, typed input schema and fact bindings before running this Context")
        template_path = project_path(os.environ.get("MANIFEST_TEMPLATE_DIR", ROOT / "services/orchestrator/manifests"))
        try:
            manifest = json.loads((template_path / f"{template_id}.source.json").read_text())
        except (OSError, ValueError):
            fail(503, "compiler_template_unavailable", "The runtime compiler template is unavailable")
    else:
        input_schema = steps.get("describe", {}).get("inputSchema")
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
        snapshots[pin["kpId"]] = (pin, snapshot.document)
    # Runtime templates include authored balance checks and conditions in addition to source rules.
    # Every authored rule must still be backed by the exact pin; original template expressions
    # are retained when the pin is identical, avoiding reinterpretation of a parameter/value rule.
    rules = []
    for original in manifest["rules"]:
        pair = snapshots.get(original["kp"])
        if not pair:
            fail(422, "template_pin_required", "This executable template requires all of its original policy pins")
        pin, snapshot = pair
        rule = copy.deepcopy(original)
        source_rule_id = original["id"].removeprefix("remote_").removeprefix("device_")
        source = next((r for r in snapshot["rules"] if r["id"] == source_rule_id), None)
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
    manifest["chains"] = logic.get("chains", [])
    manifest["relationships"] = steps.get("data", {}).get("relationships", [])
    if "conditions" in logic:
        manifest["conditions"] = logic["conditions"]
    manifest["intent"]["outcome_type"] = value["outcomeType"]
    if value["outcomeType"] != "eligibility":
        output_expr = logic.get("outputExpression")
        if not output_expr:
            fail(422, "output_expression_required", "Provide a reviewed CEL output expression for this Context")
        manifest["intent"]["output_expr"] = output_expr
    if logic.get("order"):
        if sorted(logic["order"]) != sorted(r["id"] for r in rules):
            fail(422, "invalid_rule_order", "Rule order must include every compiled rule exactly once")
        manifest["execution"]["order"] = logic["order"]
    signed_version = execution_version or v.version
    manifest.update(context_id=v.context_id, name=value["name"], version=signed_version, status=status, rules=rules)
    publish = v.assembly.get("steps", {}).get("publish", {})
    manifest["governance"] = {"callers": ["asker", "context_owner", "admin", "domain_admin", "reviewer"],
                               "domains": [value["domain"]],
                               "effective_from": publish.get("effectiveFrom", date.today().isoformat()),
                               "review_by": value["reviewBy"]}
    body = {k: x for k, x in manifest.items() if k not in {"manifest_hash", "signature"}}
    # The cross-language canonical body uses sorted keys and UTF-8, with no optional whitespace.
    digest = hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()
    manifest["manifest_hash"] = "sha256:" + digest
    key_path = project_path(os.environ.get("MANIFEST_PRIVATE_KEY_PATH", ROOT / ".local/keys/manifest-private.pem"))
    try:
        key = key_path.read_bytes()
    except OSError:
        fail(503, "signing_key_unavailable", "Manifest signing key is unavailable. Run local setup")
    manifest["signature"] = jwt.encode({"context_id": v.context_id, "version": signed_version,
                                        "manifest_hash": manifest["manifest_hash"]}, key,
                                       algorithm="EdDSA", headers={"kid": "local-manifest"})
    return validate("Manifest", manifest)


def register_manifest(manifest: dict, settings: Settings):
    if not settings.internal_service_token:
        fail(503, "service_token_missing", "Configure the internal service token before running or publishing Contexts")
    try:
        response = httpx.post(settings.orchestrator_url + "/v1/manifests", json=manifest,
                              headers={"Authorization": "Bearer " + settings.internal_service_token}, timeout=15)
    except httpx.RequestError:
        fail(503, "runtime_unavailable", "The Orchestrator is unavailable. Start it and retry")
    if response.status_code >= 400:
        fail(422 if response.status_code < 500 else 503, "manifest_rejected",
             "The Orchestrator rejected the compiled Manifest. Check its rule and mapping diagnostics")
