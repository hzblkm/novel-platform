"""Official MCP server: seven tools + Bearer-authenticated HTTP mount.

Shares the same domain services as the Web BFF. See contracts/mcp_schema.json.
"""

from contextlib import asynccontextmanager
import json
from typing import Any

from fastapi import FastAPI
from starlette.responses import JSONResponse

try:  # mcp >= 2.0 renamed FastMCP to MCPServer
    from mcp.server.mcpserver import MCPServer
except ImportError:  # mcp 1.x
    from mcp.server.fastmcp import FastMCP as MCPServer  # type: ignore

from app.core.config import get_settings
from app.core.deps import get_job_queue, get_store
from app.modules.ledger.service import world_state
from app.modules.pipeline.deslop import scan_deslop
from app.modules.pipeline.gates import run_local_gates
from app.modules.rag.embedding import build_embedding
from app.modules.rag.service import search
from app.workflows.state_machine import create_workflow, load_workflow, resume

mcp = MCPServer("novel-platform")

DEV_WORKSPACE_ID = "00000000-0000-0000-0000-000000000001"
DEV_USER_ID = "00000000-0000-0000-0000-000000000001"
_MAX_CHAPTER = 100000


def _store():
    return get_store()


async def _resolve_book_tenant(book_id: str) -> tuple[str, str]:
    row = await _store().fetch_one(
        "SELECT workspace_id, created_by FROM books WHERE id = :id LIMIT 1",
        {"id": book_id},
    )
    if row is not None:
        return str(row["workspace_id"]), str(row["created_by"])
    return DEV_WORKSPACE_ID, DEV_USER_ID


@mcp.tool()
async def query_lorebook(book_id: str, query: str, top_k: int = 8, mode: str = "hybrid") -> dict:
    """Sync short tool: hybrid RRF lorebook search."""
    workspace_id, _ = await _resolve_book_tenant(book_id)
    embedder = build_embedding(force_mock=get_settings().llm_mock_mode)
    hits = await search(
        _store(), embedder,
        workspace_id=workspace_id,
        book_id=book_id,
        query=query,
        max_chapter_num=_MAX_CHAPTER,
        top_k=top_k,
    )
    return {
        "chunks": [
            {
                "chunk_id": hit.chunk_id,
                "content": hit.content,
                "score": hit.rrf_score,
                "chapter_num": hit.chapter_num,
            }
            for hit in hits
        ]
    }


@mcp.tool()
async def get_world_state(book_id: str, up_to_chapter: int | None = None) -> dict:
    """Sync short tool: clean fact snapshots and open loops."""
    workspace_id, _ = await _resolve_book_tenant(book_id)
    result = await world_state(_store(), workspace_id, book_id)
    if up_to_chapter is not None:
        result["facts"] = [
            item for item in result["facts"] if item["chapter_num"] <= up_to_chapter
        ]
    return result


@mcp.tool()
async def check_consistency_gates(book_id: str, draft_text: str, chapter_num: int | None = None) -> dict:
    """Sync short tool: deterministic local gates only."""
    result = run_local_gates(draft_text, known_entities={"C1", "C2"}, min_chars=50)
    return {"passed": result.passed, "violations": result.violations}


@mcp.tool()
async def deslop_text(text: str, profile: str = "standard") -> dict:
    """Sync short tool: deterministic de-AI-flavor scan (no LLM)."""
    hits = scan_deslop(text)
    return {
        "text": text,
        "diff": [
            {
                "rule": hit.rule,
                "severity": hit.severity,
                "line": hit.line,
                "column": hit.column,
                "snippet": hit.snippet,
                "message": hit.message,
            }
            for hit in hits
        ],
    }


@mcp.tool()
async def create_book_outline(
    book_id: str, premise: str = "", volume_count: int = 1, chapter_count: int = 30
) -> dict:
    """Async long tool: returns workflow_id immediately."""
    workspace_id, user_id = await _resolve_book_tenant(book_id)
    workflow = await create_workflow(
        _store(), get_job_queue(), workspace_id=workspace_id, user_id=user_id,
        book_id=book_id, chapter_num=1, kind="create_book_outline",
        hint=json.dumps(
            {"premise": premise, "volume_count": volume_count, "chapter_count": chapter_count},
            ensure_ascii=False,
        ),
    )
    return {"workflow_id": str(workflow["id"]), "status": "pending"}


@mcp.tool()
async def write_next_chapter(
    book_id: str, chapter_num: int, hint: str = "", auto_confirm: bool = False
) -> dict:
    """Async long tool: returns workflow_id immediately; poll for progress."""
    workspace_id, user_id = await _resolve_book_tenant(book_id)
    workflow = await create_workflow(
        _store(), get_job_queue(), workspace_id=workspace_id, user_id=user_id,
        book_id=book_id, chapter_num=chapter_num, kind="write_next_chapter",
        hint=hint, auto_confirm=auto_confirm,
    )
    return {"workflow_id": str(workflow["id"]), "status": "pending"}


@mcp.tool()
async def confirm_workflow(workflow_id: str, edited_outline: str | None = None) -> dict:
    """Sync short tool: approve a waiting_confirm workflow (optionally with edited outline) and resume drafting."""
    ws_row = await _store().fetch_one(
        "SELECT workspace_id, version, status FROM workflows WHERE id = :id LIMIT 1",
        {"id": workflow_id},
    )
    workspace_id = str(ws_row["workspace_id"]) if ws_row is not None else DEV_WORKSPACE_ID
    current = await load_workflow(_store(), workflow_id, workspace_id)
    if current["status"] != "waiting_confirm":
        return {
            "workflow_id": str(current["id"]),
            "status": current["status"],
            "current_step": current["current_step"],
            "version": int(current["version"]),
            "message": f"workflow is in status '{current['status']}', not 'waiting_confirm'",
        }
    confirm_artifacts: dict[str, Any] = {
        "confirm_decision": "approve",
        "confirm_note": edited_outline or "",
    }
    if edited_outline is not None and edited_outline.strip():
        confirm_artifacts["outline"] = edited_outline.strip()
    row = await resume(
        _store(),
        workflow_id,
        workspace_id,
        int(current["version"]),
        confirm_artifacts,
    )
    await get_job_queue().enqueue(
        "run_workflow",
        {"workflow_id": workflow_id, "workspace_id": workspace_id},
    )
    return {
        "workflow_id": str(row["id"]),
        "status": row["status"],
        "current_step": row["current_step"],
        "version": int(row["version"]),
    }


@mcp.tool()
async def get_workflow_status(workflow_id: str, include_artifacts: bool = False) -> dict:
    """Sync short tool: current stage, progress and step_artifacts summary."""
    ws_row = await _store().fetch_one(
        "SELECT workspace_id FROM workflows WHERE id = :id LIMIT 1",
        {"id": workflow_id},
    )
    workspace_id = str(ws_row["workspace_id"]) if ws_row is not None else DEV_WORKSPACE_ID
    row = await load_workflow(_store(), workflow_id, workspace_id)
    artifacts = dict(row["step_artifacts"])
    result: dict[str, Any] = {
        "workflow_id": str(row["id"]),
        "status": row["status"],
        "current_step": row["current_step"],
        "error": row["error"],
        "progress": {
            "outline_ready": bool(artifacts.get("outline")),
            "draft_ready": bool(artifacts.get("draft")),
            "committed_dimensions": artifacts.get("committed_dimensions", 0),
            "stream_events": len(artifacts.get("stream_events", [])),
        },
    }
    if include_artifacts:
        result["step_artifacts"] = artifacts
    return result


class BearerAuthMiddleware:
    """Minimal ASGI auth gate mounted in front of the MCP HTTP app."""

    def __init__(self, app: Any, token: str) -> None:
        self.app = app
        self.token = token

    async def __call__(self, scope: dict, receive, send) -> None:
        if scope["type"] == "http":
            headers = {key.lower(): value for key, value in scope.get("headers", [])}
            expected = f"bearer {self.token}".encode()
            if headers.get(b"authorization", b"").lower() != expected:
                response = JSONResponse(
                    status_code=401,
                    content={"error": {"code": "unauthorized", "message": "MCP_DEV_TOKEN required"}},
                )
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


_mcp_http_app: Any | None = None


def build_mcp_http_app() -> Any:
    global _mcp_http_app
    if _mcp_http_app is None:
        _mcp_http_app = mcp.streamable_http_app(streamable_http_path="/", json_response=True)
    return _mcp_http_app


@asynccontextmanager
async def mcp_lifespan(_app: FastAPI):
    build_mcp_http_app()
    session_manager = getattr(mcp, "session_manager", None)
    if session_manager is not None:
        async with session_manager.run():
            yield
    else:
        yield


def mount_mcp(app: FastAPI) -> None:
    token = get_settings().mcp_dev_token
    app.mount("/mcp", BearerAuthMiddleware(build_mcp_http_app(), token), name="mcp")
