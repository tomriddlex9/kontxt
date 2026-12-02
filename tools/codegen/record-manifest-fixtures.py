"""Record public, synthetic historical Manifest artifacts from canonical inputs.

uv run --project services/studio python tools/codegen/record-manifest-fixtures.py --write
uv run --project services/studio python tools/codegen/record-manifest-fixtures.py --check

Unsigned reconstruction and verification are deterministic. Recording uses a new
in-memory Ed25519 key, so re-recording rotates the public fixture key/signatures.
No private key, .env, runtime signing authority, grant or approval is read/written.
These source-derived snapshots do not claim current runtime authorization.
"""
import argparse
import copy
import hashlib
import json
import re
from pathlib import Path

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "apps/web/src/mocks/fixtures/recorded-manifests.json"
KEY_ID = "recorded-fixture-manifest-v1"
PROFILES = ("ctx_wfa", "ctx_pl_elig")


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def digest(value):
    return "sha256:" + hashlib.sha256(canonical(value)).hexdigest()


def provenance(path):
    return {"path": str(path.relative_to(ROOT)), "sha256": "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()}


def source_rule_id(rule):
    return rule.get("source_rule_id") or rule["id"].removeprefix("remote_").removeprefix("device_")


def reconstruct():
    schema_path = ROOT / "packages/contracts/schemas/models.schema.json"
    schema = json.loads(schema_path.read_text())
    seed_path = ROOT / "db/seed/demo.json"
    seed = json.loads(seed_path.read_text())
    assert json.loads((ROOT / "apps/web/src/mocks/fixtures/demo.json").read_text()) == seed, "Regenerate the mirrored canonical fixture first"
    definitions = schema["$defs"]
    validators = {name: Draft202012Validator({"$defs": definitions, "$ref": f"#/$defs/{name}"})
                  for name in ("Context", "Kp", "DataProduct", "Manifest")}
    policies = {}
    for policy in seed["kps"] + seed["kpVersions"]:
        validators["Kp"].validate(policy)
        key = (policy["id"], policy["version"])
        assert key not in policies or policies[key] == policy, "Conflicting original policy snapshots"
        policies[key] = policy
    products = {product["id"]: product for product in seed["dataProducts"]}
    for product in products.values():
        validators["DataProduct"].validate(product)
    records = []
    for profile in PROFILES:
        snapshot = next(context for context in seed["contexts"] if context["id"] == profile)
        validators["Context"].validate(snapshot)
        assert snapshot["state"] in {"live", "expiring", "needs_attention"} and snapshot["liveVersion"] == snapshot["version"], "Only a recorded published snapshot can have a Manifest"
        source_path = ROOT / f"services/orchestrator/manifests/{profile}.source.json"
        manifest = json.loads(source_path.read_text())
        assert all(manifest[key] == snapshot[field] for key, field in (("context_id", "id"), ("name", "name"), ("version", "version"))), "Profile identity differs from the published snapshot"
        assert manifest["status"] == "live" and manifest["intent"]["outcome_type"] == snapshot["outcomeType"]
        assert {"dp_" + item for item in manifest["data_products"]} == set(snapshot["dataProducts"])
        assert manifest["governance"]["domains"] == [snapshot["domain"]]
        assert "access" not in manifest["governance"], "Review newly authored access separately; this historical fixture supplies no grants"
        assert not manifest["chains"] and not manifest["relationships"], "Additional executable relationships need a reviewed fixture profile"
        pins = {(pin["kpId"], pin["version"]): set(pin["ruleIds"]) for pin in snapshot["pins"]}
        assert len(pins) == len(snapshot["pins"]), "Duplicate policy pins"
        selected = {(kp, version, rule_id) for (kp, version), rule_ids in pins.items() for rule_id in rule_ids}
        referenced = set()
        for rule in manifest["rules"]:
            reference = (rule["kp"], rule["kp_version"], source_rule_id(rule))
            assert reference in selected, "Executable rule is not selected by this exact published pin"
            original = next(item for item in policies[reference[:2]]["rules"] if item["id"] == reference[2])
            rule.update(source_rule_id=reference[2], text=original["then"], page=original["page"])
            referenced.add(reference)
        for condition in manifest["conditions"]:
            match = re.fullmatch(r"([^@]+)@([^#]+)#(.+)", condition["policy"])
            if match:
                reference = match.groups()
            else:
                candidates = [(kp, version, rule_id) for kp, version, rule_id in selected
                              for rule in policies[(kp, version)]["rules"] if rule["id"] == rule_id
                              and condition["policy"] == f"{policies[(kp, version)]['name']}, Rule {rule['n']}"]
                assert len(candidates) == 1, "Legacy condition label must identify exactly one original selected policy rule"
                reference = candidates[0]
            assert reference in selected, "Condition is not backed by an exact selected policy rule"
            condition["policy"] = f"{reference[0]}@{reference[1]}#{reference[2]}"
            referenced.add(reference)
        assert referenced == selected, "A selected policy rule is missing from executable predicates or explicit conditions"
        assert sorted(manifest["execution"]["order"]) == sorted(rule["id"] for rule in manifest["rules"])
        input_fields = manifest["intent"]["input_schema"].get("properties", {})
        for binding in manifest["bindings"]:
            source, field = binding["source"], binding.get("field")
            if source == "question":
                assert field in input_fields, "Question binding is missing from the typed input schema"
                continue
            if source == "derived":
                match = re.fullmatch(r"(days_since|working_days_until)\(([a-z_]+)\.([a-z_]+)\)", binding["expr"])
                assert match, "Unsupported derived fixture binding"
                source, field = match[2], match[3]
                if source == "request":
                    assert input_fields[field].get("format") == "date", "Date calculation needs a typed date input"
                    continue
            assert "dp_" + source in snapshot["dataProducts"], "Binding uses an unselected data product"
            fields = [item for table in products["dp_" + source]["tables"] for item in table["fields"] if item["name"] == field]
            assert fields, "Binding field is missing from the canonical catalog"
            if binding["source"] == "derived":
                assert all(item["type"] == "date" for item in fields), "Date calculation source has the wrong catalog type"
            if any(item.get("pii") for item in fields):
                binding["pii"] = True
        # Preserve display-level legacy caller labels exactly. This snapshot does
        # not register machine identities or translate labels into permissions.
        manifest["governance"].update(callers=copy.deepcopy(snapshot["callers"]), review_by=snapshot["reviewBy"])
        manifest["knowledge_pins"] = [{"kp_id": kp, "kp_version": version, "payload_hash": digest(policies[(kp, version)])}
                                       for kp, version in pins]
        manifest.pop("manifest_hash", None)
        manifest.pop("signature", None)
        manifest["manifest_hash"] = digest(manifest)
        validators["Manifest"].validate({**manifest, "signature": "fixture-recording-pending"})
        records.append({"contextSnapshot": copy.deepcopy(snapshot), "snapshotHash": digest(snapshot),
                        "source": provenance(source_path), "manifest": manifest})
    return {"formatVersion": 1, "fixtureOnly": True, "approvalEvidence": False, "accessGrantEvidence": False,
            "notice": "Historical synthetic source-derived artifacts. Signatures prove fixture integrity only; no runtime authority, human approvals or data grants are represented.",
            "keyId": KEY_ID,
            "provenance": {"seed": provenance(seed_path), "schema": provenance(schema_path), "generator": provenance(Path(__file__))},
            "records": records}


def signature(private_key, manifest, kid):
    return jwt.encode({key: manifest[key] for key in ("context_id", "version", "manifest_hash")}, private_key,
                      algorithm="EdDSA", headers={"kid": kid, "typ": "JWT"})


def verify(bundle, expected):
    public_key = bundle["publicKey"]
    assert public_key.startswith("-----BEGIN PUBLIC KEY-----") and "PRIVATE KEY" not in public_key
    unsigned = copy.deepcopy(bundle)
    unsigned.pop("publicKey")
    for record in unsigned["records"]:
        signed = record["manifest"].pop("signature")
        probe = record.pop("signatureWithRuntimeKid")
        claims = {key: record["manifest"][key] for key in ("context_id", "version", "manifest_hash")}
        for token, kid in ((signed, KEY_ID), (probe, "local-manifest")):
            assert jwt.get_unverified_header(token) == {"alg": "EdDSA", "kid": kid, "typ": "JWT"}
            assert jwt.decode(token, public_key, algorithms=["EdDSA"], options={"verify_aud": False}) == claims
    assert unsigned == expected, "Recorded inputs or unsigned artifacts are stale; review and explicitly re-record"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--check", action="store_true")
    args = parser.parse_args()
    expected = reconstruct()
    if args.write:
        private_key = Ed25519PrivateKey.generate()  # Never exported or persisted.
        bundle = copy.deepcopy(expected)
        bundle["publicKey"] = private_key.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).decode()
        for record in bundle["records"]:
            record["signatureWithRuntimeKid"] = signature(private_key, record["manifest"], "local-manifest")
            record["manifest"]["signature"] = signature(private_key, record["manifest"], KEY_ID)
        verify(bundle, expected)
        OUTPUT.write_text(json.dumps(bundle, indent=2, ensure_ascii=False) + "\n")
        print("Recorded two synthetic Manifest fixtures with public verification material only.")
    else:
        verify(json.loads(OUTPUT.read_text()), expected)
        print("Recorded Manifest signatures, exact source provenance and canonical unsigned reconstruction verified.")
