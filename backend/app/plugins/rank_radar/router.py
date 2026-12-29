"""FastAPI router for the Fanqie Rank Radar plugin."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Request, Response

from app.core.deps import StoreDep, TenantDep
from app.core.errors import ApiError
from app.plugins.rank_radar.service import (
    DEFAULT_EXTENSION_DIR,
    build_extension_zip,
    get_latest_snapshot_with_freshness,
    import_rank_snapshot,
)

router = APIRouter(prefix="/api/v1/plugins", tags=["rank-radar"])


@router.post("/rank-snapshots/import")
async def import_rank_snapshot_endpoint(request: Request) -> dict[str, Any]:
    """Import a rank snapshot JSON via JSON body or multipart .json file upload."""
    content_type = (request.headers.get("content-type") or "").lower()
    payload: Any = None

    if "multipart/form-data" in content_type:
        form = await request.form()
        file_obj = form.get("file")
        if file_obj is None or not hasattr(file_obj, "read"):
            raise ApiError("multipart 上传缺少 file 字段", status_code=400, code="MISSING_SNAPSHOT_FILE")
        raw = await file_obj.read()
        if not raw:
            raise ApiError("上传的快照文件为空", status_code=400, code="EMPTY_SNAPSHOT")
        try:
            payload = json.loads(raw.decode("utf-8-sig"))
        except (UnicodeDecodeError, ValueError) as exc:
            raise ApiError(f"无法解析快照 JSON 文件：{exc}", status_code=400, code="INVALID_SNAPSHOT_JSON") from exc
    else:
        try:
            payload = await request.json()
        except ValueError as exc:
            raise ApiError(f"请求体不是有效的 JSON：{exc}", status_code=400, code="INVALID_SNAPSHOT_JSON") from exc

    return import_rank_snapshot(payload)


@router.get("/rank-snapshots/latest")
async def get_latest_rank_snapshot_endpoint(
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    """Return latest rank snapshot summary and freshness map for current book_templates."""
    return await get_latest_snapshot_with_freshness(
        store,
        workspace_id=tenant.workspace_id,
    )


@router.get("/rank-radar/extension-zip")
async def download_rank_radar_extension_zip() -> Response:
    """Package and download extensions/fanqie-rank-sync/ as fanqie-rank-sync.zip."""
    zip_bytes = build_extension_zip(DEFAULT_EXTENSION_DIR)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={
            "Content-Disposition": 'attachment; filename="fanqie-rank-sync.zip"',
            "Cache-Control": "no-store",
        },
    )
