"""Runtime failures exposed by checking nullable storage and signing types."""

import copy

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import HTTPException
from test_studio import login

from app.application.machine_reads import machine_run
from app.db import DocumentRecord, VersionRecord
from app.publishing import compile_manifest

pytest_plugins = ["test_studio"]


def test_stale_grant_cannot_compile_a_source_missing_from_the_catalog(client):
    admin = login(client)
    created = client.post("/v1/contexts/ctx_wfa:clone", headers=admin, json={})
    assert created.status_code == 201
    context_id = created.json()["id"]
    with client.app.state.session_factory.begin() as db:
        version = db.get(VersionRecord, context_id + "@0.1.0")
        assembly = copy.deepcopy(version.assembly)
        for mapping in assembly["mappings"].values():
            if mapping["target"]["kind"] != "none":
                mapping["status"] = "confirmed"
        assembly["accessGrants"] = {"dp_hris": {"test": "granted"}, "dp_device": {"test": "granted"}}
        version.assembly = assembly
        # A stale grant must not bypass the continued existence of its catalog.
        db.delete(db.get(DocumentRecord, "dataProducts:dp_hris"))
        db.flush()
        with pytest.raises(HTTPException) as denied:
            compile_manifest(db, version, client.app.state.settings, "test")
        assert denied.value.status_code == 422
        assert denied.value.detail["code"] == "catalog_product_missing"
        assert version.manifest is None


def test_machine_recovery_requires_the_configured_ed25519_key_type(client):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    client.app.state.settings.access_private_key_path.write_bytes(key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    ))
    with client.app.state.session_factory() as db:
        with pytest.raises(HTTPException) as denied:
            machine_run(db, client.app.state.settings, "untrusted-test-token", "run_not_evaluated")
        assert denied.value.status_code == 503
        assert denied.value.detail["code"] == "verification_key_unavailable"
