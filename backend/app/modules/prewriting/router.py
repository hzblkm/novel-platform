"""REST router for Pre-Writing Hub, Plugin Registry, Spark Cards, and Book Instantiation."""

from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Body, Query, Request
from pydantic import ValidationError

from app.core.deps import StoreDep, TenantDep
from app.core.errors import ApiError
from app.modules.prewriting.schemas import (
    BatchDeletePlanningKitsRequest,
    BatchDeletePlanningKitsResponse,
    BlueprintGenerateRequest,
    BlueprintGenerateResponse,
    DeletePlanningKitResponse,
    InstantiateBookRequest,
    InstantiateBookResponse,
    PlanningKitSummary,
    PluginRecord,
    PluginUpdateRequest,
    PrewritingIngestRequest,
    PrewritingIngestResponse,
    RegenerateIdeasRequest,
    RegenerateIdeasResponse,
    RemixCandidate,
    SparkCardDrawRequest,
    SparkCardDrawResponse,
)
from app.modules.prewriting.service import (
    batch_delete_planning_kits,
    delete_planning_kit,
    draw_spark_cards,
    generate_blueprint,
    get_planning_kit,
    ingest_market_board,
    instantiate_kit_to_book,
    list_planning_kits,
    list_remix_candidates,
    regenerate_kit_ideas,
)
from app.plugins.manifest import PluginManifest
from app.plugins.registry import list_plugins, register_plugin, update_plugin

router = APIRouter(prefix="/api/v1/prewriting", tags=["prewriting"])


def _iso(val: Any) -> str:
    if isinstance(val, datetime):
        return val.astimezone(timezone.utc).isoformat()
    return str(val or "")


def _to_plugin_record(row: dict[str, Any]) -> PluginRecord:
    return PluginRecord(
        id=str(row["id"]),
        workspace_id=str(row["workspace_id"]),
        plugin_id=str(row["plugin_id"]),
        name=str(row["name"]),
        category=str(row["category"]),
        plugin_version=str(row["plugin_version"]),
        execution_type=str(row["execution_type"]),
        manifest=dict(row.get("manifest") or {}),
        endpoint_config=dict(row.get("endpoint_config") or {}),
        is_enabled=bool(row["is_enabled"]),
        version=int(row.get("version") or 1),
        created_by=str(row["created_by"]),
        created_at=_iso(row.get("created_at")),
        updated_at=_iso(row.get("updated_at")),
    )


@router.post("/ingest", response_model=PrewritingIngestResponse, status_code=201)
async def post_ingest_market_board(
    payload: PrewritingIngestRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> PrewritingIngestResponse:
    return await ingest_market_board(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        req=payload,
    )


@router.get("/kits", response_model=list[PlanningKitSummary])
async def get_kits(
    store: StoreDep,
    tenant: TenantDep,
    source_mode: str | None = Query(default=None),
    status: str | None = Query(default=None),
) -> list[PlanningKitSummary]:
    return await list_planning_kits(
        store,
        workspace_id=tenant.workspace_id,
        source_mode=source_mode,
        status=status,
    )


@router.get("/remix-candidates", response_model=list[RemixCandidate])
async def get_remix_candidates(
    store: StoreDep,
    tenant: TenantDep,
    source: str | None = Query(default=None),
    q: str | None = Query(default=None),
    tag: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
) -> list[RemixCandidate]:
    return await list_remix_candidates(
        store,
        workspace_id=tenant.workspace_id,
        source=source,
        q=q,
        tag=tag,
        limit=limit,
    )


@router.get("/kits/{kit_id}", response_model=PlanningKitSummary)
async def get_kit_detail(
    kit_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
) -> PlanningKitSummary:
    return await get_planning_kit(
        store,
        workspace_id=tenant.workspace_id,
        kit_id=str(kit_id),
    )


@router.post("/kits/batch-delete", response_model=BatchDeletePlanningKitsResponse)
async def post_batch_delete_kits(
    payload: BatchDeletePlanningKitsRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> BatchDeletePlanningKitsResponse:
    return await batch_delete_planning_kits(
        store,
        workspace_id=tenant.workspace_id,
        req=payload,
    )


@router.delete("/kits/{kit_id}", response_model=DeletePlanningKitResponse)
async def delete_kit_endpoint(
    kit_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
    force: bool = Query(default=False),
) -> DeletePlanningKitResponse:
    return await delete_planning_kit(
        store,
        workspace_id=tenant.workspace_id,
        kit_id=str(kit_id),
        force=force,
    )


@router.post("/kits/{kit_id}/ideas/regenerate", response_model=RegenerateIdeasResponse)
async def post_regenerate_kit_ideas(
    kit_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
    payload: RegenerateIdeasRequest = Body(default_factory=RegenerateIdeasRequest),
) -> RegenerateIdeasResponse:
    return await regenerate_kit_ideas(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        kit_id=str(kit_id),
        req=payload,
    )


@router.get("/plugins", response_model=list[PluginRecord])
async def get_plugins(
    store: StoreDep,
    tenant: TenantDep,
    category: str | None = Query(default=None),
    enabled_only: bool = Query(default=False),
) -> list[PluginRecord]:
    rows = await list_plugins(
        store,
        tenant.workspace_id,
        tenant.user_id,
        category=category,
        enabled_only=enabled_only,
    )
    return [_to_plugin_record(r) for r in rows]


@router.post("/plugins", response_model=PluginRecord, status_code=201)
async def post_register_plugin(
    store: StoreDep,
    tenant: TenantDep,
    body: dict[str, Any] = Body(...),
) -> PluginRecord:
    """Register an external or custom plugin manifest (accepts wrapped or top-level manifest JSON)."""
    is_enabled = bool(body.get("is_enabled", True))
    raw_manifest = body.get("manifest") if isinstance(body.get("manifest"), dict) else body
    try:
        manifest = PluginManifest.model_validate(raw_manifest)
    except ValidationError as exc:
        raise ApiError(f"invalid plugin manifest: {exc}", status_code=422) from exc

    row = await register_plugin(
        store,
        tenant.workspace_id,
        tenant.user_id,
        manifest,
        is_enabled=is_enabled,
    )
    return _to_plugin_record(row)


@router.patch("/plugins", response_model=PluginRecord)
async def patch_plugin_by_body(
    request: Request,
    payload: PluginUpdateRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> PluginRecord:
    if not payload.plugin_id or not payload.plugin_id.strip():
        raise ApiError("plugin_id is required in request body", status_code=400)
    expected = getattr(request.state, "expected_version", None)
    if expected is None:
        expected = payload.expected_version
    row = await update_plugin(
        store,
        tenant.workspace_id,
        tenant.user_id,
        payload.plugin_id.strip(),
        is_enabled=payload.is_enabled,
        plugin_version=payload.plugin_version,
        endpoint_config=payload.endpoint_config,
        expected_version=expected,
    )
    return _to_plugin_record(row)


@router.patch("/plugins/{plugin_id}", response_model=PluginRecord)
async def patch_plugin_by_path(
    plugin_id: str,
    request: Request,
    payload: PluginUpdateRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> PluginRecord:
    expected = getattr(request.state, "expected_version", None)
    if expected is None:
        expected = payload.expected_version
    row = await update_plugin(
        store,
        tenant.workspace_id,
        tenant.user_id,
        plugin_id,
        is_enabled=payload.is_enabled,
        plugin_version=payload.plugin_version,
        endpoint_config=payload.endpoint_config,
        expected_version=expected,
    )
    return _to_plugin_record(row)


@router.post("/spark-cards/draw", response_model=SparkCardDrawResponse)
async def post_draw_spark_cards(
    payload: SparkCardDrawRequest,
    tenant: TenantDep,
) -> SparkCardDrawResponse:
    _ = tenant
    return await draw_spark_cards(payload)


@router.post("/blueprints/generate", response_model=BlueprintGenerateResponse, status_code=201)
async def post_generate_blueprint(
    payload: BlueprintGenerateRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> BlueprintGenerateResponse:
    return await generate_blueprint(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        req=payload,
    )


@router.post("/blueprints/{kit_id}/instantiate", response_model=InstantiateBookResponse, status_code=201)
async def post_instantiate_book(
    kit_id: UUID,
    payload: InstantiateBookRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> InstantiateBookResponse:
    return await instantiate_kit_to_book(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        kit_id=str(kit_id),
        req=payload,
    )
