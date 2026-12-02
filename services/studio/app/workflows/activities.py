"""Idempotent business effects for the local development workflow adapters."""
import copy
from datetime import date, timedelta

from opentelemetry import trace
from opentelemetry.propagate import extract
from sqlalchemy import Engine, select, text
from sqlalchemy.orm import Session, sessionmaker
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.application.contexts import artifact_hash, document, identity, initial_assembly, put_document
from app.config import Settings
from app.db import AgentEvent, ContextRecord, User, VersionRecord, audit, database, now
from app.types import JsonObject


def factory() -> tuple[Engine, sessionmaker[Session]]:
    return database(Settings.from_env().database_url)


def trusted(db: Session) -> None:
    db.info["identity"] = {"app.is_admin": "true"}
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT set_config('app.is_admin','true',true)"))


def terminal(db: Session, run_id: str, kind: str) -> int | None:
    return db.scalar(select(AgentEvent.id).where(AgentEvent.run_id == run_id, AgentEvent.kind == kind).limit(1))


def draft(db: Session, job: JsonObject) -> tuple[ContextRecord, VersionRecord, User]:
    configuration = document(db,"settings","defaults")
    if not configuration or not configuration.document.get("agentsEnabled",False):
        raise ApplicationError("Assembly agents are disabled in the current configuration",
                               type="AgentsDisabled",non_retryable=True)
    row = db.scalar(select(ContextRecord).where(ContextRecord.id == job["contextId"]).with_for_update())
    version = db.scalar(select(VersionRecord).where(VersionRecord.context_id == job["contextId"],
                        VersionRecord.version == job["version"]).with_for_update())
    if not row or not version or version.state not in ({"draft", "suggested", "live", "needs_attention", "expiring"} if job.get("agent")=="triage" else {"draft", "suggested"}):
        raise ApplicationError("The working version is no longer available", type="DraftUnavailable", non_retryable=True)
    user = db.get(User, job["actorId"])
    if not user or not user.active or not ("admin" in user.roles or (row.domain in user.domains and (
        "domain_admin" in user.roles or ("context_owner" in user.roles and row.owner_id == user.id)
    ))):
        raise ApplicationError("The initiating owner's permission was revoked", type="PermissionRevoked", non_retryable=True)
    return row, version, user


@activity.defn(name="studio.propose")
def propose_activity(job: JsonObject) -> JsonObject:
    with trace.get_tracer("studio.workflows").start_as_current_span(
        "agent.propose", context=extract(job), attributes={"context.id": job["contextId"], "agent.name": job["agent"]}
    ):
        try:
            return _propose(job)
        except ApplicationError:
            raise
        except Exception as error:
            raise ApplicationError("The proposal activity failed; inspect correlated service logs",
                                   type=type(error).__name__) from None


def _propose(job: JsonObject) -> JsonObject:
    from app.agents.development import propose
    engine, sessions = factory()
    try:
        with sessions.begin() as db:
            trusted(db)
            if terminal(db, job["runId"], "done"):
                return {"status": "done", "replayed": True}
            row, version, actor = draft(db, job)
            proposals = propose(job["agent"], db, row, version)
            # Proposals are persisted separately from accepted draft state. A person must accept them.
            from app.application.proposals import store_proposals
            store_proposals(db,row,version,proposals)
            run_ids = list(dict.fromkeys([job["runId"], job.get("parentRunId", "")]))
            for run_id in filter(None, run_ids):
                db.add(AgentEvent(run_id=run_id, context_id=row.id, version=version.version, kind="started",
                    document={"agent": job["agent"], "adapter": "deterministic-development", "inputHash": artifact_hash(version), "revision": version.revision}))
                for proposal in proposals:
                    db.add(AgentEvent(run_id=run_id, context_id=row.id, version=version.version,
                                      kind="proposal", document=proposal))
                if run_id == job["runId"]:
                    db.add(AgentEvent(run_id=run_id, context_id=row.id, version=version.version, kind="done",
                                      document={"agent": job["agent"], "status": "done"}))
            queued = document(db,"outbox",job["runId"])
            if queued:
                queued.document = {**queued.document,"status":"done","completedAt":now()}
            audit(db, "system:"+job["systemInitiator"] if job.get("systemInitiator") else actor.id, "agent.proposed", job["runId"], row.domain,
                  {"agent": job["agent"], "proposals": len(proposals), "workflowId": job.get("workflowId")})
            return {"status": "done", "proposals": len(proposals)}
    finally:
        engine.dispose()


def record_terminal(job: JsonObject, kind: str) -> None:
    engine, sessions = factory()
    try:
        with sessions.begin() as db:
            trusted(db)
            queued = document(db,"outbox",job["runId"])
            if queued:
                queued.document = {**queued.document,"status":kind,"completedAt":now()}
            if not terminal(db, job["runId"], kind):
                db.add(AgentEvent(run_id=job["runId"], context_id=job["contextId"], version=job["version"], kind=kind,
                    document={"agent": job.get("agent", "assembly"), "status": kind,
                              **({"code": "workflow_failed", "message": "The workflow stopped. Review the draft and retry."} if kind == "failed" else {})}))
    finally:
        engine.dispose()


@activity.defn(name="studio.mark_failed")
def mark_failed(job: JsonObject) -> None:
    record_terminal(job, "failed")


@activity.defn(name="studio.run_tests")
def run_tests_activity(job: JsonObject) -> JsonObject:
    from fastapi import HTTPException

    from app.application.test_execution import run_examples
    settings = Settings.from_env()
    engine, sessions = factory()
    def progress(kind: str, payload: JsonObject) -> None:
        with sessions.begin() as db:
            trusted(db)
            db.add(AgentEvent(run_id=job["runId"],context_id=job["contextId"],version=job["version"],
                             kind=kind,document=payload))
    try:
        with trace.get_tracer("studio.workflows").start_as_current_span(
            "tests.execute", context=extract(job), attributes={"context.id": job["contextId"]}
        ):
            result = run_examples(sessions,settings,job["actorId"],job["contextId"],job["version"],
                execution_id=job["runId"],expected_hash=job["artifactHash"],progress=progress)
            return {"status":"done","pass":result["pass"],"total":result["total"]}
    except HTTPException as error:
        raise ApplicationError("The queued test run could not complete; review permissions and draft changes",
            type="TestUnavailable",non_retryable=error.status_code < 500) from None
    except Exception as error:
        raise ApplicationError("Test execution failed; inspect correlated service logs",type=type(error).__name__) from None
    finally:
        engine.dispose()


@activity.defn(name="studio.complete_assembly")
def complete_assembly(job: JsonObject) -> None:
    record_terminal(job, "done")


@activity.defn(name="studio.prepare_egress")
def prepare_egress(job: JsonObject) -> JsonObject | None:
    engine, sessions = factory()
    try:
        with sessions.begin() as db:
            trusted(db)
            event_record = document(db, "outbox", job["objectId"])
            if not event_record:
                return None
            event = event_record.document["event"]
            if event["type"] not in {"kp.version.published", "handoff.created"}:
                return None
            existing = document(db, "workflow_results", job["workflowId"])
            if existing:
                return None if existing.document.get("skipped") else existing.document
            data = event["data"]
            owner = db.scalar(select(User).where(User.email == "owner@context.local", User.active.is_(True)))
            domain = event_record.domain
            if not owner or domain not in owner.domains:
                raise ApplicationError("Assign an active Context owner for the egress domain",
                                       type="PermissionRevoked", non_retryable=True)
            if event["type"] == "handoff.created":
                link = document(db, "handoffs", event["id"])
                row = db.scalar(select(ContextRecord).where(ContextRecord.id==link.document["contextId"]).with_for_update()) if link else None
                if row is None:
                    return None
                version = db.scalar(select(VersionRecord).where(
                    VersionRecord.id==f"{row.id}@{row.current_version}").with_for_update())
            else:
                kp = data["kp"]
                value = {"id": identity("ctx_"), "name": "Apply " + kp["name"],
                    "question": "Which rules from " + kp["name"] + " apply to this request?",
                    "domain": domain, "owner": owner.name, "state": "suggested", "version": "0.1.0",
                    "outcomeType": "eligibility", "outcomes": ["Yes", "Yes, with conditions", "No", "Can't decide"],
                    "inputs": [], "askers": [], "callers": [],
                    "pins": [{"kpId": kp["id"], "version": kp["version"], "ruleIds": [r["id"] for r in kp["rules"]]}],
                    "dataProducts": [], "examples": {"pass": 0, "total": 0}, "cantDecideRate": 0,
                    "answers7d": [0]*7, "reviewBy": (date.today()+timedelta(days=90)).isoformat(),
                    "suggestedFrom": "egress", "suggestedReason": "Prepared from a verified signed synthetic KP event; review applicability"}
                row = ContextRecord(id=value["id"], domain=domain, owner_id=owner.id, current_version="0.1.0", document=value)
                db.add(row)
                db.flush()
                version = VersionRecord(id=f"{row.id}@0.1.0", context_id=row.id, version="0.1.0", state="suggested",
                                        revision=1, document=value, assembly=initial_assembly(db, value))
                db.add(version)
            if version is None:
                raise ApplicationError("The working version is no longer available", type="DraftUnavailable", non_retryable=True)
            configuration = document(db,"settings","defaults")
            if not configuration or not configuration.document.get("agentsEnabled",False):
                put_document(db,"workflow_results",job["workflowId"],
                    {"contextId":row.id,"skipped":"agents_disabled"},domain,owner.id)
                audit(db,"workflow","egress.assembly_skipped",row.id,domain,{"reason":"agents_disabled"})
                return None
            if event["type"]=="handoff.created" and version.state=="suggested" and version.revision==1:
                from app.application.templates import match_handoff_template
                profile=match_handoff_template(Settings.from_env(),version.document["pins"],domain)
                if profile:
                    version.document={**version.document,"dataProducts":profile["dataProducts"],
                        "suggestedReason":"Explicit signed policy pins match an authored local template. Review every rule, mapping and example before publication."}
                    steps=copy.deepcopy(version.assembly.get("steps",{}))
                    steps.setdefault("describe",{})["templateId"]=profile["templateId"]
                    version.assembly={**version.assembly,"steps":steps,"examples":profile["examples"]}
                    row.document=copy.deepcopy(version.document)
                    audit(db,"workflow","egress.template_proposed",row.id,domain,{"templateId":profile["templateId"]})
            run_id = identity("ar_")
            result = {"contextId": row.id, "version": version.version, "actorId": owner.id,
                      "runId": run_id, "agent": "assembly", "workflowId": job["workflowId"]+"-assembly"}
            db.add(AgentEvent(run_id=run_id, context_id=row.id, version=version.version, kind="queued",
                              document={"agent": "assembly", "adapter": "deterministic-development"}))
            put_document(db, "workflow_results", job["workflowId"], result, domain, owner.id)
            audit(db, "workflow", "egress.assembly_prepared", row.id, domain, {"eventId": event["id"]})
            return result
    finally:
        engine.dispose()


@activity.defn(name="studio.finish_egress")
def finish_egress(job: JsonObject) -> None:
    engine,sessions = factory()
    try:
        with sessions.begin() as db:
            trusted(db)
            record = document(db,"outbox",job["objectId"])
            if record:
                record.document = {**record.document,"status":job["status"],"completedAt":now()}
    finally:
        engine.dispose()


@activity.defn(name="studio.deliver_publication")
def deliver_publication(job: JsonObject) -> JsonObject:
    from app.application.contexts import readiness
    from app.publishing import register_manifest
    settings = Settings.from_env()
    engine, sessions = factory()
    try:
        with sessions.begin() as db:
            trusted(db)
            record = document(db, "publications", job["objectId"])
            if not record or record.document["status"] == "delivered":
                return {"status": "delivered"}
            intent = copy.deepcopy(record.document)
            row = db.scalar(select(ContextRecord).where(ContextRecord.id == intent["contextId"]).with_for_update())
            if row is None:
                raise ApplicationError("The approved publication Context is unavailable", type="PublicationStale", non_retryable=True)
            version = db.get(VersionRecord, f"{row.id}@{intent['version']}")
            if version is None or version.state != "in_review" or artifact_hash(version) != intent["artifactHash"] or not readiness(db,row,version)["ready"]:
                raise ApplicationError("Publication no longer matches the approved ready version",
                                       type="PublicationStale", non_retryable=True)
            approvals = version.assembly.get("approvals", [])
            if not approvals or any(a["result"] != "approved" or a["artifactHash"] != intent["artifactHash"] for a in approvals):
                raise ApplicationError("Required scoped approvals changed", type="PublicationStale", non_retryable=True)
            register_manifest(intent["manifest"], settings)
            version.manifest, version.state = intent["manifest"], "live"
            row.live_version = version.version
            row.document = {**version.document, "state":"live", "liveVersion":version.version}
            record.document = {**intent,"status":"delivered","deliveredAt":now()}
            audit(db,intent["actor"],"context.published",f"{row.id}@{version.version}",row.domain,
                  {"manifestHash":intent["manifest"]["manifest_hash"],"recovered":True})
            return {"status":"delivered"}
    finally:
        engine.dispose()


@activity.defn(name="studio.deliver_retirement")
def deliver_retirement_activity(job: JsonObject) -> JsonObject:
    from fastapi import HTTPException

    from app.application.lifecycle import deliver_retirement
    settings = Settings.from_env()
    engine,sessions = factory()
    try:
        with sessions.begin() as db:
            trusted(db)
            return deliver_retirement(db,settings,job["objectId"])
    except HTTPException as error:
        raise ApplicationError("The saved retirement is waiting for runtime acknowledgement",
            type="RetirementUnavailable" if error.status_code < 500 else "RuntimeUnavailable",
            non_retryable=error.status_code < 500) from None
    finally:
        engine.dispose()


@activity.defn(name="studio.reconcile_snapshot")
def reconcile_snapshot(job: JsonObject) -> JsonObject:
    from app.application.notifications import add_inbox
    from app.application.reconciliation import reconcile
    settings = Settings.from_env()
    engine, sessions = factory()
    try:
        with sessions.begin() as db:
            trusted(db)
            configuration = document(db,"settings","defaults")
            if not configuration or not configuration.document.get("egressEnabled",False):
                return {"status":"disabled"}
            return reconcile(db, settings, add_inbox, actor="service:nightly-reconcile")
    finally:
        engine.dispose()


@activity.defn(name="studio.approval_status")
def approval_status(job: JsonObject) -> JsonObject:
    engine,sessions = factory()
    try:
        with sessions.begin() as db:
            trusted(db)
            version = db.get(VersionRecord,f"{job['contextId']}@{job['version']}")
            if not version or version.state != "in_review":
                return {"status":"closed"}
            approvals = version.assembly.get("approvals",[])
            if sorted(a["id"] for a in approvals) != sorted(job.get("approvalIds",[])):
                return {"status":"closed"}
            return {"status":"ready" if approvals and all(a["result"]=="approved" for a in approvals) else "pending"}
    finally:
        engine.dispose()


@activity.defn(name="studio.retention")
def retention_activity(job: JsonObject) -> JsonObject:
    import os

    from app.application.retention import prune_runs
    days = int(os.environ.get("RUN_RETENTION_DAYS", "90"))
    engine,sessions = factory()
    try:
        with sessions.begin() as db:
            trusted(db)
            return prune_runs(db,days)
    finally:
        engine.dispose()


@activity.defn(name="studio.monitor")
def monitor_activity(job: JsonObject) -> JsonObject:
    from app.application.monitoring import check_alerts
    engine,sessions = factory()
    try:
        with sessions.begin() as db:
            trusted(db)
            return check_alerts(db)
    finally:
        engine.dispose()
