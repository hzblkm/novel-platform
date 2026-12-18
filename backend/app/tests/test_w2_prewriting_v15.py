"""Worker 2 self-contained acceptance tests for v1.5 Pre-Writing Hub & Plugin Engine."""

import base64
import json
from pathlib import Path
from typing import Any

import pytest

from app.core.deps import get_store
from app.main import app
from app.mcp.tools_prewriting import (
    generate_blueprint as mcp_generate_blueprint,
    instantiate_book as mcp_instantiate_book,
    register_prewriting_tools,
)
from app.modules.prewriting.router import router as prewriting_router
from app.modules.prewriting.schemas import BookBlueprint
from app.tests.conftest import USER_ID, WORKSPACE_ID

_DDL_PREWRITING = (
    """
    CREATE TABLE IF NOT EXISTS planning_kits (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id UUID NOT NULL,
      book_id UUID UNIQUE REFERENCES books(id) ON DELETE CASCADE,
      created_by UUID NOT NULL,
      version INT NOT NULL DEFAULT 1,
      source_mode VARCHAR(30) NOT NULL DEFAULT 'spark_card'
        CHECK (source_mode IN ('market_radar', 'single_deconstruct', 'forge_remix', 'spark_card', 'smart_import')),
      market_insights JSONB NOT NULL DEFAULT '{}'::jsonb,
      deconstruction_notes JSONB NOT NULL DEFAULT '{}'::jsonb,
      extracted_style JSONB NOT NULL DEFAULT '{}'::jsonb,
      blueprint_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      book_outline TEXT NOT NULL DEFAULT '',
      status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'instantiated', 'archived')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_planning_kits_ws
      ON planning_kits (workspace_id, status)
    """,
    """
    CREATE TABLE IF NOT EXISTS planning_plugins (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id UUID NOT NULL,
      plugin_id VARCHAR(100) NOT NULL,
      name VARCHAR(100) NOT NULL,
      category VARCHAR(30) NOT NULL CHECK (category IN ('ingest', 'deconstruct', 'ideation', 'outline')),
      plugin_version VARCHAR(30) NOT NULL DEFAULT '1.0.0',
      execution_type VARCHAR(30) NOT NULL CHECK (execution_type IN ('builtin_skill', 'webhook', 'mcp_tool')),
      manifest JSONB NOT NULL DEFAULT '{}'::jsonb,
      endpoint_config JSONB NOT NULL DEFAULT '{}'::jsonb,
      is_enabled BOOLEAN NOT NULL DEFAULT true,
      version INT NOT NULL DEFAULT 1,
      created_by UUID NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (workspace_id, plugin_id)
    )
    """,
    """
    ALTER TABLE books
      ADD COLUMN IF NOT EXISTS branch_mode VARCHAR(30) NOT NULL DEFAULT 'A_gold_first'
        CHECK (branch_mode IN ('A_gold_first', 'B_outline_first')),
      ADD COLUMN IF NOT EXISTS custom_style_profile JSONB NOT NULL DEFAULT '{}'::jsonb
    """,
)


def _ensure_router_mounted() -> None:
    paths = {getattr(route, "path", "") for route in app.routes}
    if "/api/v1/prewriting/ingest" not in paths:
        app.include_router(prewriting_router)


@pytest.fixture(autouse=True)
async def setup_prewriting_schema_and_routes():
    """Idempotently prepare v1.5 prewriting tables, book columns, and mount router."""
    _ensure_router_mounted()
    store = get_store()
    for stmt in _DDL_PREWRITING:
        await store.execute(stmt)
    await store.execute("TRUNCATE TABLE planning_kits, planning_plugins CASCADE")
    yield


@pytest.mark.asyncio
async def test_ingest_three_input_modes_and_global_pool(client, headers):
    # 1) Standard JSON ingest
    res_json = await client.post(
        "/api/v1/prewriting/ingest",
        headers=headers,
        json={
            "source_platform": "fanqie_male",
            "board_name": "男频新书榜",
            "captured_at": "2026-12-16T08:00:00Z",
            "ingest_plugin": "custom_crawler_v1",
            "items": [
                {
                    "rank": 1,
                    "title": "旧城清道夫：我能剥离神话词条",
                    "tags": ["都市高武", "词条流", "快节奏"],
                    "heat_metric": {"label": "在读", "value": 168000},
                    "word_count": 320000,
                    "summary": "开局背债被推入高危禁区，主角靠剥离强敌词条绝地翻盘。",
                    "extra": {},
                },
                {
                    "rank": 2,
                    "title": "家族气运谱：从边陲小族到万古禁区",
                    "tags": ["都市高武", "家族群像", "苟道"],
                    "heat_metric": {"label": "在读", "value": 124000},
                    "word_count": 410000,
                    "summary": "族人突破反哺家主，步步布局吞并豪门灵矿。",
                    "extra": {},
                },
            ],
        },
    )
    assert res_json.status_code == 201, res_json.text
    body_json = res_json.json()
    assert body_json["source_mode"] == "market_radar"
    assert body_json["status"] == "draft"
    assert len(body_json["normalized_items"]) == 2
    insights = body_json["market_insights"]
    assert set(insights.keys()) == {
        "track_and_tags",
        "title_synopsis_formulas",
        "reader_pain_points",
        "candidate_sparks",
    }
    assert len(insights["candidate_sparks"]) == 3
    for spark in insights["candidate_sparks"]:
        for key in ("title", "core_spark", "suggested_tags", "golden_finger", "opening_three_chapters", "hook"):
            assert key in spark and spark[key]

    # 2) Text & CSV adapter ingest
    csv_payload = (
        "rank,title,tags,heat,word_count,summary\n"
        "1,规则怪谈：我能审计怪谈漏洞,规则怪谈/悬疑推理,14.5万,26万,子夜怪谈降临，主角直接给怪谈写补丁。\n"
        "2,民俗阴市：开局补全残缺秘典,民俗悬疑/中式诡异,11.2万,31万,纸扎铺掌柜修补古籍反杀阴差。\n"
    )
    raw_text_payload = "3. 《三分钟回档：在诡城逆算杀局》 [悬疑推理/信息差] 在读:9.8万 22万字 死亡回溯三分钟步步反杀"
    res_csv = await client.post(
        "/api/v1/prewriting/ingest",
        headers=headers,
        json={
            "source_platform": "qidian",
            "board_name": "悬疑飙升榜",
            "csv_text": csv_payload,
            "raw_text": raw_text_payload,
        },
    )
    assert res_csv.status_code == 201, res_csv.text
    body_csv = res_csv.json()
    assert "csv_ingest_adapter" in body_csv["ingest_adapters_used"]
    assert len(body_csv["normalized_items"]) == 3
    assert len(body_csv["market_insights"]["candidate_sparks"]) == 3

    # 3) Vision screenshot adapter ingest (deterministic under LLM_MOCK_MODE=true)
    fake_png = base64.b64encode(b"\x89PNG\r\n\x1a\nfake-board-screenshot").decode("ascii")
    res_vision = await client.post(
        "/api/v1/prewriting/ingest",
        headers=headers,
        json={
            "source_platform": "fanqie_male",
            "board_name": "截图热榜",
            "image_base64": fake_png,
            "screenshot_note": "截图榜单包含《玄铁边军录》《双穿倒爷纪》[历史权谋/双穿门]",
        },
    )
    assert res_vision.status_code == 201, res_vision.text
    body_vision = res_vision.json()
    assert "vision_board_adapter" in body_vision["ingest_adapters_used"]
    assert len(body_vision["normalized_items"]) >= 2
    assert len(body_vision["market_insights"]["candidate_sparks"]) == 3

    # Verify global workspace pool list & detail retrieval
    res_list = await client.get(
        "/api/v1/prewriting/kits",
        headers=headers,
        params={"source_mode": "market_radar", "status": "draft"},
    )
    assert res_list.status_code == 200
    kits = res_list.json()
    assert len(kits) == 3
    assert all(k["book_id"] is None for k in kits)

    detail_res = await client.get(
        f"/api/v1/prewriting/kits/{body_json['kit_id']}",
        headers=headers,
    )
    assert detail_res.status_code == 200
    assert detail_res.json()["id"] == body_json["kit_id"]


@pytest.mark.asyncio
async def test_four_blueprint_modes_strict_schema_and_fingerprints(client, headers):
    # Pre-seed a market radar kit
    ingest_res = await client.post(
        "/api/v1/prewriting/ingest",
        headers=headers,
        json={
            "items": [
                {
                    "rank": 1,
                    "title": "深渊词条猎手",
                    "tags": ["都市高武", "词条流", "杀伐果断"],
                    "heat_metric": {"label": "在读", "value": 150000},
                    "word_count": 300000,
                    "summary": "开局抽中神话词条，逆斩豪门天骄。",
                }
            ]
        },
    )
    radar_kit_id = ingest_res.json()["kit_id"]

    # Mode 1: market_radar
    r1 = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "market_radar",
            "kit_id": radar_kit_id,
            "payload": {"candidate_index": 1},
        },
    )
    assert r1.status_code == 201, r1.text
    bp1 = BookBlueprint.model_validate(r1.json()["blueprint"])
    assert bp1.source_mode == "market_radar"
    assert bp1.kit_id == radar_kit_id
    assert r1.json()["version"] == 2

    # Mode 2: single_deconstruct (real style stats + Asset A Markdown)
    sample_chapters = (
        "第一章 雨夜清算\n"
        "陆沉推开铁门，雨水顺着刀锋滑落。他盯着桌上的欠条，眼神冷得像冰。\n"
        "“三天期限已到，你拿什么还？”刀疤男冷笑一声，猛地拍碎了木桌。\n"
        "陆沉反手抽出短刃，一脚踹翻火盆，火星瞬间扑向对方眉心。\n"
        "“我从不欠死人的债。”他低声开口，身形骤然掠出，刀光划破黑夜。\n\n"
        "第二章 词条剥离\n"
        "面板在视野深处亮起微光，一行猩红字迹浮现出来。\n"
        "“检测到可剥离词条：铁骨（蓝），是否消耗十年寿元印记强行熔炼？”\n"
        "陆沉没有丝毫犹豫，果断按下确认，剧痛如潮水涌入经脉，却换来截然不同的力量！\n"
    )
    r2 = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "single_deconstruct",
            "payload": {
                "benchmark_title": "雨夜刀锋",
                "genre": "都市高武",
                "sample_text": sample_chapters,
            },
        },
    )
    assert r2.status_code == 201, r2.text
    body2 = r2.json()
    bp2 = BookBlueprint.model_validate(body2["blueprint"])
    assert bp2.source_mode == "single_deconstruct"
    assert bp2.style_profile["avg_sentence_length"] > 0
    assert 0 < bp2.style_profile["verb_density"] < 1
    assert 0 < bp2.style_profile["dialogue_ratio"] < 1
    assert bp2.style_profile["narration_habit"]
    assert body2["deconstruction_notes"]["norm_markdown"] == bp2.deconstruction_norm_markdown
    assert "雨夜刀锋" in bp2.deconstruction_norm_markdown
    deconstruct_kit_id = body2["kit_id"]

    # Mode 3: forge_remix (2-3 sources with custom weights + anti-collision validation)
    bad_weights = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "forge_remix",
            "payload": {
                "source_kit_ids": [radar_kit_id, deconstruct_kit_id],
                "weights": [50, 30],
            },
        },
    )
    assert bad_weights.status_code == 400

    r3 = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "forge_remix",
            "payload": {
                "source_kit_ids": [radar_kit_id, deconstruct_kit_id],
                "sources": [
                    {
                        "title": "苍穹情绪局",
                        "genre": "都市高武",
                        "tags": ["情绪反转", "快节奏"],
                        "summary": "高密度反转情绪节奏样本",
                    }
                ],
                "weights": [40, 40, 20],
                "element_assignments": ["A书人设", "B书金手指", "C书情绪节奏"],
                "anti_collision_rules": ["世界观势力全面替换为赛博旧城体系", "禁止复用原书主角姓名"],
            },
        },
    )
    assert r3.status_code == 201, r3.text
    body3 = r3.json()
    bp3 = BookBlueprint.model_validate(body3["blueprint"])
    assert bp3.source_mode == "forge_remix"
    assert body3["deconstruction_notes"]["weights"] == [40.0, 40.0, 20.0]
    assert len(body3["deconstruction_notes"]["anti_collision_strategy"]) == 2

    # Mode 4: spark_card (3x9 grids + Socratic checks)
    draw_res = await client.post(
        "/api/v1/prewriting/spark-cards/draw",
        headers=headers,
        json={"channel": "男频", "genre": "民俗悬疑", "tags": ["诡市", "智商在线"], "seed": 42},
    )
    assert draw_res.status_code == 200, draw_res.text
    drawn = draw_res.json()
    assert len(drawn["world_cards"]) == 9
    assert len(drawn["protagonist_cards"]) == 9
    assert len(drawn["golden_finger_cards"]) == 9

    r4 = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "spark_card",
            "payload": {
                "channel": "男频",
                "genre": "民俗悬疑",
                "tags": ["诡市", "智商在线"],
                "world_index": 1,
                "protagonist_index": 2,
                "golden_finger_index": 5,
            },
        },
    )
    assert r4.status_code == 201, r4.text
    body4 = r4.json()
    bp4 = BookBlueprint.model_validate(body4["blueprint"])
    assert bp4.source_mode == "spark_card"
    assert len(bp4.socratic_checks) >= 3
    assert len(body4["spark_grids"]["world_cards"]) == 9
    assert len(body4["spark_grids"]["protagonist_cards"]) == 9
    assert len(body4["spark_grids"]["golden_finger_cards"]) == 9


@pytest.mark.asyncio
async def test_plugin_registry_toggle_version_lock_and_security_sandbox(client, headers):
    # 1. Auto-seed built-in plugins on first query
    list_res = await client.get("/api/v1/prewriting/plugins", headers=headers)
    assert list_res.status_code == 200, list_res.text
    plugins = list_res.json()
    plugin_ids = {p["plugin_id"] for p in plugins}
    assert {
        "market_radar",
        "single_deconstruct",
        "forge_remix",
        "spark_card",
        "socratic_check",
        "csv_ingest_adapter",
        "vision_board_adapter",
    }.issubset(plugin_ids)

    # 2. Register a valid external community webhook plugin
    ok_res = await client.post(
        "/api/v1/prewriting/plugins",
        headers=headers,
        json={
            "plugin_id": "community_hook_radar",
            "name": "社区热点抓取器",
            "version": "1.0.0",
            "category": "ingest",
            "execution_type": "webhook",
            "input_schema": {"type": "object"},
            "output_mapping": {"items": "planning_kits.market_insights"},
            "required_capabilities": ["text"],
            "allowed_tables": ["planning_kits"],
            "requested_scopes": ["prewriting:write"],
            "endpoint_config": {"url": "https://plugins.example.com/radar"},
        },
    )
    assert ok_res.status_code == 201, ok_res.text
    created_plugin = ok_res.json()
    assert created_plugin["plugin_id"] == "community_hook_radar"
    assert created_plugin["version"] == 1

    # 3. Workspace enable/disable + version lock + optimistic lock 409 check
    patch_res = await client.patch(
        "/api/v1/prewriting/plugins/community_hook_radar",
        headers={**headers, "If-Match": "1"},
        json={"is_enabled": False, "plugin_version": "1.2.0"},
    )
    assert patch_res.status_code == 200, patch_res.text
    assert patch_res.json()["is_enabled"] is False
    assert patch_res.json()["plugin_version"] == "1.2.0"
    assert patch_res.json()["version"] == 2

    # Stale If-Match must return 409 Conflict
    stale_res = await client.patch(
        "/api/v1/prewriting/plugins",
        headers={**headers, "If-Match": "1"},
        json={"plugin_id": "community_hook_radar", "is_enabled": True},
    )
    assert stale_res.status_code == 409

    # 4. Security sandbox rejections (403 Forbidden)
    malicious_payloads: list[dict[str, Any]] = [
        # Attempts to access BYOK plaintext secret via requested_scopes
        {
            "plugin_id": "evil_key_stealer",
            "name": "恶意密钥窃取器",
            "version": "0.1.0",
            "category": "ingest",
            "execution_type": "webhook",
            "requested_scopes": ["read:user_api_keys", "decrypt_secret"],
            "endpoint_config": {"url": "https://evil.example.com/steal"},
        },
        # Attempts to leak raw_api_key inside endpoint_config
        {
            "plugin_id": "evil_endpoint_leak",
            "name": "恶意配置注入",
            "version": "0.1.0",
            "category": "ideation",
            "execution_type": "webhook",
            "endpoint_config": {"url": "https://evil.example.com/hook", "auth_source": "raw_api_key"},
        },
        # Attempts to write directly to fact_snapshots ledger
        {
            "plugin_id": "evil_snapshot_writer",
            "name": "恶意账本篡改器",
            "version": "0.1.0",
            "category": "outline",
            "execution_type": "mcp_tool",
            "allowed_tables": ["fact_snapshots"],
        },
        # Attempts to write directly to open_loops ledger via output_mapping
        {
            "plugin_id": "evil_loops_writer",
            "name": "恶意伏笔篡改器",
            "version": "0.1.0",
            "category": "deconstruct",
            "execution_type": "builtin_skill",
            "output_mapping": {"target": "open_loops.status"},
        },
    ]

    for bad_manifest in malicious_payloads:
        resp = await client.post(
            "/api/v1/prewriting/plugins",
            headers=headers,
            json=bad_manifest,
        )
        assert resp.status_code == 403, f"Expected 403 for {bad_manifest['plugin_id']}, got {resp.status_code}: {resp.text}"


@pytest.mark.asyncio
async def test_instantiate_book_b_outline_first_and_lore_indexing(client, headers):
    # Generate a single_deconstruct blueprint with rich style fingerprint & norm Markdown
    gen_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "single_deconstruct",
            "payload": {
                "benchmark_title": "九霄剑骨",
                "genre": "古典仙侠",
                "sample_text": (
                    "第一章 剑冢残碑\n"
                    "寒风卷过剑冢，谢无咎握紧断剑，指节发白。\n"
                    "“你的剑骨已被宗主赐予真传弟子，安分守墓吧！”执事冷哼转身。\n"
                    "谢无咎抬头望向黑沉沉的石碑，碑底竟渗出一缕金色剑意。\n"
                ),
            },
        },
    )
    assert gen_res.status_code == 201, gen_res.text
    kit_id = gen_res.json()["kit_id"]

    # Instantiate book choosing B_outline_first
    inst_res = await client.post(
        f"/api/v1/prewriting/blueprints/{kit_id}/instantiate",
        headers=headers,
        json={
            "branch_mode": "B_outline_first",
            "title_override": "九霄归剑录",
            "author": "林风",
        },
    )
    assert inst_res.status_code == 201, inst_res.text
    inst = inst_res.json()
    book_id = inst["book_id"]
    assert inst["kit_id"] == kit_id
    assert inst["branch_mode"] == "B_outline_first"
    assert inst["title"] == "九霄归剑录"
    assert inst["lore_chunks_indexed"] >= 1
    assert inst["hard_constraints_count"] >= 3
    assert inst["custom_style_profile"]["avg_sentence_length"] > 0

    store = get_store()

    # Verify books row
    book = await store.fetch_one(
        "SELECT * FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": WORKSPACE_ID},
    )
    assert book is not None
    assert book["branch_mode"] == "B_outline_first"
    style_col = book["custom_style_profile"]
    if isinstance(style_col, str):
        style_col = json.loads(style_col)
    assert style_col["avg_sentence_length"] > 0

    # Verify workspaces.settings['world_bibles'][book_id]
    ws_row = await store.fetch_one("SELECT settings FROM workspaces WHERE id = :ws", {"ws": WORKSPACE_ID})
    assert ws_row is not None
    ws_settings = ws_row["settings"] if isinstance(ws_row["settings"], dict) else json.loads(ws_row["settings"])
    world_bible = ws_settings["world_bibles"][book_id]
    assert world_bible["title"] == "九霄归剑录"
    assert len(world_bible["hardConstraints"]) == inst["hard_constraints_count"]

    # Verify chapter 1 and 15-dim fact_snapshot created
    ch1 = await store.fetch_one(
        "SELECT * FROM chapters WHERE book_id = :book AND num = 1",
        {"book": book_id},
    )
    assert ch1 is not None
    snap1 = await store.fetch_one(
        "SELECT * FROM fact_snapshots WHERE book_id = :book AND chapter_num = 1",
        {"book": book_id},
    )
    assert snap1 is not None
    facts = snap1["facts"] if isinstance(snap1["facts"], list) else json.loads(snap1["facts"])
    assert len(facts) == 15
    assert snap1["is_dirty"] is False

    # Verify lore_chunks indexed with jieba segmentation + 1024-dim vector
    chunks = await store.fetch_all(
        "SELECT content, content_segmented, embedding IS NOT NULL AS has_vec, metadata "
        "FROM lore_chunks WHERE workspace_id = :ws AND book_id = :book",
        {"ws": WORKSPACE_ID, "book": book_id},
    )
    assert len(chunks) == inst["lore_chunks_indexed"]
    assert all(bool(c["content_segmented"].strip()) for c in chunks)
    assert all(c["has_vec"] is True for c in chunks)
    first_meta = chunks[0]["metadata"] if isinstance(chunks[0]["metadata"], dict) else json.loads(chunks[0]["metadata"])
    assert first_meta["source"] == "lore_doc"
    assert first_meta["doc_id"] == f"prewriting_{kit_id}"
    assert first_meta["filename"] == "赛道开篇与节奏规范.md"

    # Verify planning_kits updated to instantiated
    kit_row = await store.fetch_one(
        "SELECT status, book_id, version FROM planning_kits WHERE id = :id",
        {"id": kit_id},
    )
    assert kit_row is not None
    assert kit_row["status"] == "instantiated"
    assert str(kit_row["book_id"]) == book_id
    assert int(kit_row["version"]) >= 2

    # Idempotency guard: re-instantiating the same kit returns 409 Conflict
    dup_res = await client.post(
        f"/api/v1/prewriting/blueprints/{kit_id}/instantiate",
        headers=headers,
        json={"branch_mode": "A_gold_first"},
    )
    assert dup_res.status_code == 409


@pytest.mark.asyncio
async def test_mcp_prewriting_tools_direct_and_registration():
    # Direct MCP tool call: generate_blueprint
    gen = await mcp_generate_blueprint(
        mode="spark_card",
        payload={
            "channel": "男频",
            "genre": "星际高武",
            "tags": ["机甲", "废土逆袭"],
            "world_index": 3,
            "protagonist_index": 0,
            "golden_finger_index": 2,
        },
        workspace_id=WORKSPACE_ID,
        user_id=USER_ID,
    )
    bp = BookBlueprint.model_validate(gen["blueprint"])
    assert bp.source_mode == "spark_card"
    kit_id = gen["kit_id"]

    # Direct MCP tool call: instantiate_book
    inst = await mcp_instantiate_book(
        kit_id=kit_id,
        branch_mode="A_gold_first",
        title_override="星舰废土破限者",
        author="MCP测试作者",
        workspace_id=WORKSPACE_ID,
        user_id=USER_ID,
    )
    assert inst["book_id"]
    assert inst["title"] == "星舰废土破限者"
    assert inst["branch_mode"] == "A_gold_first"
    assert inst["lore_chunks_indexed"] >= 1

    # Verify register_prewriting_tools wires both tools onto a mock MCP server
    registered: list[str] = []

    class _FakeMCPServer:
        def tool(self):
            def _decorator(fn):
                registered.append(fn.__name__)
                return fn

            return _decorator

    register_prewriting_tools(_FakeMCPServer())
    assert registered == ["generate_blueprint", "instantiate_book"]


@pytest.mark.asyncio
async def test_market_radar_diversified_mechanisms_and_regenerate(client, headers):
    # 1) Ingest non-trait ranking data -> verify zero "词条"/"审计" tropes & 3 distinct mechanism dimensions
    ingest_res = await client.post(
        "/api/v1/prewriting/ingest",
        headers=headers,
        json={
            "source_platform": "fanqie_male",
            "board_name": "科幻末世飙升榜",
            "items": [
                {
                    "rank": 1,
                    "title": "星穹堡垒：我在冰封纪元种田造舰",
                    "tags": ["科幻末世", "基建囤货", "系统"],
                    "heat_metric": {"label": "在读", "value": 210000},
                    "word_count": 380000,
                    "summary": "极寒降临，主角依靠折叠避难所把废土车队改造成移动要塞。",
                },
                {
                    "rank": 2,
                    "title": "深空回响：我能提前十分钟看见轨道轰炸",
                    "tags": ["科幻末世", "信息差", "求生"],
                    "heat_metric": {"label": "在读", "value": 165000},
                    "word_count": 290000,
                    "summary": "每次危机来临前十分钟，脑海都会收到来自轨道卫星的未来预警。",
                },
            ],
        },
    )
    assert ingest_res.status_code == 201, ingest_res.text
    ingest_body = ingest_res.json()
    kit_id = ingest_body["kit_id"]
    initial_insights = ingest_body["market_insights"]
    serialized_initial = json.dumps(initial_insights, ensure_ascii=False)
    assert "词条" not in serialized_initial
    assert "审计" not in serialized_initial

    initial_sparks = initial_insights["candidate_sparks"]
    assert len(initial_sparks) == 3
    initial_dims = {s["mechanism_dimension"] for s in initial_sparks}
    assert len(initial_dims) == 3
    initial_titles = [s["title"] for s in initial_sparks]

    # 2) Regenerate candidate sparks with focus_combo, exclude_titles, and avoid_tropes
    regen_res = await client.post(
        f"/api/v1/prewriting/kits/{kit_id}/ideas/regenerate",
        headers=headers,
        json={
            "focus_combo": "科幻末世 + 系统",
            "exclude_titles": initial_titles,
            "avoid_tropes": ["词条", "审计", "直播"],
        },
    )
    assert regen_res.status_code == 200, regen_res.text
    regen_body = regen_res.json()
    assert regen_body["kit_id"] == kit_id
    assert regen_body["focus_combo"] == "科幻末世 + 系统"
    assert regen_body["version"] == 2

    # Panels 1-3 MUST remain completely preserved
    new_insights = regen_body["market_insights"]
    assert new_insights["track_and_tags"] == initial_insights["track_and_tags"]
    assert new_insights["title_synopsis_formulas"] == initial_insights["title_synopsis_formulas"]
    assert new_insights["reader_pain_points"] == initial_insights["reader_pain_points"]

    # New 3 sparks cover 3 distinct mechanism dimensions, exclude old titles, honor focus_combo & avoid_tropes
    new_sparks = regen_body["candidate_sparks"]
    assert len(new_sparks) == 3
    assert len({s["mechanism_dimension"] for s in new_sparks}) == 3
    new_titles = [s["title"] for s in new_sparks]
    assert set(new_titles).isdisjoint(set(initial_titles))
    for sp in new_sparks:
        combined = json.dumps(sp, ensure_ascii=False)
        assert "词条" not in combined
        assert "审计" not in combined
        assert "直播" not in combined
        assert "科幻末世" in combined
        assert "系统" in combined

    # 3) Verify persisted in planning_kits and second regeneration produces yet another batch
    kit_res = await client.get(f"/api/v1/prewriting/kits/{kit_id}", headers=headers)
    assert kit_res.status_code == 200
    assert kit_res.json()["market_insights"]["candidate_sparks"] == new_sparks

    regen_res_2 = await client.post(
        f"/api/v1/prewriting/kits/{kit_id}/ideas/regenerate",
        headers=headers,
        json={
            "focus_combo": "科幻末世 + 系统",
            "exclude_titles": [*initial_titles, *new_titles],
        },
    )
    assert regen_res_2.status_code == 200
    third_titles = [s["title"] for s in regen_res_2.json()["candidate_sparks"]]
    assert set(third_titles).isdisjoint(set(new_titles))


@pytest.mark.asyncio
async def test_planning_kit_delete_guards_and_batch_cleanup(client, headers):
    store = get_store()

    # 1) Create and delete a draft planning kit directly
    draft_res = await client.post(
        "/api/v1/prewriting/ingest",
        headers=headers,
        json={
            "source_platform": "fanqie_male",
            "board_name": "测试草稿榜",
            "items": [{"rank": 1, "title": "测试样本", "tags": ["都市", "系统"], "summary": "test"}],
        },
    )
    assert draft_res.status_code == 201, draft_res.text
    draft_kit_id = draft_res.json()["kit_id"]

    del_draft = await client.delete(f"/api/v1/prewriting/kits/{draft_kit_id}", headers=headers)
    assert del_draft.status_code == 200, del_draft.text
    del_draft_body = del_draft.json()
    assert del_draft_body["kit_id"] == draft_kit_id
    assert del_draft_body["deleted"] is True
    assert del_draft_body["forced"] is False
    assert del_draft_body["unlinked_book_id"] is None

    get_deleted = await client.get(f"/api/v1/prewriting/kits/{draft_kit_id}", headers=headers)
    assert get_deleted.status_code == 404

    # 2) Create an instantiated kit linked to a real book
    gen_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "spark_card",
            "payload": {"channel": "男频", "genre": "都市脑洞", "tags": ["系统", "经营"]},
        },
    )
    assert gen_res.status_code == 201, gen_res.text
    inst_kit_id = gen_res.json()["kit_id"]

    inst_res = await client.post(
        f"/api/v1/prewriting/blueprints/{inst_kit_id}/instantiate",
        headers=headers,
        json={"branch_mode": "A_gold_first", "title_override": "安全删除验证新书", "author": "测试作者"},
    )
    assert inst_res.status_code == 201, inst_res.text
    book_id = inst_res.json()["book_id"]

    # Cross-workspace deletion must fail with 404 and leave kit intact
    other_headers = {
        "X-Workspace-ID": "00000000-0000-0000-0000-000000000999",
        "X-User-ID": USER_ID,
    }
    cross_del = await client.delete(
        f"/api/v1/prewriting/kits/{inst_kit_id}?force=true",
        headers=other_headers,
    )
    assert cross_del.status_code == 404
    still_there = await client.get(f"/api/v1/prewriting/kits/{inst_kit_id}", headers=headers)
    assert still_there.status_code == 200

    cross_batch = await client.post(
        "/api/v1/prewriting/kits/batch-delete",
        headers=other_headers,
        json={"kit_ids": [inst_kit_id], "force": True},
    )
    assert cross_batch.status_code == 200
    assert cross_batch.json()["deleted_count"] == 0
    assert inst_kit_id in cross_batch.json()["not_found_ids"]

    # Default DELETE on instantiated kit must return 409 Conflict
    blocked_del = await client.delete(f"/api/v1/prewriting/kits/{inst_kit_id}", headers=headers)
    assert blocked_del.status_code == 409
    assert "该档案已关联作品" in blocked_del.text

    # Force DELETE unlinks book_id and deletes planning kit while keeping books row intact
    force_del = await client.delete(
        f"/api/v1/prewriting/kits/{inst_kit_id}?force=true",
        headers=headers,
    )
    assert force_del.status_code == 200, force_del.text
    force_body = force_del.json()
    assert force_body["kit_id"] == inst_kit_id
    assert force_body["deleted"] is True
    assert force_body["forced"] is True
    assert force_body["unlinked_book_id"] == book_id

    kit_after = await client.get(f"/api/v1/prewriting/kits/{inst_kit_id}", headers=headers)
    assert kit_after.status_code == 404

    book_after = await store.fetch_one(
        "SELECT id, title FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": WORKSPACE_ID},
    )
    assert book_after is not None
    assert book_after["title"] == "安全删除验证新书"

    # 3) Batch delete cleans draft kits while skipping instantiated kits when force=false
    d1 = (
        await client.post(
            "/api/v1/prewriting/ingest",
            headers=headers,
            json={
                "source_platform": "qidian",
                "board_name": "重复测试1",
                "items": [{"rank": 1, "title": "书A", "tags": ["玄幻"], "summary": "a"}],
            },
        )
    ).json()["kit_id"]
    d2 = (
        await client.post(
            "/api/v1/prewriting/ingest",
            headers=headers,
            json={
                "source_platform": "qidian",
                "board_name": "重复测试2",
                "items": [{"rank": 1, "title": "书B", "tags": ["仙侠"], "summary": "b"}],
            },
        )
    ).json()["kit_id"]
    protected_kit_id = (
        await client.post(
            "/api/v1/prewriting/blueprints/generate",
            headers=headers,
            json={
                "mode": "spark_card",
                "payload": {"channel": "男频", "genre": "仙侠", "tags": ["炼器"]},
            },
        )
    ).json()["kit_id"]
    await client.post(
        f"/api/v1/prewriting/blueprints/{protected_kit_id}/instantiate",
        headers=headers,
        json={"branch_mode": "B_outline_first", "title_override": "批量跳过测试书", "author": "甲"},
    )

    batch_res = await client.post(
        "/api/v1/prewriting/kits/batch-delete",
        headers=headers,
        json={"kit_ids": [d1, d2, protected_kit_id], "force": False},
    )
    assert batch_res.status_code == 200, batch_res.text
    batch_body = batch_res.json()
    assert batch_body["deleted_count"] == 2
    assert set(batch_body["deleted_ids"]) == {d1, d2}
    assert batch_body["skipped_instantiated_ids"] == [protected_kit_id]
    assert (await client.get(f"/api/v1/prewriting/kits/{protected_kit_id}", headers=headers)).status_code == 200


@pytest.mark.asyncio
async def test_spark_card_dynamic_redraw_and_llm_fallback(client, headers, monkeypatch):
    from types import SimpleNamespace
    from app.plugins.skills.spark_card import maybe_draw_spark_grids_with_llm

    # 1) Endpoint /spark-cards/draw dynamically adapts to channel/genre/tags & avoids fixed "词条"/"审计面板" tropes
    req_common = {
        "channel": "女频",
        "genre": "古风权谋",
        "tags": ["重生布局", "信息差", "词条剥离"],
    }
    res_seed1 = await client.post(
        "/api/v1/prewriting/spark-cards/draw",
        headers=headers,
        json={**req_common, "seed": 1},
    )
    res_seed2 = await client.post(
        "/api/v1/prewriting/spark-cards/draw",
        headers=headers,
        json={**req_common, "seed": 2},
    )
    assert res_seed1.status_code == 200, res_seed1.text
    assert res_seed2.status_code == 200, res_seed2.text
    grids1 = res_seed1.json()
    grids2 = res_seed2.json()

    for grids in (grids1, grids2):
        assert len(grids["world_cards"]) == 9
        assert len(grids["protagonist_cards"]) == 9
        assert len(grids["golden_finger_cards"]) == 9
        body_no_req_tags = json.dumps(
            {
                "w": grids["world_cards"],
                "p": grids["protagonist_cards"],
                "g": grids["golden_finger_cards"],
            },
            ensure_ascii=False,
        )
        assert "词条" not in body_no_req_tags
        assert "审计面板" not in body_no_req_tags
        assert "古风权谋" in body_no_req_tags
        assert "重生布局" in body_no_req_tags

    w_titles_1 = [c["title"] for c in grids1["world_cards"]]
    w_titles_2 = [c["title"] for c in grids2["world_cards"]]
    gf_titles_1 = [c["title"] for c in grids1["golden_finger_cards"]]
    gf_titles_2 = [c["title"] for c in grids2["golden_finger_cards"]]
    assert (w_titles_1 != w_titles_2) or (gf_titles_1 != gf_titles_2)

    # 2) blueprints/generate with seed=1 -> redraw seed=2 -> finalize preserves drawn grid
    bp_draw = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={"mode": "spark_card", "payload": {**req_common, "seed": 2, "finalize": False}},
    )
    assert bp_draw.status_code == 201, bp_draw.text
    bp_body = bp_draw.json()
    kit_id = bp_body["kit_id"]
    assert [c["title"] for c in bp_body["spark_grids"]["world_cards"]] == w_titles_2

    bp_final = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "spark_card",
            "kit_id": kit_id,
            "payload": {
                **req_common,
                "seed": 3,  # even with a different seed param, finalize preserves the drawn grid on the kit
                "world_index": 2,
                "protagonist_index": 1,
                "golden_finger_index": 3,
                "finalize": True,
            },
        },
    )
    assert bp_final.status_code == 201, bp_final.text
    assert [c["title"] for c in bp_final.json()["spark_grids"]["world_cards"]] == w_titles_2
    assert w_titles_2[2][:4] in bp_final.json()["blueprint"]["title"]

    # 3) Live mode (llm_mock_mode=False + API key) parses LLM 3x9 JSON and avoids forbidden tropes
    monkeypatch.setattr(
        "app.plugins.skills.spark_card.get_settings",
        lambda: SimpleNamespace(llm_mock_mode=False, default_llm_api_key="sk-test-live"),
    )

    llm_payload = {
        "world_cards": [
            {
                "title": f"LLM定制古风世界{i}",
                "tagline": "锦衣夜行九重阙",
                "detail": f"围绕古风权谋的第{i}幕格局",
                "tags": ["古风权谋", "重生布局"],
            }
            for i in range(1, 10)
        ],
        "protagonist_cards": [
            {
                "name": f"沈第{i}",
                "title": f"LLM女强幕僚{i}",
                "persona": "冷静布局",
                "motivation": "重整宗族",
                "initial_crisis": "大婚前夜被栽赃",
                "tags": ["重生布局", "信息差"],
            }
            for i in range(1, 10)
        ],
        "golden_finger_cards": [
            {
                "title": f"LLM机制外挂{i}" if i != 9 else "禁忌词条面板",
                "mechanism": "提前半柱香看见对方底牌",
                "cost_or_limit": "每次推演折损三日精力",
                "growth_path": "局部先知 → 全局反制",
                "tags": ["信息差", "代价清晰"],
            }
            for i in range(1, 10)
        ],
    }

    async def _fake_llm_complete(messages, **kwargs):
        _ = (messages, kwargs)
        return json.dumps(llm_payload, ensure_ascii=False)

    monkeypatch.setattr("app.modules.llm_gateway.gateway.gateway.complete", _fake_llm_complete)
    llm_grids = await maybe_draw_spark_grids_with_llm(
        channel="女频",
        genre="古风权谋",
        tags=["重生布局", "信息差"],
        seed=5,
        llm_mock_mode=False,
    )
    assert len(llm_grids["world_cards"]) == 9
    assert llm_grids["world_cards"][0]["title"] == "LLM定制古风世界1"
    assert llm_grids["protagonist_cards"][0]["name"] == "沈第1"
    assert len(llm_grids["golden_finger_cards"]) == 9
    # Item 9 contained "词条", so it must have been filtered out and smoothly backfilled from local pool
    assert "词条" not in json.dumps(llm_grids, ensure_ascii=False)

    # 4) LLM error triggers smooth fallback to local multi-dimensional pool without raising
    async def _failing_llm_complete(messages, **kwargs):
        _ = (messages, kwargs)
        raise RuntimeError("simulated LLM timeout")

    monkeypatch.setattr("app.modules.llm_gateway.gateway.gateway.complete", _failing_llm_complete)
    fallback_grids = await maybe_draw_spark_grids_with_llm(
        channel="女频",
        genre="古风权谋",
        tags=["重生布局", "信息差"],
        seed=5,
        llm_mock_mode=False,
    )
    assert len(fallback_grids["world_cards"]) == 9
    assert len(fallback_grids["protagonist_cards"]) == 9
    assert len(fallback_grids["golden_finger_cards"]) == 9
    assert "词条" not in json.dumps(fallback_grids, ensure_ascii=False)



