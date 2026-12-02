"""Temporal worker and transactional-outbox relay.

Start with `python -m app.workers.temporal`. Duplicate dispatch is safe because
workflow IDs reject reuse; accepted jobs remain in Postgres while Temporal is down.
"""
import asyncio
import copy
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from typing import Protocol

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker
from temporalio.client import Client
from temporalio.common import WorkflowIDConflictPolicy, WorkflowIDReusePolicy
from temporalio.exceptions import WorkflowAlreadyStartedError
from temporalio.worker import Worker

from app.config import Settings
from app.db import DocumentRecord, database, now
from app.telemetry import logger
from app.types import JsonObject
from app.workflows.activities import (
    approval_status,
    complete_assembly,
    deliver_publication,
    deliver_retirement_activity,
    finish_egress,
    mark_failed,
    monitor_activity,
    prepare_egress,
    propose_activity,
    reconcile_snapshot,
    retention_activity,
    run_tests_activity,
    trusted,
)
from app.workflows.assembly import (
    AgentWorkflow,
    ApprovalWorkflow,
    AssembleContext,
    EgressWorkflow,
    MonitorWorkflow,
    PublicationWorkflow,
    ReconcileSnapshot,
    RetentionWorkflow,
    RetirementWorkflow,
    TestWorkflow,
)
from app.workflows.jobs import snapshot_job

TASK_QUEUE = "context-studio-assembly"


class QueuedWorkflow(Protocol):
    async def run(self, job: JsonObject) -> JsonObject: ...


class OutboxRelay:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self.sessions = session_factory
        self.log = logger()

    def pending(self) -> list[JsonObject]:
        with self.sessions.begin() as db:
            trusted(db)
            result = []
            for row in db.scalars(select(DocumentRecord).where(
                DocumentRecord.kind.in_(["outbox", "publications", "retirements"]),
                DocumentRecord.document["status"].as_string() == "pending"
            ).order_by(DocumentRecord.id).limit(50)):
                item = copy.deepcopy(row.document)
                item.update(objectId=row.object_id, recordId=row.id)
                if row.kind == "publications":
                    item.update(type="publication.deliver", workflowId="publication-"+row.object_id)
                elif row.kind == "retirements":
                    item.update(type="retirement.deliver",workflowId="retirement-"+row.object_id,
                                contextId=row.object_id,actorId=item["actor"])
                result.append(item)
            return result

    def dispatched(self, record_id: str, workflow_id: str) -> None:
        with self.sessions.begin() as db:
            trusted(db)
            row = db.scalar(select(DocumentRecord).where(DocumentRecord.id == record_id).with_for_update())
            if row and row.document.get("status") == "pending":
                row.document = {**row.document, "status": "dispatched", "workflowId": workflow_id, "dispatchedAt": now()}

    async def dispatch_once(self, client: Client) -> int:
        dispatched = 0
        for item in await asyncio.to_thread(self.pending):
            workflows: dict[str, type[QueuedWorkflow]] = {"agent.run": AgentWorkflow, "context.assemble": AssembleContext,
                         "egress.applied": EgressWorkflow, "publication.deliver": PublicationWorkflow, "retirement.deliver": RetirementWorkflow, "approval.wait": ApprovalWorkflow, "tests.run": TestWorkflow}
            workflow = workflows.get(item.get("type", ""))
            if workflow is None:
                self.log.warning("outbox.unknown_type", extra={"error_type": "unsupported_outbox_type"})
                continue
            try:
                await client.start_workflow(workflow.run, snapshot_job(item), id=item["workflowId"],
                    task_queue=TASK_QUEUE, id_reuse_policy=WorkflowIDReusePolicy.REJECT_DUPLICATE,
                    id_conflict_policy=WorkflowIDConflictPolicy.USE_EXISTING,
                    execution_timeout=timedelta(days=91 if item.get("type") == "approval.wait" else 7))
            except WorkflowAlreadyStartedError:
                pass
            await asyncio.to_thread(self.dispatched, item["recordId"], item["workflowId"])
            dispatched += 1
        return dispatched


async def main() -> None:
    settings = Settings.from_env()
    if not os.environ.get("TEMPORAL_ADDRESS"):
        raise RuntimeError("TEMPORAL_ADDRESS is required; workflows never silently execute in memory")
    from app.observability import configure_provider
    configure_provider(settings.environment, "studio-worker")
    engine, sessions = database(settings.database_url)
    client = await Client.connect(os.environ["TEMPORAL_ADDRESS"])
    try:
        await client.start_workflow(RetentionWorkflow.run, {}, id="context-studio-run-retention",
            task_queue=TASK_QUEUE, cron_schedule="0 3 * * *",
            id_reuse_policy=WorkflowIDReusePolicy.REJECT_DUPLICATE)
    except WorkflowAlreadyStartedError:
        pass
    try:
        await client.start_workflow(MonitorWorkflow.run, {}, id="context-studio-monitor",
            task_queue=TASK_QUEUE, cron_schedule="*/5 * * * *",
            id_reuse_policy=WorkflowIDReusePolicy.REJECT_DUPLICATE)
    except WorkflowAlreadyStartedError:
        pass
    if os.environ.get("EGRESS_SNAPSHOT_URL"):
        try:
            await client.start_workflow(ReconcileSnapshot.run, {}, id="context-studio-nightly-egress",
                task_queue=TASK_QUEUE, cron_schedule="0 2 * * *",
                id_reuse_policy=WorkflowIDReusePolicy.REJECT_DUPLICATE)
        except WorkflowAlreadyStartedError:
            pass
    relay = OutboxRelay(sessions)
    logger().info("worker.ready")
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    import signal
    for signum in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(signum, stop.set)
    try:
        with ThreadPoolExecutor(max_workers=8) as executor:
            async with Worker(client, task_queue=TASK_QUEUE,
                workflows=[AgentWorkflow, ApprovalWorkflow, AssembleContext, EgressWorkflow, PublicationWorkflow, RetirementWorkflow, ReconcileSnapshot, TestWorkflow, RetentionWorkflow, MonitorWorkflow],
                activities=[propose_activity, approval_status, mark_failed, complete_assembly, prepare_egress, deliver_publication, deliver_retirement_activity, reconcile_snapshot, run_tests_activity, retention_activity, monitor_activity, finish_egress],
                activity_executor=executor, graceful_shutdown_timeout=timedelta(seconds=15)):
                while not stop.is_set():
                    try:
                        await relay.dispatch_once(client)
                        from app.application.machine_clients import sync_pending
                        await asyncio.to_thread(sync_pending, sessions, settings, limit=3)
                    except Exception as error:
                        logger().error("outbox.dispatch_failed", extra={"error_type": type(error).__name__})
                    try:
                        await asyncio.wait_for(stop.wait(), timeout=.5)
                    except TimeoutError:
                        pass
    finally:
        engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
