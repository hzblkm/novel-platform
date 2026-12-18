from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Path

from app.core.deps import QueueDep, StoreDep, TenantDep, VersionDep
from app.core.errors import NotFoundError
from app.modules.ledger.service import mark_downstream_dirty
from app.modules.pipeline.style_rewrite import rewrite_chapter_style
from app.schemas.api import ChapterUpdate, SnapshotUpdate, WorkflowStartResponse
from app.workflows.state_machine import create_workflow

router = APIRouter(prefix="/api/v1", tags=["chapters"])


@router.post(
    "/books/{book_id}/chapters/{num}/workflow/start",
    response_model=WorkflowStartResponse,
    status_code=202,
)
async def start_chapter_workflow(
    book_id: UUID,
    num: Annotated[int, Path(gt=0)],
    store: StoreDep,
    queue: QueueDep,
    tenant: TenantDep,
    hint: str = "",
    auto_confirm: bool = False,
) -> Any:
    workflow = await create_workflow(
        store,
        queue,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        book_id=str(book_id),
        chapter_num=num,
        kind="write_next_chapter",
        hint=hint,
        auto_confirm=auto_confirm,
    )
    return {"workflow_id": workflow["id"], "status": workflow["status"]}


@router.patch("/books/{book_id}/chapters/{num}")
async def update_chapter(
    book_id: UUID,
    num: int,
    payload: ChapterUpdate,
    store: StoreDep,
    queue: QueueDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    values = payload.model_dump(exclude_unset=True, exclude_none=True)
    if not values:
        raise NotFoundError("no fields to update")
    if "content" in values:
        values["word_count"] = len("".join(str(values["content"]).split()))
    existing = await store.fetch_one(
        "SELECT id, is_published, version FROM chapters WHERE book_id = :book AND num = :num AND workspace_id = :ws",
        {"book": str(book_id), "num": num, "ws": tenant.workspace_id},
    )
    if existing is None:
        raise NotFoundError("chapter not found")
    ok = await store.update_versioned(
        "chapters", str(existing["id"]), tenant.workspace_id, version, values
    )
    if not ok:
        from app.core.errors import ConflictError

        raise ConflictError("chapter version conflict")
    becoming_published = values.get("is_published", existing["is_published"])
    content_changed = "content" in values
    dirty_count = 0
    if becoming_published and content_changed:
        dirty_count = await mark_downstream_dirty(
            store, queue,
            workspace_id=tenant.workspace_id,
            book_id=str(book_id),
            from_chapter=num,
        )
    return {
        "book_id": str(book_id),
        "num": num,
        "version": version + 1,
        "word_count": values.get("word_count"),
        "downstream_marked_dirty": becoming_published and content_changed,
        "downstream_dirty_count": dirty_count,
    }


@router.post("/books/{book_id}/chapters/{num}/style-rewrite")
async def style_rewrite_chapter_endpoint(
    book_id: UUID,
    num: Annotated[int, Path(gt=0)],
    store: StoreDep,
    queue: QueueDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    return await rewrite_chapter_style(
        store,
        queue,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        book_id=str(book_id),
        chapter_num=num,
        expected_version=version,
    )


@router.patch("/books/{book_id}/snapshots/{num}")
async def update_snapshot(
    book_id: UUID,
    num: int,
    payload: SnapshotUpdate,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    import json

    values = payload.model_dump(exclude_unset=True, exclude_none=True)
    if "facts" in values:
        values["facts"] = json.dumps(values["facts"], ensure_ascii=False)
    if not values:
        raise NotFoundError("no fields to update")
    row = await store.fetch_one(
        "SELECT id FROM fact_snapshots WHERE book_id = :book AND chapter_num = :num AND workspace_id = :ws",
        {"book": str(book_id), "num": num, "ws": tenant.workspace_id},
    )
    if row is None:
        raise NotFoundError("snapshot not found")
    ok = await store.update_versioned(
        "fact_snapshots", str(row["id"]), tenant.workspace_id, version, values
    )
    if not ok:
        from app.core.errors import ConflictError

        raise ConflictError("snapshot version conflict")
    return {"book_id": str(book_id), "num": num, "version": version + 1}
