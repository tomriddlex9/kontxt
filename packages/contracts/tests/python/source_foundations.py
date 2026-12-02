"""Cross-check canonical validation and generated Pydantic source contracts."""

import copy
import importlib.util
import sys
from pathlib import Path

from jsonschema import Draft202012Validator
from pydantic import ValidationError


def check_source_foundations(root: Path, schema: dict) -> None:
    module_path = root / "packages/contracts/gen/python/models.py"
    spec = importlib.util.spec_from_file_location("source_contract_models", module_path)
    models = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = models
    spec.loader.exec_module(models)

    def canonical(model: str, value: dict) -> bool:
        return Draft202012Validator({**schema, "$ref": "#/$defs/" + model}).is_valid(
            value
        )

    def reject_generated(model, value: dict) -> None:
        try:
            model.model_validate(value)
        except ValidationError:
            return
        raise AssertionError("Generated model accepted invalid source metadata")

    scope = {
        "organizationId": "org_local",
        "businessUnitId": "bu_default",
        "domain": "HR",
    }
    create = {
        "schemaVersion": "2",
        "name": "Employee warehouse",
        "kind": "databricks",
        "scope": scope,
        "ownerId": "usr_data",
        "configuration": {},
    }
    capabilities = {
        key: False for key in schema["$defs"]["SourceCapabilitiesV2"]["required"]
    }
    document = {
        **create,
        "id": "source_contract",
        "status": "unconfigured",
        "credentialReferenceConfigured": False,
        "capabilities": capabilities,
        "verification": {"local": {"status": "not_run"}, "live": {"status": "not_run"}},
        "createdAt": "2026-12-02T00:00:00+00:00",
        "updatedAt": "2026-12-02T00:00:00.123456Z",
    }
    for kind in schema["$defs"]["SourceKindV2"]["enum"]:
        value = {**create, "kind": kind}
        assert canonical("SourceConnectionCreateV2", value)
        assert models.SourceConnectionCreateV2.model_validate(value).kind == kind
    assert canonical("SourceConnectionV2", document)
    generated = models.SourceConnectionV2.model_validate(document)
    assert generated.verification.live.status == "not_run"
    assert generated.credentialReferenceConfigured is False
    assert generated.model_dump(by_alias=True, exclude_none=True) == document

    for configuration in [
        {"password": "test-value"},
        {"token": "test-value"},
        {"headers": {}},
        {"options": {}},
        {"sql": "select 1"},
        {"username": "test-user"},
    ]:
        value = {**create, "configuration": configuration}
        assert not canonical("SourceConnectionCreateV2", value)
        reject_generated(models.SourceConnectionCreateV2, value)
    for change in [
        {"scope": {"domain": "HR"}},
        {"status": "ready"},
        {"verification": document["verification"]},
        {"kind": "kafka"},
    ]:
        value = {**create, **change}
        assert not canonical("SourceConnectionCreateV2", value)
        reject_generated(models.SourceConnectionCreateV2, value)
    for configuration in [
        {"port": 0},
        {"description": "d" * 2001},
        {"endpoint": "https://test-user:test-value@example.test"},
        {"endpoint": "https://example.test?secret=test-value"},
    ]:
        assert not canonical(
            "SourceConnectionCreateV2", {**create, "configuration": configuration}
        )
    reject_generated(
        models.SourceConnectionV2, {**document, "secretReference": "secret_opaque"}
    )

    passed = {
        "status": "passed",
        "checkedAt": "2026-12-02T00:00:00Z",
        "evidenceId": "evidence_contract",
    }
    value = {"local": passed, "live": {"status": "not_run"}}
    assert canonical("SourceVerificationV2", value)
    assert models.SourceVerificationV2.model_validate(value).live.status == "not_run"
    for invalid in [
        {"status": "passed"},
        {"status": "not_run", "evidenceId": "evidence_contract"},
        {**passed, "status": "failed"},
    ]:
        value = {"local": invalid, "live": {"status": "not_run"}}
        assert not canonical("SourceVerificationV2", value)
        reject_generated(models.SourceVerificationV2, value)

    attribute = {
        "dataProductId": "dp_employee",
        "dataProductVersion": "1.0.0",
        "attributeId": "start_date",
    }
    applicability = {
        "contextId": "ctx_tenure",
        "contextVersion": "1.0.0",
        "intentIds": ["intent_eligibility"],
    }
    fingerprint = "sha256:" + "a" * 64
    derived = {
        "schemaVersion": "2",
        "id": "derived_tenure",
        "version": "1.0.0",
        "scope": scope,
        "applicability": applicability,
        "name": "Employee tenure",
        "language": "cel",
        "expression": "reference_date - start_date",
        "inputs": [
            {
                "name": "start_date",
                "logicalType": "date",
                "source": {"kind": "attribute", "attribute": attribute},
            },
            {
                "name": "reference_date",
                "logicalType": "date",
                "source": {"kind": "request_input", "inputName": "reference_date"},
            },
        ],
        "resultType": "duration",
        "unit": "days",
        "nullBehavior": "error",
        "ownerId": "usr_data",
        "status": "proposed",
        "contentFingerprint": fingerprint,
        "createdAt": document["createdAt"],
    }
    assert canonical("DerivedDefinitionV2", derived)
    assert models.DerivedDefinitionV2.model_validate(derived).language == "cel"
    value = {**derived, "language": "python"}
    assert not canonical("DerivedDefinitionV2", value)
    reject_generated(models.DerivedDefinitionV2, value)
    value = copy.deepcopy(derived)
    del value["inputs"][0]["source"]["attribute"]["dataProductVersion"]
    assert not canonical("DerivedDefinitionV2", value)
    reject_generated(models.DerivedDefinitionV2, value)
    binding = {
        "schemaVersion": "2",
        "id": "binding_tenure",
        "version": "1.0.0",
        "scope": scope,
        "applicability": applicability,
        "termId": "term_tenure",
        "knowledgePins": [{"kpId": "kp_leave", "version": "1.0.0", "ruleIds": ["R1"]}],
        "target": {
            "kind": "derived",
            "definition": {"id": "derived_tenure", "version": "1.0.0"},
        },
        "logicalType": "duration",
        "unit": "days",
        "entityMeaning": "Employment episode",
        "temporalMeaning": "Service through requested reference date",
        "cardinality": "one",
        "ownerId": "usr_data",
        "status": "proposed",
        "approvalIds": [],
        "createdAt": document["createdAt"],
    }
    assert canonical("SemanticBindingV2", binding)
    assert (
        models.SemanticBindingV2.model_validate(binding).applicability.contextVersion
        == "1.0.0"
    )
    value = copy.deepcopy(binding)
    del value["applicability"]["contextVersion"]
    assert not canonical("SemanticBindingV2", value)
    reject_generated(models.SemanticBindingV2, value)

    asset = {
        "schemaVersion": "2",
        "id": "asset_employee",
        "sourceId": "source_contract",
        "scope": scope,
        "name": "Employee",
        "kind": "table",
        "nativeIdentifier": "hr.employee",
        "revision": "revision_1",
        "schemaFingerprint": fingerprint,
        "attributes": [
            {
                "id": "employee_id",
                "name": "Employee ID",
                "nativeType": "varchar",
                "logicalType": "string",
                "nullable": False,
                "classification": "restricted",
            }
        ],
        "keyAttributeIds": ["employee_id"],
        "recordGrain": "One employee",
        "discoveredAt": document["createdAt"],
    }
    assert canonical("SourceAssetV2", asset)
    assert (
        models.SourceAssetV2.model_validate(asset).attributes[0].logicalType == "string"
    )
    asset_pin = {
        "assetId": "asset_employee",
        "revision": "revision_1",
        "schemaFingerprint": fingerprint,
    }
    product = {
        "schemaVersion": "2",
        "dataProductId": "dp_employee",
        "version": "1.0.0",
        "scope": scope,
        "name": "Employees",
        "purpose": "Approved employee identity",
        "ownerId": "usr_data",
        "status": "draft",
        "sourceAssets": [asset_pin],
        "attributes": [
            {
                "id": "employee_id",
                "name": "Employee ID",
                "description": "Approved employee identifier",
                "logicalType": "string",
                "nullable": False,
                "classification": "restricted",
                "sourceAssetId": "asset_employee",
                "sourceAttributeId": "employee_id",
            }
        ],
        "keyAttributeIds": ["employee_id"],
        "recordGrain": "One employee",
        "servingMode": "materialized",
        "refreshPolicy": {
            "maxStalenessSeconds": 3600,
            "compatibleDataRefresh": "approved_policy",
            "intervalSeconds": 600,
        },
        "contentFingerprint": fingerprint,
        "createdAt": document["createdAt"],
    }
    assert canonical("DataProductVersionV2", product)
    assert models.DataProductVersionV2.model_validate(product).version == "1.0.0"
    value = copy.deepcopy(product)
    value["keyAttributeIds"] = []
    assert not canonical("DataProductVersionV2", value)
    value = copy.deepcopy(product)
    value["refreshPolicy"]["intervalSeconds"] = 0
    assert not canonical("DataProductVersionV2", value)
    snapshot = {
        "schemaVersion": "2",
        "id": "snapshot_employee",
        "scope": scope,
        "dataProduct": {"dataProductId": "dp_employee", "version": "1.0.0"},
        "sourceAssets": [asset_pin],
        "status": "ready",
        "observedAt": document["createdAt"],
        "artifactReference": "artifact_employee",
        "contentFingerprint": fingerprint,
        "rowCount": 0,
        "validationEvidenceId": "validation_employee",
    }
    from pydantic import TypeAdapter

    assert canonical("SourceSnapshotV2", snapshot)
    assert TypeAdapter(models.SourceSnapshotV2).validate_python(snapshot).rowCount == 0
    for required in [
        "artifactReference",
        "contentFingerprint",
        "rowCount",
        "validationEvidenceId",
    ]:
        value = {key: item for key, item in snapshot.items() if key != required}
        assert not canonical("SourceSnapshotV2", value)
        try:
            TypeAdapter(models.SourceSnapshotV2).validate_python(value)
        except ValidationError:
            pass
        else:
            raise AssertionError("Ready snapshot accepted without validation artifacts")
