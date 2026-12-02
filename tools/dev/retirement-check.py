"""Queue a synthetic retirement during a coordinated Go outage, then verify recovery.

Run `queue` only after the coordinator stops the local Go runtime. Restart Go,
then run `verify`; verification never retries the retirement API. Only the
published value Context from .local/output-check.json can be selected.
"""
import argparse
import asyncio
import json
import os
import re
import time
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlsplit

import httpx
import psycopg
from temporalio.client import Client

ROOT = Path(__file__).resolve().parents[2]
STATE = ROOT / ".local/retirement-check.json"
AUDIT_REASON = "Local synthetic verification: durable retirement outage recovery"


class Refused(Exception):
    pass


def require(condition, message):
    if not condition:
        raise Refused(message)


def local_endpoint(value, *, database=False):
    parsed = urlsplit(value.replace("postgresql+psycopg://", "postgresql://"))
    require(parsed.hostname in {"localhost", "127.0.0.1", "::1"}, "Every drill endpoint must be loopback-local")
    require(parsed.scheme == ("postgresql" if database else "http"), "Use the expected local endpoint protocol")
    require(not parsed.query and not parsed.fragment, "Endpoint query parameters and fragments are not allowed")
    if not database:
        require(not parsed.username and not parsed.password and parsed.path in {"", "/"}, "HTTP endpoints must be plain local service origins")
    return value.rstrip("/")


def load_configuration():
    for line in (ROOT / ".env").read_text().splitlines():
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            os.environ.setdefault(key, value)
    require(os.environ.get("APP_ENV") in {"development", "test"}, "The drill is limited to explicit development or test environments")
    require(os.environ.get("LOCAL_FIXTURES", "").lower() == "true", "LOCAL_FIXTURES=true is required")
    require(os.environ.get("WORKFLOWS_ENABLED", "").lower() == "true", "Durable workflows must be enabled")
    require(bool(os.environ.get("INTERNAL_SERVICE_TOKEN")), "The internal service identity must be configured")
    studio = local_endpoint(os.environ["STUDIO_API_URL"])
    runtime = local_endpoint(os.environ["ORCHESTRATOR_URL"])
    database = local_endpoint(os.environ["MIGRATION_DATABASE_URL"], database=True).replace("postgresql+psycopg://", "postgresql://")
    temporal = os.environ["TEMPORAL_ADDRESS"]
    local_endpoint("http://" + temporal)
    return studio, runtime, database, temporal


def selected_context():
    value = json.loads((ROOT / ".local/output-check.json").read_text())["value"]
    context_id = value["contextId"]
    require(isinstance(context_id, str) and re.fullmatch(r"ctx_[A-Za-z0-9_-]{1,95}", context_id), "The recorded synthetic Context identifier is invalid")
    require(value.get("saved") is True, "The output drill must first have published and saved the synthetic value Context")
    return context_id


def metadata(database, context_id, version):
    # An owner connection is used only for targeted, read-only control metadata.
    # Never select employee facts, request questions, packages, reasons or secrets.
    with psycopg.connect(database, autocommit=True, connect_timeout=3,
                         options="-c default_transaction_read_only=on", application_name="retirement-drill-read") as connection, connection.cursor() as cursor:
        cursor.execute("""
            SELECT c.live_version,
              (SELECT state FROM studio_context_version WHERE context_id=c.id AND version=%s),
              (SELECT document->>'status' FROM studio_document WHERE kind='retirements' AND object_id=c.id),
              (SELECT count(*) FROM studio_audit_event WHERE action='retirement.requested' AND object_ref=c.id),
              (SELECT count(*) FROM studio_audit_event WHERE action='context.retired' AND object_ref=c.id)
            FROM studio_context c WHERE c.id=%s
        """, (version, context_id))
        result = cursor.fetchone()
    require(result is not None, "The selected synthetic Context is missing")
    return {"liveVersion": result[0], "versionState": result[1], "intentStatus": result[2],
            "requested": result[3], "retired": result[4]}


def save_control(context_id, version, phase):
    value = {"contextId": context_id, "version": version, "workflowId": "retirement-" + context_id, "phase": phase}
    temporary = STATE.with_suffix(".tmp")
    descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, "w") as output:
        output.write(json.dumps(value, indent=2) + "\n")
    temporary.replace(STATE)


async def workflow_completed(address, workflow_id):
    client = await asyncio.wait_for(Client.connect(address), timeout=3)
    description = await client.get_workflow_handle(workflow_id).describe(rpc_timeout=timedelta(seconds=3))
    return description.status is not None and description.status.name == "COMPLETED"


def execute(action):
    studio, runtime, database, temporal = load_configuration()
    context_id = selected_context()
    if action == "queue":
        require(not STATE.exists(), "A retirement drill control file already exists; verify that request instead of queueing again")
    else:
        state = json.loads(STATE.read_text())
        require(state.get("contextId") == context_id and state.get("workflowId") == "retirement-" + context_id,
                "Verification must use the same recorded synthetic value Context")
        require(state.get("phase") in {"prepared", "queued", "verified"}, "The drill phase is not recognized")
    with httpx.Client(timeout=20, follow_redirects=False) as client:
        if action == "queue":
            try:
                client.get(runtime + "/healthz", timeout=1)
            except httpx.ConnectError:
                pass
            else:
                raise Refused("The runtime is reachable; the coordinator must stop Go before queueing")
        login = client.post(studio + "/v1/auth/login", json={"email": "owner@context.local", "password": os.environ["SEED_ADMIN_PASSWORD"]})
        require(login.status_code == 200, "The local Context owner could not authenticate")
        headers = {"authorization": "Bearer " + login.json()["session_token"]}
        try:
            detail_response = client.get(studio + "/v1/contexts/" + context_id, headers=headers)
            require(detail_response.status_code == 200, "The owner cannot inspect the selected Context")
            detail = detail_response.json()
            require(detail.get("name", "").startswith("[Verification]") and detail.get("outcomeType") == "value",
                    "Only the labelled synthetic value verification Context may be retired")
            if action == "queue":
                version = detail.get("liveVersion")
                require(version and detail["version"] == version and detail["state"] in {"live", "needs_attention", "expiring"},
                        "The selected Context must be published without a separate working copy")
                before = metadata(database, context_id, version)
                require(before["intentStatus"] is None and before["requested"] == before["retired"] == 0,
                        "A retirement already exists; do not queue a second request")
                save_control(context_id, version, "prepared")
                response = client.post(studio + f"/v1/contexts/{context_id}:retire", headers=headers, json={"reason": AUDIT_REASON})
                require(response.status_code == 503 and response.json().get("code") in {"runtime_unavailable", "retirement_pending"},
                        "The retirement call did not report the coordinated runtime outage")
                pending = metadata(database, context_id, version)
                require(pending["intentStatus"] in {"pending", "dispatched"} and pending["liveVersion"] == version
                        and pending["versionState"] in {"live", "needs_attention", "expiring"}
                        and pending["requested"] == 1 and pending["retired"] == 0,
                        "The outage did not preserve exactly one unfulfilled retirement intent and the existing Live version")
                save_control(context_id, version, "queued")
                print("Retirement accepted during runtime outage: intent retained, Live version unchanged, control identifiers saved.")
            else:
                version = state["version"]
                deadline = time.monotonic() + 120
                while time.monotonic() < deadline:
                    recovered = metadata(database, context_id, version)
                    if (recovered["intentStatus"] == "delivered" and recovered["liveVersion"] is None
                            and recovered["versionState"] == "retired"
                            and asyncio.run(workflow_completed(temporal, state["workflowId"]))):
                        break
                    time.sleep(.25)
                else:
                    raise Refused("Background Temporal retirement did not complete within the verification window")
                require(recovered["requested"] == recovered["retired"] == 1, "Retirement request and completion must each be audited exactly once")
                identity = client.get(studio + "/v1/auth/me", headers=headers)
                require(identity.status_code == 200, "The owner runtime identity is unavailable")
                denied = client.post(runtime + f"/v1/contexts/{context_id}:run",
                                     headers={"authorization": "Bearer " + identity.json()["access_token"]},
                                     json={"employee_id": "E1042", "version": version, "mode": "live",
                                           "inputs": {"days": 1, "start_date": (date.today() + timedelta(days=30)).isoformat()}})
                require(denied.status_code == 410 and denied.json().get("code") == "context_retired",
                        "The runtime did not deny execution specifically because this Context is retired")
                save_control(context_id, version, "verified")
                print("Retirement recovery passed: Temporal completed without API retry, runtime denies execution, exactly one completion audit.")
        finally:
            try:
                client.post(studio + "/v1/auth/logout", headers=headers)
            except httpx.RequestError:
                pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["queue", "verify"])
    arguments = parser.parse_args()
    try:
        execute(arguments.action)
    except Refused as error:
        raise SystemExit("Retirement drill refused: " + str(error)) from None
    except Exception as error:  # noqa: BLE001 - CLI redaction boundary must not expose driver/request internals.
        # Do not expose request bodies, credentials, SQL text or driver details.
        raise SystemExit("Retirement drill failed safely (" + type(error).__name__ + ")") from None
