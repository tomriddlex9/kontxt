"""Assembly mutations, exact-version test evidence and scoped approval commands."""
import copy
import json
import time
from collections import Counter, defaultdict
from typing import Annotated

import httpx
from fastapi import Depends, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import access_token, can_manage, fail, visible_domain
from app.contracts import validate
from app.db import AgentEvent, ContextRecord, User, VersionRecord, audit, now
from app.domain import (
    artifact_hash,
    context,
    document,
    identity,
    put_document,
    readiness,
    serialize_context,
    version,
)
from app.publishing import compile_manifest, register_manifest


def install_assembly_routes(app, settings, factory, get_db, get_user, internal, add_inbox):
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    @app.post("/v1/contexts/{context_id}/versions/{version_id}/tests:run")
    def run_tests(context_id: str, version_id: str, db: Db, user: CurrentUser):
        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id, edit=True)
        examples = copy.deepcopy(v.assembly.get("examples", []))
        if not examples:
            fail(422, "examples_required", "Add examples with expected outcomes before running tests")
        fingerprint = artifact_hash(v)
        test_version = f"{v.version}-test.{fingerprint[:12]}"
        manifest = compile_manifest(db, v, settings, "test", test_version)
        snapshot_id = f"{row.id}@{test_version}"
        if not db.get(VersionRecord, snapshot_id):
            db.add(VersionRecord(id=snapshot_id, context_id=row.id, version=test_version, state="test", revision=v.revision,
                                 document=copy.deepcopy(v.document), assembly=copy.deepcopy(v.assembly), manifest=manifest))
        audit(db, user.id, "tests.started", snapshot_id, row.domain, {"examples": len(examples)})
        db.commit()  # Runtime callbacks must be able to resolve the exact snapshot.
        register_manifest(manifest, settings)
        headers = {"Authorization": "Bearer " + access_token(user, settings, mode="test")}
        results, coverage = [], defaultdict(set)
        outcomes = Counter()
        with httpx.Client(timeout=15) as client:
            for index, example in enumerate(examples):
                inputs = copy.deepcopy(example["input"])
                employee_id = inputs.pop("employeeId", inputs.pop("employee_id", user.employee_id))
                inputs.pop("contextId", None)
                for camel, snake in {"startDate": "start_date", "abroadDays": "abroad_days"}.items():
                    if camel in inputs:
                        inputs[snake] = inputs.pop(camel)
                start = time.perf_counter()
                try:
                    response = client.post(settings.orchestrator_url + f"/v1/contexts/{row.id}:run",
                                           json={"employee_id": employee_id, "inputs": inputs,
                                                 "mode": "test", "version": test_version}, headers=headers)
                except httpx.RequestError:
                    fail(503, "runtime_unavailable", "The Orchestrator is unavailable. Tests were not marked as passed")
                if response.status_code >= 400:
                    fail(422 if response.status_code < 500 else 503, "test_execution_failed",
                         "The Orchestrator could not execute an example. No passing evidence was recorded")
                package = validate("ContextPackage", response.json())
                actual = package["outcome"]["value"]
                expected = {"yes_conditions": "yes_with_conditions", "cant": "cant_decide"}.get(example["expected"], example["expected"])
                outcomes[actual] += 1
                for rule in package["rules"]:
                    coverage[rule["id"]].add(rule["status"])
                results.append({**example, "id": example.get("id", str(index)),
                                "label": example.get("label", f"Example {index + 1}"), "expected": expected,
                                "actual": actual, "pass": actual == expected,
                                "ms": round((time.perf_counter() - start) * 1000, 2),
                                "headline": package.get("wording", actual.replace("_", " "))})
        db.expire_all()
        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id, edit=True)
        if artifact_hash(v) != fingerprint:
            fail(409, "tests_stale", "This working version changed while tests ran. Run examples again")
        required_outcomes = {"yes", "yes_with_conditions", "no", "cant_decide"}
        # Authored unconditional conditions mean a Yes can never occur in these templates.
        if manifest.get("conditions") and all(not c.get("when") for c in manifest["conditions"]):
            required_outcomes.discard("yes")
        expected_rule_ids = {r["id"] for r in manifest["rules"]}
        complete = all({"met", "not_met"} <= coverage[r] for r in expected_rule_ids) and all(
            outcomes[outcome] >= 2 for outcome in required_outcomes
        )
        result = {"pass": sum(r["pass"] for r in results), "total": len(results), "results": results,
                  "coverage": {"complete": complete, "rules": {k: sorted(v) for k, v in coverage.items()},
                               "outcomes": dict(outcomes)}, "artifactHash": fingerprint}
        validate("TestResults", result)
        v.assembly = {**v.assembly, "tests": result}
        audit(db, user.id, "tests.completed", f"{row.id}@{v.version}", row.domain,
              {"pass": result["pass"], "total": result["total"], "coverageComplete": complete})
        return result

    def approvals_for(db: Session, row: ContextRecord, v: VersionRecord):
        groups = {}

        def assign(approver_id, role, scope):
            approver = db.get(User, approver_id) if approver_id else None
            if not approver or not approver.active or not visible_domain(approver, row.domain):
                fail(409, "approver_unavailable", "Assign an active owner for each policy and data product before submitting")
            key = (approver_id, role)
            if key not in groups:
                groups[key] = {"id": identity("ap_"), "contextId": row.id, "version": v.version,
                               "approverId": approver.id, "approverName": approver.name, "role": role,
                               "scope": [], "result": "pending", "artifactHash": artifact_hash(v)}
            groups[key]["scope"].append(scope)

        assign(row.owner_id, "context_owner", row.id)
        for pin in v.document["pins"]:
            record = document(db, "kps", pin["kpId"])
            assign(record.owner_id if record else None, "policy_owner", f"{pin['kpId']}@{pin['version']}")
        for product_id in v.document["dataProducts"]:
            record = document(db, "dataProducts", product_id)
            assign(record.owner_id if record else None, "data_owner", product_id)
        return list(groups.values())

    @app.post("/v1/contexts/{context_id}/versions/{version_id}:submit")
    def submit(context_id: str, version_id: str, db: Db, user: CurrentUser):
        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id, edit=True)
        status = readiness(db, row, v)
        if not status["ready"]:
            fail(409, "readiness_blocked", "Resolve every readiness item before sending this Context for approval")
        approvals = approvals_for(db, row, v)
        v.assembly = {**v.assembly, "approvals": approvals, "submitted": True}
        v.state = "in_review"
        for approval in approvals:
            add_inbox(db, approval["approverId"], row.domain, "approval", f"Review {v.document['name']}",
                      f"Your {approval['role'].replace('_', ' ')} approval covers {', '.join(approval['scope'])}",
                      f"/contexts/{row.id}?v={v.version}&tab=activity")
        audit(db, user.id, "context.submitted", f"{row.id}@{v.version}", row.domain,
              {"approvals": [x["id"] for x in approvals]})
        return serialize_context(db, row, user, detail=True, requested_version=v.version)

    @app.get("/v1/approvals")
    def my_approvals(db: Db, user: CurrentUser):
        result = []
        for v in db.scalars(select(VersionRecord).where(VersionRecord.state == "in_review")):
            row = context(db, v.context_id, user)
            result.extend(a for a in v.assembly.get("approvals", []) if a["approverId"] == user.id and visible_domain(user, row.domain))
        return result

    @app.post("/v1/approvals/{approval_id}:decide")
    def decide_approval(approval_id: str, body: dict, db: Db, user: CurrentUser):
        if body.get("result") not in {"approved", "changes_requested"}:
            fail(422, "invalid_approval", "Approve or request changes")
        if body["result"] == "changes_requested" and not body.get("comment", "").strip():
            fail(422, "comment_required", "Explain which changes are needed")
        for v in db.scalars(select(VersionRecord).where(VersionRecord.state == "in_review").with_for_update()):
            approvals = copy.deepcopy(v.assembly.get("approvals", []))
            target = next((a for a in approvals if a["id"] == approval_id), None)
            if not target:
                continue
            row = context(db, v.context_id, user)
            named_context_owner = target["role"] == "context_owner" and row.owner_id == user.id and bool(
                {"context_owner", "admin", "domain_admin"} & set(user.roles)
            )
            if target["approverId"] != user.id or (target["role"] not in user.roles and not named_context_owner):
                fail(403, "approval_scope_forbidden", "Only the named owner can decide this scoped approval")
            if target["artifactHash"] != artifact_hash(v):
                fail(409, "approval_stale", "The Context changed. Request a new approval")
            if target["result"] != "pending":
                fail(409, "approval_already_decided", "This approval already has a recorded decision")
            target.update(result=body["result"], comment=body.get("comment", ""), decidedAt=now())
            v.assembly = {**v.assembly, "approvals": approvals,
                          "submitted": body["result"] != "changes_requested"}
            if body["result"] == "changes_requested":
                v.state = "draft"
            audit(db, user.id, "approval.decided", approval_id, row.domain,
                  {"result": body["result"], "scope": target["scope"]})
            return target
        fail(404, "approval_not_found", "This pending approval is unavailable")

    @app.post("/v1/contexts/{context_id}/versions/{version_id}:publish")
    def publish(context_id: str, version_id: str, db: Db, user: CurrentUser):
        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id)
        if v.state != "in_review" or not v.assembly.get("submitted"):
            fail(409, "not_submitted", "Submit this version and collect scoped approvals before publishing")
        approvals = v.assembly.get("approvals", [])
        fingerprint = artifact_hash(v)
        if not readiness(db, row, v)["ready"] or not approvals or any(
            a["result"] != "approved" or a["artifactHash"] != fingerprint for a in approvals
        ):
            fail(409, "approval_required", "Every scoped owner must approve this exact, ready version")
        manifest = compile_manifest(db, v, settings, "live")
        # The approved publication intent is durable before external activation.
        outbox = put_document(db, "publications", f"{row.id}@{v.version}",
                              {"status": "pending", "manifest": manifest, "artifactHash": fingerprint,
                               "contextId": row.id, "version": v.version, "actor": user.id}, row.domain, user.id)
        audit(db, user.id, "publication.requested", f"{row.id}@{v.version}", row.domain)
        db.commit()
        register_manifest(manifest, settings)
        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id)
        if v.state != "in_review" or artifact_hash(v) != fingerprint:
            fail(409, "publication_stale", "This version changed while publication was in progress")
        v.manifest, v.state = manifest, "live"
        row.live_version = v.version
        row.document = {**v.document, "state": "live", "liveVersion": v.version}
        outbox = document(db, "publications", f"{row.id}@{v.version}")
        outbox.document = {**outbox.document, "status": "delivered", "deliveredAt": now()}
        audit(db, user.id, "context.published", f"{row.id}@{v.version}", row.domain,
              {"manifestHash": manifest["manifest_hash"]})
        return serialize_context(db, row, user, detail=True, requested_version=v.version)

    @app.get("/v1/contexts/{context_id}/versions/{version_id}/manifest")
    def manifest_download(context_id: str, version_id: str, db: Db, user: CurrentUser):
        row = context(db, context_id, user)
        if not can_manage(user, row.domain):
            fail(403, "design_role_required", "A Context owner or scoped reviewer must inspect a Manifest")
        v = version(db, row, version_id)
        if not v.manifest:
            fail(404, "manifest_unavailable", "This version has no published Manifest")
        return v.manifest

    @app.get("/v1/access-requests")
    def my_access_requests(db: Db, user: CurrentUser):
        result = []
        for v in db.scalars(select(VersionRecord).where(VersionRecord.state.in_(["draft", "suggested"]))):
            row = context(db, v.context_id, user)
            for product_id in v.assembly.get("accessRequested", []):
                product = document(db, "dataProducts", product_id)
                grant = v.assembly.get("accessGrants", {}).get(product_id, {})
                if product and product.owner_id == user.id and grant.get("live") not in {"granted", "declined"}:
                    result.append({"contextId": row.id, "version": v.version, "productId": product_id,
                                   "productName": product.document["name"], "env": "live",
                                   "requestedBy": row.owner_id, "approverId": user.id})
        return result

    @app.post("/v1/contexts/{context_id}/versions/{version_id}/access/{product_id}:decide")
    def decide_access(context_id: str, version_id: str, product_id: str, body: dict, db: Db, user: CurrentUser):
        row = context(db, context_id, user)
        v = version(db, row, version_id, edit=True)
        product = document(db, "dataProducts", product_id)
        if not product or product.owner_id != user.id or "data_owner" not in user.roles:
            fail(403, "data_owner_required", "Only this data product's owner can grant its access")
        if product_id not in v.assembly.get("accessRequested", []):
            fail(409, "access_not_requested", "Request this data product's access from Assembly first")
        if body.get("env") not in {"test", "live"} or body.get("result") not in {"granted", "declined"} or not body.get("reason", "").strip():
            fail(422, "invalid_access_decision", "Choose test or live access, a decision and a reason")
        assembly = copy.deepcopy(v.assembly)
        assembly.setdefault("accessGrants", {}).setdefault(product_id, {})[body["env"]] = body["result"]
        v.assembly = assembly
        audit(db, user.id, "data_access.decided", f"{row.id}@{v.version}:{product_id}", row.domain,
              {"env": body["env"], "result": body["result"], "reason": body["reason"]})
        return serialize_context(db, row, user, detail=True, requested_version=v.version)

    @app.post("/v1/contexts/{context_id}/versions/{version_id}/agents/{agent}:run", status_code=202)
    def run_agent(context_id: str, version_id: str, agent: str, db: Db, user: CurrentUser):
        from app.agents.development import propose
        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id, edit=True)
        proposals = propose(agent, db, row, v)
        run_id = identity("ar_")
        assembly = copy.deepcopy(v.assembly)
        assembly["proposals"] = [*assembly.get("proposals", []), *proposals]
        v.assembly = assembly
        db.add(AgentEvent(run_id=run_id, context_id=row.id, version=v.version, kind="started",
                          document={"agent": agent, "adapter": "deterministic-development"}))
        for proposal in proposals:
            db.add(AgentEvent(run_id=run_id, context_id=row.id, version=v.version, kind="proposal", document=proposal))
        db.add(AgentEvent(run_id=run_id, context_id=row.id, version=v.version, kind="done", document={"status": "done"}))
        audit(db, user.id, "agent.development_run", run_id, row.domain, {"agent": agent, "proposals": len(proposals)})
        return {"id": run_id, "agent": agent, "status": "done", "adapter": "deterministic-development", "proposals": proposals}

    @app.get("/v1/agent-runs/{run_id}/events")
    def agent_events(run_id: str, request: Request, db: Db, user: CurrentUser):
        events = list(db.scalars(select(AgentEvent).where(AgentEvent.run_id == run_id).order_by(AgentEvent.id)))
        if not events:
            fail(404, "agent_run_not_found", "This agent run is unavailable")
        row = context(db, events[0].context_id, user)
        if not can_manage(user, row.domain):
            fail(403, "design_role_required", "A Context owner or scoped reviewer must inspect agent proposals")
        try:
            cursor = int(request.headers.get("last-event-id", "0"))
        except ValueError:
            fail(422, "invalid_event_cursor", "Reconnect using a valid Last-Event-ID")
        payloads = [(event.id, event.kind, event.document) for event in events if event.id > cursor]

        async def stream():
            for event_id, kind, payload in payloads:
                yield f"id: {event_id}\nevent: {kind}\ndata: {json.dumps(payload)}\n\n"
        return StreamingResponse(stream(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"})

    @app.get("/v1/agent-runs")
    def agent_history(db: Db, user: CurrentUser):
        history = {}
        for event in db.scalars(select(AgentEvent).order_by(AgentEvent.id).limit(5000)):
            row = db.get(ContextRecord, event.context_id)
            if not row or not visible_domain(user, row.domain) or not can_manage(user, row.domain):
                continue
            entry = history.setdefault(event.run_id, {"id": event.run_id, "agent": event.document.get("agent", "assembly"),
                                       "contextId": event.context_id, "version": event.version,
                                       "status": "queued", "at": event.created_at})
            if event.kind == "started":
                entry["status"] = "running"
            elif event.kind in {"done", "failed"}:
                entry["status"] = event.kind
        return list(reversed(list(history.values())))

    @app.post("/v1/proposals/{proposal_id}:{action}")
    def decide_proposal(proposal_id: str, action: str, db: Db, user: CurrentUser):
        if action not in {"accept", "reject"}:
            fail(404, "proposal_action_not_found", "Accept or reject the proposal")
        for v in db.scalars(select(VersionRecord).where(VersionRecord.state.in_(["draft", "suggested"])).with_for_update()):
            proposals = copy.deepcopy(v.assembly.get("proposals", []))
            proposal = next((p for p in proposals if p["id"] == proposal_id), None)
            if not proposal:
                continue
            row = context(db, v.context_id, user, edit=True)
            if proposal["outcome"] != "open":
                fail(409, "proposal_already_decided", "This proposal already has a decision")
            if action == "accept":
                from app.agents.development import accept_proposal
                accept_proposal(db, row, v, user, proposal)
            proposal["outcome"] = "accepted" if action == "accept" else "rejected"
            v.assembly = {**v.assembly, "proposals": proposals}
            audit(db, user.id, f"proposal.{action}ed", proposal_id, row.domain)
            return proposal
        fail(404, "proposal_not_found", "This open proposal is unavailable")
