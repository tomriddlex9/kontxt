"""Durability and authorization checks for workflow side effects and outbox relay."""
import asyncio
import copy

import pytest
from sqlalchemy import select
from temporalio.exceptions import ApplicationError

from app.db import AgentEvent, Base, ContextRecord, DocumentRecord, User, VersionRecord, database
from app.workers.temporal import OutboxRelay
from app.workflows.activities import propose_activity
from app.workflows.jobs import enqueue, enqueue_tests, snapshot_job


@pytest.fixture
def workflow_store(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path/'workflows.db'}"
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("DATABASE_URL", url)
    engine, factory = database(url)
    Base.metadata.create_all(engine)
    with factory.begin() as db:
        actor = User(id="owner", email="owner@example.test", name="Owner", password_hash="not-used",
                     roles=["context_owner"], domains=["HR"], active=True, must_change_password=False)
        row = ContextRecord(id="ctx_workflow", domain="HR", owner_id="owner", current_version="0.1.0",
                            document={"id":"ctx_workflow","pins":[]})
        version = VersionRecord(id="ctx_workflow@0.1.0", context_id=row.id, version="0.1.0", state="draft",
                                revision=1, document=row.document, assembly={"proposals":[]})
        settings = DocumentRecord(id="settings:defaults",kind="settings",object_id="defaults",domain="",
                                  document={"agentsEnabled":True})
        db.add_all([actor,row,version,settings])
    yield factory
    engine.dispose()


def queue(factory):
    with factory.begin() as db:
        actor = db.get(User,"owner")
        row = db.get(ContextRecord,"ctx_workflow")
        version = db.get(VersionRecord,"ctx_workflow@0.1.0")
        return enqueue(db,row,version,actor,agent="mapping")


def test_job_and_event_roll_back_with_application_transaction(workflow_store):
    with workflow_store() as db:
        enqueue(db,db.get(ContextRecord,"ctx_workflow"),db.get(VersionRecord,"ctx_workflow@0.1.0"),
                db.get(User,"owner"),agent="mapping")
        db.rollback()
    with workflow_store() as db:
        assert not list(db.scalars(select(DocumentRecord).where(DocumentRecord.kind=="outbox")))
        assert not list(db.scalars(select(AgentEvent)))


def test_unavailable_temporal_keeps_job_for_retry_and_preserves_workflow_id(workflow_store):
    job = queue(workflow_store)
    relay = OutboxRelay(workflow_store)

    class Client:
        fail = True
        calls = []

        async def start_workflow(self, workflow, payload, **options):
            self.calls.append((copy.deepcopy(payload),options["id"]))
            if self.fail:
                raise ConnectionError("Temporal unavailable")

    client = Client()
    with pytest.raises(ConnectionError):
        asyncio.run(relay.dispatch_once(client))
    assert len(relay.pending()) == 1
    client.fail = False
    assert asyncio.run(relay.dispatch_once(client)) == 1
    assert client.calls[0][1] == client.calls[1][1] == job["workflowId"]
    assert relay.pending() == []
    assert "password" not in str(client.calls) and "session_token" not in str(client.calls)


def test_activity_retry_does_not_duplicate_proposals_or_terminal_events(workflow_store):
    job = queue(workflow_store)
    payload = {"contextId":"ctx_workflow","version":"0.1.0","actorId":"owner", "agent":"mapping",
               "runId":job["id"],"workflowId":job["workflowId"]}
    assert propose_activity(payload)["status"] == "done"
    assert propose_activity(payload)["replayed"] is True
    with workflow_store() as db:
        events = list(db.scalars(select(AgentEvent).where(AgentEvent.kind=="done")))
        assert len(events) == 1


def test_queued_activity_loses_edit_rights_when_owner_role_revoked(workflow_store):
    job = queue(workflow_store)
    with workflow_store.begin() as db:
        db.get(User,"owner").roles = ["data_owner"]
    with pytest.raises(ApplicationError) as failure:
        propose_activity({"contextId":"ctx_workflow","version":"0.1.0","actorId":"owner", "agent":"mapping",
                          "runId":job["id"],"workflowId":job["workflowId"]})
    assert failure.value.non_retryable
    with workflow_store() as db:
        assert not list(db.scalars(select(AgentEvent).where(AgentEvent.kind=="done")))


def test_test_queue_pins_content_and_keeps_business_values_out_of_history(workflow_store):
    with workflow_store.begin() as db:
        actor = db.get(User,"owner")
        row = db.get(ContextRecord,"ctx_workflow")
        version = db.get(VersionRecord,"ctx_workflow@0.1.0")
        version.assembly = {"examples":[{"input":{"employeeId":"PRIVATE_FIXTURE"},"expected":"no"}]}
        job = enqueue_tests(db,row,version,actor)
    with workflow_store() as db:
        queued = db.get(DocumentRecord,"outbox:"+job["id"])
        payload = snapshot_job(queued.document)
        assert payload["artifactHash"] and payload["revision"] == 1
        assert "PRIVATE_FIXTURE" not in str(payload)
        assert payload["type"] == "tests.run"
        assert "examples" not in payload


def test_system_initiator_survives_workflow_history_filter():
    assert snapshot_job({"systemInitiator":"feedback","password":"never-forward"}) == {
        "systemInitiator":"feedback"}


def test_retention_preserves_active_evidence_and_audit(workflow_store):
    from datetime import UTC, datetime

    from app.application.retention import prune_runs
    from app.db import AuditEvent, RunRecord
    with workflow_store.begin() as db:
        for run_id, created in [("old","2025-01-01T00:00:00+00:00"),
                                ("watched","2025-01-01T00:00:00+00:00"),
                                ("recent","2026-12-01T00:00:00+00:00")]:
            db.add(RunRecord(id=run_id,context_id="ctx_workflow",version="0.1.0",caller_id="owner",
                employee_id="test",domain="HR",created_at=created,document={}))
        db.add(DocumentRecord(id="subscriptions:watch",kind="subscriptions",object_id="watch",domain="HR",
            document={"runId":"watched","status":"active"}))
        result = prune_runs(db,90,at=datetime(2026,12,2,tzinfo=UTC))
        assert result == {"deleted":1,"protected":1,"batchFull":False}
    with workflow_store() as db:
        assert set(db.scalars(select(RunRecord.id))) == {"watched","recent"}
        assert db.scalar(select(AuditEvent)).action == "runs.pruned"


def test_monitor_measures_real_runs_deduplicates_and_ignores_expected_missing_source(workflow_store):
    from datetime import UTC, datetime

    from app.application.monitoring import check_alerts
    from app.db import RunRecord
    at = datetime(2026,12,2,12,tzinfo=UTC)
    with workflow_store.begin() as db:
        db.add(RunRecord(id="measure",context_id="ctx_workflow",version="0.1.0",caller_id="owner",
            employee_id="test",domain="HR",created_at="2026-12-02T11:59:00+00:00",document={
                "summary":{"mode":"live","latencyMs":400,"question":""},
                "package":{"outcome":{"value":"cant_decide"},"steps":[{"n":5,"status":"warn"}]}}))
        assert check_alerts(db,at=at)["alerts"] == 2
        assert check_alerts(db,at=at)["alerts"] == 0
    with workflow_store() as db:
        titles = [row.document["title"] for row in db.scalars(select(DocumentRecord).where(DocumentRecord.kind=="inbox"))]
        assert not any("source failed" in title for title in titles)


def test_monitor_alerts_real_source_error(workflow_store):
    from datetime import UTC, datetime

    from app.application.monitoring import check_alerts
    from app.db import RunRecord
    with workflow_store.begin() as db:
        db.add(RunRecord(id="source_failure",context_id="ctx_workflow",version="0.1.0",caller_id="owner",
            employee_id="test",domain="HR",created_at="2026-12-02T11:59:00+00:00",document={
                "summary":{"mode":"live","latencyMs":10,"question":""},
                "package":{"outcome":{"value":"cant_decide"},"steps":[{"n":5,"status":"error"}]}}))
        assert check_alerts(db,at=datetime(2026,12,2,12,tzinfo=UTC))["alerts"] == 2
        assert any(row.document["title"] == "A required data source failed" for row in db.scalars(
            select(DocumentRecord).where(DocumentRecord.kind=="inbox")))


def test_delayed_test_activity_refuses_a_changed_draft(workflow_store):
    from app.workflows.activities import run_tests_activity
    with workflow_store.begin() as db:
        actor = db.get(User,"owner")
        row = db.get(ContextRecord,"ctx_workflow")
        version = db.get(VersionRecord,"ctx_workflow@0.1.0")
        job = enqueue_tests(db,row,version,actor)
    with workflow_store.begin() as db:
        payload = copy.deepcopy(db.get(DocumentRecord,"outbox:"+job["id"]).document)
        version = db.get(VersionRecord,"ctx_workflow@0.1.0")
        version.document = {**version.document,"name":"Changed after queueing"}
        version.revision += 1
    with pytest.raises(ApplicationError) as failure:
        run_tests_activity(payload)
    assert failure.value.non_retryable
    with workflow_store() as db:
        assert db.get(VersionRecord,"ctx_workflow@0.1.0").assembly.get("tests") is None


@pytest.mark.parametrize("change",["revoked","expired","password_change","role_revoked","inactive"])
def test_progress_revalidates_open_stream_session_and_permissions(workflow_store,change):
    from app.auth import digest
    from app.db import LoginSession
    from app.workflows.progress import page
    session_hash = digest("synthetic-progress-session")
    with workflow_store.begin() as db:
        db.add(LoginSession(token_hash=session_hash,user_id="owner",expires_at="2040-01-01T00:00:00+00:00"))
        db.add(AgentEvent(run_id="stream",context_id="ctx_workflow",version="0.1.0",kind="queued",document={"agent":"mapping"}))
    payloads,finished = page(workflow_store,"stream",0,"owner",session_hash)
    assert len(payloads)==1 and finished is False
    with workflow_store.begin() as db:
        session = db.get(LoginSession,session_hash)
        user = db.get(User,"owner")
        if change == "revoked":
            db.delete(session)
        elif change == "expired":
            session.expires_at="2020-01-01T00:00:00+00:00"
        elif change == "password_change":
            user.must_change_password=True
        elif change == "role_revoked":
            user.roles=["asker"]
        else:
            user.active=False
    assert page(workflow_store,"stream",0,"owner",session_hash) == ([],True)


def test_agent_disabled_after_queue_cannot_generate_proposals(workflow_store):
    job = queue(workflow_store)
    with workflow_store.begin() as db:
        db.get(DocumentRecord,"settings:defaults").document={"agentsEnabled":False}
    with pytest.raises(ApplicationError) as failure:
        propose_activity({"contextId":"ctx_workflow","version":"0.1.0","actorId":"owner", "agent":"mapping",
                          "runId":job["id"],"workflowId":job["workflowId"]})
    assert failure.value.type=="AgentsDisabled" and failure.value.non_retryable
    with workflow_store() as db:
        assert not db.get(VersionRecord,"ctx_workflow@0.1.0").assembly["proposals"]


def test_retirement_delivery_retries_without_losing_intent_and_is_idempotent(workflow_store,monkeypatch):
    import httpx

    from app.db import AuditEvent
    from app.workflows.activities import deliver_retirement_activity
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN","synthetic-retirement-service-token")
    with workflow_store.begin() as db:
        db.add(DocumentRecord(id="retirements:ctx_workflow",kind="retirements",object_id="ctx_workflow",domain="HR",
            document={"status":"pending","contextId":"ctx_workflow","reason":"Synthetic retirement","actor":"owner"}))
    def unavailable(*_args,**_kwargs):
        raise httpx.ConnectError("synthetic outage")
    monkeypatch.setattr("app.application.lifecycle.httpx.post",unavailable)
    job={"objectId":"ctx_workflow"}
    with pytest.raises(ApplicationError) as failure:
        deliver_retirement_activity(job)
    assert not failure.value.non_retryable
    with workflow_store() as db:
        assert db.get(DocumentRecord,"retirements:ctx_workflow").document["status"]=="pending"
        assert db.get(VersionRecord,"ctx_workflow@0.1.0").state=="draft"
    calls=[]
    def acknowledged(*_args,**kwargs):
        calls.append(kwargs["json"])
        return httpx.Response(200)
    monkeypatch.setattr("app.application.lifecycle.httpx.post",acknowledged)
    assert deliver_retirement_activity(job)["status"]=="delivered"
    assert deliver_retirement_activity(job)["status"]=="delivered"
    assert calls==[{"reason":"Synthetic retirement"}]
    with workflow_store() as db:
        assert db.get(VersionRecord,"ctx_workflow@0.1.0").state=="retired"
        assert len(list(db.scalars(select(AuditEvent).where(AuditEvent.action=="context.retired"))))==1


def test_pending_retirement_relay_uses_deterministic_id_without_business_reason(workflow_store):
    with workflow_store.begin() as db:
        db.add(DocumentRecord(id="retirements:ctx_workflow",kind="retirements",object_id="ctx_workflow",domain="HR",
            document={"status":"pending","contextId":"ctx_workflow","reason":"PRIVATE_REASON","actor":"owner"}))
    class Client:
        fail=True
        calls=[]
        async def start_workflow(self,workflow,payload,**options):
            self.calls.append((payload,options["id"]))
            if self.fail:
                raise ConnectionError("synthetic outage")
    relay=OutboxRelay(workflow_store)
    client=Client()
    with pytest.raises(ConnectionError):
        asyncio.run(relay.dispatch_once(client))
    client.fail=False
    assert asyncio.run(relay.dispatch_once(client))==1
    assert client.calls[0][1]==client.calls[1][1]=="retirement-ctx_workflow"
    assert client.calls[1][0]["objectId"]=="ctx_workflow"
    assert "PRIVATE_REASON" not in str(client.calls)
