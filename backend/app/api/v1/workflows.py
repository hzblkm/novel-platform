import asyncio
import json
from typing import Any, AsyncIterator
from uuid import UUID

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse

from app.core.config import get_settings
from app.core.deps import StoreDep, TenantDep, VersionDep
from app.schemas.api import ConfirmRequest, RetryRequest, WorkflowStatusResponse
from app.workflows.state_machine import load_workflow, resume, retry

router = APIRouter(prefix="/api/v1", tags=["workflows"])


def _sse(event: str, data: dict[str, Any]) -> str:
    assert event in get_settings().sse_events, f"illegal SSE event: {event}"
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def _stream(store, workflow_id: str, workspace_id: str, max_wait: float) -> AsyncIterator[str]:
    seen_version: int | None = None
    deadline = asyncio.get_running_loop().time() + max_wait
    while asyncio.get_running_loop().time() < deadline:
        workflow = await load_workflow(store, workflow_id, workspace_id)
        version = int(workflow["version"])
        if version != seen_version:
            seen_version = version
            artifacts = dict(workflow["step_artifacts"])
            payload = {
                "workflow_id": str(workflow["id"]),
                "status": workflow["status"],
                "current_step": workflow["current_step"],
                "version": version,
            }
            yield _sse("step_change", payload)

            if "outline" in artifacts:
                yield _sse("outline_delta", {"workflow_id": payload["workflow_id"], "outline": artifacts["outline"]})
            if "draft" in artifacts:
                yield _sse("draft_delta", {"workflow_id": payload["workflow_id"], "delta": artifacts["draft"]})
            if "gate_warning" in artifacts:
                yield _sse("gate_warning", {"workflow_id": payload["workflow_id"], "warning": artifacts["gate_warning"]})
            if "deslop_diff" in artifacts:
                yield _sse("deslop_diff", {"workflow_id": payload["workflow_id"], "diff": artifacts["deslop_diff"]})

            if workflow["status"] == "waiting_confirm":
                yield _sse("wait_confirm", payload)
                return
            if workflow["status"] == "completed":
                yield _sse("completed", payload)
                return
            if workflow["status"] in {"failed", "cancelled"}:
                yield _sse("error", {**payload, "error": workflow["error"]})
                return
        await asyncio.sleep(0.2)


@router.get("/workflows/{workflow_id}/stream")
async def stream_workflow(
    workflow_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
    max_wait: float = Query(default=5.0, gt=0, le=60),
) -> StreamingResponse:
    return StreamingResponse(
        _stream(store, str(workflow_id), tenant.workspace_id, max_wait),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/workflows/{workflow_id}", response_model=WorkflowStatusResponse)
async def get_workflow(workflow_id: UUID, store: StoreDep, tenant: TenantDep) -> dict[str, Any]:
    row = await load_workflow(store, str(workflow_id), tenant.workspace_id)
    return {
        "workflow_id": row["id"],
        "status": row["status"],
        "current_step": row["current_step"],
        "step_artifacts": dict(row["step_artifacts"]),
        "error": row["error"],
        "version": row["version"],
    }


@router.post("/workflows/{workflow_id}/confirm", response_model=WorkflowStatusResponse)
async def confirm_workflow(
    workflow_id: UUID,
    payload: ConfirmRequest,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    row = await resume(
        store, str(workflow_id), tenant.workspace_id, version,
        {"confirm_decision": payload.decision, "confirm_note": payload.note},
    )
    return {
        "workflow_id": row["id"],
        "status": row["status"],
        "current_step": row["current_step"],
        "step_artifacts": dict(row["step_artifacts"]),
        "error": row["error"],
        "version": row["version"],
    }


@router.post("/workflows/{workflow_id}/retry", response_model=WorkflowStatusResponse)
async def retry_workflow(
    workflow_id: UUID,
    payload: RetryRequest,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    row = await retry(store, str(workflow_id), tenant.workspace_id, version)
    return {
        "workflow_id": row["id"],
        "status": row["status"],
        "current_step": row["current_step"],
        "step_artifacts": dict(row["step_artifacts"]),
        "error": row["error"],
        "version": row["version"],
    }
