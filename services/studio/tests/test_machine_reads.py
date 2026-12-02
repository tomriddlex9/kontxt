"""Saved package recovery never expands a machine's current execution scopes."""
import copy
from datetime import UTC, datetime, timedelta

import httpx
import jwt
from test_studio import login, package_fixture

pytest_plugins = ["test_studio"]


def register(client, headers, name="Scoped recovery client"):
    response = client.post("/v1/admin/api-clients", headers=headers, json={"name": name, "kind": "app", "domains": ["HR"],
                           "contextIds": ["ctx_wfa"], "employeeIds": ["E1042"], "rateLimitPerSecond": 10})
    assert response.status_code == 201
    return response.json()


def token(client, credential):
    response = client.post("/v1/oauth/token", data={"grant_type": "client_credentials", "client_id": credential["client"]["id"],
                           "client_secret": credential["clientSecret"]})
    assert response.status_code == 200
    return {"Authorization": "Bearer " + response.json()["access_token"]}


def save_package(client, credential, run_id):
    package = {**package_fixture(run_id, missing=False, value=True), "caller_id": credential["client"]["id"],
               "caller_kind": "app", "mode": "live", "principal_grant_version": credential["client"]["grantVersion"]}
    response = client.post("/v1/runs", headers={"Authorization": "Bearer internal-test-token"},
                           json={"package": package, "callerId": credential["client"]["id"], "employeeId": "E1042", "mode": "live"})
    assert response.status_code == 201
    return package


def test_current_machine_can_read_only_its_exact_full_package_and_revocation_is_immediate(client, monkeypatch):
    monkeypatch.setattr("app.application.machine_clients.httpx.post", lambda *a, **k: httpx.Response(200))
    admin = login(client)
    first, second = register(client, admin), register(client, admin, "Different caller")
    first_token, second_token = token(client, first), token(client, second)
    package = save_package(client, first, "run_machine_recovery")
    path = "/v1/machine/runs/run_machine_recovery"
    response = client.get(path, headers=first_token)
    assert response.status_code == 200 and response.json() == package
    assert response.headers["cache-control"] == "no-store"
    assert client.get(path, headers=second_token).status_code == 403
    assert client.get("/v1/runs", headers=first_token).status_code == 401
    assert client.get("/v1/runs/run_machine_recovery", headers=first_token).status_code == 401
    assert client.get(path, headers=admin).status_code == 401
    rotated = client.post(f"/v1/admin/api-clients/{first['client']['id']}:rotate", headers=admin).json()
    assert client.get(path, headers=first_token).status_code == 403
    current = token(client, rotated)
    # Rotation does not erase legitimate ownership of old packages.
    assert client.get(path, headers=current).json() == package
    assert client.patch(f"/v1/admin/api-clients/{first['client']['id']}", headers=admin, json={"active": False}).status_code == 200
    assert client.get(path, headers=current).status_code == 403


def test_machine_history_rechecks_current_context_person_domain_and_token_claims(client, monkeypatch):
    monkeypatch.setattr("app.application.machine_clients.httpx.post", lambda *a, **k: httpx.Response(200))
    admin = login(client)
    credential = register(client, admin)
    original_token = token(client, credential)
    package = save_package(client, credential, "run_machine_scopes")
    path = "/v1/machine/runs/" + package["run_id"]
    update_path = f"/v1/admin/api-clients/{credential['client']['id']}"
    assert client.patch(update_path, headers=admin, json={"employeeIds": ["E1107"]}).status_code == 200
    assert client.get(path, headers=original_token).status_code == 403
    assert client.get(path, headers=token(client, credential)).status_code == 403
    assert client.patch(update_path, headers=admin, json={"employeeIds": ["E1042"], "contextIds": ["ctx_pl_elig"]}).status_code == 200
    assert client.get(path, headers=token(client, credential)).status_code == 403
    # A valid signature cannot make stale, attenuated or privileged claims equal
    # the explicitly registered grant. No caller-controlled auth shortcuts exist.
    current = token(client, credential)["Authorization"].removeprefix("Bearer ")
    decoded = jwt.decode(current, options={"verify_signature": False})
    for change in [{"domains": ["IT"]}, {"roles": ["admin"]}, {"mode": "test"}, {"preview_as": "usr_E1042"}]:
        claims = {**copy.deepcopy(decoded), **change}
        forged = jwt.encode(claims, client.app.state.settings.access_private_key_path.read_bytes(), algorithm="EdDSA", headers={"kid": "local-access"})
        assert client.get(path, headers={"Authorization": "Bearer " + forged}).status_code == 403
    expired = {**decoded, "exp": datetime.now(UTC) - timedelta(seconds=1)}
    expired_token = jwt.encode(expired, client.app.state.settings.access_private_key_path.read_bytes(), algorithm="EdDSA", headers={"kid": "local-access"})
    assert client.get(path, headers={"Authorization": "Bearer " + expired_token}).status_code == 401
