"""Assembly mutations, exact-version test evidence and scoped approval commands."""

import copy
import os
from typing import Annotated

from fastapi import Depends, FastAPI, Request, Response
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.api.models import AccessDecisionBody, ApprovalBody, FeedbackBody
from app.application.contexts import (
    LIVE_STATES,
    artifact_hash,
    context,
    document,
    identity,
    put_document,
    readiness,
    serialize_context,
    version,
)
from app.auth import can_manage, fail, visible_domain
from app.config import Settings
from app.contracts import validate
from app.db import AgentEvent, ContextRecord, User, VersionRecord, audit, now
from app.publishing import compile_manifest, register_manifest
from app.types import AddInbox, GetDb, GetUser, Internal, JsonObject


def install_assembly_routes(app: FastAPI, settings: Settings, factory: sessionmaker[Session], get_db: GetDb, get_user: GetUser, internal: Internal, add_inbox: AddInbox) -> None:
    Db = Annotated[Session, Depends(get_db, scope="function")]
    CurrentUser = Annotated[User, Depends(get_user)]

    @app.post("/v1/contexts/{context_id}/versions/{version_id}/tests:run")
    def run_tests(context_id: str, version_id: str, response: Response, db: Db, user: CurrentUser) -> JsonObject:
        if settings.environment != "test" and os.environ.get("WORKFLOWS_ENABLED", "false").lower() == "true":
            from app.workflows.jobs import enqueue_tests
            row = context(db, context_id, user, edit=True)
            candidate = version(db, row, version_id, edit=True)
            result = enqueue_tests(db, row, candidate, user)
            response.status_code = 202
            return result
        from app.application.test_execution import run_examples
        return run_examples(factory, settings, user.id, context_id, version_id)

    def approvals_for(db: Session, row: ContextRecord, v: VersionRecord) -> list[JsonObject]:
        groups: dict[tuple[str, str], JsonObject] = {}

        def assign(approver_id: str | None, role: str, scope: str) -> None:
            approver = db.get(User, approver_id) if approver_id else None
            owner_role = role == "context_owner" and bool({"context_owner", "admin", "domain_admin"} & set(approver.roles if approver else []))
            if not approver or not approver.active or not visible_domain(approver, row.domain) or not (role in approver.roles or owner_role):
                fail(
                    409,
                    "approver_unavailable",
                    "Assign an active owner for each policy and data product before submitting",
                )
            key = (approver.id, role)
            if key not in groups:
                groups[key] = {
                    "id": identity("ap_"),
                    "contextId": row.id,
                    "version": v.version,
                    "approverId": approver.id,
                    "approverName": approver.name,
                    "role": role,
                    "scope": [],
                    "result": "pending",
                    "artifactHash": artifact_hash(v),
                }
            groups[key]["scope"].append(scope)

        assign(row.owner_id, "context_owner", row.id)
        for pin in v.document["pins"]:
            record = document(db, "kps", pin["kpId"])
            assign(record.owner_id if record else None, "policy_owner", f"{pin['kpId']}@{pin['version']}")
        for product_id in v.document["dataProducts"]:
            record = document(db, "dataProducts", product_id)
            assign(record.owner_id if record else None, "data_owner", product_id)
        return list(groups.values())

    def current_approval_scope(db: Session, row: ContextRecord, v: VersionRecord, target: JsonObject) -> bool:
        """A recorded assignment cannot outlive a change of its named owner."""
        expected = approvals_for(db, row, v)
        return any(item["approverId"] == target["approverId"] and item["role"] == target["role"]
                   and set(item["scope"]) == set(target["scope"]) for item in expected)

    @app.post("/v1/contexts/{context_id}/versions/{version_id}:submit")
    def submit(context_id: str, version_id: str, db: Db, user: CurrentUser) -> JsonObject:
        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id, edit=True)
        status = readiness(db, row, v)
        if not status["ready"]:
            fail(
                409,
                "readiness_blocked",
                "Resolve every readiness item before sending this Context for approval",
            )
        approvals = approvals_for(db, row, v)
        v.assembly = {**v.assembly, "approvals": approvals, "submitted": True}
        v.state = "in_review"
        for approval in approvals:
            add_inbox(
                db,
                approval["approverId"],
                row.domain,
                "approval",
                f"Review {v.document['name']}",
                f"Your {approval['role'].replace('_', ' ')} approval covers {', '.join(approval['scope'])}",
                f"/contexts/{row.id}?v={v.version}&tab=activity",
            )
        audit(
            db,
            user.id,
            "context.submitted",
            f"{row.id}@{v.version}",
            row.domain,
            {"approvals": [x["id"] for x in approvals]},
        )
        if settings.environment != "test" and os.environ.get("WORKFLOWS_ENABLED", "false").lower() == "true":
            from app.workflows.jobs import enqueue_approval
            enqueue_approval(db, row, v, user)
        return serialize_context(db, row, user, detail=True, requested_version=v.version)

    @app.get("/v1/approvals")
    def my_approvals(db: Db, user: CurrentUser) -> list[JsonObject]:
        result: list[JsonObject] = []
        for v in db.scalars(select(VersionRecord).where(VersionRecord.state == "in_review")):
            row = context(db, v.context_id, user)
            result.extend(
                a
                for a in v.assembly.get("approvals", [])
                if a["approverId"] == user.id and visible_domain(user, row.domain)
            )
        return result

    @app.post("/v1/contexts/{context_id}/versions/{version_id}:withdraw")
    def withdraw(context_id: str, version_id: str, request_body: FeedbackBody, db: Db, user: CurrentUser) -> JsonObject:
        body = request_body.model_dump()
        row = context(db, context_id, user, edit=True)
        candidate = version(db, row, version_id)
        reason = body.get("reason")
        if set(body) != {"reason"} or not isinstance(reason, str) or not reason.strip():
            fail(422, "reason_required", "Explain why this version is returning to draft")
        if candidate.state != "in_review":
            fail(409, "version_not_in_review", "Only a version awaiting review can return to draft")
        publication = document(db, "publications", f"{row.id}@{candidate.version}")
        if publication and publication.document.get("status") in {"pending", "dispatched", "delivered"}:
            fail(409, "publication_in_progress", "This approved publication was already accepted; wait for delivery before changing it")
        candidate.state = "draft"
        candidate.assembly = {**candidate.assembly, "submitted": False, "approvals": []}
        audit(db, user.id, "context.withdrawn", candidate.id, row.domain,
              {"reason": reason.strip(), "artifactHash": artifact_hash(candidate)})
        return serialize_context(db, row, user, detail=True, requested_version=candidate.version)

    @app.post("/v1/approvals/{approval_id}:decide")
    def decide_approval(approval_id: str, request_body: ApprovalBody, db: Db, user: CurrentUser) -> JsonObject:
        body = request_body.model_dump()
        if body.get("result") not in {"approved", "changes_requested"}:
            fail(422, "invalid_approval", "Approve or request changes")
        if body["result"] == "changes_requested" and not body.get("comment", "").strip():
            fail(422, "comment_required", "Explain which changes are needed")
        for v in db.scalars(
            select(VersionRecord).where(VersionRecord.state == "in_review").with_for_update()
        ):
            approvals: list[JsonObject] = copy.deepcopy(v.assembly.get("approvals", []))
            target = next((a for a in approvals if a["id"] == approval_id), None)
            if not target:
                continue
            row = context(db, v.context_id, user)
            named_context_owner = (
                target["role"] == "context_owner"
                and row.owner_id == user.id
                and bool({"context_owner", "admin", "domain_admin"} & set(user.roles))
            )
            if target["approverId"] != user.id or (
                target["role"] not in user.roles and not named_context_owner
            ):
                fail(403, "approval_scope_forbidden", "Only the named owner can decide this scoped approval")
            if body["result"] == "approved" and not current_approval_scope(db, row, v, target):
                fail(409, "approval_owner_changed", "An approval owner changed. Request changes and submit again for current owners")
            if target["artifactHash"] != artifact_hash(v):
                fail(409, "approval_stale", "The Context changed. Request a new approval")
            if target["result"] != "pending":
                fail(409, "approval_already_decided", "This approval already has a recorded decision")
            target.update(result=body["result"], comment=body.get("comment", ""), decidedAt=now())
            v.assembly = {
                **v.assembly,
                "approvals": approvals,
                "submitted": body["result"] != "changes_requested",
            }
            if body["result"] == "changes_requested":
                v.state = "draft"
            audit(
                db,
                user.id,
                "approval.decided",
                approval_id,
                row.domain,
                {"result": body["result"], "scope": target["scope"]},
            )
            return target
        fail(404, "approval_not_found", "This pending approval is unavailable")

    @app.post("/v1/contexts/{context_id}/versions/{version_id}:publish")
    def publish(context_id: str, version_id: str, db: Db, user: CurrentUser) -> JsonObject:
        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id)
        if v.state != "in_review" or not v.assembly.get("submitted"):
            fail(409, "not_submitted", "Submit this version and collect scoped approvals before publishing")
        approvals = v.assembly.get("approvals", [])
        fingerprint = artifact_hash(v)
        required = approvals_for(db, row, v)
        def scopes(items: list[JsonObject]) -> set[tuple[str, str, tuple[str, ...]]]:
            return {(item["approverId"], item["role"], tuple(sorted(item["scope"]))) for item in items}
        if (
            not readiness(db, row, v)["ready"]
            or not approvals
            or any(a["result"] != "approved" or a["artifactHash"] != fingerprint for a in approvals)
            or scopes(approvals) != scopes(required)
        ):
            fail(409, "approval_required", "Every scoped owner must approve this exact, ready version")
        manifest = compile_manifest(db, v, settings, "live")
        # The approved publication intent is durable before external activation.
        put_document(
            db,
            "publications",
            f"{row.id}@{v.version}",
            {
                "status": "pending",
                "manifest": manifest,
                "artifactHash": fingerprint,
                "contextId": row.id,
                "version": v.version,
                "actor": user.id,
            },
            row.domain,
            user.id,
        )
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
        delivered = document(db, "publications", f"{row.id}@{v.version}")
        if delivered is None:
            fail(503, "publication_intent_missing", "The saved publication intent is unavailable. Check recovery before retrying")
        delivered.document = {**delivered.document, "status": "delivered", "deliveredAt": now()}
        audit(
            db,
            user.id,
            "context.published",
            f"{row.id}@{v.version}",
            row.domain,
            {"manifestHash": manifest["manifest_hash"]},
        )
        return serialize_context(db, row, user, detail=True, requested_version=v.version)

    @app.get("/v1/contexts/{context_id}/versions/{version_id}/manifest")
    def manifest_download(context_id: str, version_id: str, db: Db, user: CurrentUser) -> JsonObject:
        row = context(db, context_id, user)
        if not can_manage(user, row.domain):
            fail(403, "design_role_required", "A Context owner or scoped reviewer must inspect a Manifest")
        v = version(db, row, version_id)
        if not v.manifest:
            fail(404, "manifest_unavailable", "This version has no published Manifest")
        return v.manifest

    @app.get("/v1/access-requests")
    def my_access_requests(db: Db, user: CurrentUser) -> list[JsonObject]:
        result = []
        for v in db.scalars(select(VersionRecord).where(VersionRecord.state.in_(["draft", "suggested"]))):
            row = context(db, v.context_id, user)
            for product_id in v.assembly.get("accessRequested", []):
                product = document(db, "dataProducts", product_id)
                grant = v.assembly.get("accessGrants", {}).get(product_id, {})
                if product and product.owner_id == user.id:
                    for env in ("test", "live"):
                        catalog_access = product.document.get("access")
                        granted = catalog_access == "granted" or (env == "test" and catalog_access == "test")
                        if granted or grant.get(env) in {"granted", "declined"}:
                            continue
                        result.append(
                            {
                                "contextId": row.id,
                                "version": v.version,
                                "productId": product_id,
                                "productName": product.document["name"],
                                "env": env,
                                "requestedBy": row.owner_id,
                                "approverId": user.id,
                            }
                        )
        return result

    @app.post("/v1/contexts/{context_id}/versions/{version_id}/access/{product_id}:decide")
    def decide_access(
        context_id: str, version_id: str, product_id: str, request_body: AccessDecisionBody, db: Db, user: CurrentUser
    ) -> JsonObject:
        body = request_body.model_dump()
        row = context(db, context_id, user)
        v = version(db, row, version_id, edit=True)
        product = document(db, "dataProducts", product_id)
        if not product or product.owner_id != user.id or "data_owner" not in user.roles:
            fail(403, "data_owner_required", "Only this data product's owner can grant its access")
        if product_id not in v.assembly.get("accessRequested", []):
            fail(409, "access_not_requested", "Request this data product's access from Assembly first")
        if (
            body.get("env") not in {"test", "live"}
            or body.get("result") not in {"granted", "declined"}
            or not body.get("reason", "").strip()
        ):
            fail(422, "invalid_access_decision", "Choose test or live access, a decision and a reason")
        assembly = copy.deepcopy(v.assembly)
        assembly.setdefault("accessGrants", {}).setdefault(product_id, {})[body["env"]] = body["result"]
        v.assembly = assembly
        audit(
            db,
            user.id,
            "data_access.decided",
            f"{row.id}@{v.version}:{product_id}",
            row.domain,
            {"env": body["env"], "result": body["result"], "reason": body["reason"]},
        )
        return serialize_context(db, row, user, detail=True, requested_version=v.version)

    @app.post("/v1/contexts/{context_id}/versions/{version_id}/agents/{agent}:run", status_code=202)
    def run_agent(context_id: str, version_id: str, agent: str, db: Db, user: CurrentUser) -> JsonObject:
        from app.agents.development import NAMES, propose

        row = context(db, context_id, user, edit=True)
        v = version(db, row, version_id, edit=agent != "triage")
        if agent == "triage" and v.state not in LIVE_STATES | {"draft", "suggested"}:
            fail(409, "triage_unavailable", "Operational triage requires a Live Context or editable draft")
        configuration = document(db, "settings", "defaults")
        if configuration and not configuration.document.get("agentsEnabled", True):
            fail(409, "agents_disabled", "Agents are disabled in Configuration")
        if agent not in NAMES:
            fail(404, "agent_not_found", "Choose one of the nine registered Assembly agents")
        if settings.environment != "test" and os.environ.get("WORKFLOWS_ENABLED", "false").lower() == "true":
            from app.workflows.jobs import enqueue

            return enqueue(db, row, v, user, agent=agent)
        proposals = propose(agent, db, row, v)
        run_id = identity("ar_")
        from app.application.proposals import store_proposals
        store_proposals(db, row, v, proposals)
        db.add(
            AgentEvent(
                run_id=run_id,
                context_id=row.id,
                version=v.version,
                kind="started",
                document={"agent": agent, "adapter": "deterministic-development"},
            )
        )
        for proposal in proposals:
            db.add(
                AgentEvent(
                    run_id=run_id, context_id=row.id, version=v.version, kind="proposal", document=proposal
                )
            )
        db.add(
            AgentEvent(
                run_id=run_id, context_id=row.id, version=v.version, kind="done", document={"status": "done"}
            )
        )
        audit(
            db,
            user.id,
            "agent.development_run",
            run_id,
            row.domain,
            {"agent": agent, "proposals": len(proposals)},
        )
        return {
            "id": run_id,
            "agent": agent,
            "status": "done",
            "adapter": "deterministic-development",
            "proposals": proposals,
        }

    @app.get("/v1/agent-runs/{run_id}/events")
    def agent_events(run_id: str, request: Request, db: Db, user: CurrentUser) -> StreamingResponse:
        events = list(
            db.scalars(select(AgentEvent).where(AgentEvent.run_id == run_id).order_by(AgentEvent.id))
        )
        if not events:
            fail(404, "agent_run_not_found", "This agent run is unavailable")
        row = context(db, events[0].context_id, user)
        if not can_manage(user, row.domain):
            fail(
                403, "design_role_required", "A Context owner or scoped reviewer must inspect agent proposals"
            )
        try:
            cursor = int(request.headers.get("last-event-id", "0"))
        except ValueError:
            fail(422, "invalid_event_cursor", "Reconnect using a valid Last-Event-ID")
        from app.workflows.progress import events as progress_events

        return StreamingResponse(
            progress_events(factory, request, run_id, cursor, user.id),
            media_type="text/event-stream",
            headers={"X-Accel-Buffering": "no"},
        )

    @app.get("/v1/agent-runs")
    def agent_history(db: Db, user: CurrentUser) -> list[JsonObject]:
        history: dict[str, JsonObject] = {}
        for event in db.scalars(select(AgentEvent).order_by(AgentEvent.id).limit(5000)):
            row = db.get(ContextRecord, event.context_id)
            if not row or not visible_domain(user, row.domain) or not can_manage(user, row.domain):
                continue
            entry = history.setdefault(
                event.run_id,
                {
                    "id": event.run_id,
                    "agent": event.document.get("agent", "assembly"),
                    "contextId": event.context_id,
                    "version": event.version,
                    "status": "queued",
                    "at": event.created_at,
                },
            )
            if event.kind == "started":
                entry["status"] = "running"
            elif event.kind in {"done", "failed"}:
                entry["status"] = event.kind
        return list(reversed(list(history.values())))

    @app.get("/v1/agent-runs/{run_id}")
    def agent_status(run_id: str, db: Db, user: CurrentUser) -> JsonObject:
        events = list(db.scalars(select(AgentEvent).where(AgentEvent.run_id == run_id).order_by(AgentEvent.id)))
        if not events:
            fail(404, "agent_run_not_found", "This agent run is unavailable")
        row = context(db, events[0].context_id, user)
        if not can_manage(user, row.domain):
            fail(403, "design_role_required", "A Context owner or scoped reviewer must inspect this run")
        status = "queued"
        for event in events:
            if event.kind == "started":
                status = "running"
            elif event.kind in {"done", "failed"}:
                status = event.kind
        return validate("AgentRun", {"id": run_id, "agent": events[0].document.get("agent", "assembly"),
                        "status": status, "adapter": "deterministic-development",
                        "proposals": [event.document for event in events if event.kind == "proposal"],
                        **({"workflowId": events[0].document["workflowId"]} if events[0].document.get("workflowId") else {})})

    @app.post("/v1/proposals/{proposal_id}:{action}")
    def decide_proposal(proposal_id: str, action: str, db: Db, user: CurrentUser, body: JsonObject | None = None) -> JsonObject:
        if action not in {"accept", "reject", "change"}:
            fail(404, "proposal_action_not_found", "Accept, change or reject the proposal")
        if action != "change" and body:
            fail(422, "invalid_proposal_command", "Accept and reject commands do not accept amendment fields")
        operational = document(db, "operational_proposals", proposal_id)
        if operational:
            if action == "change":
                fail(422, "proposal_not_editable", "Operational metadata can be acknowledged or rejected; edit a working copy to change policy")
            row = context(db, operational.document["contextId"], user, edit=True)
            v = version(db, row, operational.document["version"])
            operational_proposal: JsonObject = copy.deepcopy(operational.document["proposal"])
            if operational_proposal["outcome"] != "open":
                fail(409, "proposal_already_decided", "This proposal already has a decision")
            if action == "accept":
                from app.agents.development import accept_proposal
                accept_proposal(db, row, v, user, operational_proposal)
            operational_proposal["outcome"] = "accepted" if action == "accept" else "rejected"
            operational.document = {**operational.document, "proposal": operational_proposal}
            audit(db, user.id, f"proposal.{action}ed", proposal_id, row.domain, {"operational": True})
            return operational_proposal
        for v in db.scalars(
            select(VersionRecord).where(VersionRecord.state.in_(["draft", "suggested"])).with_for_update()
        ):
            proposals: list[JsonObject] = copy.deepcopy(v.assembly.get("proposals", []))
            proposal = next((p for p in proposals if p["id"] == proposal_id), None)
            if not proposal:
                continue
            row = context(db, v.context_id, user, edit=True)
            if proposal["outcome"] != "open":
                fail(409, "proposal_already_decided", "This proposal already has a decision")
            if action == "accept":
                from app.agents.development import accept_proposal

                accept_proposal(db, row, v, user, proposal)
            elif action == "change":
                from app.application.proposal_changes import amend_proposal
                proposal["amendment"] = amend_proposal(db, row, v, user, proposal, body or {})
            proposal["outcome"] = {"accept": "accepted", "reject": "rejected", "change": "changed"}[action]
            validate("Proposal", proposal)
            v.assembly = {**v.assembly, "proposals": proposals}
            audit(db, user.id, "proposal.changed" if action == "change" else f"proposal.{action}ed", proposal_id,
                  row.domain, {"artifactHash": artifact_hash(v), "revision": v.revision})
            return proposal
        fail(404, "proposal_not_found", "This open proposal is unavailable")
