"""Deterministic workflow state machine.

Redis only carries queue jobs and SSE signals. Every transition and every
step artifact is persisted in the `workflows` row so the engine can resume
after a process restart.
"""

from typing import Any

from app.core.errors import ConflictError, NotFoundError
from app.repositories.base import JobQueue, StateStore

# ADR-003: standard I/O module chain. `workflows.current_step` is the pointer;
# every artifact is persisted so a restarted worker resumes from this row.
CHAPTER_STEPS = (
    "init",
    "rag_retrieve",
    "outline_gen",
    "wait_confirm",
    "chapter_draft",
    "hard_gates",
    "sidecar_semantic_deslop",
    "ledger_commit",
    "completed",
)
OUTLINE_STEPS = ("init", "outline", "wait_confirm", "finalize")
DAG_STEPS = CHAPTER_STEPS
TERMINAL_STATUSES = {"completed", "failed", "cancelled"}


def next_step(kind: str, current: str) -> str | None:
    steps = OUTLINE_STEPS if kind == "create_book_outline" else CHAPTER_STEPS
    if current not in steps:
        return None
    index = steps.index(current)
    return steps[index + 1] if index + 1 < len(steps) else None


async def create_workflow(
    store: StateStore,
    queue: JobQueue,
    *,
    workspace_id: str,
    user_id: str,
    book_id: str,
    chapter_num: int,
    kind: str = "write_next_chapter",
    hint: str = "",
    auto_confirm: bool = False,
) -> dict[str, Any]:
    import json

    artifacts = json.dumps(
        {"hint": hint, "auto_confirm": auto_confirm}, ensure_ascii=False
    )
    row = await store.fetch_one(
        "INSERT INTO workflows (workspace_id, book_id, chapter_num, kind, status, current_step, "
        "step_artifacts, created_by) VALUES (:ws, :book, :num, :kind, 'pending', 'init', "
        "CAST(:artifacts AS jsonb), :uid) RETURNING *",
        {
            "ws": workspace_id,
            "book": book_id,
            "num": chapter_num,
            "kind": kind,
            "artifacts": artifacts,
            "uid": user_id,
        },
    )
    assert row is not None
    try:
        await queue.enqueue("run_workflow", {"workflow_id": str(row["id"]), "workspace_id": workspace_id})
    except Exception as exc:
        err_msg = f"[enqueue] {type(exc).__name__}: {exc}"
        await persist_progress(
            store,
            str(row["id"]),
            workspace_id,
            int(row["version"]),
            status="failed",
            current_step="init",
            artifacts={"hint": hint, "auto_confirm": auto_confirm},
            error=err_msg,
        )
        raise
    return dict(row)


async def load_workflow(store: StateStore, workflow_id: str, workspace_id: str) -> dict[str, Any]:
    row = await store.fetch_one(
        "SELECT * FROM workflows WHERE id = :id AND workspace_id = :ws",
        {"id": workflow_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("workflow not found")
    return dict(row)


async def persist_progress(
    store: StateStore,
    workflow_id: str,
    workspace_id: str,
    expected_version: int,
    *,
    status: str,
    current_step: str,
    artifacts: dict[str, Any],
    error: str | None = None,
) -> dict[str, Any]:
    import json

    ok = await store.update_versioned(
        "workflows",
        workflow_id,
        workspace_id,
        expected_version,
        {
            "status": status,
            "current_step": current_step,
            "step_artifacts": json.dumps(artifacts, ensure_ascii=False),
            "error": error,
        },
    )
    if not ok:
        raise ConflictError("workflow version conflict")
    return await load_workflow(store, workflow_id, workspace_id)


async def suspend(
    store: StateStore, workflow_id: str, workspace_id: str, expected_version: int, artifacts: dict[str, Any]
) -> dict[str, Any]:
    return await persist_progress(
        store,
        workflow_id,
        workspace_id,
        expected_version,
        status="waiting_confirm",
        current_step="wait_confirm",
        artifacts=artifacts,
    )


async def resume(
    store: StateStore, workflow_id: str, workspace_id: str, expected_version: int, artifacts: dict[str, Any]
) -> dict[str, Any]:
    row = await load_workflow(store, workflow_id, workspace_id)
    step = next_step(row["kind"], row["current_step"]) or "finalize"
    merged = {**dict(row["step_artifacts"]), **artifacts, "confirmed": True}
    return await persist_progress(
        store,
        workflow_id,
        workspace_id,
        expected_version,
        status="running",
        current_step=step,
        artifacts=merged,
    )


async def retry(
    store: StateStore, workflow_id: str, workspace_id: str, expected_version: int
) -> dict[str, Any]:
    row = await load_workflow(store, workflow_id, workspace_id)
    artifacts = dict(row["step_artifacts"])
    artifacts["retry_count"] = int(artifacts.get("retry_count", 0)) + 1

    # Resume from the persisted checkpoint instead of regenerating everything.
    preferred = row["current_step"]
    if preferred in DAG_STEPS and preferred not in {"init", "completed", "wait_confirm"}:
        step = preferred
    elif artifacts.get("draft"):
        step = "ledger_commit"
    elif artifacts.get("outline"):
        step = "chapter_draft"
    else:
        step = "init"

    return await persist_progress(
        store,
        workflow_id,
        workspace_id,
        expected_version,
        status="running",
        current_step=step,
        artifacts=artifacts,
        error=None,
    )


def checkpoint(workflow: dict[str, Any]) -> dict[str, Any]:
    """Rebuild the in-memory checkpoint from persisted state after a restart."""
    return {
        "workflow_id": str(workflow["id"]),
        "status": workflow["status"],
        "current_step": workflow["current_step"],
        "step_artifacts": dict(workflow["step_artifacts"]),
        "version": workflow["version"],
    }
