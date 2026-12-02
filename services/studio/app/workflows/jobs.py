"""Transactional enqueue operations. Temporal availability never loses accepted jobs."""
import copy

from opentelemetry.propagate import inject
from sqlalchemy.orm import Session

from app.application.contexts import document, identity, put_document
from app.db import AgentEvent, ContextRecord, User, VersionRecord, audit
from app.types import JsonObject


def enqueue(db: Session, row: ContextRecord, version: VersionRecord, actor: User, *, agent: str | None = None) -> JsonObject:
    run_id = identity("ar_")
    kind = "agent.run" if agent else "context.assemble"
    workflow_id = "studio-" + run_id
    payload: JsonObject = {"type": kind, "contextId": row.id, "version": version.version, "actorId": actor.id,
               "runId": run_id, "agent": agent or "assembly", "status": "pending", "workflowId": workflow_id,
               "revision": version.revision}
    carrier: dict[str, str] = {}
    inject(carrier)
    payload.update(carrier)
    put_document(db, "outbox", run_id, payload, row.domain, actor.id)
    db.add(AgentEvent(run_id=run_id, context_id=row.id, version=version.version, kind="queued",
                      document={"agent": agent or "assembly", "workflowId": workflow_id,
                                "adapter": "deterministic-development"}))
    audit(db, actor.id, "agent.queued" if agent else "assembly.queued", run_id, row.domain,
          {"agent": agent or "assembly", "workflowId": workflow_id})
    return {"id": run_id, "agent": agent or "assembly", "status": "queued",
            "adapter": "deterministic-development", "proposals": [], "workflowId": workflow_id}


def snapshot_job(document: JsonObject) -> JsonObject:
    """Only identifiers and control metadata go into Temporal event history."""
    return {k: copy.deepcopy(v) for k, v in document.items() if k in {
        "contextId", "version", "actorId", "runId", "agent", "workflowId", "revision", "artifactHash", "objectId", "type", "traceparent", "tracestate", "approvalIds", "systemInitiator"
    }}


def enqueue_approval(db: Session, row: ContextRecord, version: VersionRecord, actor: User) -> str:
    run_id = identity("approval_")
    payload: JsonObject = {"type":"approval.wait","contextId":row.id,"version":version.version,"actorId":actor.id,
        "runId":run_id,"agent":"approval","status":"pending","workflowId":"studio-"+run_id,
        "approvalIds":[a["id"] for a in version.assembly.get("approvals",[])]}
    put_document(db,"outbox",run_id,payload,row.domain,actor.id)
    db.add(AgentEvent(run_id=run_id,context_id=row.id,version=version.version,kind="queued",
                     document={"agent":"approval","workflowId":payload["workflowId"]}))
    return run_id


def enqueue_tests(db: Session, row: ContextRecord, version: VersionRecord, actor: User) -> JsonObject:
    from app.application.contexts import artifact_hash
    run_id = identity("tests_")
    payload: JsonObject = {"type":"tests.run","contextId":row.id,"version":version.version,"actorId":actor.id,
        "runId":run_id,"agent":"test_runner","status":"pending","workflowId":"studio-"+run_id,
        "artifactHash":artifact_hash(version),"revision":version.revision}
    inject(payload)
    put_document(db,"outbox",run_id,payload,row.domain,actor.id)
    db.add(AgentEvent(run_id=run_id,context_id=row.id,version=version.version,kind="queued",
                     document={"agent":"test_runner","workflowId":payload["workflowId"]}))
    audit(db,actor.id,"tests.queued",run_id,row.domain,{"artifactHash":payload["artifactHash"]})
    return {"id":run_id,"agent":"test_runner","status":"queued","adapter":"deterministic-development",
            "proposals":[],"workflowId":payload["workflowId"]}


def enqueue_system_triage(db: Session, row: ContextRecord, version: VersionRecord, owner: User | None, initiator: str = "runtime") -> JsonObject | None:
    """One metadata-only operational triage per Context/hour; never impersonate a human command."""
    import hashlib
    import os
    from datetime import UTC, datetime

    from sqlalchemy import text

    from app.config import Settings

    if Settings.from_env().environment == "test" or os.environ.get("WORKFLOWS_ENABLED") != "true":
        return None
    settings = document(db,"settings","defaults")
    if not settings or not settings.document.get("agentsEnabled",True):
        return None
    if not owner or not owner.active or not ("admin" in owner.roles or (row.domain in owner.domains and (
        "domain_admin" in owner.roles or ("context_owner" in owner.roles and row.owner_id==owner.id)
    ))):
        return None
    if version.state not in {"live","needs_attention","expiring"}:
        return None
    # Same lock as audit appends preserves one global lock order under concurrent callbacks.
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(1953719668)"))
    hour = datetime.now(UTC).strftime('%Y-%m-%dT%H')
    run_id = "triage_"+hashlib.sha256(f"{row.id}@{version.version}:{hour}".encode()).hexdigest()[:24]
    if document(db,"outbox",run_id):
        return None
    payload: JsonObject = {"type":"agent.run","contextId":row.id,"version":version.version,"actorId":owner.id,
        "runId":run_id,"agent":"triage","status":"pending","workflowId":"studio-"+run_id,
        "systemInitiator":initiator}
    put_document(db,"outbox",run_id,payload,row.domain,owner.id)
    db.add(AgentEvent(run_id=run_id,context_id=row.id,version=version.version,kind="queued",
                     document={"agent":"triage","initiator":"system:"+initiator}))
    audit(db,"system:"+initiator,"triage.queued",run_id,row.domain,{"ownerCapability":owner.id})
    return {"id":run_id,"agent":"triage","status":"queued","adapter":"deterministic-development",
            "proposals":[],"workflowId":payload["workflowId"]}
