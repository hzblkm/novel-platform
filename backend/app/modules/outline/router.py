"""REST router for v1.5 three-tier outline tree, beats & A/B branch management."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Path, Request

from app.core.deps import StoreDep, TenantDep
from app.modules.outline import service
from app.modules.outline.schemas import (
    BatchBeatsRequest,
    BatchBeatsResponse,
    BranchSwitchRequest,
    BranchSwitchResponse,
    CalibrateRequest,
    CalibrateResponse,
    ChapterBeatsUpdate,
    CheckpointRequest,
    CheckpointResponse,
    DeleteOutlineChaptersRequest,
    DeleteOutlineChaptersResponse,
    ExtendOutlineRequest,
    ExtendOutlineResponse,
    OutlineBookRequest,
    OutlineBookResponse,
    OutlineChapterSummary,
    OutlineTreeResponse,
    VolumeGenerateRequest,
    VolumeGenerateResponse,
)

router = APIRouter(prefix="/api/v1", tags=["outline"])


@router.get("/books/{book_id}/outline/tree", response_model=OutlineTreeResponse)
async def get_outline_tree(
    book_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
) -> OutlineTreeResponse:
    return await service.get_outline_tree(
        store, workspace_id=tenant.workspace_id, book_id=str(book_id)
    )


@router.post("/books/{book_id}/outline/book", response_model=OutlineBookResponse)
async def generate_book_outline(
    book_id: UUID,
    payload: OutlineBookRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> OutlineBookResponse:
    return await service.generate_book_outline(
        store,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
        user_id=tenant.user_id,
        payload=payload,
    )


@router.post("/books/{book_id}/volumes/generate", response_model=VolumeGenerateResponse)
async def generate_volumes(
    book_id: UUID,
    payload: VolumeGenerateRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> VolumeGenerateResponse:
    return await service.generate_volumes(
        store,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
        user_id=tenant.user_id,
        payload=payload,
    )


@router.post(
    "/books/{book_id}/volumes/{vol_num}/beats/batch",
    response_model=BatchBeatsResponse,
)
async def batch_generate_beats(
    book_id: UUID,
    vol_num: Annotated[int, Path(ge=1)],
    payload: BatchBeatsRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> BatchBeatsResponse:
    return await service.batch_generate_beats(
        store,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
        user_id=tenant.user_id,
        volume_num=vol_num,
        payload=payload,
    )


@router.put(
    "/books/{book_id}/chapters/{num}/beats",
    response_model=OutlineChapterSummary,
)
async def update_chapter_beats(
    book_id: UUID,
    num: Annotated[int, Path(ge=1)],
    payload: ChapterBeatsUpdate,
    request: Request,
    store: StoreDep,
    tenant: TenantDep,
) -> OutlineChapterSummary:
    expected_version = getattr(request.state, "expected_version", None)
    return await service.update_chapter_beats(
        store,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
        user_id=tenant.user_id,
        chapter_num=num,
        payload=payload,
        expected_version=expected_version,
    )


@router.post("/books/{book_id}/outline/calibrate", response_model=CalibrateResponse)
async def calibrate_outline(
    book_id: UUID,
    payload: CalibrateRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> CalibrateResponse:
    return await service.calibrate_outline(
        store,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
        payload=payload,
    )


@router.patch("/books/{book_id}/branch", response_model=BranchSwitchResponse)
async def switch_branch(
    book_id: UUID,
    payload: BranchSwitchRequest,
    request: Request,
    store: StoreDep,
    tenant: TenantDep,
) -> BranchSwitchResponse:
    expected_version = getattr(request.state, "expected_version", None)
    return await service.switch_branch_mode(
        store,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
        payload=payload,
        expected_version=expected_version,
    )


@router.post("/books/{book_id}/outline/chapters/extend", response_model=ExtendOutlineResponse)
async def extend_outline_chapters(
    book_id: UUID,
    payload: ExtendOutlineRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> ExtendOutlineResponse:
    return await service.extend_outline_chapters(
        store,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
        user_id=tenant.user_id,
        payload=payload,
    )


@router.delete(
    "/books/{book_id}/outline/chapters/{num}",
    response_model=DeleteOutlineChaptersResponse,
)
async def delete_outline_chapter(
    book_id: UUID,
    num: Annotated[int, Path(ge=1)],
    store: StoreDep,
    tenant: TenantDep,
) -> DeleteOutlineChaptersResponse:
    return await service.delete_outline_chapter(
        store,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
        chapter_num=num,
    )


@router.post(
    "/books/{book_id}/outline/chapters/batch-delete",
    response_model=DeleteOutlineChaptersResponse,
)
async def batch_delete_outline_chapters(
    book_id: UUID,
    payload: DeleteOutlineChaptersRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> DeleteOutlineChaptersResponse:
    return await service.batch_delete_outline_chapters(
        store,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
        payload=payload,
    )


@router.post("/books/{book_id}/outline/checkpoint", response_model=CheckpointResponse)
async def run_outline_checkpoint(
    book_id: UUID,
    payload: CheckpointRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> CheckpointResponse:
    return await service.run_outline_checkpoint(
        store,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
        payload=payload,
    )
