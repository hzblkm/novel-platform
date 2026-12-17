"""MCP tool wrappers for v1.5 three-tier outline tree & rolling calibration.

Shares the exact same domain services in `app.modules.outline.service` as the REST API.
"""

from typing import Any

from app.core.deps import get_store
from app.modules.outline import service
from app.modules.outline.schemas import (
    BatchBeatsRequest,
    CalibrateRequest,
    VolumeGenerateRequest,
)

DEV_WORKSPACE_ID = "00000000-0000-0000-0000-000000000001"
DEV_USER_ID = "00000000-0000-0000-0000-000000000001"


async def _resolve_book_tenant(book_id: str) -> tuple[str, str]:
    row = await get_store().fetch_one(
        "SELECT workspace_id, created_by FROM books WHERE id = :id LIMIT 1",
        {"id": book_id},
    )
    if row is not None:
        return str(row["workspace_id"]), str(row["created_by"])
    return DEV_WORKSPACE_ID, DEV_USER_ID


async def generate_volume_plan(
    book_id: str,
    volume_count: int = 3,
    chapters_per_volume: int = 30,
    premise: str = "",
) -> dict[str, Any]:
    """Generate L2 volume plans and planned_loops (isolated from open_loops)."""
    workspace_id, user_id = await _resolve_book_tenant(book_id)
    result = await service.generate_volumes(
        get_store(),
        workspace_id=workspace_id,
        book_id=book_id,
        user_id=user_id,
        payload=VolumeGenerateRequest(
            volume_count=volume_count,
            chapters_per_volume=chapters_per_volume,
            premise=premise,
        ),
    )
    return result.model_dump(mode="json")


async def batch_generate_chapter_beats(
    book_id: str,
    volume_num: int,
    chapter_start: int | None = None,
    chapter_count: int = 5,
) -> dict[str, Any]:
    """Batch-generate L3 ~1000-1200 char chapter outlines and 4-6 structured beats."""
    workspace_id, user_id = await _resolve_book_tenant(book_id)
    result = await service.batch_generate_beats(
        get_store(),
        workspace_id=workspace_id,
        book_id=book_id,
        user_id=user_id,
        volume_num=volume_num,
        payload=BatchBeatsRequest(
            chapter_start=chapter_start,
            chapter_count=chapter_count,
        ),
    )
    return result.model_dump(mode="json")


async def calibrate_future_outlines(
    book_id: str,
    from_chapter: int | None = None,
    max_chapters: int = 10,
) -> dict[str, Any]:
    """Rolling-calibrate unpublished chapter beats against latest clean snapshot & open_loops."""
    workspace_id, _ = await _resolve_book_tenant(book_id)
    result = await service.calibrate_outline(
        get_store(),
        workspace_id=workspace_id,
        book_id=book_id,
        payload=CalibrateRequest(
            from_chapter=from_chapter,
            max_chapters=max_chapters,
        ),
    )
    return result.model_dump(mode="json")


def register_outline_tools(mcp_server: Any) -> None:
    """Register the three v1.5 outline tools onto an official MCPServer/FastMCP instance."""
    mcp_server.tool()(generate_volume_plan)
    mcp_server.tool()(batch_generate_chapter_beats)
    mcp_server.tool()(calibrate_future_outlines)
