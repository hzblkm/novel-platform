"""v1.0.1 hotfix tests: fenced CHANGES parsing, monotonic foreshadow protection,
MCP confirm_workflow tool, and relaxed local gate unknown-entity threshold.
"""

import pytest

from app.core.deps import get_store
from app.modules.ledger.models import FactSnapshot, Foreshadow
from app.modules.ledger.reducer import LoopAction, apply_changes, parse_changes
from app.modules.ledger.service import sync_open_loops
from app.modules.mcp import server as mcp_server
from app.modules.pipeline.dag import _strip_clean_body
from app.modules.pipeline.gates import run_local_gates
from app.tests.conftest import BOOK_ID, USER_ID, WORKSPACE_ID


def test_parse_changes_handles_backticks_and_code_fences():
    fenced_draft = (
        "林玄踏入黑风峡，袖中青铜铃微微发烫。\n"
        "```\n"
        "---CHANGES---\n"
        "```json\n"
        '[{"kind": "character_move", "character_id": "林玄", "origin": "石洞", "destination": "黑风峡"}]\n'
        "```\n"
    )
    changes = parse_changes(fenced_draft)
    assert len(changes) == 1
    assert changes[0].kind == "character_move"
    assert changes[0].destination == "黑风峡"
    clean = _strip_clean_body(fenced_draft)
    assert clean == "林玄踏入黑风峡，袖中青铜铃微微发烫。"

    inline_backtick_draft = (
        "正文段落结束。\n`---CHANGES---`\n`[]`\n"
    )
    assert parse_changes(inline_backtick_draft) == []
    assert _strip_clean_body(inline_backtick_draft) == "正文段落结束。"


@pytest.mark.asyncio
async def test_monotonic_foreshadow_protection_in_snapshot_and_open_loops(seeded_book):
    prev = FactSnapshot(
        foreshadowing={
            "F3": Foreshadow(status="resolved", setup_chapter=12, payoff_chapter=42, note="旧约已回收"),
            "F4": Foreshadow(status="open", setup_chapter=42, note="黑风峡内鬼"),
        }
    )
    # Simulate an LLM erroneously re-emitting F3 as setup/progress in chapter 43
    changes = parse_changes(
        '---CHANGES---\n[{"kind": "foreshadow_action", "foreshadow_id": "F3", "action": "progress", "note": "误报回归"}]'
    )
    nxt = apply_changes(prev, changes, chapter_num=43)
    assert nxt.foreshadowing["F3"].status == "resolved"
    assert nxt.foreshadowing["F3"].payoff_chapter == 42
    assert nxt.foreshadowing["F4"].status == "open"

    store = get_store()
    await sync_open_loops(
        store,
        workspace_id=WORKSPACE_ID,
        book_id=BOOK_ID,
        user_id=USER_ID,
        actions=[LoopAction(code="F3", title="旧约已回收", status="resolved", chapter_num=42)],
    )
    # Attempt to revert F3 back to open in open_loops must be ignored
    await sync_open_loops(
        store,
        workspace_id=WORKSPACE_ID,
        book_id=BOOK_ID,
        user_id=USER_ID,
        actions=[LoopAction(code="F3", title="误报回归", status="open", chapter_num=43)],
    )
    row = await store.fetch_one(
        "SELECT status, closed_chapter FROM open_loops WHERE book_id = :b AND code = 'F3'",
        {"b": BOOK_ID},
    )
    assert row["status"] == "resolved"
    assert row["closed_chapter"] == 42


def test_local_gates_relaxed_unknown_entity_threshold():
    # 10 new entities should pass with default max_unknown=15
    items = [
        {"kind": "character_state_change", "character_id": f"NEW_{i}", "psychological": "警惕"}
        for i in range(10)
    ]
    import json

    draft = "足够长的正文内容，用于通过最小字数门禁检查，确保只测试未知实体阈值规则。" * 2 + "\n---CHANGES---\n" + json.dumps(items, ensure_ascii=False)
    res = run_local_gates(draft, known_entities={"C1"})
    assert res.passed is True

    # With empty known_entities and 16 entities -> downgraded to warning, still passed=True
    items_16 = [
        {"kind": "character_state_change", "character_id": f"NEW_{i}", "psychological": "警惕"}
        for i in range(16)
    ]
    draft_16 = "足够长的正文内容，用于通过最小字数门禁检查，确保只测试未知实体阈值规则。" * 2 + "\n---CHANGES---\n" + json.dumps(items_16, ensure_ascii=False)
    res_empty = run_local_gates(draft_16, known_entities=set())
    assert res_empty.passed is True
    assert any(v["rule"] == "unknown_entity_spike" and v["severity"] == "warning" for v in res_empty.violations)


@pytest.mark.asyncio
async def test_mcp_confirm_workflow_resumes_waiting_chapter(seeded_book, queue):
    tools = await mcp_server.mcp.list_tools()
    tool_names = {t.name for t in tools}
    assert "confirm_workflow" in tool_names

    started = await mcp_server.write_next_chapter(
        book_id=BOOK_ID, chapter_num=1, hint="MCP 手动确认测试", auto_confirm=False
    )
    wf_id = started["workflow_id"]
    await queue.drain()

    waiting = await mcp_server.get_workflow_status(wf_id)
    assert waiting["status"] == "waiting_confirm"

    confirmed = await mcp_server.confirm_workflow(
        wf_id, edited_outline="人工微调后的第1章细纲：主角推开旧箱子取得青铜钥匙。"
    )
    assert confirmed["status"] == "running"
    assert confirmed["current_step"] == "chapter_draft"

    await queue.drain()
    done = await mcp_server.get_workflow_status(wf_id)
    assert done["status"] == "completed"
    assert done["progress"]["committed_dimensions"] == 15


@pytest.mark.asyncio
async def test_embedding_429_retry_and_fulltext_fallback(seeded_book):
    from app.modules.rag.embedding import EMBEDDING_DIM, MockEmbedding, OpenAICompatibleEmbedding
    from app.modules.rag.service import index_document, search

    # 1. OpenAICompatibleEmbedding retries on 429 and succeeds on 3rd call
    class _FlakyRateLimitEmbedding(OpenAICompatibleEmbedding):
        def __init__(self) -> None:
            super().__init__(retry_delays=(0.01, 0.01, 0.01))
            self.calls = 0

        async def _call_provider(self, texts: list[str]) -> list[list[float]]:
            self.calls += 1
            if self.calls < 3:
                raise RuntimeError("Error code: 429 - RPM limit exceeded")
            return [[0.1] * EMBEDDING_DIM for _ in texts]

    flaky = _FlakyRateLimitEmbedding()
    vecs = await flaky.embed(["无舌青铜铃"])
    assert flaky.calls == 3 and len(vecs) == 1 and len(vecs[0]) == EMBEDDING_DIM

    # 2. When embedding keeps failing with 429, search() degrades to PostgreSQL jieba+tsvector
    store = get_store()
    await index_document(
        store,
        MockEmbedding(),
        workspace_id=WORKSPACE_ID,
        book_id=BOOK_ID,
        user_id=USER_ID,
        text="黑风峡暗河尽头的祭台上嵌着一只无舌青铜铃。",
        chapter_num=1,
    )

    class _Always429Embedding:
        async def embed(self, texts: list[str]) -> list[list[float]]:
            raise RuntimeError("Error code: 429 - RPM limit exceeded")

    hits = await search(
        store,
        _Always429Embedding(),
        workspace_id=WORKSPACE_ID,
        book_id=BOOK_ID,
        query="无舌青铜铃 黑风峡",
        max_chapter_num=5,
        top_k=5,
    )
    assert len(hits) >= 1
    assert hits[0].vector_rank is None
    assert hits[0].fulltext_rank == 1
    assert "无舌青铜铃" in hits[0].content


@pytest.mark.asyncio
async def test_enqueue_failure_marks_workflow_failed(seeded_book):
    from app.workflows.state_machine import create_workflow

    class _BrokenQueue:
        async def enqueue(self, name: str, payload: dict) -> str:
            raise ConnectionError("redis connection refused")

    store = get_store()
    with pytest.raises(ConnectionError):
        await create_workflow(
            store,
            _BrokenQueue(),
            workspace_id=WORKSPACE_ID,
            user_id=USER_ID,
            book_id=BOOK_ID,
            chapter_num=44,
            kind="write_next_chapter",
            hint="入队失败兜底测试",
        )

    row = await store.fetch_one(
        "SELECT status, current_step, error FROM workflows WHERE book_id = :b AND chapter_num = 44 ORDER BY created_at DESC LIMIT 1",
        {"b": BOOK_ID},
    )
    assert row is not None
    assert row["status"] == "failed"
    assert row["current_step"] == "init"
    assert "redis connection refused" in (row["error"] or "")

