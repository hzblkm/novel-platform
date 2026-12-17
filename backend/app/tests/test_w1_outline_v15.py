"""W1 v1.5 tests: migrations, three-tier outline tree, A/B branch, DAG beats hook & MCP tools."""

from __future__ import annotations

import json
from pathlib import Path

import asyncpg
import httpx
import pytest
from fastapi import FastAPI

from app.api.v1.router import router as v1_router
from app.core.deps import get_store
from app.core.errors import ApiError, api_error_handler
from app.mcp.tools_outline import (
    batch_generate_chapter_beats,
    calibrate_future_outlines,
    generate_volume_plan,
    register_outline_tools,
)
from app.middleware.optimistic_lock import OptimisticLockMiddleware
from app.middleware.tenant import TenantMiddleware
from app.modules.outline.router import router as outline_router
from app.tests.conftest import BOOK_ID, USER_ID, WORKSPACE_ID

try:
    from mcp.server.mcpserver import MCPServer
except ImportError:  # pragma: no cover
    from mcp.server.fastmcp import FastMCP as MCPServer  # type: ignore

TEST_DB_DSN = "postgresql://novel:novel_dev_pass@localhost:5432/novel_test"
MIGRATION_SQL_PATH = Path(__file__).resolve().parents[2] / "migrations" / "v15_prewriting_outline.sql"
ALLOWED_SSE_EVENTS = {
    "step_change",
    "outline_delta",
    "wait_confirm",
    "draft_delta",
    "gate_warning",
    "deslop_diff",
    "completed",
    "error",
}


def _build_outline_test_app() -> FastAPI:
    test_app = FastAPI(title="W1 Outline Test App")
    test_app.add_middleware(OptimisticLockMiddleware)
    test_app.add_middleware(TenantMiddleware)
    test_app.add_exception_handler(ApiError, api_error_handler)
    test_app.include_router(v1_router)
    test_app.include_router(outline_router)
    return test_app


async def _apply_v15_migration() -> None:
    ddl = MIGRATION_SQL_PATH.read_text(encoding="utf-8")
    conn = await asyncpg.connect(TEST_DB_DSN)
    try:
        await conn.execute(ddl)
    finally:
        await conn.close()


@pytest.fixture(autouse=True)
async def ensure_v15_schema_and_clean():
    """Apply v1.5 DDL idempotently and clean new v1.5 tables before each test."""
    await _apply_v15_migration()
    store = get_store()
    await store.execute(
        "TRUNCATE TABLE planning_kits, book_volumes, planning_plugins CASCADE"
    )
    yield


@pytest.fixture
async def outline_client():
    test_app = _build_outline_test_app()
    transport = httpx.ASGITransport(app=test_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest.mark.asyncio
async def test_v15_migration_idempotent_and_schema_present():
    # Execute DDL a second time to verify complete idempotency.
    await _apply_v15_migration()

    store = get_store()
    tables = await store.fetch_all(
        "SELECT table_name FROM information_schema.tables "
        "WHERE table_schema = 'public' "
        "AND table_name IN ('planning_kits', 'book_volumes', 'planning_plugins')"
    )
    assert {r["table_name"] for r in tables} == {
        "planning_kits",
        "book_volumes",
        "planning_plugins",
    }

    book_cols = await store.fetch_all(
        "SELECT column_name FROM information_schema.columns "
        "WHERE table_schema = 'public' AND table_name = 'books' "
        "AND column_name IN ('branch_mode', 'custom_style_profile')"
    )
    assert {r["column_name"] for r in book_cols} == {"branch_mode", "custom_style_profile"}

    chapter_cols = await store.fetch_all(
        "SELECT column_name FROM information_schema.columns "
        "WHERE table_schema = 'public' AND table_name = 'chapters' "
        "AND column_name IN ('beats', 'outline_word_count')"
    )
    assert {r["column_name"] for r in chapter_cols} == {"beats", "outline_word_count"}

    # Verify Alembic revision file exists and contains upgrade/downgrade statements.
    alembic_file = (
        Path(__file__).resolve().parents[2]
        / "migrations"
        / "versions"
        / "0001_v15_prewriting_and_outline.py"
    )
    assert alembic_file.exists()
    content = alembic_file.read_text(encoding="utf-8")
    assert "planning_kits" in content and "book_volumes" in content and "planning_plugins" in content


@pytest.mark.asyncio
async def test_branch_a_gold_three_chapters_anchor_injection_and_partial_refresh(
    outline_client, headers, seeded_book
):
    store = get_store()
    # Seed written golden 3 chapters (default branch_mode is A_gold_first)
    for num, snippet in (
        (1, "第一章锚点正文：沈砚在雨夜旧坊拾获青铜残钥，左肩受赵氏暗探剑伤。"),
        (2, "第二章锚点正文：苏清衡现身黑市暗阁，以情报换取残钥拓片。"),
        (3, "第三章锚点正文：演武场反杀赵玄策门客，正式踏入凝气境。"),
    ):
        await store.execute(
            "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, word_count, created_by) "
            "VALUES (:ws, :book, :num, :title, :content, 'published', true, :wc, :uid)",
            {
                "ws": WORKSPACE_ID,
                "book": seeded_book,
                "num": num,
                "title": f"黄金第{num}章",
                "content": snippet,
                "wc": len(snippet),
                "uid": USER_ID,
            },
        )
    await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, created_by) "
        "VALUES (:ws, :book, 3, CAST(:facts AS jsonb), false, :uid)",
        {
            "ws": WORKSPACE_ID,
            "book": seeded_book,
            "facts": json.dumps(
                {
                    "character_states": {"C1": {"realm": "凝气境", "abilities": ["因果推演"], "key_event": "反杀门客"}},
                    "item_states": {"青铜残钥": {"holder": "沈砚", "status": "active"}},
                },
                ensure_ascii=False,
            ),
            "uid": USER_ID,
        },
    )

    resp = await outline_client.post(
        f"/api/v1/books/{seeded_book}/outline/book",
        json={"module": "all", "premise": "边缘弃徒借因果残钥掀翻宗盟旧秩序", "target_chapters": 300},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["branch_mode"] == "A_gold_first"
    assert data["anchor_injected"] is True
    assert data["anchored_chapters"] == [1, 2, 3]
    assert "青铜残钥" in data["book_outline"]
    assert "凝气境" in data["book_outline"]
    assert len(data["character_tree"]["characters"]) >= 4
    assert len(data["character_tree"]["faction_bonds"]) >= 3
    v1 = data["version"]
    original_mainline = data["outline_modules"]["mainline"]

    # Partial refresh only character_tree, preserving mainline
    resp2 = await outline_client.post(
        f"/api/v1/books/{seeded_book}/outline/book",
        json={"module": "character_tree", "premise": "补充配角群像张力"},
        headers=headers,
    )
    assert resp2.status_code == 200, resp2.text
    data2 = resp2.json()
    assert data2["version"] == v1 + 1
    assert data2["outline_modules"]["mainline"] == original_mainline

    # Verify GET /outline/tree
    tree_resp = await outline_client.get(
        f"/api/v1/books/{seeded_book}/outline/tree", headers=headers
    )
    assert tree_resp.status_code == 200, tree_resp.text
    tree = tree_resp.json()
    assert tree["book_id"] == seeded_book
    assert tree["branch_mode"] == "A_gold_first"
    assert "青铜残钥" in tree["book_outline"]
    assert len(tree["character_tree"]["characters"]) >= 4
    assert len(tree["chapters"]) == 3


@pytest.mark.asyncio
async def test_l2_volumes_planned_loops_strictly_isolated_from_open_loops(
    outline_client, headers, seeded_book
):
    resp = await outline_client.post(
        f"/api/v1/books/{seeded_book}/volumes/generate",
        json={"volume_count": 3, "chapters_per_volume": 30, "premise": "三卷逆袭大架构"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["volume_count"] == 3
    assert [v["volume_num"] for v in body["volumes"]] == [1, 2, 3]
    for vol in body["volumes"]:
        assert len(vol["planned_loops"]) >= 1
        assert vol["climax_design"]

    # Red-line assertion: open_loops fact table MUST remain completely empty!
    store = get_store()
    row = await store.fetch_one(
        "SELECT COUNT(*) AS cnt FROM open_loops WHERE book_id = :book",
        {"book": seeded_book},
    )
    assert row is not None and int(row["cnt"]) == 0


@pytest.mark.asyncio
async def test_l3_batch_10_chapters_density_and_beats_update_optimistic_lock(
    outline_client, headers, seeded_book
):
    vol_resp = await outline_client.post(
        f"/api/v1/books/{seeded_book}/volumes/generate",
        json={"volume_count": 1, "chapters_per_volume": 30},
        headers=headers,
    )
    assert vol_resp.status_code == 200, vol_resp.text

    batch_resp = await outline_client.post(
        f"/api/v1/books/{seeded_book}/volumes/1/beats/batch",
        json={"chapter_start": 1, "chapter_count": 10},
        headers=headers,
    )
    assert batch_resp.status_code == 200, batch_resp.text
    batch = batch_resp.json()
    assert batch["chapter_count"] == 10
    assert len(batch["chapters"]) == 10

    for ch in batch["chapters"]:
        assert ch["outline_word_count"] >= 1000, f"ch{ch['num']} only {ch['outline_word_count']} chars"
        assert 4 <= len(ch["beats"]) <= 6
        for beat in ch["beats"]:
            assert beat["beat_index"] >= 1
            assert beat["beat_type"]
            assert beat["title"]
            assert beat["summary"]
            assert beat["detail"]
            assert beat["word_budget"] >= 100

    # Test PUT /chapters/{num}/beats drag-sort persistence & optimistic lock conflict
    ch2 = batch["chapters"][1]
    reordered = list(reversed(ch2["beats"]))
    stale_resp = await outline_client.put(
        f"/api/v1/books/{seeded_book}/chapters/2/beats",
        json={"beats": reordered, "title": "第2章 拖拽重排验证"},
        headers={**headers, "If-Match": str(ch2["version"] + 99)},
    )
    assert stale_resp.status_code == 409

    ok_resp = await outline_client.put(
        f"/api/v1/books/{seeded_book}/chapters/2/beats",
        json={"beats": reordered, "title": "第2章 拖拽重排验证"},
        headers={**headers, "If-Match": str(ch2["version"])},
    )
    assert ok_resp.status_code == 200, ok_resp.text
    updated_ch2 = ok_resp.json()
    assert updated_ch2["version"] == ch2["version"] + 1
    assert updated_ch2["title"] == "第2章 拖拽重排验证"
    assert updated_ch2["beats"][0]["title"] == reordered[0]["title"]
    assert updated_ch2["beats"][0]["beat_index"] == 1


@pytest.mark.asyncio
async def test_rolling_calibration_only_mutates_unpublished_chapters(
    outline_client, headers, seeded_book
):
    await outline_client.post(
        f"/api/v1/books/{seeded_book}/volumes/generate",
        json={"volume_count": 1, "chapters_per_volume": 20},
        headers=headers,
    )
    await outline_client.post(
        f"/api/v1/books/{seeded_book}/volumes/1/beats/batch",
        json={"chapter_start": 1, "chapter_count": 5},
        headers=headers,
    )

    store = get_store()
    # Mark chapter 1 as published and record its exact version & beats
    await store.execute(
        "UPDATE chapters SET status = 'published', is_published = true, content = '第一章已定稿正文' "
        "WHERE book_id = :book AND num = 1",
        {"book": seeded_book},
    )
    ch1_before = await store.fetch_one(
        "SELECT version, beats FROM chapters WHERE book_id = :book AND num = 1",
        {"book": seeded_book},
    )
    assert ch1_before is not None

    # Insert clean snapshot for ch1 and dirty snapshot for ch2 (must anchor to ch1!)
    await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, created_by) "
        "VALUES (:ws, :book, 1, CAST(:facts AS jsonb), false, :uid)",
        {
            "ws": WORKSPACE_ID,
            "book": seeded_book,
            "facts": json.dumps(
                {
                    "character_states": {"C1": {"realm": "筑基中期", "abilities": ["青莲剑诀"]}},
                    "item_states": {"寒铁令": {"holder": "沈砚", "status": "active"}},
                },
                ensure_ascii=False,
            ),
            "uid": USER_ID,
        },
    )
    await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, created_by) "
        "VALUES (:ws, :book, 2, '{}'::jsonb, true, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )
    await store.execute(
        "INSERT INTO open_loops (workspace_id, book_id, code, title, status, opened_chapter, created_by) "
        "VALUES (:ws, :book, 'F_CALIB_1', '失踪的青铜古印', 'open', 1, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )

    calib_resp = await outline_client.post(
        f"/api/v1/books/{seeded_book}/outline/calibrate",
        json={"max_chapters": 10},
        headers=headers,
    )
    assert calib_resp.status_code == 200, calib_resp.text
    calib = calib_resp.json()
    assert calib["anchored_snapshot_chapter"] == 1
    assert calib["open_loops_count"] == 1
    assert calib["calibrated_chapters"] == [2, 3, 4, 5]

    # Chapter 1 (published) MUST remain untouched
    ch1_after = await store.fetch_one(
        "SELECT version, beats FROM chapters WHERE book_id = :book AND num = 1",
        {"book": seeded_book},
    )
    assert ch1_after is not None
    assert int(ch1_after["version"]) == int(ch1_before["version"])
    assert ch1_after["beats"] == ch1_before["beats"]

    # Chapter 2 (unpublished) MUST carry calibrated snapshot & open loop references
    ch2_after = await store.fetch_one(
        "SELECT beats FROM chapters WHERE book_id = :book AND num = 2",
        {"book": seeded_book},
    )
    assert ch2_after is not None
    ch2_text = json.dumps(ch2_after["beats"], ensure_ascii=False)
    assert "筑基中期" in ch2_text
    assert "F_CALIB_1" in ch2_text


@pytest.mark.asyncio
async def test_branch_switch_returns_dirty_snapshots_and_alignment_warnings(
    outline_client, headers, seeded_book
):
    store = get_store()
    await store.execute(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, is_published, created_by) "
        "VALUES (:ws, :book, 1, '开篇锚点', '已有第一章黄金正文内容', true, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )
    await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, created_by) "
        "VALUES (:ws, :book, 2, '{}'::jsonb, true, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )

    resp = await outline_client.patch(
        f"/api/v1/books/{seeded_book}/branch",
        json={"branch_mode": "B_outline_first"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["previous_branch_mode"] == "A_gold_first"
    assert body["branch_mode"] == "B_outline_first"
    assert body["version"] == 2
    assert body["dirty_snapshots"] == [2]
    assert body["anchored_gold_chapters"] == [1]
    assert len(body["alignment_warnings"]) >= 2
    assert body["alignment_ok"] is False

    # Stale If-Match rejected with 409
    stale = await outline_client.patch(
        f"/api/v1/books/{seeded_book}/branch",
        json={"branch_mode": "A_gold_first"},
        headers={**headers, "If-Match": "1"},
    )
    assert stale.status_code == 409

    # Valid If-Match switches back to A_gold_first
    back = await outline_client.patch(
        f"/api/v1/books/{seeded_book}/branch",
        json={"branch_mode": "A_gold_first"},
        headers={**headers, "If-Match": "2"},
    )
    assert back.status_code == 200, back.text
    assert back.json()["branch_mode"] == "A_gold_first"
    assert back.json()["version"] == 3


@pytest.mark.asyncio
async def test_dag_outline_gen_consumes_preset_beats_and_completes_on_confirm(
    outline_client, headers, seeded_book, queue
):
    await outline_client.post(
        f"/api/v1/books/{seeded_book}/volumes/generate",
        json={"volume_count": 1, "chapters_per_volume": 10},
        headers=headers,
    )
    batch = await outline_client.post(
        f"/api/v1/books/{seeded_book}/volumes/1/beats/batch",
        json={"chapter_start": 1, "chapter_count": 1},
        headers=headers,
    )
    assert batch.status_code == 200, batch.text
    preset_beat_title = batch.json()["chapters"][0]["beats"][0]["title"]

    # Start single-chapter workflow for chapter 1
    started = await outline_client.post(
        f"/api/v1/books/{seeded_book}/chapters/1/workflow/start",
        headers=headers,
    )
    assert started.status_code == 202, started.text
    workflow_id = started.json()["workflow_id"]

    await queue.drain()
    wf_resp = await outline_client.get(
        f"/api/v1/workflows/{workflow_id}", headers=headers
    )
    assert wf_resp.status_code == 200, wf_resp.text
    waiting = wf_resp.json()
    assert waiting["status"] == "waiting_confirm"
    assert waiting["current_step"] == "wait_confirm"
    artifacts = waiting["step_artifacts"]
    assert artifacts.get("beats_injected") is True
    assert len(artifacts.get("chapter_beats") or []) >= 4
    assert preset_beat_title in artifacts["outline"]

    # Verify SSE stream emits legal outline_delta + wait_confirm
    stream_resp = await outline_client.get(
        f"/api/v1/workflows/{workflow_id}/stream?max_wait=1", headers=headers
    )
    assert stream_resp.status_code == 200
    events = [
        line[len("event: ") :]
        for line in stream_resp.text.splitlines()
        if line.startswith("event: ")
    ]
    assert set(events) <= ALLOWED_SSE_EVENTS
    assert "outline_delta" in events and "wait_confirm" in events

    # Confirm workflow and drain to completion
    confirmed = await outline_client.post(
        f"/api/v1/workflows/{workflow_id}/confirm",
        json={"decision": "approve"},
        headers={**headers, "If-Match": str(waiting["version"])},
    )
    assert confirmed.status_code == 200, confirmed.text

    await queue.drain()
    done_resp = await outline_client.get(
        f"/api/v1/workflows/{workflow_id}", headers=headers
    )
    done = done_resp.json()
    assert done["status"] == "completed"
    assert done["current_step"] == "completed"
    assert done["step_artifacts"]["committed_dimensions"] == 15

    store = get_store()
    chapter_row = await store.fetch_one(
        "SELECT status, is_published, content FROM chapters WHERE book_id = :book AND num = 1",
        {"book": seeded_book},
    )
    assert chapter_row is not None
    assert chapter_row["status"] == "published"
    assert chapter_row["is_published"] is True
    assert "第1章正文" in chapter_row["content"]
    assert "---CHANGES---" not in chapter_row["content"]

    snap_row = await store.fetch_one(
        "SELECT facts FROM fact_snapshots WHERE book_id = :book AND chapter_num = 1",
        {"book": seeded_book},
    )
    assert snap_row is not None
    facts = snap_row["facts"]
    if isinstance(facts, str):
        facts = json.loads(facts)
    assert len(facts) == 15


@pytest.mark.asyncio
async def test_mcp_outline_tools_direct_and_registration(seeded_book):
    vol_res = await generate_volume_plan(
        book_id=seeded_book, volume_count=2, chapters_per_volume=15, premise="MCP分卷测试"
    )
    assert vol_res["volume_count"] == 2

    beats_res = await batch_generate_chapter_beats(
        book_id=seeded_book, volume_num=1, chapter_start=1, chapter_count=3
    )
    assert beats_res["chapter_count"] == 3
    assert all(ch["outline_word_count"] >= 1000 for ch in beats_res["chapters"])

    calib_res = await calibrate_future_outlines(
        book_id=seeded_book, from_chapter=1, max_chapters=5
    )
    assert calib_res["calibrated_chapters"] == [1, 2, 3]

    # Verify register_outline_tools binds all 3 tools onto an official MCPServer instance
    temp_mcp = MCPServer("test-w1-outline-mcp")
    register_outline_tools(temp_mcp)
    tools = await temp_mcp.list_tools()
    tool_names = {t.name for t in tools}
    assert tool_names == {
        "generate_volume_plan",
        "batch_generate_chapter_beats",
        "calibrate_future_outlines",
    }

    call_res = await temp_mcp.call_tool(
        "generate_volume_plan",
        {"book_id": seeded_book, "volume_count": 1, "chapters_per_volume": 10},
    )
    text = call_res.content[0].text if hasattr(call_res, "content") else str(call_res)
    assert "volumes" in text
