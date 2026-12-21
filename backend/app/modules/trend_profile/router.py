"""REST router for Trend & Style Profiles, presets, kit freeze & book binding."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Query

from app.core.deps import StoreDep, TenantDep, VersionDep
from app.modules.trend_profile import service
from app.modules.trend_profile.presets import list_presets
from app.modules.trend_profile.schemas import (
    BindBookProfileRequest,
    BookProfileBindingResponse,
    FreezeProfileRequest,
    PlatformTarget,
    TrendProfileCreate,
    TrendProfileDraftResponse,
    TrendProfilePatch,
    TrendProfilePatchResponse,
    TrendProfilePreset,
    TrendProfileRevisionSummary,
    TrendProfileSummary,
)

router = APIRouter(prefix="/api/v1", tags=["trend-profiles"])


@router.get("/trend-profiles/presets", response_model=list[TrendProfilePreset])
async def get_trend_profile_presets() -> list[TrendProfilePreset]:
    return list_presets()


@router.get("/trend-profiles", response_model=list[TrendProfileSummary])
async def get_trend_profiles(
    store: StoreDep,
    tenant: TenantDep,
    platform_target: str | None = Query(default=None),
    status: str | None = Query(default=None),
) -> list[TrendProfileSummary]:
    return await service.list_profiles(
        store,
        workspace_id=tenant.workspace_id,
        platform_target=platform_target,
        status=status,
    )


@router.post("/trend-profiles", response_model=TrendProfileSummary, status_code=201)
async def create_trend_profile(
    payload: TrendProfileCreate,
    store: StoreDep,
    tenant: TenantDep,
) -> TrendProfileSummary:
    return await service.create_profile(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        req=payload,
    )


@router.get("/trend-profiles/{profile_id}", response_model=TrendProfileSummary)
async def get_trend_profile(
    profile_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
) -> TrendProfileSummary:
    return await service.get_profile(
        store,
        workspace_id=tenant.workspace_id,
        profile_id=str(profile_id),
    )


@router.get(
    "/trend-profiles/{profile_id}/revisions",
    response_model=list[TrendProfileRevisionSummary],
)
async def get_trend_profile_revisions(
    profile_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
) -> list[TrendProfileRevisionSummary]:
    return await service.list_profile_revisions(
        store,
        workspace_id=tenant.workspace_id,
        profile_id=str(profile_id),
    )


@router.patch("/trend-profiles/{profile_id}", response_model=TrendProfilePatchResponse)
async def patch_trend_profile(
    profile_id: UUID,
    payload: TrendProfilePatch,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> TrendProfilePatchResponse:
    return await service.update_profile(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        profile_id=str(profile_id),
        expected_version=version,
        req=payload,
    )


@router.put("/books/{book_id}/trend-profile", response_model=BookProfileBindingResponse)
async def put_book_trend_profile(
    book_id: UUID,
    payload: BindBookProfileRequest,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> BookProfileBindingResponse:
    return await service.bind_book_profile(
        store,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
        expected_book_version=version,
        req=payload,
    )


@router.get(
    "/prewriting/kits/{kit_id}/profile-draft",
    response_model=TrendProfileDraftResponse,
)
async def get_kit_profile_draft(
    kit_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
    platform_target: PlatformTarget = Query(default="fanqie"),
    preset_key: str | None = Query(default=None),
) -> TrendProfileDraftResponse:
    return await service.build_profile_draft_from_kit(
        store,
        workspace_id=tenant.workspace_id,
        kit_id=str(kit_id),
        platform_target=platform_target,
        preset_key=preset_key,
    )


@router.post(
    "/prewriting/kits/{kit_id}/freeze-profile",
    response_model=TrendProfileSummary,
    status_code=201,
)
async def post_freeze_kit_profile(
    kit_id: UUID,
    payload: FreezeProfileRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> TrendProfileSummary:
    return await service.freeze_kit_to_profile(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        kit_id=str(kit_id),
        req=payload,
    )
