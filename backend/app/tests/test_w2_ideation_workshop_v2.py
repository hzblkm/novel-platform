"""Acceptance tests for Ideation Workshop v2 (Forge Remix slots/recipes, Spark Card multi-dim/locking, Radar direct customization)."""

import json
from types import SimpleNamespace

import pytest

from app.core.deps import get_store
from app.modules.prewriting.schemas import BookBlueprint
from app.plugins.skills.forge_remix import run_forge_remix_blueprint
from app.plugins.skills.spark_card import maybe_draw_spark_grids_with_llm
from app.tests.conftest import USER_ID


@pytest.mark.asyncio
async def test_remix_candidates_aggregation_filters_and_workspace_isolation(client, headers):
    # 1) Create a single_deconstruct archive (with style fingerprint)
    dec_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "single_deconstruct",
            "payload": {
                "benchmark_title": "九幽守棺人样章",
                "genre": "民俗仙侠",
                "tags": ["民俗", "悬疑反转"],
                "sample_text": (
                    "暴雨砸在义庄青瓦上，沈砚紧扣凿柄。\n"
                    "“子时前钉不死这口活棺，今夜你替它躺进去！”执事冷笑甩门。\n"
                    "墨线崩直，棺盖骤然剧震。\n"
                ),
            },
        },
    )
    assert dec_res.status_code == 201, dec_res.text
    dec_kit_id = dec_res.json()["kit_id"]

    # 2) Create a market_radar ingest archive with 2 rank items
    radar_res = await client.post(
        "/api/v1/prewriting/ingest",
        headers=headers,
        json={
            "source_platform": "番茄小说",
            "board_name": "科幻末世飙升榜",
            "items": [
                {
                    "rank": 1,
                    "title": "冰封堡垒：从改装废土列车开始",
                    "tags": ["科幻末世", "基建囤货"],
                    "heat_metric": {"label": "在读", "value": 240000},
                    "word_count": 410000,
                    "summary": "极寒末世，主角把废弃重载列车改造成移动基地。",
                },
                {
                    "rank": 2,
                    "title": "深空预警：我能提前十分钟看见轨道打击",
                    "tags": ["科幻末世", "信息差"],
                    "heat_metric": {"label": "在读", "value": 150000},
                    "word_count": 290000,
                    "summary": "靠轨道卫星提前十分钟传回未来警报逆天改命。",
                },
            ],
        },
    )
    assert radar_res.status_code == 201, radar_res.text
    radar_kit_id = radar_res.json()["kit_id"]

    # 3) Create a spark_card blueprint archive
    spark_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "spark_card",
            "payload": {
                "channel": "女频",
                "genre": "古风权谋",
                "tags": ["重生布局", "强强联手"],
                "title": "朱墙暗阁：嫡女重生掀翻朝局",
            },
        },
    )
    assert spark_res.status_code == 201, spark_res.text
    spark_kit_id = spark_res.json()["kit_id"]

    # Aggregate all 3 source types
    all_res = await client.get("/api/v1/prewriting/remix-candidates", headers=headers)
    assert all_res.status_code == 200, all_res.text
    all_items = all_res.json()
    source_types = {it["source_type"] for it in all_items}
    assert source_types == {"deconstruct", "rank_item", "blueprint"}

    dec_cand = next(it for it in all_items if it["kit_id"] == dec_kit_id and it["source_type"] == "deconstruct")
    assert dec_cand["has_style_fingerprint"] is True

    rank_cands = [it for it in all_items if it["kit_id"] == radar_kit_id and it["source_type"] == "rank_item"]
    assert len(rank_cands) == 2
    assert rank_cands[0]["candidate_id"].startswith(f"{radar_kit_id}#rank")
    assert rank_cands[0]["heat_label"] == "24万在读"

    bp_cand = next(it for it in all_items if it["kit_id"] == spark_kit_id and it["source_type"] == "blueprint")
    assert bp_cand["title"] == "朱墙暗阁：嫡女重生掀翻朝局"

    # Source filter + search query + tag filter
    only_rank = await client.get(
        "/api/v1/prewriting/remix-candidates?source=rank_item&q=列车",
        headers=headers,
    )
    assert only_rank.status_code == 200
    assert len(only_rank.json()) == 1
    assert only_rank.json()[0]["title"] == "冰封堡垒：从改装废土列车开始"

    by_tag = await client.get(
        "/api/v1/prewriting/remix-candidates?tag=重生布局",
        headers=headers,
    )
    assert by_tag.status_code == 200
    assert any(it["kit_id"] == spark_kit_id for it in by_tag.json())

    # Cross-workspace isolation
    other_headers = {
        "X-Workspace-ID": "00000000-0000-0000-0000-000000000999",
        "X-User-ID": USER_ID,
    }
    other_res = await client.get("/api/v1/prewriting/remix-candidates", headers=other_headers)
    assert other_res.status_code == 200
    assert other_res.json() == []


@pytest.mark.asyncio
async def test_forge_remix_slots_element_recipe_collision_and_llm(client, headers, monkeypatch):
    # Create a deconstruct kit with distinctive style & protagonist
    dec_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "single_deconstruct",
            "payload": {
                "benchmark_title": "边军孤狼",
                "genre": "历史权谋",
                "tags": ["铁血边军", "智商在线"],
                "sample_text": "风雪如刀。周烬按住刀柄，目光扫过城墙暗哨。“开闸！”一声厉喝震落积雪。",
            },
        },
    )
    assert dec_res.status_code == 201, dec_res.text
    dec_kit_id = dec_res.json()["kit_id"]
    dec_style = dec_res.json()["extracted_style"]

    # Mix kit slot (protagonist + style, 40%) and inline slot (world + golden_finger, 60%)
    remix_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "forge_remix",
            "payload": {
                "title": "风雪星轨：边卒的时空商路",
                "genre": "历史科幻微创新",
                "slots": [
                    {
                        "type": "kit",
                        "kit_id": dec_kit_id,
                        "weight": 40,
                        "elements": ["protagonist", "style"],
                    },
                    {
                        "type": "inline",
                        "title": "双界时空行囊",
                        "genre": "科幻末世",
                        "tags": ["双穿门", "基建囤货"],
                        "summary": "随身静滞空间跨界搬运战略物资并加速奇珍温养",
                        "golden_finger": {
                            "name": "双界行囊枢纽",
                            "mechanism": "打通边疆古关与未来废土的双界物资通道",
                            "cost_or_limit": "每次跨界需消耗等量军功气运并有十二时辰冷却",
                            "growth_path": "单兵暗格 → 军需仓库 → 跨界要塞",
                        },
                        "weight": 60,
                        "elements": ["world", "golden_finger", "pacing"],
                    },
                ],
                "anti_collision_rules": ["世界观命名 100% 原创去重", "金手指绑定双界冷却上限"],
            },
        },
    )
    assert remix_res.status_code == 201, remix_res.text
    body = remix_res.json()
    bp = BookBlueprint.model_validate(body["blueprint"])
    notes = body["deconstruction_notes"]

    # Both `recipe` (frontend) and `remix_recipe` (legacy) must be populated
    assert len(notes["recipe"]) == 2
    assert len(notes["remix_recipe"]) == 2
    assert notes["element_mapping"]["protagonist"]["source_kit_id"] == dec_kit_id
    assert notes["element_mapping"]["golden_finger"]["source_title"] == "双界时空行囊"
    assert notes["element_mapping"]["world"]["source_title"] == "双界时空行囊"
    # Style profile must derive exclusively from the "style"-assigned kit slot
    assert abs(bp.style_profile["avg_sentence_length"] - float(dec_style["avg_sentence_length"])) < 0.05
    # Golden finger came from slot 2 (not hardcoded slot 1)
    assert bp.golden_finger["name"] == "双界行囊枢纽"
    # Low collision risk across distinct genres
    assert notes["collision_report"]["overall_risk"] == "low"

    # High collision risk detection when two inline sources share nearly identical tags
    high_col_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "forge_remix",
            "payload": {
                "slots": [
                    {
                        "type": "inline",
                        "title": "高武雷帝A",
                        "genre": "都市高武",
                        "tags": ["都市高武", "杀伐果断", "升级"],
                        "summary": "都市高武杀伐果断极速升级",
                        "weight": 50,
                        "elements": ["world", "protagonist"],
                    },
                    {
                        "type": "inline",
                        "title": "高武雷帝B",
                        "genre": "都市高武",
                        "tags": ["都市高武", "杀伐果断", "升级"],
                        "summary": "都市高武杀伐果断极速升级",
                        "weight": 50,
                        "elements": ["golden_finger", "pacing"],
                    },
                ]
            },
        },
    )
    assert high_col_res.status_code == 201, high_col_res.text
    col_report = high_col_res.json()["deconstruction_notes"]["collision_report"]
    assert col_report["overall_risk"] == "high"
    assert len(col_report["warnings"]) >= 1

    # Cross-workspace kit reference in slots must return 404 (between two real workspaces)
    other_ws = "00000000-0000-0000-0000-000000000999"
    await get_store().execute(
        "INSERT INTO workspaces (id, name, slug, owner_id, created_by) "
        "VALUES (:id, 'other-ws', 'other-ws-999', :uid, :uid) ON CONFLICT (id) DO NOTHING",
        {"id": other_ws, "uid": USER_ID},
    )
    other_headers = {
        "X-Workspace-ID": other_ws,
        "X-User-ID": USER_ID,
    }
    cross_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=other_headers,
        json={
            "mode": "forge_remix",
            "payload": {
                "slots": [
                    {"type": "kit", "kit_id": dec_kit_id, "weight": 50, "elements": ["protagonist"]},
                    {"type": "inline", "title": "其他书", "weight": 50, "elements": ["golden_finger"]},
                ]
            },
        },
    )
    assert cross_res.status_code == 404

    # Direct unit test of LIVE LLM fusion + fallback on failure
    monkeypatch.setattr(
        "app.plugins.skills.forge_remix.get_settings",
        lambda: SimpleNamespace(llm_mock_mode=False, default_llm_api_key="sk-live-forge"),
    )

    async def _fake_forge_llm(messages, **kwargs):
        _ = (messages, kwargs)
        return json.dumps(
            {
                "title": "星关雪刃：我的双界军需库",
                "synopsis": "边关风雪中，季渊意外开启双界军需枢纽，以现代工业物资撬动古关战局。",
                "opening_hook": "第1章断粮绝境开闸；第2章以星际滤水与合金箭反杀敌骑；第3章反控监军粮道。",
                "protagonist": {
                    "name": "陆昭",
                    "persona_tags": ["铁血冷静", "算无遗策"],
                    "core_motivation": "护住边关三万戍卒并清算朝堂卖国权臣",
                    "initial_situation": "大雪封山粮尽援绝，监军却下令放弃外城",
                },
                "golden_finger": {
                    "name": "双界军需枢纽",
                    "mechanism": "以古关战功印记兑换异界高精工造物",
                    "cost_or_limit": "每次兑换须消耗实战胜绩且单日限重一吨",
                    "growth_path": "冷兵改良 → 城防机械 → 跨界机动兵团",
                },
            },
            ensure_ascii=False,
        )

    monkeypatch.setattr("app.modules.llm_gateway.gateway.gateway.complete", _fake_forge_llm)
    llm_bp, _, _ = await run_forge_remix_blueprint(
        "kit_live_1",
        payload={
            "slots": [
                {"type": "inline", "title": "边军甲", "genre": "历史", "tags": ["边军"], "weight": 50, "elements": ["protagonist"]},
                {"type": "inline", "title": "星舰乙", "genre": "科幻", "tags": ["双穿"], "weight": 50, "elements": ["golden_finger"]},
            ]
        },
        llm_mock_mode=False,
    )
    assert llm_bp.title == "星关雪刃：我的双界军需库"
    assert llm_bp.protagonist["name"] == "陆昭"
    assert llm_bp.golden_finger["name"] == "双界军需枢纽"

    async def _failing_forge_llm(messages, **kwargs):
        _ = (messages, kwargs)
        raise RuntimeError("simulated forge timeout")

    monkeypatch.setattr("app.modules.llm_gateway.gateway.gateway.complete", _failing_forge_llm)
    fb_bp, _, _ = await run_forge_remix_blueprint(
        "kit_live_2",
        payload={
            "slots": [
                {"type": "inline", "title": "边军甲", "genre": "历史", "tags": ["边军"], "weight": 50, "elements": ["protagonist"]},
                {"type": "inline", "title": "星舰乙", "genre": "科幻", "tags": ["双穿"], "weight": 50, "elements": ["golden_finger"]},
            ]
        },
        llm_mock_mode=False,
    )
    assert fb_bp.title.startswith("熔炉新纪：")


@pytest.mark.asyncio
async def test_spark_card_multi_dimensions_locked_redraw_and_selections_blueprint(client, headers, monkeypatch):
    # 1) Default dimensions adapt to channel: male -> conflict+nemesis; female -> conflict+relationship
    male_res = await client.post(
        "/api/v1/prewriting/spark-cards/draw",
        headers=headers,
        json={"channel": "男频", "genre": "都市高武", "tags": ["杀伐果断", "信息差"], "seed": 1},
    )
    assert male_res.status_code == 200, male_res.text
    male = male_res.json()
    assert male["dimensions"] == ["world", "protagonist", "golden_finger", "conflict", "nemesis"]
    assert len(male["extra_grids"]["conflict_cards"]) == 9
    assert len(male["extra_grids"]["nemesis_cards"]) == 9

    female_res = await client.post(
        "/api/v1/prewriting/spark-cards/draw",
        headers=headers,
        json={"channel": "女频", "genre": "古风权谋", "tags": ["重生布局", "双强"], "seed": 1},
    )
    assert female_res.status_code == 200, female_res.text
    female = female_res.json()
    assert female["dimensions"] == ["world", "protagonist", "golden_finger", "conflict", "relationship"]
    assert len(female["extra_grids"]["conflict_cards"]) == 9
    assert len(female["extra_grids"]["relationship_cards"]) == 9

    # 2) Lock a golden_finger card at index=2 and redraw with seed=2 & seed=3
    locked_gf = dict(male["golden_finger_cards"][2])
    locked_gf["index"] = 2
    redraw_2 = await client.post(
        "/api/v1/prewriting/spark-cards/draw",
        headers=headers,
        json={
            "channel": "男频",
            "genre": "都市高武",
            "tags": ["杀伐果断", "信息差"],
            "seed": 2,
            "dimensions": ["world", "protagonist", "golden_finger", "conflict", "nemesis", "rhythm"],
            "locked": {"golden_finger": [locked_gf]},
        },
    )
    assert redraw_2.status_code == 200, redraw_2.text
    r2 = redraw_2.json()
    assert len(r2["extra_grids"]["rhythm_cards"]) == 9
    assert r2["golden_finger_cards"][2]["title"] == locked_gf["title"]
    assert r2["golden_finger_cards"][2].get("locked") is True
    # No duplicate titles within the 9 golden finger cards
    gf_titles_2 = [c["title"] for c in r2["golden_finger_cards"]]
    assert len(set(gf_titles_2)) == 9

    redraw_3 = await client.post(
        "/api/v1/prewriting/spark-cards/draw",
        headers=headers,
        json={
            "channel": "男频",
            "genre": "都市高武",
            "tags": ["杀伐果断", "信息差"],
            "seed": 3,
            "dimensions": ["world", "protagonist", "golden_finger", "conflict", "nemesis", "rhythm"],
            "locked": {"golden_finger": [locked_gf]},
        },
    )
    assert redraw_3.status_code == 200
    r3 = redraw_3.json()
    assert r3["golden_finger_cards"][2]["title"] == locked_gf["title"]
    assert [c["title"] for c in r3["golden_finger_cards"]] != gf_titles_2

    # 3) Synthesize blueprint using multi-dimension selections & passed spark_grids + extra_grids
    chosen_conflict = r2["extra_grids"]["conflict_cards"][0]
    chosen_nemesis = r2["extra_grids"]["nemesis_cards"][1]
    chosen_rhythm = r2["extra_grids"]["rhythm_cards"][0]

    gen_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "spark_card",
            "payload": {
                "channel": "男频",
                "genre": "都市高武",
                "tags": ["杀伐果断", "信息差"],
                "dimensions": r2["dimensions"],
                "spark_grids": {
                    "world_cards": r2["world_cards"],
                    "protagonist_cards": r2["protagonist_cards"],
                    "golden_finger_cards": r2["golden_finger_cards"],
                },
                "extra_grids": r2["extra_grids"],
                "selections": {
                    "world": 1,
                    "protagonist": 2,
                    "golden_finger": 2,
                    "conflict": 0,
                    "nemesis": 1,
                    "rhythm": 0,
                },
            },
        },
    )
    assert gen_res.status_code == 201, gen_res.text
    bp = BookBlueprint.model_validate(gen_res.json()["blueprint"])
    assert chosen_conflict["title"] in bp.synopsis
    assert chosen_conflict["title"] in bp.opening_hook
    assert any(chosen_nemesis["name"] in hc["rule"] for hc in bp.hard_constraints)
    assert any(chosen_nemesis["name"] in sc["question"] for sc in bp.socratic_checks)
    assert chosen_rhythm["title"] in str(bp.style_profile.get("pacing_curve") or "")

    # 4) LIVE LLM receives locked anchor card in prompt and preserves it on success & fallback
    monkeypatch.setattr(
        "app.plugins.skills.spark_card.get_settings",
        lambda: SimpleNamespace(llm_mock_mode=False, default_llm_api_key="sk-live-spark"),
    )
    captured_prompts: list[str] = []

    async def _fake_spark_llm(messages, **kwargs):
        _ = kwargs
        captured_prompts.append(messages[-1]["content"])
        return json.dumps(
            {
                "world_cards": [{"title": f"锚点联动世界{i}", "tagline": "强冲突", "detail": "详情", "tags": ["高武"]} for i in range(1, 10)],
                "protagonist_cards": [{"name": f"陆{i}", "title": f"锚点主角{i}", "persona": "冷静", "motivation": "破局", "initial_crisis": "绝境", "tags": ["高武"]} for i in range(1, 10)],
                "golden_finger_cards": [{"title": f"新机制{i}", "mechanism": "机制", "cost_or_limit": "代价", "growth_path": "进阶", "tags": ["机制"]} for i in range(1, 10)],
                "conflict_cards": [{"title": f"核心冲突{i}", "premise": "前提", "stakes": "筹码", "first_arc_goal": "目标", "tags": ["冲突"]} for i in range(1, 10)],
            },
            ensure_ascii=False,
        )

    monkeypatch.setattr("app.modules.llm_gateway.gateway.gateway.complete", _fake_spark_llm)
    llm_grids = await maybe_draw_spark_grids_with_llm(
        channel="男频",
        genre="都市高武",
        tags=["信息差"],
        seed=9,
        dimensions=["world", "protagonist", "golden_finger", "conflict"],
        locked={"golden_finger": [locked_gf]},
        llm_mock_mode=False,
    )
    assert captured_prompts and locked_gf["title"] in captured_prompts[0]
    assert llm_grids["golden_finger_cards"][2]["title"] == locked_gf["title"]
    assert llm_grids["conflict_cards"][0]["title"] == "核心冲突1"

    async def _failing_spark_llm(messages, **kwargs):
        _ = (messages, kwargs)
        raise RuntimeError("spark llm error")

    monkeypatch.setattr("app.modules.llm_gateway.gateway.gateway.complete", _failing_spark_llm)
    fb_grids = await maybe_draw_spark_grids_with_llm(
        channel="男频",
        genre="都市高武",
        tags=["信息差"],
        seed=9,
        dimensions=["world", "protagonist", "golden_finger", "conflict"],
        locked={"golden_finger": [locked_gf]},
        llm_mock_mode=False,
    )
    assert fb_grids["golden_finger_cards"][2]["title"] == locked_gf["title"]
    assert len(fb_grids["conflict_cards"]) == 9


@pytest.mark.asyncio
async def test_market_radar_direct_candidate_index_overrides_and_extra_constraints(client, headers):
    ingest_res = await client.post(
        "/api/v1/prewriting/ingest",
        headers=headers,
        json={
            "source_platform": "番茄小说",
            "board_name": "规则怪谈新书榜",
            "items": [
                {
                    "rank": 1,
                    "title": "午夜公交守则：我把鬼怪告上法庭",
                    "tags": ["规则怪谈", "智斗", "反套路"],
                    "heat_metric": {"label": "在读", "value": 190000},
                    "word_count": 320000,
                    "summary": "利用怪谈条款漏洞反向约束怪谈主宰。",
                }
            ],
        },
    )
    assert ingest_res.status_code == 201, ingest_res.text
    kit_id = ingest_res.json()["kit_id"]
    sparks = ingest_res.json()["market_insights"]["candidate_sparks"]
    assert len(sparks) == 3

    gen_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "market_radar",
            "kit_id": kit_id,
            "payload": {
                "candidate_index": 2,
                "title": "规则悖论：我用等价契约收编怪谈城",
                "golden_finger": "等价违约天平：只要敌方违反自定规则即可冻结其权柄并转移筹码",
                "opening_hook": "第1章在末班车上抓住无头司机违规瞬间反手签契；第2章拿捏整条线路权限。",
                "logline": "当规则怪谈降临全城，主角靠精准卡条款漏洞把恐怖副本变成自家资产。",
                "focus_combo": "规则怪谈 + 等价契约",
                "tags": ["规则怪谈", "等价契约", "智商在线"],
                "extra_constraints": [
                    "前 3 章禁止出现无脑圣母放过害人队友桥段",
                    "主角每次卡规则漏洞必须写明双方等价筹码边界",
                ],
            },
        },
    )
    assert gen_res.status_code == 201, gen_res.text
    body = gen_res.json()
    bp = BookBlueprint.model_validate(body["blueprint"])
    notes = body["deconstruction_notes"]

    assert notes["selected_candidate_index"] == 2
    assert bp.title == "规则悖论：我用等价契约收编怪谈城"
    assert bp.golden_finger["name"] == "等价违约天平"
    assert "冻结其权柄" in bp.golden_finger["mechanism"]
    assert "末班车上抓住无头司机" in bp.opening_hook
    assert "规则怪谈 + 等价契约" in bp.synopsis
    assert any("禁止出现无脑圣母" in hc["rule"] for hc in bp.hard_constraints)
    assert any("双方等价筹码边界" in hc["rule"] for hc in bp.hard_constraints)
