"""Pipeline steps.

Deterministic gates run locally; the semantic gate and de-AI-flavor are merged
into one LLM call and pushed to SSE on the side, never blocking the draft stream.
"""

from typing import Any

from app.core.deps import get_store
from app.core.tracing import trace_span
from app.modules.llm_gateway.gateway import gateway
from app.repositories.base import StateStore
from app.workflows.state_machine import persist_progress, load_workflow


async def semantic_gate_and_deslop(
    workspace_id: str, user_id: str, workflow_id: str, draft: str
) -> dict[str, Any]:
    store: StateStore = get_store()
    with trace_span("pipeline.semantic_gate_deslop", workflow_id=workflow_id):
        result = await gateway.semantic_gate_and_deslop(
            draft, store=store, workspace_id=workspace_id, user_id=user_id
        )
    row = await load_workflow(store, workflow_id, workspace_id)
    artifacts = dict(row["step_artifacts"])
    artifacts["deslop_diff"] = result
    await persist_progress(
        store, workflow_id, workspace_id, row["version"],
        status=row["status"], current_step=row["current_step"], artifacts=artifacts,
    )
    return result
