"""Seven MCP tools matching contracts/mcp_schema.json.

Four short tools run synchronously; create_book_outline and write_next_chapter
return a workflow_id immediately. Multi-tenancy for MCP is resolved from the
dev token / workspace binding; keys never leave the backend process.
"""

import json
import re
import uuid

try:  # mcp >= 2.0 renamed FastMCP to MCPServer
    from mcp.server.mcpserver import MCPServer
except ImportError:  # mcp 1.x
    from mcp.server.fastmcp import FastMCP as MCPServer

from app.core.deps import get_job_queue, get_store
from app.core.errors import NotFoundError
from app.workflows.state_machine import create_workflow, load_workflow

mcp = MCPServer("novel-platform")

DEV_WORKSPACE_ID = "00000000-0000-0000-0000-000000000001"
DEV_USER_ID = "00000000-0000-0000-0000-000000000001"


def _store():
    return get_store()


@mcp.tool()
async def query_lorebook(book_id: str, query: str, top_k: int = 8, mode: str = "hybrid") -> dict:
    """Keyword/hybrid lorebook search over jieba-segmented chunks."""
    rows = await _store().fetch_all(
        "SELECT id, content, chapter_num FROM lore_chunks "
        "WHERE workspace_id = :ws AND book_id = :book AND tsv @@ plainto_tsquery('simple', :q) "
        "LIMIT :limit",
        {"ws": DEV_WORKSPACE_ID, "book": book_id, "q": query, "limit": top_k},
    )
    return {"chunks": [{"chunk_id": str(r["id"]), "content": r["content"], "score": 1.0,
                        "chapter_num": r["chapter_num"]} for r in rows]}


@mcp.tool()
async def get_world_state(book_id: str, up_to_chapter: int | None = None) -> dict:
    """Facts from clean snapshots plus open loops."""
    facts = await _store().fetch_all(
        "SELECT chapter_num, facts FROM fact_snapshots "
        "WHERE workspace_id = :ws AND book_id = :book AND is_dirty = false "
        "AND (:up IS NULL OR chapter_num <= :up) ORDER BY chapter_num",
        {"ws": DEV_WORKSPACE_ID, "book": book_id, "up": up_to_chapter},
    )
    loops = await _store().fetch_all(
        "SELECT id, code, title, status FROM open_loops "
        "WHERE workspace_id = :ws AND book_id = :book AND status = 'open'",
        {"ws": DEV_WORKSPACE_ID, "book": book_id},
    )
    return {"facts": facts, "open_loops": loops}


@mcp.tool()
async def check_consistency_gates(book_id: str, draft_text: str, chapter_num: int | None = None) -> dict:
    """Deterministic local rules only; semantic gates run in the async pipeline."""
    violations = []
    if len(draft_text.strip()) < 50:
        violations.append({"rule": "min_length", "message": "draft is shorter than 50 chars", "severity": "error"})
    if "总之" in draft_text or "总而言之" in draft_text:
        violations.append({"rule": "ai_summary", "message": "summary cliche detected", "severity": "warning"})
    return {"passed": not any(v["severity"] == "error" for v in violations), "violations": violations}


@mcp.tool()
async def deslop_text(text: str, profile: str = "standard") -> dict:
    """Deterministic de-AI-flavor rules; no LLM call."""
    patterns = [r"总之，?", r"总而言之，?", r"值得注意的是，?"]
    cleaned = text
    diff = []
    for pattern in patterns:
        matches = re.findall(pattern, cleaned)
        if matches:
            cleaned = re.sub(pattern, "", cleaned)
            diff.append({"rule": pattern, "removed": matches})
    return {"text": cleaned, "diff": diff}


@mcp.tool()
async def create_book_outline(book_id: str, premise: str = "", volume_count: int = 1,
                              chapter_count: int = 30) -> dict:
    """Start outline generation asynchronously; returns workflow_id immediately."""
    workflow = await create_workflow(
        _store(), get_job_queue(), workspace_id=DEV_WORKSPACE_ID, user_id=DEV_USER_ID,
        book_id=book_id, chapter_num=1, kind="create_book_outline",
        hint=json.dumps({"premise": premise, "volume_count": volume_count, "chapter_count": chapter_count}),
    )
    return {"workflow_id": str(workflow["id"]), "status": "pending"}


@mcp.tool()
async def write_next_chapter(book_id: str, chapter_num: int, hint: str = "",
                             auto_confirm: bool = False) -> dict:
    """Start chapter generation asynchronously; returns workflow_id immediately."""
    workflow = await create_workflow(
        _store(), get_job_queue(), workspace_id=DEV_WORKSPACE_ID, user_id=DEV_USER_ID,
        book_id=book_id, chapter_num=chapter_num, kind="write_next_chapter",
        hint=hint, auto_confirm=auto_confirm,
    )
    return {"workflow_id": str(workflow["id"]), "status": "pending"}


@mcp.tool()
async def get_workflow_status(workflow_id: str, include_artifacts: bool = False) -> dict:
    """Poll workflow state; the workflows table is the single source of truth."""
    row = await load_workflow(_store(), workflow_id, DEV_WORKSPACE_ID)
    result = {
        "workflow_id": str(row["id"]),
        "status": row["status"],
        "current_step": row["current_step"],
        "error": row["error"],
    }
    if include_artifacts:
        result["step_artifacts"] = dict(row["step_artifacts"])
    return result


def _validate_uuid(value: str) -> str:
    return str(uuid.UUID(value))
