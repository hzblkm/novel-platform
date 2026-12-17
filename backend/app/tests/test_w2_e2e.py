"""W2 end-to-end tests: DAG closure, restart recovery and MCP tools."""

import json

import pytest

from app.core.deps import get_job_queue, get_store
from app.modules.mcp.server import BearerAuthMiddleware, DEV_WORKSPACE_ID, mcp
from app.modules.rag.embedding import MockEmbedding
from app.modules.rag.service import index_document
from app.tests.conftest import BOOK_ID, USER_ID, WORKSPACE_ID

ALLOWED_EVENTS = {
    "step_change", "outline_delta", "wait_confirm", "draft_delta",
    "gate_warning", "deslop_diff", "completed", "error",
}


def _events(text: str) -> tuple[str, ...]:
    return tuple(
        line[len("event: ") :] for line in text.splitlines() if line.startswith("event: ")
    )


async def _workflow(client, workflow_id: str, headers: dict) -> dict:
    response = await client.get(f"/api/v1/workflows/{workflow_id}", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def _poll_completed(client, workflow_id: str, headers: dict, queue) -> dict:
    await queue.drain()
    body = await _workflow(client, workflow_id, headers)
    assert body["status"] == "completed", body
    return body


@pytest.mark.asyncio
async def test_full_single_chapter_closure(client, headers, seeded_book, queue):
    started = await client.post(
        f"/api/v1/books/{BOOK_ID}/chapters/1/workflow/start", headers=headers
    )
    assert started.status_code == 202, started.text
    workflow_id = started.json()["workflow_id"]

    await queue.drain()
    waiting = await _workflow(client, workflow_id, headers)
    assert waiting["status"] == "waiting_confirm"
    assert waiting["current_step"] == "wait_confirm"
    assert waiting["step_artifacts"]["outline"]

    stream = await client.get(
        f"/api/v1/workflows/{workflow_id}/stream?max_wait=1", headers=headers
    )
    assert stream.status_code == 200
    events = _events(stream.text)
    assert set(events) <= ALLOWED_EVENTS
    assert "outline_delta" in events and "wait_confirm" in events

    confirmed = await client.post(
        f"/api/v1/workflows/{workflow_id}/confirm",
        json={"decision": "approve"},
        headers={**headers, "If-Match": str(waiting["version"])},
    )
    assert confirmed.status_code == 200, confirmed.text

    completed = await _poll_completed(client, workflow_id, headers, queue)
    assert completed["current_step"] == "completed"
    artifacts = completed["step_artifacts"]
    assert artifacts["committed_dimensions"] == 15
    assert artifacts["context_summary"]["budget_tokens"] > 0

    stream2 = await client.get(
        f"/api/v1/workflows/{workflow_id}/stream?max_wait=1", headers=headers
    )
    events2 = _events(stream2.text)
    assert set(events2) <= ALLOWED_EVENTS
    assert {"draft_delta", "gate_warning", "deslop_diff", "completed"} <= set(events2)

    store = get_store()
    snapshot = await store.fetch_one(
        "SELECT facts, is_dirty FROM fact_snapshots WHERE book_id = :book AND chapter_num = 1",
        {"book": BOOK_ID},
    )
    assert snapshot is not None
    facts = snapshot["facts"]
    if isinstance(facts, str):
        facts = json.loads(facts)
    assert len(facts) == 15
    assert facts["foreshadowing"]["F1"]["status"] == "open"

    loop = await store.fetch_one(
        "SELECT status FROM open_loops WHERE book_id = :book AND code = 'F1'", {"book": BOOK_ID}
    )
    assert loop["status"] == "open"
    chunk = await store.fetch_one(
        "SELECT content_segmented FROM lore_chunks WHERE book_id = :book AND chapter_num = 1 LIMIT 1",
        {"book": BOOK_ID},
    )
    assert chunk and chunk["content_segmented"]
    chapter = await store.fetch_one(
        "SELECT status, content FROM chapters WHERE book_id = :book AND num = 1", {"book": BOOK_ID}
    )
    assert (
        chapter["status"] == "published"
        and "第1章正文" in chapter["content"]
        and "---CHANGES---" not in chapter["content"]
    )


@pytest.mark.asyncio
async def test_restart_recovery_from_step_artifacts(client, headers, seeded_book, queue):
    started = await client.post(
        f"/api/v1/books/{BOOK_ID}/chapters/1/workflow/start", headers=headers
    )
    workflow_id = started.json()["workflow_id"]
    await queue.drain()
    before = await _workflow(client, workflow_id, headers)
    assert before["status"] == "waiting_confirm"

    retried = await client.post(
        f"/api/v1/workflows/{workflow_id}/retry",
        json={},
        headers={**headers, "If-Match": str(before["version"])},
    )
    assert retried.status_code == 200, retried.text
    assert retried.json()["current_step"] == "chapter_draft"
    assert retried.json()["step_artifacts"]["retry_count"] == 1
    assert retried.json()["step_artifacts"]["outline"]

    await queue.drain()
    after = await _workflow(client, workflow_id, headers)
    assert after["status"] == "completed"
    assert after["step_artifacts"]["retry_count"] == 1
    assert after["step_artifacts"]["outline"]
    assert after["step_artifacts"]["committed_dimensions"] == 15


@pytest.mark.asyncio
async def test_mcp_seven_tools_and_auth(client, headers, seeded_book, queue):
    unauthorized = await client.get("/mcp/")
    assert unauthorized.status_code == 401
    assert unauthorized.json()["error"]["code"] == "unauthorized"

    token = "dev_mcp_token_replace_me"

    class _Downstream:
        def __init__(self) -> None:
            self.called = False

        async def __call__(self, scope, receive, send):
            self.called = True

    downstream = _Downstream()
    middleware = BearerAuthMiddleware(downstream, token)

    async def _receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def _send(_message):
        return None

    await middleware(
        {
            "type": "http",
            "method": "POST",
            "path": "/mcp/",
            "headers": [(b"authorization", f"Bearer {token}".encode())],
        },
        _receive,
        _send,
    )
    assert downstream.called is True

    tools = await mcp.list_tools()
    names = {tool.name for tool in tools}
    assert names >= {
        "query_lorebook", "get_world_state", "check_consistency_gates", "deslop_text",
        "create_book_outline", "write_next_chapter", "confirm_workflow", "get_workflow_status",
    }

    await index_document(
        get_store(), MockEmbedding(),
        workspace_id=DEV_WORKSPACE_ID, book_id=BOOK_ID, user_id=USER_ID,
        text="主角在雨夜找到了丢失的钥匙。", chapter_num=1,
    )
    await get_store().execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, created_by) "
        "VALUES (:ws, :book, 1, '{}'::jsonb, :uid)",
        {"ws": DEV_WORKSPACE_ID, "book": BOOK_ID, "uid": USER_ID},
    )

    result = await mcp.call_tool("query_lorebook", {"book_id": BOOK_ID, "query": "钥匙"})
    text = result.content[0].text if hasattr(result, "content") else str(result)
    assert "chunks" in text

    result = await mcp.call_tool("get_world_state", {"book_id": BOOK_ID})
    text = result.content[0].text if hasattr(result, "content") else str(result)
    assert "facts" in text and "open_loops" in text

    result = await mcp.call_tool(
        "check_consistency_gates", {"book_id": BOOK_ID, "draft_text": "太短"}
    )
    text = result.content[0].text if hasattr(result, "content") else str(result)
    assert "passed" in text

    result = await mcp.call_tool(
        "deslop_text", {"text": "不是巧合，而是一种注定。而这一切，才刚刚开始。"}
    )
    text = result.content[0].text if hasattr(result, "content") else str(result)
    assert "diff" in text

    outline = await mcp.call_tool("create_book_outline", {"book_id": BOOK_ID})
    outline_id = json.loads(outline.content[0].text)["workflow_id"]
    await queue.drain()
    outline_status = await mcp.call_tool(
        "get_workflow_status", {"workflow_id": outline_id, "include_artifacts": False}
    )
    assert "status" in outline_status.content[0].text

    started = await mcp.call_tool(
        "write_next_chapter", {"book_id": BOOK_ID, "chapter_num": 2, "auto_confirm": True}
    )
    workflow_id = json.loads(started.content[0].text)["workflow_id"]
    # Immediate return: the row exists but the DAG has not been drained yet.
    immediate = await get_store().fetch_one(
        "SELECT status FROM workflows WHERE id = :id", {"id": workflow_id}
    )
    assert immediate is not None

    await queue.drain()
    final = await mcp.call_tool(
        "get_workflow_status", {"workflow_id": workflow_id, "include_artifacts": True}
    )
    payload = json.loads(final.content[0].text)
    assert payload["workflow_id"] == workflow_id
    assert payload["status"] == "completed"
    assert payload["progress"]["committed_dimensions"] == 15
