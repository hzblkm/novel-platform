"""MCP tools for Pre-Writing Hub: generate_blueprint & instantiate_book.

NOTE: This module intentionally lives under `app/mcp/tools_prewriting.py`
without creating `app/mcp/__init__.py` (PEP 420 namespace package) to stay
conflict-free across parallel feature branches.
"""

from typing import Any

from app.core.deps import get_store
from app.modules.prewriting.schemas import (
    BlueprintGenerateRequest,
    BlueprintMode,
    BranchMode,
    InstantiateBookRequest,
)
from app.modules.prewriting.service import (
    generate_blueprint as service_generate_blueprint,
    instantiate_kit_to_book as service_instantiate_kit_to_book,
)

DEV_WORKSPACE_ID = "00000000-0000-0000-0000-000000000001"
DEV_USER_ID = "00000000-0000-0000-0000-000000000001"


async def _resolve_kit_tenant(
    kit_id: str,
    workspace_id: str | None = None,
    user_id: str | None = None,
) -> tuple[str, str]:
    if workspace_id:
        return workspace_id, user_id or DEV_USER_ID
    row = await get_store().fetch_one(
        "SELECT workspace_id, created_by FROM planning_kits WHERE id = :id LIMIT 1",
        {"id": kit_id},
    )
    if row is not None:
        return str(row["workspace_id"]), user_id or str(row["created_by"])
    return DEV_WORKSPACE_ID, user_id or DEV_USER_ID


async def generate_blueprint(
    mode: BlueprintMode = "spark_card",
    payload: dict[str, Any] | None = None,
    kit_id: str | None = None,
    workspace_id: str | None = None,
    user_id: str | None = None,
) -> dict[str, Any]:
    """MCP tool: generate a canonical BookBlueprint using one of the four Pre-Writing skills."""
    ws_id = workspace_id or DEV_WORKSPACE_ID
    uid = user_id or DEV_USER_ID
    if kit_id and not workspace_id:
        ws_id, uid = await _resolve_kit_tenant(kit_id, workspace_id, user_id)

    req = BlueprintGenerateRequest(
        mode=mode,
        kit_id=kit_id,
        payload=dict(payload or {}),
    )
    result = await service_generate_blueprint(
        get_store(),
        workspace_id=ws_id,
        user_id=uid,
        req=req,
    )
    return result.model_dump()


async def instantiate_book(
    kit_id: str,
    branch_mode: BranchMode = "A_gold_first",
    title_override: str | None = None,
    author: str = "",
    workspace_id: str | None = None,
    user_id: str | None = None,
) -> dict[str, Any]:
    """MCP tool: instantiate a BookBlueprint kit into books, world_bible, snapshot, and lore_chunks."""
    ws_id, uid = await _resolve_kit_tenant(kit_id, workspace_id, user_id)
    req = InstantiateBookRequest(
        branch_mode=branch_mode,
        title_override=title_override,
        author=author,
    )
    result = await service_instantiate_kit_to_book(
        get_store(),
        workspace_id=ws_id,
        user_id=uid,
        kit_id=kit_id,
        req=req,
    )
    return result.model_dump()


def register_prewriting_tools(mcp_server: Any) -> None:
    """Register Pre-Writing MCP tools onto an MCPServer / FastMCP instance."""
    mcp_server.tool()(generate_blueprint)
    mcp_server.tool()(instantiate_book)
