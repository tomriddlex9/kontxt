"""Temporal workflow definitions; no database, network, or wall-clock access here."""
from datetime import timedelta

from temporalio import workflow
from temporalio.common import RetryPolicy

with workflow.unsafe.imports_passed_through():
    from app.types import JsonObject

RETRY = RetryPolicy(initial_interval=timedelta(seconds=1), maximum_interval=timedelta(seconds=30),
                    maximum_attempts=5, non_retryable_error_types=["DraftUnavailable", "PermissionRevoked"])
AGENTS = ("intake", "intent", "knowledge", "rule_compiler", "mapping", "logic", "test", "review", "triage")


@workflow.defn
class AgentWorkflow:
    @workflow.run
    async def run(self, job: JsonObject) -> JsonObject:
        try:
            result: JsonObject = await workflow.execute_activity("studio.propose", job,
                start_to_close_timeout=timedelta(minutes=2), retry_policy=RETRY)
            return result
        except Exception:
            await workflow.execute_activity("studio.mark_failed", job,
                start_to_close_timeout=timedelta(seconds=30), retry_policy=RETRY)
            raise


@workflow.defn
class TestWorkflow:
    @workflow.run
    async def run(self, job: JsonObject) -> JsonObject:
        try:
            result: JsonObject = await workflow.execute_activity("studio.run_tests", job,
                start_to_close_timeout=timedelta(minutes=10), retry_policy=RETRY)
            await workflow.execute_activity("studio.complete_assembly", job,
                start_to_close_timeout=timedelta(seconds=30), retry_policy=RETRY)
            return result
        except Exception:
            await workflow.execute_activity("studio.mark_failed", job,
                start_to_close_timeout=timedelta(seconds=30), retry_policy=RETRY)
            raise


@workflow.defn
class AssembleContext:
    @workflow.run
    async def run(self, job: JsonObject) -> JsonObject:
        results = []
        try:
            for agent in AGENTS:
                results.append(await workflow.execute_activity("studio.propose",
                    {**job, "agent": agent, "runId": f"{job['runId']}-{agent}", "parentRunId": job["runId"]},
                    start_to_close_timeout=timedelta(minutes=2), retry_policy=RETRY))
            await workflow.execute_activity("studio.complete_assembly", job,
                start_to_close_timeout=timedelta(seconds=30), retry_policy=RETRY)
            return {"status": "done", "agents": len(results)}
        except Exception:
            await workflow.execute_activity("studio.mark_failed", job,
                start_to_close_timeout=timedelta(seconds=30), retry_policy=RETRY)
            raise


@workflow.defn
class EgressWorkflow:
    @workflow.run
    async def run(self, job: JsonObject) -> JsonObject:
        persist_terminal = workflow.patched("egress-terminal-status-v1")
        try:
            context_job = await workflow.execute_activity("studio.prepare_egress", job,
                start_to_close_timeout=timedelta(minutes=2), retry_policy=RETRY)
            if context_job:
                await workflow.execute_child_workflow(AssembleContext.run, context_job,
                    id=f"{workflow.info().workflow_id}-assembly")
            if persist_terminal:
                await workflow.execute_activity("studio.finish_egress",{**job,"status":"done"},
                    start_to_close_timeout=timedelta(seconds=30), retry_policy=RETRY)
            return {"status": "done"}
        except Exception:
            if persist_terminal:
                await workflow.execute_activity("studio.finish_egress",{**job,"status":"failed"},
                    start_to_close_timeout=timedelta(seconds=30), retry_policy=RETRY)
            raise


@workflow.defn
class PublicationWorkflow:
    @workflow.run
    async def run(self, job: JsonObject) -> JsonObject:
        result: JsonObject = await workflow.execute_activity("studio.deliver_publication", job,
            start_to_close_timeout=timedelta(minutes=1),
            retry_policy=RetryPolicy(initial_interval=timedelta(seconds=2), maximum_interval=timedelta(minutes=1),
                                    non_retryable_error_types=["PublicationStale"]))
        return result


@workflow.defn
class RetirementWorkflow:
    @workflow.run
    async def run(self, job: JsonObject) -> JsonObject:
        result: JsonObject = await workflow.execute_activity("studio.deliver_retirement",job,
            start_to_close_timeout=timedelta(minutes=1),
            retry_policy=RetryPolicy(initial_interval=timedelta(seconds=2),maximum_interval=timedelta(minutes=1),
                                     non_retryable_error_types=["RetirementUnavailable"]))
        return result


@workflow.defn
class ReconcileSnapshot:
    @workflow.run
    async def run(self, job: JsonObject) -> JsonObject:
        result: JsonObject = await workflow.execute_activity("studio.reconcile_snapshot", job,
            start_to_close_timeout=timedelta(minutes=2), retry_policy=RETRY)
        return result


@workflow.defn
class RetentionWorkflow:
    @workflow.run
    async def run(self, job: JsonObject) -> JsonObject:
        deleted = 0
        for _ in range(100):
            result: JsonObject = await workflow.execute_activity("studio.retention", {},
                start_to_close_timeout=timedelta(minutes=2), retry_policy=RETRY)
            deleted += result["deleted"]
            if not result["batchFull"]:
                return {"deleted":deleted}
        workflow.continue_as_new({})


@workflow.defn
class MonitorWorkflow:
    @workflow.run
    async def run(self, job: JsonObject) -> JsonObject:
        result: JsonObject = await workflow.execute_activity("studio.monitor", {},
            start_to_close_timeout=timedelta(minutes=2), retry_policy=RETRY)
        return result


@workflow.defn
class ApprovalWorkflow:
    @workflow.run
    async def run(self, job: JsonObject) -> JsonObject:
        # Approval decisions stay human commands; timers merely retain the wait across restarts.
        # Carry the original deadline through bounded histories during long human reviews.
        bounded_history = workflow.patched("approval-bounded-history-v1")
        deadline = job.get("deadline") or (workflow.now() + timedelta(days=90)).isoformat()
        for iteration in range(90*24*60):
            result: JsonObject = await workflow.execute_activity("studio.approval_status", job,
                start_to_close_timeout=timedelta(seconds=30), retry_policy=RETRY)
            if result["status"] != "pending":
                await workflow.execute_activity("studio.complete_assembly", job,
                    start_to_close_timeout=timedelta(seconds=30), retry_policy=RETRY)
                return result
            await workflow.sleep(timedelta(minutes=1))
            if bounded_history:
                if workflow.now().isoformat() >= deadline:
                    break
                if iteration >= 499 or workflow.info().is_continue_as_new_suggested():
                    workflow.continue_as_new({**job, "deadline": deadline})
        await workflow.execute_activity("studio.mark_failed", job,
            start_to_close_timeout=timedelta(seconds=30), retry_policy=RETRY)
        return {"status":"expired"}
