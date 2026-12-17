"""Full-loop E2E acceptance test for v1.5 Pre-Writing Hub, 3-Tier Outline & A/B Branch."""

from __future__ import annotations

import pytest

from app.core.deps import get_store
from app.modules.mcp.server import mcp
from app.modules.prewriting.schemas import BookBlueprint
from app.tests.conftest import WORKSPACE_ID
from app.workflows.state_machine import load_workflow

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


@pytest.mark.asyncio
async def test_v15_full_closed_loop_e2e(client, headers, queue):
    store = get_store()

    # 0. Verify unified MCP server exposes baseline 8 + 5 v1.5 tools (13 total)
    tools = await mcp.list_tools()
    tool_names = {t.name for t in tools}
    assert tool_names >= {
        "query_lorebook",
        "get_world_state",
        "check_consistency_gates",
        "deslop_text",
        "create_book_outline",
        "write_next_chapter",
        "confirm_workflow",
        "get_workflow_status",
        "generate_volume_plan",
        "batch_generate_chapter_beats",
        "calibrate_future_outlines",
        "generate_blueprint",
        "instantiate_book",
    }

    # 1. Standard JSON Market Radar Ingest -> 4-block analysis + planning_kits
    ingest_res = await client.post(
        "/api/v1/prewriting/ingest",
        headers=headers,
        json={
            "source_platform": "fanqie_male",
            "board_name": "男频新书巅峰榜",
            "captured_at": "2026-12-17T08:00:00Z",
            "ingest_plugin": "standard_json",
            "items": [
                {
                    "rank": 1,
                    "title": "高武：我把气血练成了词条收割机",
                    "tags": ["都市高武", "词条掠夺", "杀伐果断"],
                    "heat_metric": {"label": "在读", "value": 984000},
                    "word_count": 420000,
                    "summary": "考场被废当夜觉醒词条审计视野，击杀妖魔即剥离天赋。",
                },
                {
                    "rank": 2,
                    "title": "长生修仙：从给宗门古尸修棺开始",
                    "tags": ["民俗仙侠", "修棺", "苟道长生"],
                    "heat_metric": {"label": "在读", "value": 841000},
                    "word_count": 510000,
                    "summary": "每修补一口百年古棺，即可继承棺主一缕遗泽。",
                },
                {
                    "rank": 3,
                    "title": "规则怪谈：我的SAN值越高诡异越怕我",
                    "tags": ["规则怪谈", "智斗", "反套路"],
                    "heat_metric": {"label": "在读", "value": 796000},
                    "word_count": 350000,
                    "summary": "把怪谈守则当漏洞说明书反向执法，逼迫幕后主谋改规则。",
                },
            ],
        },
    )
    assert ingest_res.status_code == 201, ingest_res.text
    ingest_data = ingest_res.json()
    assert len(ingest_data["normalized_items"]) == 3
    insights = ingest_data["market_insights"]
    assert set(insights.keys()) >= {
        "track_and_tags",
        "title_synopsis_formulas",
        "reader_pain_points",
        "candidate_sparks",
    }
    assert len(insights["candidate_sparks"]) == 3

    # 2. Three-book Forge Remix (40% + 40% + 20%) -> canonical BookBlueprint
    remix_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "forge_remix",
            "payload": {
                "title": "镇棺斩道：我用三界词条炉改写因果",
                "genre": "民俗高武",
                "sources": [
                    {
                        "title": "高武：词条收割机",
                        "genre": "都市高武",
                        "tags": ["词条掠夺", "快节奏"],
                        "element_focus": "量化词条剥离爽感",
                    },
                    {
                        "title": "宗门古尸修棺",
                        "genre": "民俗仙侠",
                        "tags": ["修棺", "中式民俗"],
                        "element_focus": "冷门古职业与悬疑氛围",
                    },
                    {
                        "title": "规则怪谈逆向执法",
                        "genre": "规则怪谈",
                        "tags": ["智斗", "反套路"],
                        "element_focus": "规则漏洞反转博弈",
                    },
                ],
                "weights": [40, 40, 20],
                "anti_collision_rules": [
                    "采用原创榫卯镇棺职业体系，世界观地名与势力 100% 重构",
                    "每次剥离词条须承受墨煞反噬上限，严禁无代价战力膨胀",
                ],
            },
        },
    )
    assert remix_res.status_code == 201, remix_res.text
    remix_data = remix_res.json()
    kit_id = remix_data["kit_id"]
    bp = BookBlueprint.model_validate(remix_data["blueprint"])
    assert bp.source_mode == "forge_remix"
    assert len(bp.hard_constraints) >= 1

    # 3. Instantiate with Branch B (B_outline_first) -> books + world_bible + lore_chunks
    inst_res = await client.post(
        f"/api/v1/prewriting/blueprints/{kit_id}/instantiate",
        headers=headers,
        json={"branch_mode": "B_outline_first", "author": "E2E验收作者"},
    )
    assert inst_res.status_code == 201, inst_res.text
    inst_data = inst_res.json()
    book_id = inst_data["book_id"]
    assert inst_data["branch_mode"] == "B_outline_first"
    assert inst_data["lore_chunks_indexed"] >= 1
    assert inst_data["hard_constraints_count"] >= 1

    book_row = await store.fetch_one(
        "SELECT branch_mode, custom_style_profile FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": WORKSPACE_ID},
    )
    assert book_row is not None
    assert book_row["branch_mode"] == "B_outline_first"
    assert book_row["custom_style_profile"]

    lore_row = await store.fetch_one(
        "SELECT COUNT(*) AS n FROM lore_chunks "
        "WHERE workspace_id = :ws AND book_id = :book AND embedding IS NOT NULL AND content_segmented <> ''",
        {"ws": WORKSPACE_ID, "book": book_id},
    )
    assert lore_row is not None and int(lore_row["n"]) >= 1

    # 4a. L1 Book Outline (mainline + power + character tree + faction bonds)
    l1_res = await client.post(
        f"/api/v1/books/{book_id}/outline/book",
        headers=headers,
        json={"module": "all", "premise": bp.synopsis, "target_chapters": 300},
    )
    assert l1_res.status_code == 200, l1_res.text
    l1_data = l1_res.json()
    assert len(l1_data["book_outline"]) >= 500
    assert len(l1_data["character_tree"]["characters"]) >= 3
    assert len(l1_data["faction_bonds"]) >= 2

    # 4b. L2 Volume Plan + planned_loops isolation check (open_loops MUST remain 0)
    l2_res = await client.post(
        f"/api/v1/books/{book_id}/volumes/generate",
        headers=headers,
        json={"volume_count": 3, "chapters_per_volume": 30, "premise": bp.opening_hook},
    )
    assert l2_res.status_code == 200, l2_res.text
    l2_data = l2_res.json()
    assert l2_data["volume_count"] == 3
    assert any(v["planned_loops"] for v in l2_data["volumes"])

    loops_count = await store.fetch_one(
        "SELECT COUNT(*) AS n FROM open_loops WHERE workspace_id = :ws AND book_id = :book",
        {"ws": WORKSPACE_ID, "book": book_id},
    )
    assert loops_count == {"n": 0}

    # 4c. L3 Batch 10 Chapters of ~1000-1200 char outlines & 4-6 structured beats
    l3_res = await client.post(
        f"/api/v1/books/{book_id}/volumes/1/beats/batch",
        headers=headers,
        json={"chapter_start": 1, "chapter_count": 10},
    )
    assert l3_res.status_code == 200, l3_res.text
    l3_data = l3_res.json()
    assert len(l3_data["chapters"]) == 10
    for ch in l3_data["chapters"]:
        assert 4 <= len(ch["beats"]) <= 6
        assert ch["outline_word_count"] >= 1000

    # 5a. Start Chapter 1 workflow -> outline_gen auto-loads Chapter 1 beats into wait_confirm
    start_res = await client.post(
        f"/api/v1/books/{book_id}/chapters/1/workflow/start",
        headers=headers,
        params={"hint": "按预设节拍开篇", "auto_confirm": "false"},
    )
    assert start_res.status_code == 202, start_res.text
    wf_id = start_res.json()["workflow_id"]

    await queue.drain()
    wf = await load_workflow(store, wf_id, WORKSPACE_ID)
    assert wf["status"] == "waiting_confirm"
    assert wf["current_step"] == "wait_confirm"
    assert wf["step_artifacts"].get("beats_injected") is True
    assert "第1章" in str(wf["step_artifacts"].get("outline") or "")

    # 5b. Human fine-tunes Chapter 1 outline in wait_confirm and approves drafting -> prose + 15-dim snapshot
    edited_outline = str(wf["step_artifacts"]["outline"]) + "\n[人工微调确认]：强化雨夜镇魂墨线弹落时的特写细节。"
    confirm_res = await client.post(
        f"/api/v1/workflows/{wf_id}/confirm",
        headers={**headers, "If-Match": str(wf["version"])},
        json={"decision": "approve", "note": edited_outline},
    )
    assert confirm_res.status_code == 200, confirm_res.text
    await queue.drain()

    completed_wf = await load_workflow(store, wf_id, WORKSPACE_ID)
    assert completed_wf["status"] == "completed"
    assert completed_wf["step_artifacts"].get("committed_dimensions") == 15

    ch1 = await store.fetch_one(
        "SELECT is_published, content FROM chapters WHERE workspace_id = :ws AND book_id = :book AND num = 1",
        {"ws": WORKSPACE_ID, "book": book_id},
    )
    assert ch1 is not None and ch1["is_published"] is True and len(ch1["content"]) > 20

    stream_res = await client.get(f"/api/v1/workflows/{wf_id}/stream?max_wait=1", headers=headers)
    assert stream_res.status_code == 200
    events = [ln[7:] for ln in stream_res.text.splitlines() if ln.startswith("event: ")]
    assert events and set(events) <= ALLOWED_SSE_EVENTS

    # 6. Switch back to Branch A (A_gold_first) and verify anchor + alignment guidance
    switch_res = await client.patch(
        f"/api/v1/books/{book_id}/branch",
        headers=headers,
        json={"branch_mode": "A_gold_first"},
    )
    assert switch_res.status_code == 200, switch_res.text
    sw = switch_res.json()
    assert sw["previous_branch_mode"] == "B_outline_first"
    assert sw["branch_mode"] == "A_gold_first"
    assert sw["anchored_gold_chapters"] == [1]
    assert sw["alignment_warnings"]
    assert sw["alignment_ok"] is False
