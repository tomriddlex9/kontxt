"""Shared exact-snapshot test executor used by HTTP and Temporal activities.

Owns its database sessions and commits the isolated snapshot before making any
runtime calls. Progress callbacks receive (event_kind, control_metadata), never
production values or an early terminal completion event.
"""
import copy
import json
import time
from collections import defaultdict
from collections.abc import Callable

import httpx
from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

from app.application.contexts import artifact_hash, context, document, put_document, version
from app.auth import access_token, fail
from app.config import Settings
from app.contracts import validate
from app.db import User, VersionRecord, audit
from app.domain.outcomes import compare, coverage_complete, outcome_status
from app.publishing import compile_manifest, register_manifest
from app.types import JsonObject


def coverage_identity(rule: JsonObject, manifest: JsonObject) -> str:
    kp, revision = rule["kp"], rule.get("kp_version")
    if "@" in kp:
        kp, legacy_revision = kp.rsplit("@", 1)
        if revision and revision != legacy_revision:
            fail(422, "rule_provenance_mismatch", "The runtime rule trace has conflicting policy versions")
        revision = revision or legacy_revision
    candidates = [item for item in manifest["rules"] if item["kp"] == kp and item["id"] == rule["id"]]
    if revision is None:
        versions = {item["kp_version"] for item in candidates}
        if len(versions) != 1:
            fail(422, "rule_provenance_missing", "The runtime trace must identify the exact policy version for every rule")
        revision = versions.pop()
    exact = next((item for item in candidates if item["kp_version"] == revision), None)
    if exact and rule.get("source_rule_id"):
        expected_source = exact.get("source_rule_id") or exact["id"].removeprefix("remote_").removeprefix("device_")
        if rule["source_rule_id"] != expected_source:
            fail(422, "rule_provenance_mismatch", "The runtime trace must preserve its selected policy source rule")
    return f"{kp}@{revision}#{rule['id']}"


def run_examples(factory: sessionmaker[Session], settings: Settings, actor_id: str, context_id: str, version_id: str, *, execution_id: str | None = None, expected_hash: str | None = None, progress: Callable[[str, JsonObject], None] | None = None) -> JsonObject:
    with factory() as db:
        user = db.get(User, actor_id)
        if not user or not user.active:
            fail(403, "actor_inactive", "An active Context owner must run these examples")
        db.info["identity"] = {"app.user_id": user.id, "app.domains": ",".join(user.domains),
                               "app.is_admin": str("admin" in user.roles).lower()}
        if db.get_bind().dialect.name == "postgresql":
            for key, value in db.info["identity"].items():
                db.execute(text("SELECT set_config(:key,:value,true)"), {"key":key,"value":value})
        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id)
        fingerprint = artifact_hash(v)
        if expected_hash is not None and expected_hash != fingerprint:
            fail(409, "tests_stale", "The queued working copy changed. Run examples again")
        if execution_id:
            cached = document(db, "test_results", execution_id)
            if cached:
                saved = cached.document
                if saved["contextId"] != context_id or saved["version"] != version_id or saved["artifactHash"] != fingerprint:
                    fail(409, "tests_stale", "This test execution does not match the current working copy")
                result: JsonObject = saved["result"]
                return result
        v = version(db, row, version_id, edit=True)
        examples = copy.deepcopy(v.assembly.get("examples", []))
        if not examples:
            fail(422, "examples_required", "Add examples with expected outcomes before running tests")
        fingerprint = artifact_hash(v)
        preliminary = compile_manifest(db, v, settings, "test")
        test_version = f"{v.version}-test.{preliminary['manifest_hash'].removeprefix('sha256:')[:12]}"
        manifest = compile_manifest(db, v, settings, "test", test_version)
        output_unit = manifest["intent"].get("output_unit")
        if output_unit:
            for example in examples:
                if example.get("expectedUnit") != output_unit:
                    fail(422, "expected_unit_required", "Value examples must explicitly expect the authored output unit")
        snapshot_id = f"{row.id}@{test_version}"
        if not db.get(VersionRecord, snapshot_id):
            db.add(
                VersionRecord(
                    id=snapshot_id,
                    context_id=row.id,
                    version=test_version,
                    state="test",
                    revision=v.revision,
                    document=copy.deepcopy(v.document),
                    assembly=copy.deepcopy(v.assembly),
                    manifest=manifest,
                )
            )
        audit(db, user.id, "tests.started", snapshot_id, row.domain, {"examples": len(examples)})
        db.commit()  # Runtime callbacks must be able to resolve the exact snapshot.
        if progress:
            progress("started", {"status": "running", "total": len(examples)})
        register_manifest(manifest, settings)
        headers = {"Authorization": "Bearer " + access_token(user, settings, mode="test")}
        from opentelemetry.propagate import inject

        inject(headers)
        results: list[JsonObject] = []
        coverage: defaultdict[str, set[str]] = defaultdict(set)
        with httpx.Client(timeout=15) as client:
            for index, example in enumerate(examples):
                inputs = copy.deepcopy(example["input"])
                employee_id = inputs.pop("employeeId", inputs.pop("employee_id", user.employee_id))
                inputs.pop("contextId", None)
                fixture_today = inputs.pop("today", None)
                for camel, snake in {"startDate": "start_date", "abroadDays": "abroad_days"}.items():
                    if camel in inputs:
                        inputs[snake] = inputs.pop(camel)
                start = time.perf_counter()
                try:
                    response = client.post(
                        settings.orchestrator_url + f"/v1/contexts/{row.id}:run",
                        json={
                            "employee_id": employee_id,
                            "inputs": inputs,
                            "mode": "test",
                            "version": test_version,
                            **({"today": fixture_today} if fixture_today else {}),
                        },
                        headers=headers,
                    )
                except httpx.RequestError:
                    fail(
                        503,
                        "runtime_unavailable",
                        "The Orchestrator is unavailable. Tests were not marked as passed",
                    )
                if response.status_code >= 400:
                    fail(
                        422 if response.status_code < 500 else 503,
                        "test_execution_failed",
                        "The Orchestrator could not execute an example. No passing evidence was recorded",
                    )
                package = validate("ContextPackage", response.json())
                actual = package["outcome"]["value"]
                expected = example["expected"]
                if isinstance(expected, str):
                    expected = {"yes_conditions": "yes_with_conditions", "cant": "cant_decide"}.get(
                        expected, expected
                    )
                actual_status = outcome_status(package["outcome"])
                actual_unit = package["outcome"].get("unit")
                for rule in package["rules"]:
                    coverage_status = {"applied": "met", "not_applicable": "not_met", "overridden": "not_met"}.get(rule["status"], rule["status"])
                    coverage[coverage_identity(rule, manifest)].add(coverage_status)
                results.append(
                    {
                        **example,
                        "id": example.get("id", str(index)),
                        "label": example.get("label", f"Example {index + 1}"),
                        "expected": expected,
                        "actual": actual,
                        "actualStatus": actual_status,
                        **({"actualUnit": actual_unit} if actual_unit is not None else {}),
                        "pass": compare(expected, actual, example.get("expectedStatus"), actual_status) and actual_unit == example.get("expectedUnit"),
                        "ms": round((time.perf_counter() - start) * 1000, 2),
                        "headline": package.get("wording", json.dumps(actual, ensure_ascii=False)),
                    }
                )
                if progress:
                    progress("test.example", {"index": index + 1, "total": len(examples), "exampleId": example["id"],
                                              "passed": results[-1]["pass"]})
        db.expire_all()
        if not user.active:
            fail(403, "actor_inactive", "The initiating account was deactivated while tests ran")
        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id, edit=True)
        if artifact_hash(v) != fingerprint:
            fail(409, "tests_stale", "This working version changed while tests ran. Run examples again")
        complete, outcomes = coverage_complete(manifest, results, coverage)
        result = {
            "pass": sum(r["pass"] for r in results),
            "total": len(results),
            "results": results,
            "coverage": {
                "complete": complete,
                "rules": {k: sorted(v) for k, v in coverage.items()},
                "outcomes": outcomes,
            },
            "artifactHash": fingerprint,
        }
        validate("TestResults", result)
        v.assembly = {**v.assembly, "tests": result}
        v.document = {**v.document, "examples": {"pass": result["pass"], "total": result["total"]}}
        audit(
            db,
            user.id,
            "tests.completed",
            f"{row.id}@{v.version}",
            row.domain,
            {"pass": result["pass"], "total": result["total"], "coverageComplete": complete},
        )
        if execution_id:
            put_document(db, "test_results", execution_id, {"contextId": context_id, "version": version_id,
                         "artifactHash": fingerprint, "actorId": actor_id, "result": result}, row.domain, actor_id)
        db.commit()
        return result
