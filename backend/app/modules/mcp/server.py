"""Official MCP server: seven tools + Bearer-authenticated HTTP mount.

Shares the same domain services as the Web BFF. See contracts/mcp_schema.json.
"""

from contextlib import asynccontextmanager
import json
import re
from typing import Any

from fastapi import FastAPI
from starlette.responses import JSONResponse

try:  # mcp >= 2.0 renamed FastMCP to MCPServer
    from mcp.server.mcpserver import MCPServer
except ImportError:  # mcp 1.x
    from mcp.server.fastmcp import FastMCP as MCPServer  # type: ignore

from app.core.config import get_settings
from app.core.deps import get_job_queue, get_store
from app.mcp.tools_outline import register_outline_tools
from app.mcp.tools_prewriting import register_prewriting_tools
from app.modules.ledger.service import world_state
from app.modules.pipeline.deslop import scan_deslop
from app.modules.pipeline.gates import run_local_gates
from app.modules.rag.embedding import build_embedding
from app.modules.rag.service import search
from app.workflows.state_machine import create_workflow, load_workflow, resume

mcp = MCPServer("novel-platform")
register_outline_tools(mcp)
register_prewriting_tools(mcp)

DEV_WORKSPACE_ID = "00000000-0000-0000-0000-000000000001"
DEV_USER_ID = "00000000-0000-0000-0000-000000000001"
_MAX_CHAPTER = 100000

# MCP clients with content-safety screening can misclassify narrative fields
# as embedded instructions.  We strip instruction-like prefixes and bound the
# size of free-text values in the default response (full text stays available
# via include_detail / the database).
_INSTRUCTION_PREFIX = re.compile(
    r"^\s*(?:\[?system\]?\s*[:：]?|你(?:是|必须|需要)|指令\s*[:：]|"
    r"instruction[s]?\s*[:：]|严禁|务必|"
    r"please\s+(?:ignore|follow)|ignore\s+(?:previous|all))",
    re.IGNORECASE,
)
_MAX_TEXT_CHARS = 600
_DETAIL_KEYS = {
    "context_prompt",
    "hint",
    "confirm_note",
    "edited_outline",
    "outline",
    "rag_hits",
    "stream_events",
}


def _sanitize_text(value: str) -> str:
    # Only strip when the whole value starts with an instruction-like phrase;
    # narrative text that merely contains such words mid-sentence is preserved.
    if _INSTRUCTION_PREFIX.match(value):
        return ""
    if len(value) > _MAX_TEXT_CHARS:
        return value[:_MAX_TEXT_CHARS] + "…"
    return value


def _sanitize_for_mcp(value: Any, *, depth: int = 0) -> Any:
    """Recursively remove instruction-like text and bound free-form strings."""
    if depth > 12:
        return value
    if isinstance(value, str):
        return _sanitize_text(value)
    if isinstance(value, dict):
        return {k: _sanitize_for_mcp(v, depth=depth + 1) for k, v in value.items()}
    if isinstance(value, list):
        return [_sanitize_for_mcp(v, depth=depth + 1) for v in value]
    return value


def _clean_body(draft: str) -> str:
    """Return only the prose body, with the ---CHANGES--- block removed."""
    body = draft.split("---CHANGES---", 1)[0].rstrip()
    while body.endswith("```") or body.endswith("`"):
        body = body[:-3].rstrip() if body.endswith("```") else body[:-1].rstrip()
    return body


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
    """Sync short tool: clean fact snapshots and open loops.

    Free-text fact values are sanitised (instruction-like prefixes stripped,
    length bounded) so MCP clients with prompt-injection screening do not flag
    the response.  Structured codes/status/chapter numbers are untouched.
    """
    workspace_id, _ = await _resolve_book_tenant(book_id)
    result = await world_state(_store(), workspace_id, book_id)
    if up_to_chapter is not None:
        result["facts"] = [
            item for item in result["facts"] if item["chapter_num"] <= up_to_chapter
        ]
    return _sanitize_for_mcp(result)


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
    try:
        await get_job_queue().enqueue(
            "run_workflow",
            {"workflow_id": workflow_id, "workspace_id": workspace_id},
        )
    except Exception as exc:
        from app.workflows.state_machine import persist_progress

        err_msg = f"[enqueue] {type(exc).__name__}: {exc}"
        await persist_progress(
            _store(),
            workflow_id,
            workspace_id,
            int(row["version"]),
            status="failed",
            current_step=str(row["current_step"]),
            artifacts=dict(row["step_artifacts"]),
            error=err_msg,
        )
        raise
    return {
        "workflow_id": str(row["id"]),
        "status": row["status"],
        "current_step": row["current_step"],
        "version": int(row["version"]),
    }


@mcp.tool()
async def get_workflow_status(
    workflow_id: str,
    include_artifacts: bool = False,
    include_detail: bool = False,
) -> dict:
    """Sync short tool: stage, progress and a safe artifact summary.

    The default response is a strict allow-list: clean prose body (no
    ---CHANGES---), aggregate progress, and gate/review summaries.  Generation
    inputs (context_prompt / hint / confirm_note / edited_outline) and the raw
    CHANGES block are only returned when ``include_detail=True`` is passed
    explicitly, because they contain imperative "writing instruction" text that
    MCP client content-safety layers flag as embedded system instructions.
    """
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
        "characters": artifacts.get("total_chars", 0),
    }
    # Safe summaries: gate verdict + sidecar review result are data, not instructions.
    gates = artifacts.get("local_gates") or {}
    result["gates"] = {
        "passed": gates.get("passed"),
        "violations": gates.get("violations", []),
        "change_count": gates.get("change_count", 0),
    }
    result["sidecar"] = {
        "status": artifacts.get("sidecar_status"),
        "elapsed_ms": artifacts.get("sidecar_elapsed_ms"),
        "warnings": artifacts.get("sidecar_warnings", []),
    }
    draft = str(artifacts.get("draft") or "")
    if draft:
        # Clean prose prose is safe to return verbatim; the flagged content was
        # the generation INPUT prompt, not the novel body itself.
        result["body"] = _clean_body(draft)
    if include_artifacts:
        # Legacy flag: allow-listed summary fields only.  Exclude generation
        # prompts AND the raw draft (which carries the ---CHANGES--- block).
        result["step_artifacts"] = _sanitize_for_mcp(
            {
                k: v
                for k, v in artifacts.items()
                if k not in _DETAIL_KEYS and k != "draft"
            }
        )
    if include_detail:
        # Explicit opt-in: full artifacts are available for local debugging.
        result["detail"] = artifacts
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
