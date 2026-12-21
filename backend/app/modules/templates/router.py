"""REST router for evidence-backed book templates library."""

from uuid import UUID

from fastapi import APIRouter, Query

from app.core.deps import StoreDep, TenantDep
from app.modules.templates import service
from app.modules.templates.schemas import (
    BookTemplateSummary,
    ImportTemplateCandidateRequest,
    TemplateFromKitRequest,
    TemplateToKitRequest,
    TemplateToKitResponse,
)

router = APIRouter(prefix="/api/v1/templates", tags=["templates"])


@router.get("", response_model=list[BookTemplateSummary])
async def get_templates(
    store: StoreDep,
    tenant: TenantDep,
    platform_target: str | None = Query(default=None),
    source_type: str | None = Query(default=None),
    status: str | None = Query(default="published"),
) -> list[BookTemplateSummary]:
    return await service.list_templates(
        store,
        workspace_id=tenant.workspace_id,
        platform_target=platform_target,
        source_type=source_type,
        status=status,
    )


@router.get("/{template_id}", response_model=BookTemplateSummary)
async def get_template_detail(
    template_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
) -> BookTemplateSummary:
    return await service.get_template(
        store,
        workspace_id=tenant.workspace_id,
        template_id=str(template_id),
    )


@router.post("/from-kit/{kit_id}", response_model=BookTemplateSummary, status_code=201)
async def post_template_from_kit(
    kit_id: UUID,
    payload: TemplateFromKitRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> BookTemplateSummary:
    return await service.create_template_from_kit(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        kit_id=str(kit_id),
        req=payload,
    )


@router.post("/import-candidate", response_model=BookTemplateSummary, status_code=201)
async def post_import_template_candidate(
    payload: ImportTemplateCandidateRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> BookTemplateSummary:
    return await service.import_template_candidate(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        req=payload,
    )


@router.post("/{template_id}/to-kit", response_model=TemplateToKitResponse, status_code=201)
async def post_template_to_kit(
    template_id: UUID,
    payload: TemplateToKitRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> TemplateToKitResponse:
    return await service.template_to_kit(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        template_id=str(template_id),
        req=payload,
    )
