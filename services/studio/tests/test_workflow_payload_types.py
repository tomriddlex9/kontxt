"""Real Temporal conversion and sandbox checks for strict workflow annotations."""

import asyncio
from typing import get_type_hints

import pytest
from temporalio import workflow
from temporalio.converter import DataConverter
from temporalio.worker.workflow_sandbox import SandboxedWorkflowRunner

from app.workflows import activities, assembly

WORKFLOWS = [
    assembly.AgentWorkflow, assembly.TestWorkflow, assembly.AssembleContext,
    assembly.EgressWorkflow, assembly.PublicationWorkflow, assembly.RetirementWorkflow,
    assembly.ReconcileSnapshot, assembly.RetentionWorkflow, assembly.MonitorWorkflow,
    assembly.ApprovalWorkflow,
]
ACTIVITIES = [
    activities.propose_activity, activities.mark_failed, activities.run_tests_activity,
    activities.complete_assembly, activities.prepare_egress, activities.finish_egress,
    activities.deliver_publication, activities.deliver_retirement_activity,
    activities.reconcile_snapshot, activities.approval_status,
    activities.retention_activity, activities.monitor_activity,
]


@pytest.mark.parametrize("handler", [value.run for value in WORKFLOWS] + ACTIVITIES)
def test_actual_temporal_converter_accepts_job_and_result_annotations(handler):
    hints = get_type_hints(handler)

    async def round_trip():
        converter = DataConverter.default
        job = {"contextId": "ctx_synthetic", "runId": "ar_type_check", "revision": 1,
               "metadata": {"enabled": False, "absent": None, "scopes": ["HR"]}}
        encoded = await converter.encode([job])
        assert await converter.decode(encoded, [hints["job"]]) == [job]
        result = None if hints["return"] is type(None) else {"status": "done"}
        encoded = await converter.encode([result])
        assert await converter.decode(encoded, [hints["return"]]) == [result]

    asyncio.run(round_trip())


@pytest.mark.parametrize("definition", WORKFLOWS)
def test_real_sandbox_prepares_typed_workflows_without_history_or_import_changes(definition):
    async def prepare():
        # Exercise the same SDK preparation used by Worker, without requiring a
        # Temporal server or relaxing its default sandbox restrictions.
        SandboxedWorkflowRunner().prepare_workflow(workflow._Definition.must_from_class(definition))

    asyncio.run(prepare())
