import asyncio
import json
from typing import Any, AsyncIterator
from uuid import UUID

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse

from app.core.config import get_settings
from app.core.deps import QueueDep, StoreDep, TenantDep, VersionDep
from app.schemas.api import ConfirmRequest, RetryRequest, WorkflowStatusResponse
from app.workflows.state_machine import load_workflow, resume, retry

router = APIRouter(prefix="/api/v1", tags=["workflows"])


def _sse(event: str, data: dict[str, Any]) -> str:
    if event not in get_settings().sse_events:
        raise ValueError(f"illegal SSE event: {event}")
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def _stream(
    store, workflow_id: str, workspace_id: str, max_wait: float, from_index: int = 0
) -> AsyncIterator[str]:
    seen_stage: tuple[str, str] | None = None
    emitted_events = max(0, from_index)
    deadline = asyncio.get_running_loop().time() + max_wait
    while asyncio.get_running_loop().time() < deadline:
        workflow = await load_workflow(store, workflow_id, workspace_id)
        version = int(workflow["version"])
        artifacts = dict(workflow["step_artifacts"])
        payload = {
            "workflow_id": str(workflow["id"]),
            "status": workflow["status"],
            "current_step": workflow["current_step"],
            "version": version,
        }
        stage = (str(workflow["status"]), str(workflow["current_step"]))
        if stage != seen_stage:
            seen_stage = stage
            yield _sse("step_change", payload)

        stream_events = artifacts.get("stream_events", [])
        sent_error_event = False
        while emitted_events < len(stream_events):
            event, data = stream_events[emitted_events]
            emitted_events += 1
            if str(event) == "error":
                sent_error_event = True
            yield _sse(str(event), {"workflow_id": payload["workflow_id"], "event_index": emitted_events, **dict(data)})

        if workflow["status"] == "waiting_confirm":
            yield _sse(
                "wait_confirm",
                {
                    **payload,
                    "outline_full": str(artifacts.get("outline") or ""),
                    "event_index": emitted_events,
                },
            )
            return
        if workflow["status"] == "completed":
            draft_clean = str(artifacts.get("draft") or "").split("---CHANGES---", 1)[0].strip()
            total_chars = int(artifacts.get("total_chars") or len(draft_clean))
            yield _sse(
                "completed",
                {
                    **payload,
                    "total_chars": total_chars,
                    "word_count": total_chars,
                    "event_index": emitted_events,
                },
            )
            return
        if workflow["status"] in {"failed", "cancelled"}:
            if not sent_error_event:
                err_text = str(workflow["error"] or "workflow execution failed")
                yield _sse(
                    "error",
                    {
                        **payload,
                        "code": "WORKFLOW_FAILED",
                        "message": err_text,
                        "error": err_text,
                    },
                )
            return
        await asyncio.sleep(0.1)


@router.get("/workflows/{workflow_id}/stream")
async def stream_workflow(
    workflow_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
    max_wait: float = Query(default=5.0, gt=0, le=300),
    from_index: int = Query(default=0, ge=0),
) -> StreamingResponse:
    return StreamingResponse(
        _stream(store, str(workflow_id), tenant.workspace_id, max_wait, from_index),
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
    queue: QueueDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    row = await resume(
        store, str(workflow_id), tenant.workspace_id, version,
        {"confirm_decision": payload.decision, "confirm_note": payload.note},
    )
    await queue.enqueue(
        "run_workflow", {"workflow_id": str(workflow_id), "workspace_id": tenant.workspace_id}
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
    queue: QueueDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    row = await retry(
        store,
        str(workflow_id),
        tenant.workspace_id,
        version,
        from_step=payload.from_step,
    )
    await queue.enqueue(
        "run_workflow", {"workflow_id": str(workflow_id), "workspace_id": tenant.workspace_id}
    )
    return {
        "workflow_id": row["id"],
        "status": row["status"],
        "current_step": row["current_step"],
        "step_artifacts": dict(row["step_artifacts"]),
        "error": row["error"],
        "version": row["version"],
    }
