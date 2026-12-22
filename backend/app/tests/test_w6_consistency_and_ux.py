"""W6 (M1–M4) comprehensive regression suite:
- M1: Redis Pub/Sub fallback, accurate deslop paragraph/snippet alignment, negation-parade tightening,
      relaxed unknown_entity_spike for ch<=2 / empty world bible, auto chapter title extraction
- M2: 01 timeline nested-JSON anti-recursion unwrap, snapshot+RAG resync API,
      timeline -> deadline countdown auto-reconciliation & stale cleanup
- M3: hard Markdown/divider/section sanitizer, prev-chapter tail continuity & secret_states boundary split,
      knowledge_leak sidecar prompt, 12-char N-gram cross-chapter repetition (skipping templates/short dialogue),
      8-char rewrite overlap guard & 60% parallel sentence structure detector
- M4: 3-way chapter-end hook options in wait_confirm, rolling L3 outline extend with scene_type,
      per-10-chapter / volume-end Checkpoint macro health audit
"""

import json
import pytest

from app.core.deps import get_store
from app.modules.ledger.models import FactSnapshot, normalize_snapshot_facts
from app.modules.ledger.reducer import apply_changes, parse_changes
from app.modules.pipeline.dag import (
    _extract_chapter_title,
    _extract_hook_options,
    sanitize_prose_markdown,
)
from app.modules.pipeline.deslop import (
    check_rewrite_overlap,
    scan_cross_chapter_repetition,
    scan_deslop,
    scan_parallel_sentence_paragraphs,
)
from app.modules.pipeline.gates import run_local_gates
from app.modules.pipeline.semantic import build_prompt as build_sidecar_prompt
from app.modules.rag.context_budget import (
    build_chapter_context,
    format_secret_boundaries,
)
from app.tests.conftest import USER_ID, WORKSPACE_ID
from app.workflows.stream_bus import publish_stream_event, subscribe_workflow_stream


# --- W6-M1 -------------------------------------------------------------------


@pytest.mark.asyncio
async def test_m1_stream_bus_gracefully_degrades_in_test_env():
    ok = await publish_stream_event("wf-test-1", "draft_delta", {"delta": "测试"})
    assert ok is False
    async with subscribe_workflow_stream("wf-test-1") as sub:
        assert sub is None


def test_m1_deslop_paragraph_index_and_negation_parade_tightening():
    text = (
        "第一段正常推进。\n\n"
        "走廊里没有风，没有灯光，只有潮湿的水渍味。\n\n"
        "他没有退路，没有援手，也没有半点犹豫，直接迎了上去。"
    )
    hits = scan_deslop(text)
    neg_hits = [h for h in hits if h.rule == "negation-parade"]
    # Dual sensory negation in paragraph 2 ("没有风，没有灯光") must NOT trigger negation-parade
    assert len(neg_hits) == 1
    assert neg_hits[0].paragraph_index == 2
    assert "\n" not in neg_hits[0].snippet
    assert "没有退路" in neg_hits[0].match_text


def test_m1_gates_relax_unknown_entity_spike_for_early_chapters():
    changes = [
        {"kind": "character_state_change", "character_id": f"NPC_{i}", "key_event": "登场"}
        for i in range(1, 20)
    ]
    draft = "这是一段长度超过五十个字的测试章节正文，用于验证前两章和空世界观下的门禁放宽逻辑是否生效。\n---CHANGES---\n" + json.dumps(
        changes, ensure_ascii=False
    )
    res_ch1 = run_local_gates(
        draft, known_entities={"陈默"}, chapter_num=1, world_bible_empty=True
    )
    assert res_ch1.passed is True
    assert not any(v["rule"] == "unknown_entity_spike" for v in res_ch1.violations)

    res_ch5 = run_local_gates(
        draft, known_entities={"陈默"}, chapter_num=5, world_bible_empty=False
    )
    assert res_ch5.passed is False
    spike = next(v for v in res_ch5.violations if v["rule"] == "unknown_entity_spike")
    assert spike["scope"] == "chapter"
    assert spike["paragraph_index"] == -1


def test_m1_auto_chapter_title_extraction():
    outline = "【章名：甩棍破局】\n场景一：刀哥上门逼债。\n场景二：反杀夺棍。"
    assert _extract_chapter_title(outline, "", 6) == "甩棍破局"
    assert _extract_chapter_title("第6章 暗巷截胡\n内容", "", 6) == "暗巷截胡"


# --- W6-M2 -------------------------------------------------------------------


def test_m2_timeline_anchor_unwraps_recursive_nested_json():
    nested_once = json.dumps(
        {"chapter_num": 1, "period": "2027年3月14日清晨6:17", "elapsed": "约三小时", "event": "重生反杀"},
        ensure_ascii=False,
    )
    nested_twice = json.dumps({"chapter_num": 1, "event": nested_once}, ensure_ascii=False)
    normalized = normalize_snapshot_facts({"timeline_anchor": nested_twice}, chapter_num=1)
    snap = FactSnapshot.model_validate(normalized)
    assert len(snap.timeline) == 1
    assert snap.timeline[0].period == "2027年3月14日清晨6:17"
    assert snap.timeline[0].event == "重生反杀"
    assert not snap.timeline[0].event.startswith("{")


def test_m2_timeline_advance_auto_reconciles_deadlines():
    prev = FactSnapshot.model_validate(
        {
            "conflict_progress": {
                "刀哥讨债": {"status": "open", "progress_event": "逼债"},
            },
            "deadline_constraints": {
                "灵气潮汐降临": {
                    "status": "active",
                    "trigger": "72小时后降临",
                    "due_at": "剩余 71 小时 42 分",
                    "overdue": False,
                },
                "青狼九点半来人": {
                    "status": "active",
                    "trigger": "青狼武道馆派人",
                    "due_at": "剩余 1 小时",
                    "overdue": False,
                },
                "刀哥讨债期限": {
                    "status": "active",
                    "trigger": "刀哥讨债截止",
                    "due_at": "剩余 24 小时",
                    "overdue": False,
                },
            },
        }
    )
    changes = parse_changes(
        json.dumps(
            [
                {
                    "kind": "time_advance",
                    "chapter_num": 2,
                    "period": "2027年3月14日上午11:30",
                    "elapsed": "约2小时",
                    "event": "反制青狼外围",
                },
                {
                    "kind": "conflict_progress",
                    "conflict_id": "刀哥讨债",
                    "status": "resolved",
                    "progress_event": "债务结清",
                },
            ],
            ensure_ascii=False,
        )
    )
    nxt = apply_changes(prev, changes, chapter_num=2)
    assert nxt.deadline_constraints["灵气潮汐降临"].due_at == "剩余 69 小时 42 分"
    assert nxt.deadline_constraints["灵气潮汐降临"].status == "active"
    assert nxt.deadline_constraints["青狼九点半来人"].status == "expired"
    assert nxt.deadline_constraints["青狼九点半来人"].overdue is True
    assert nxt.deadline_constraints["刀哥讨债期限"].status == "expired"
    assert nxt.deadline_constraints["刀哥讨债期限"].overdue is False


@pytest.mark.asyncio
async def test_m2_resync_snapshot_and_rag_chunks_from_prose(client, headers, seeded_book):
    store = get_store()
    await store.execute(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, word_count, created_by) "
        "VALUES (:ws, :book, 1, '初章', :c1, 'published', true, 40, :uid), "
        "       (:ws, :book, 2, '第2章', :c2, 'draft', false, 10, :uid)",
        {
            "ws": WORKSPACE_ID,
            "book": seeded_book,
            "c1": "陈默修订后的正文：他带着新收据来到城南旧货市场，甩棍换成了精钢短棍。",
            "c2": "第二章草稿。",
            "uid": USER_ID,
        },
    )
    await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, created_by) "
        "VALUES (:ws, :book, 1, '{}'::jsonb, true, :uid), "
        "       (:ws, :book, 2, '{}'::jsonb, false, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )

    resp = await client.post(
        f"/api/v1/books/{seeded_book}/chapters/1/snapshot/resync",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["is_dirty"] is False
    assert body["reindexed_chunks"] >= 1
    assert body["downstream_dirty_count"] == 1
    assert body["facts"]["location_states"]["当前地点"]["status"] == "城南旧货市场"

    ch2_snap = await store.fetch_one(
        "SELECT is_dirty FROM fact_snapshots WHERE book_id = :b AND chapter_num = 2",
        {"b": seeded_book},
    )
    assert ch2_snap is not None and ch2_snap["is_dirty"] is True


# --- W6-M3 -------------------------------------------------------------------


def test_m3_hard_markdown_divider_and_section_sanitizer():
    dirty = (
        "### 一\n"
        "**陈默**站在走廊尽头，盯着暗处的**甩棍**。\n"
        "---\n"
        "**二**\n"
        "## 暗巷对峙\n"
        "他按下声控灯开关，*空气*瞬间安静下来。\n"
        "***\n"
        "（三）\n"
        "门外传来刹车声。"
    )
    cleaned = sanitize_prose_markdown(dirty)
    assert "---" not in cleaned
    assert "***" not in cleaned
    assert "**" not in cleaned
    assert "###" not in cleaned
    assert "##" not in cleaned
    assert "（三）" not in cleaned
    assert "陈默站在走廊尽头，盯着暗处的甩棍。" in cleaned
    assert "门外传来刹车声。" in cleaned


def test_m3_tail_continuity_and_secret_boundary_split_and_knowledge_leak():
    snap = FactSnapshot.model_validate(
        {
            "character_states": {
                "陈默": {"realm": "普通人", "key_event": "重生觉醒规则残响面板", "psychological": "冷静"},
                "张彪": {"realm": "低阶武者", "psychological": "昏迷"},
            },
            "character_locations": {
                "刀哥": {"origin": "402室", "current": "逃走", "destination": "城中村外"},
            },
            "location_states": {"当前地点": {"status": "幸福里7号楼402室"}},
            "secret_states": {
                "陈默重生": {"known_by": [], "status": "hidden", "method": "只有陈默自己知道三天后灵气降临"},
                "青狼招人": {"known_by": ["刀哥", "周铁山"], "status": "revealed", "method": "地下武道馆公开名额"},
            },
        }
    )
    boundary = format_secret_boundaries(snap)
    assert "主角独知底牌" in boundary and "陈默重生" in boundary
    assert "公开 / 配角已知信息" in boundary and "青狼招人" in boundary

    bundle = build_chapter_context(
        style_preset="fierce_action",
        chapter_outline="第2章细纲",
        previous_snapshot=snap,
        active_loops=[],
        rag_hits=[],
        previous_tail="楼下刺耳的刹车声响起，陈默握紧甩棍站在窗边，倒计时停在71:41:59。",
    )
    rendered = bundle.render()
    assert "上章尾段硬衔接" in rendered
    assert "刀哥 → 已离场去向：城中村外" in rendered
    assert "信息差边界" in rendered

    sidecar_msgs = build_sidecar_prompt("配角突然笑着说：你重生的吧？", boundary)
    assert "knowledge_leak" in sidecar_msgs[0]["content"]


def test_m3_cross_chapter_12char_ngram_skips_templates_and_short_dialogue():
    prev = [
        "规则残响面板闪过灵气潮汐倒计时，他冷哼道：“你找死！”"
        "走廊尽头那盏接触不良的声控灯突然滋啦闪烁了两下彻底熄灭。"
    ]
    # Template words + short dialogue must NOT trigger false positive
    clean_cur = "规则残响面板再次提示灵气潮汐倒计时，门外有人喊道：“你找死！”"
    assert scan_cross_chapter_repetition(clean_cur, prev, ngram=12) == []

    # Verbatim >=12-char prose copy MUST trigger cross-chapter-repetition
    copied_cur = "他退后一步，走廊尽头那盏接触不良的声控灯突然滋啦闪烁了两下彻底熄灭。"
    rep_hits = scan_cross_chapter_repetition(copied_cur, prev, ngram=12)
    assert len(rep_hits) == 1
    assert rep_hits[0].rule == "cross-chapter-repetition"


def test_m3_rewrite_overlap_and_parallel_paragraph_guards():
    ov_bad = check_rewrite_overlap(
        "他站在窗边冷冷盯着楼下停稳的黑色越野车",
        "陈默站在窗边冷冷盯着楼下停稳的黑色越野车",
        max_consecutive=8,
    )
    assert ov_bad["passed"] is False and ov_bad["actual_overlap"] > 8

    ov_ok = check_rewrite_overlap(
        "空气仿佛凝固了一般让人喘不过气",
        "屋里静得只剩急促的呼吸声",
        max_consecutive=8,
    )
    assert ov_ok["passed"] is True

    parallel_para = "他抬起手推开木门。他抬起脚迈过门槛。他抬起眼扫过走廊。他抬起棍挡在胸前。"
    p_hits = scan_parallel_sentence_paragraphs(parallel_para, ratio_threshold=0.6)
    assert len(p_hits) == 1
    assert p_hits[0].rule == "parallel-sentence-structure"


# --- W6-M4 -------------------------------------------------------------------


def test_m4_extract_three_hook_options():
    outline = (
        "【章名：夜探旧巷】\n"
        "场景一：摸清接头点。\n"
        "【章尾钩子候选】\n"
        "1. [新危机] 巷口突然亮起三辆黑色越野车的远光灯，彻底封死退路。\n"
        "2. [信息反转] 收据背面遇热显字，真正的买主竟是医院主治医师。\n"
        "3. [倒计时] 妹妹抢救室突然亮起红灯，手术缴费死线提前到今晚零点。\n"
    )
    clean_outline, hooks = _extract_hook_options(outline, 3)
    assert "【章尾钩子候选】" not in clean_outline
    assert len(hooks) == 3
    assert [h["direction"] for h in hooks] == ["新危机", "信息反转", "倒计时"]
    assert "医院主治医师" in hooks[1]["text"]


@pytest.mark.asyncio
async def test_m4_extend_outline_and_checkpoint_macro_audit(client, headers, seeded_book):
    store = get_store()
    # Seed 11 chapters with an unbalanced scene_type distribution + an overdue open loop (>10 chapters)
    for num in range(1, 12):
        await store.execute(
            "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, word_count, scene_type, created_by) "
            "VALUES (:ws, :book, :num, :title, '正文内容', 'published', true, 1200, :st, :uid)",
            {
                "ws": WORKSPACE_ID,
                "book": seeded_book,
                "num": num,
                "title": f"测试第{num}章",
                "st": "压迫蓄力" if num <= 9 else "换图过渡",
                "uid": USER_ID,
            },
        )
    await store.execute(
        "INSERT INTO open_loops (workspace_id, book_id, code, title, status, opened_chapter, created_by) "
        "VALUES (:ws, :book, 'F_OLD', '十章前埋下的神秘旧钥匙', 'open', 1, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )
    await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, created_by) "
        "VALUES (:ws, :book, 11, '{}'::jsonb, false, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )

    # 1. Rolling L3 outline extend (+10 chapters with scene_type)
    ext_resp = await client.post(
        f"/api/v1/books/{seeded_book}/outline/chapters/extend",
        headers=headers,
        json={"batch_size": 10},
    )
    assert ext_resp.status_code == 200, ext_resp.text
    ext = ext_resp.json()
    assert ext["generated_count"] == 10
    assert ext["chapter_start"] == 12 and ext["chapter_end"] == 21
    assert all(ch["scene_type"] in {"压迫蓄力", "信息差反转", "爽点兑现", "换图过渡"} for ch in ext["chapters"])

    # 2. Macro Checkpoint audit catches overdue loop & unbalanced scene distribution
    cp_resp = await client.post(
        f"/api/v1/books/{seeded_book}/outline/checkpoint",
        headers=headers,
        json={"window_size": 10},
    )
    assert cp_resp.status_code == 200, cp_resp.text
    cp = cp_resp.json()
    assert cp["latest_chapter_num"] == 11
    assert len(cp["overdue_loops"]) == 1
    assert cp["overdue_loops"][0]["code"] == "F_OLD"
    assert cp["overdue_loops"][0]["age_chapters"] == 10
    assert any("压迫蓄力" in w for w in cp["pacing_warnings"])
    assert cp["persisted_to_volume"] is True
    assert "阶段卷摘要" in cp["stage_summary"]
