"""REST router for Plan Mode (5-question interview) and Guided Mode (3 groups × 9 steps)."""

from uuid import UUID

from fastapi import APIRouter

from app.core.deps import StoreDep, TenantDep
from app.modules.prewriting import guided_service
from app.modules.prewriting.guided_schemas import (
    GuidedGenerateGroupRequest,
    GuidedInstantiateRequest,
    GuidedInstantiateResponse,
    GuidedSessionCreateRequest,
    GuidedSessionResponse,
    GuidedStepPatchRequest,
    GuidedStepRegenerateRequest,
    PlanModeAnswerRequest,
    PlanModeResponse,
    PlanModeSparksResponse,
    PlanModeStartRequest,
)

router = APIRouter(prefix="/api/v1/prewriting", tags=["prewriting-modes"])


# ---- Plan Mode ----

@router.post("/plan-mode/start", response_model=PlanModeResponse, status_code=201)
async def post_plan_mode_start(
    payload: PlanModeStartRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> PlanModeResponse:
    return await guided_service.start_plan_mode(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        req=payload,
    )


@router.post("/plan-mode/{session_id}/answer", response_model=PlanModeResponse)
async def post_plan_mode_answer(
    session_id: UUID,
    payload: PlanModeAnswerRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> PlanModeResponse:
    return await guided_service.answer_plan_mode(
        store,
        workspace_id=tenant.workspace_id,
        session_id=str(session_id),
        req=payload,
    )


@router.post("/plan-mode/{session_id}/sparks", response_model=PlanModeSparksResponse)
async def post_plan_mode_sparks(
    session_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
) -> PlanModeSparksResponse:
    return await guided_service.draw_plan_mode_sparks(
        store,
        workspace_id=tenant.workspace_id,
        session_id=str(session_id),
    )


# ---- Guided Mode ----

@router.post("/guided-mode/sessions", response_model=GuidedSessionResponse, status_code=201)
async def post_guided_session(
    payload: GuidedSessionCreateRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> GuidedSessionResponse:
    return await guided_service.create_guided_session(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        req=payload,
    )


@router.post("/guided-mode/{session_id}/generate-group", response_model=GuidedSessionResponse)
async def post_guided_generate_group(
    session_id: UUID,
    payload: GuidedGenerateGroupRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> GuidedSessionResponse:
    return await guided_service.generate_guided_group(
        store,
        workspace_id=tenant.workspace_id,
        session_id=str(session_id),
        group_num=payload.group_num,
    )


@router.post("/guided-mode/{session_id}/steps/{step_num}/regenerate", response_model=GuidedSessionResponse)
async def post_guided_regenerate_step(
    session_id: UUID,
    step_num: int,
    payload: GuidedStepRegenerateRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> GuidedSessionResponse:
    return await guided_service.regenerate_guided_step(
        store,
        workspace_id=tenant.workspace_id,
        session_id=str(session_id),
        step_num=step_num,
        hint=payload.hint,
    )


@router.patch("/guided-mode/{session_id}/steps/{step_num}", response_model=GuidedSessionResponse)
async def patch_guided_step(
    session_id: UUID,
    step_num: int,
    payload: GuidedStepPatchRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> GuidedSessionResponse:
    return await guided_service.patch_guided_step(
        store,
        workspace_id=tenant.workspace_id,
        session_id=str(session_id),
        step_num=step_num,
        req=payload,
    )


@router.post("/guided-mode/{session_id}/instantiate", response_model=GuidedInstantiateResponse, status_code=201)
async def post_guided_instantiate(
    session_id: UUID,
    payload: GuidedInstantiateRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> GuidedInstantiateResponse:
    return await guided_service.instantiate_guided_session(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        session_id=str(session_id),
        req=payload,
    )
