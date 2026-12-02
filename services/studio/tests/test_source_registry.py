"""Metadata registration, current scope authorization and evidence honesty."""


import pytest
from sqlalchemy import select
from test_studio import login

from app.db import AuditEvent, User
from app.infrastructure.database import BusinessUnitRecord, SourceConnectionRecord, SourceMembershipRecord
from app.seed import seed

pytest_plugins = ["test_studio"]


def request_body(**changes):
    return {"schemaVersion": "2", "name": "Employee warehouse", "kind": "postgres",
            "scope": {"organizationId": "org_local", "businessUnitId": "bu_default", "domain": "HR"},
            "ownerId": "usr_data", "configuration": {"host": "warehouse.example", "database": "people"}, **changes}


def register(client, headers, **changes):
    response = client.post("/v2/sources", headers=headers, json=request_body(**changes))
    assert response.status_code == 201, response.text
    return response.json()


def test_source_registration_is_persisted_unconfigured_and_safely_audited(client):
    headers = login(client)
    source = register(client, headers)
    assert source["status"] == "unconfigured"
    assert not source["credentialReferenceConfigured"]
    assert not any(source["capabilities"].values())
    assert source["verification"] == {"local": {"status": "not_run"}, "live": {"status": "not_run"}}
    assert "secretReference" not in source
    assert client.get(f"/v2/sources/{source['id']}", headers=headers).json() == source
    assert client.get("/v2/sources", headers=headers).json()["items"] == [source]
    with client.app.state.session_factory() as db:
        stored = db.get(SourceConnectionRecord, source["id"])
        assert stored.configuration == request_body()["configuration"]
        event = db.scalar(select(AuditEvent).where(AuditEvent.action == "source.registered"))
        assert "warehouse.example" not in str(event.detail)
        assert event.detail["businessUnitId"] == "bu_default"


def test_scopes_contain_only_current_authorized_owners_and_permissions(client):
    owner = login(client, "data@context.local")
    options = client.get("/v2/source-scopes", headers=owner).json()["items"]
    assert {item["scope"]["domain"] for item in options} == {"HR", "IT"}
    assert all(item["canCreate"] and item["owners"] == [{"id": "usr_data", "name": "Data owner"}] for item in options)
    reviewer = login(client, "reviewer@context.local")
    assert all(not item["canCreate"] for item in client.get("/v2/source-scopes", headers=reviewer).json()["items"])
    assert client.post("/v2/sources", headers=reviewer, json=request_body()).status_code == 403
    asker = login(client, "priya@context.local")
    assert client.get("/v2/sources", headers=asker).status_code == 403
    assert client.get("/v2/source-scopes").status_code == 401


def test_admin_without_current_bu_membership_cannot_read_or_create(client):
    headers = login(client)
    source = register(client, headers)
    with client.app.state.session_factory.begin() as db:
        membership = db.get(SourceMembershipRecord, ("usr_admin", "org_local", "bu_default", "HR"))
        membership.active = False
    assert client.get("/v2/sources", headers=headers).json()["items"] == []
    assert client.get(f"/v2/sources/{source['id']}", headers=headers).status_code == 404
    assert client.post(f"/v2/sources/{source['id']}:disable", headers=headers).status_code == 404
    assert client.post("/v2/sources", headers=headers, json=request_body()).status_code == 404
    assert all(item["scope"]["domain"] != "HR" for item in client.get("/v2/source-scopes", headers=headers).json()["items"])


def test_cross_bu_source_and_owner_cannot_be_used(client):
    headers = login(client)
    with client.app.state.session_factory.begin() as db:
        db.add(BusinessUnitRecord(id="bu_private", organization_id="org_local", name="Private business unit"))
        db.flush()
        row = SourceConnectionRecord(id="source_" + "a" * 32, organization_id="org_local", business_unit_id="bu_private",
            domain="HR", name="Private source", kind="upload", configuration={}, owner_id="usr_data", created_by="usr_admin")
        db.add(row)
    assert client.get("/v2/sources/source_" + "a" * 32, headers=headers).status_code == 404
    assert client.get("/v2/sources?businessUnitId=bu_private", headers=headers).json()["items"] == []
    body = request_body()
    body["scope"]["businessUnitId"] = "bu_private"
    assert client.post("/v2/sources", headers=headers, json=body).status_code == 404
    with client.app.state.session_factory.begin() as db:
        db.get(SourceMembershipRecord, ("usr_data", "org_local", "bu_default", "HR")).active = False
    assert client.post("/v2/sources", headers=headers, json=request_body()).status_code == 422


@pytest.mark.parametrize("changes", [
    {"password": "sentinel-sensitive-value"}, {"status": "connected"},
    {"verification": {"live": {"status": "passed"}}}, {"capabilities": {"liveRead": True}},
    {"configuration": {"token": "sentinel-sensitive-value"}},
    {"configuration": {"endpoint": "https://user:sentinel-sensitive-value@source.example"}},
    {"configuration": {"endpoint": "https://source.example?token=sentinel-sensitive-value"}},
    {"configuration": {"endpoint": "https://source.example/%3Ftoken=sentinel-sensitive-value"}},
    {"configuration": {"description": "password=sentinel-sensitive-value"}},
    {"configuration": {"database": "postgresql://user:sentinel-sensitive-value@source.example"}},
    {"configuration": {"endpoint": "https://source.example/%0Apath"}},
    {"configuration": {"description": "line\x00break"}}, {"name": "bad\nname"},
])
def test_registration_rejects_secrets_and_forged_state_without_echoing_values(client, changes):
    response = client.post("/v2/sources", headers=login(client), json=request_body(**changes))
    assert response.status_code == 422
    assert "sentinel-sensitive-value" not in response.text
    with client.app.state.session_factory() as db:
        assert db.scalar(select(SourceConnectionRecord.id)) is None
        assert db.scalar(select(AuditEvent).where(AuditEvent.action == "source.registered")) is None


def test_secret_references_fail_explicitly_until_secure_store_exists(client):
    response = client.post("/v2/sources", headers=login(client), json=request_body(secretReference="secret_opaque"))
    assert response.status_code == 501
    assert response.json()["code"] == "source_secret_store_unavailable"
    assert "secret_opaque" not in response.text


def test_disable_is_owner_authorized_and_idempotent(client):
    headers = login(client)
    source = register(client, headers)
    path = f"/v2/sources/{source['id']}:disable"
    reviewer = login(client, "reviewer@context.local")
    assert client.post(path, headers=reviewer).status_code == 403
    owner = login(client, "data@context.local")
    first = client.post(path, headers=owner)
    assert first.status_code == 200
    assert first.json()["status"] == "disabled"
    assert client.post(path, headers=owner).json() == first.json()
    with client.app.state.session_factory() as db:
        assert len(list(db.scalars(select(AuditEvent).where(AuditEvent.action == "source.disabled")))) == 1


def test_list_cursor_filters_and_current_domain_revocation(client):
    headers = login(client)
    expected = sorted(register(client, headers, name=f"Source {i}")["id"] for i in range(3))
    one = client.get("/v2/sources?limit=2&domain=HR", headers=headers).json()
    assert [row["id"] for row in one["items"]] == expected[:2]
    two = client.get("/v2/sources", params={"limit": 2, "cursor": one["nextCursor"]}, headers=headers).json()
    assert [row["id"] for row in two["items"]] == expected[2:]
    assert "nextCursor" not in two
    for query in ("limit=0", "limit=101", "cursor=not-valid", "cursor=", "cursor=YQ=="):
        assert client.get("/v2/sources?" + query, headers=headers).status_code == 422
    with client.app.state.session_factory.begin() as db:
        db.get(User, "usr_admin").domains = ["IT"]
    assert client.get("/v2/sources", headers=headers).json()["items"] == []


def test_reseed_cannot_restore_deleted_or_revoked_memberships(client):
    with client.app.state.session_factory.begin() as db:
        row = db.get(SourceMembershipRecord, ("usr_admin", "org_local", "bu_default", "HR"))
        row.active = False
        db.delete(db.get(SourceMembershipRecord, ("usr_admin", "org_local", "bu_default", "IT")))
    seed(client.app.state.settings)
    with client.app.state.session_factory() as db:
        assert not db.get(SourceMembershipRecord, ("usr_admin", "org_local", "bu_default", "HR")).active
        assert db.get(SourceMembershipRecord, ("usr_admin", "org_local", "bu_default", "IT")) is None


def test_inactive_owner_and_role_revocation_take_effect_immediately(client):
    headers = login(client)
    source = register(client, headers)
    owner = login(client, "data@context.local")
    with client.app.state.session_factory.begin() as db:
        db.get(User, "usr_data").roles = ["asker"]
    assert client.post(f"/v2/sources/{source['id']}:disable", headers=owner).status_code == 403
    assert client.post("/v2/sources", headers=headers, json=request_body()).status_code == 422
    assert all(not item["canCreate"] for item in client.get("/v2/source-scopes", headers=headers).json()["items"])
