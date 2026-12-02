"""Bounded OAuth recovery probe using only a previously disabled synthetic E2E client.

Never prints credentials, packages or employee values. The selected fixture and
any created cross-caller client are disabled in finally. Does not edit Manifests.
Use --discover to list only a safe candidate count without mutations.
"""
import argparse
import json
import os
import re
import secrets
import time
from datetime import date, timedelta
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[2]
for line in (ROOT / ".env").read_text().splitlines():
    if line and not line.startswith("#") and "=" in line:
        key, value = line.split("=", 1)
        os.environ.setdefault(key, value)
ARGS = argparse.ArgumentParser()
ARGS.add_argument("--discover", action="store_true")
ARGS.add_argument("--client-id", help="Exact disabled test-owned client approved for this probe")
ARGS.add_argument("--context-id", help="Exact published synthetic Context verified by its fixture owner")
ARGS = ARGS.parse_args()
if bool(ARGS.client_id) != bool(ARGS.context_id):
    raise SystemExit("Supply both exact synthetic fixture identifiers")
STATE = {"stage": "login"}
SYNTHETIC = re.compile(r"\b(e2e|test|audit|browser|acceptance|disposable)\b", re.I)
EXCLUDED_CONTEXT = "ctx_0d13081f14b041a6"


def main():
    studio = os.environ["STUDIO_API_URL"].rstrip("/")
    runtime = os.environ["ORCHESTRATOR_URL"].rstrip("/")
    primary = cross_id = session = None
    touched = False
    cleanup = []
    cross_name = "E2E recovery outsider " + secrets.token_hex(4)
    with httpx.Client(timeout=20) as client:
        try:
            response = client.post(studio + "/v1/auth/login", json={
                "email": "admin@context.local", "password": os.environ["SEED_ADMIN_PASSWORD"]})
            response.raise_for_status()
            session = response.json()["session_token"]
            admin = {"Authorization": "Bearer " + session}
            response = client.get(studio + "/v1/auth/me", headers=admin)
            response.raise_for_status()
            access = response.json()["access_token"]
            response = client.get(studio + "/v1/admin/api-clients", headers=admin)
            response.raise_for_status()
            clients = response.json()
            STATE["stage"] = "discover_metadata"
            response = client.get(runtime + "/v1/contexts", headers={"Authorization": "Bearer " + access})
            response.raise_for_status()
            summaries = response.json()
            manifests=[]
            eligible_contexts={context_id for registered in clients if not registered["active"] and (SYNTHETIC.search(registered["name"]) or registered["id"] == ARGS.client_id) and EXCLUDED_CONTEXT not in registered["contextIds"] and (not ARGS.client_id or registered["id"] == ARGS.client_id) for context_id in registered["contextIds"] if not ARGS.context_id or context_id == ARGS.context_id}
            for summary in summaries:
                if summary["id"] not in eligible_contexts:
                    continue
                response=client.get(studio+f"/v1/contexts/{summary['id']}/versions/{summary['version']}/manifest",headers=admin)
                # Historical synthetic runtime capsules may outlive a Studio draft
                # with no downloadable publication. They are not safe fixtures.
                if response.status_code == 404:
                    continue
                response.raise_for_status()
                manifests.append(response.json())
            candidates = []
            for registered in clients:
                if ARGS.client_id and (registered["id"] != ARGS.client_id or registered["contextIds"] != [ARGS.context_id]):
                    continue
                if registered["active"] or (not SYNTHETIC.search(registered["name"]) and registered["id"] != ARGS.client_id) or EXCLUDED_CONTEXT in registered["contextIds"] or (ARGS.client_id and registered["id"] != ARGS.client_id):
                    continue
                for manifest in manifests:
                    schema = manifest["intent"]["input_schema"]
                    fields = schema.get("properties", {})
                    if (manifest["context_id"] not in registered["contextIds"]
                            or registered["id"] not in manifest["governance"]["callers"]
                            or (not SYNTHETIC.search(manifest["name"]) and manifest["context_id"] != ARGS.context_id)
                            or not {"days", "start_date", "abroad_days", "destination"} <= fields.keys()
                            or fields["destination"].get("type") != "string"
                            or fields["destination"].get("maxLength", 10000) < 5000
                            or "E1042" not in registered["employeeIds"]):
                        continue
                    candidates.append((registered, manifest))
            if ARGS.discover:
                print(json.dumps({"eligibleDisabledSyntheticClients": len(candidates)}))
                return
            assert candidates, "No approved disabled synthetic fixture candidate"
            primary, manifest = candidates[0]
            STATE["stage"] = "rotate_fixture_secret"
            touched = True
            response = client.post(studio + f"/v1/admin/api-clients/{primary['id']}:rotate", headers=admin)
            response.raise_for_status()
            secret = response.json()["clientSecret"]
            response = client.patch(studio + f"/v1/admin/api-clients/{primary['id']}", headers=admin, json={"active": True})
            response.raise_for_status()

            def oauth(client_id, client_secret):
                response = client.post(studio + "/v1/oauth/token", data={
                    "grant_type": "client_credentials", "client_id": client_id, "client_secret": client_secret})
                response.raise_for_status()
                return response.json()["access_token"]

            token = oauth(primary["id"], secret)
            headers = {"Authorization": "Bearer " + token}
            STATE["stage"] = "oversized_resolve"
            response = client.post(runtime + f"/v1/contexts/{manifest['context_id']}:resolve", headers=headers, json={
                "employee_id": "E1042", "inputs": {"days": 5,
                "start_date": (date.today() + timedelta(days=30)).isoformat(), "abroad_days": 10,
                "destination": "X" * 5000}})
            assert response.status_code == 413 and response.json()["code"] == "agent_package_too_large", "Expected explicit budget error"
            match = re.fullmatch(r'<(/v1/machine/runs/(run_[A-Za-z0-9_-]+))>; rel="alternate"', response.headers.get("Link", ""))
            assert match, "Machine recovery link unavailable"
            path, run_id = match.groups()
            STATE["stage"] = "owned_full_package"
            for _ in range(50):
                response = client.get(runtime + path, headers=headers)
                if response.status_code == 200:
                    break
                assert response.status_code in {403, 404, 503}, "Unexpected pending history response"
                time.sleep(.2)
            assert response.status_code == 200, "Saved callback not readable after delivery"
            package = response.json()
            assert package["run_id"] == run_id and package["caller_id"] == primary["id"] and len(package["steps"]) == 9, "Full package was projected or foreign"
            full_bytes = len(json.dumps(package, separators=(",", ":"), ensure_ascii=False).encode())
            assert full_bytes > 4096 and package["inputs"]["destination"] == "X" * 5000, "Full business evidence was lost"
            # The user-authorized control-plane read independently confirms the
            # exact saved package; no evaluation is called again for recovery.
            response = client.get(studio + "/v1/runs/" + run_id, headers=admin)
            response.raise_for_status()
            assert response.json() == package, "Machine recovery differs from retained package"
            STATE["stage"] = "cross_caller_denied"
            response = client.post(studio + "/v1/admin/api-clients", headers=admin, json={
                "name": cross_name, "kind": "app", "domains": primary["domains"],
                "contextIds": [manifest["context_id"]], "employeeIds": ["E1042"], "rateLimitPerSecond": 20})
            response.raise_for_status()
            outsider = response.json()
            cross_id = outsider["client"]["id"]
            outsider_token = oauth(cross_id, outsider["clientSecret"])
            assert client.get(runtime + path, headers={"Authorization": "Bearer " + outsider_token}).status_code == 403, "Cross-client history leaked"
            STATE["stage"] = "rotation_denied_old_token"
            response = client.post(studio + f"/v1/admin/api-clients/{primary['id']}:rotate", headers=admin)
            response.raise_for_status()
            secret = response.json()["clientSecret"]
            assert client.get(runtime + path, headers=headers).status_code == 403, "Revoked token read history"
            current_token = oauth(primary["id"], secret)
            response = client.get(runtime + path, headers={"Authorization": "Bearer " + current_token})
            assert response.status_code == 200 and response.json() == package, "Current owner lost permitted historical record"
            STATE["stage"] = "disable_denied"
            response = client.patch(studio + f"/v1/admin/api-clients/{primary['id']}", headers=admin, json={"active": False})
            response.raise_for_status()
            assert client.get(runtime + path, headers={"Authorization": "Bearer " + current_token}).status_code == 403, "Disabled client read history"
            result = {"oauthClientCredentials": True, "oversizedResolveStatus": 413,
                      "ownedFullRunStatus": 200, "exactRetainedPackage": True, "fullPackageBytes": full_bytes,
                      "crossCallerStatus": 403, "revokedTokenStatus": 403,
                      "currentOwnerHistoricalStatus": 200, "disabledClientStatus": 403}
            output = ROOT / ".local/security/machine-recovery-check.json"
            output.write_text(json.dumps(result, indent=2) + "\n")
            output.chmod(0o600)
            print(json.dumps(result, indent=2))
        finally:
            if session:
                admin = {"Authorization": "Bearer " + session}
                if cross_id is None:
                    response = client.get(studio + "/v1/admin/api-clients", headers=admin)
                    if response.status_code == 200:
                        cross_id = next((item["id"] for item in response.json() if item["name"] == cross_name), None)
                for client_id in ([primary["id"]] if primary and touched else []) + ([cross_id] if cross_id else []):
                    response = client.patch(studio + f"/v1/admin/api-clients/{client_id}", headers=admin, json={"active": False})
                    cleanup.append(response.status_code == 200 and response.json()["active"] is False)
                client.post(studio + "/v1/auth/logout", headers=admin)
                if not all(cleanup):
                    raise RuntimeError("Synthetic client cleanup requires recovery")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        diagnostic={}
        if isinstance(error,httpx.HTTPStatusError):
            diagnostic["httpStatus"]=error.response.status_code
            try: diagnostic["apiCode"]=error.response.json().get("code","unclassified")
            except ValueError: diagnostic["apiCode"]="non_json_response"
        print(json.dumps({"machineRecoveryCheck": "failed", "errorClass": type(error).__name__, **STATE,**diagnostic}))
        raise SystemExit(1) from None
