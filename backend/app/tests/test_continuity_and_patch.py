"""Unit and API tests for zero-LLM continuity checks and bounded local patch."""

from __future__ import annotations

import json
import pytest

from app.core.errors import ApiError
from app.modules.ledger.models import CharacterState, FactSnapshot, ItemState, OathState
from app.modules.pipeline.continuity import (
    extract_bounded_window,
    scan_continuity,
)
from app.modules.pipeline.patch import generate_local_patch


def _make_ch6_snapshot() -> FactSnapshot:
    return FactSnapshot(
        character_states={
            "陈默": CharacterState(
                realm="普通人，规则残响面板 Lv0（预载进度 47%，瞬时加速解锁条件 3/3 达成，倒计时归零强制激活）",
                psychological="主动入局",
                key_event="三次信息差压制完成，瞬时加速解锁条件达成",
            ),
            "刀哥": CharacterState(
                realm="",
                psychological="{'before': '被周铁山的人带走', 'after': '获释'}",
                key_event="陈默以三块聚气石为筹码与周铁山交易，周铁山电话下令'老刀放了'，刀哥获释",
            ),
            "张彪": CharacterState(
                realm="低阶武者（未觉醒）",
                psychological="28岁，昏迷",
                key_event="重伤昏迷",
            ),
        },
        item_states={
            "聚气石": ItemState(holder="陈默", status="共 3 块聚气石"),
        },
        oath_constraints={
            "active": OathState(
                status="active",
                conditions="灵气潮汐降临：当前3月15日00:15，倒计时54:02:44（终点3月17日06:17）",
            )
        },
    )


def test_chapter7_timeline_regression_detects_chinese_time_jump():
    body = (
        "陈默推门走出青狼总馆时，手机屏幕亮起，时间是二十一点零七。\n"
        "夜风吹得路灯影子微微发晃，他低头核对了一遍路线。\n"
        "走到巷口便利店门口，墙上的电子钟正好跳到二十一点整。"
    )
    hits = scan_continuity(body, None)
    tl_hits = [h for h in hits if h.rule == "timeline_regression"]
    assert len(tl_hits) == 1
    hit = tl_hits[0]
    assert hit.paragraph_index == 2
    assert "二十一点整" in hit.match_text
    assert "二十一点零七" in hit.truth
    v = hit.to_violation()
    assert v["rule"] == "timeline_regression"
    assert v["paragraph_index"] == 2
    assert v["match_text"] == hit.match_text


def test_timeline_midnight_rollover_and_flashback_do_not_false_positive():
    body = (
        "23:50，陈默收好最后一枚筹码，关掉了台灯。\n"
        "窗外传来巡逻车的引擎声，昨晚21:00的对话还历历在目。\n"
        "00:10，手机准时震动，新的一天开始了。"
    )
    hits = scan_continuity(body, None)
    assert [h for h in hits if h.rule == "timeline_regression"] == []


def test_timeline_chinese_two_digit_minutes_not_truncated():
    body = (
        "陈默抬腕看表，时间是十一点四十七。\n"
        "他快步穿过巷口，手机屏幕跳到十一点五十一。"
    )
    hits = scan_continuity(body, None)
    assert [h for h in hits if h.rule == "timeline_regression"] == []

    regressed = (
        "陈默抬腕看表，时间是十一点五十一。\n"
        "走到楼梯转角时，墙上的挂钟却写着十一点四十七分。"
    )
    r_hits = [h for h in scan_continuity(regressed, None) if h.rule == "timeline_regression"]
    assert len(r_hits) == 1
    assert "十一点五十一" in r_hits[0].truth
    assert "11:51" in r_hits[0].truth
    assert "十一点四十七分" in r_hits[0].match_text
    assert "11:47" in r_hits[0].message


def test_timeline_ignores_quoted_deadline_but_flags_real_regression():
    body = (
        "门外传来低沉的警告：“十二点整，锁一换，谁也别想进去。”\n"
        "刀哥咬牙道：“离十二点整还差二十分钟，我们必须九点前把东西送到。”\n"
        "陈默低头看表，指针刚刚划过十一点五十一。"
    )
    hits = scan_continuity(body, None)
    assert [h for h in hits if h.rule == "timeline_regression"] == []

    real = (
        "门外警告：“十二点整，锁一换。”\n"
        "陈默低头看表，指针刚刚划过十一点五十一。\n"
        "走廊尽头的电子钟忽然显示十一点四十七分。"
    )
    r_hits = [h for h in scan_continuity(real, None) if h.rule == "timeline_regression"]
    assert len(r_hits) == 1
    assert "11:51" in r_hits[0].truth
    assert "11:47" in r_hits[0].message


def test_chapter7_counter_regression_detects_panel_rollback():
    snap = _make_ch6_snapshot()
    body = (
        "陈默站在走廊尽头，闭眼唤出规则残响面板。\n"
        "光幕边缘浮出一行暗金小字：信息差压制 2/3，瞬时加速仍处于锁定状态。"
    )
    hits = scan_continuity(body, snap)
    c_hits = [h for h in hits if h.rule == "counter_regression"]
    assert len(c_hits) == 1
    assert c_hits[0].paragraph_index == 1
    assert "2/3" in c_hits[0].match_text
    assert "3/3" in c_hits[0].truth


def test_countdown_mismatch_with_date_flagged():
    snap = _make_ch6_snapshot()
    body = "3月15日12:15，窗外阴云压顶，面板倒计时 12:00:00。"
    hits = scan_continuity(body, snap)
    c_hits = [h for h in hits if h.rule == "counter_regression"]
    assert len(c_hits) == 1
    assert "倒计时" in c_hits[0].match_text


def test_chapter7_state_conflict_detects_released_daoge_detained():
    snap = _make_ch6_snapshot()
    body = (
        "老瘸压低声音说，总馆后院风声很紧。\n"
        "据说刀哥这会儿还被关在器材室里，连一口水都没给。"
    )
    hits = scan_continuity(body, snap)
    s_hits = [h for h in hits if h.rule == "state_conflict"]
    assert len(s_hits) == 1
    assert s_hits[0].paragraph_index == 1
    assert "关在器材室" in s_hits[0].match_text
    assert "刀哥" in s_hits[0].truth


def test_bounded_window_excludes_far_chapter_sentences():
    paragraphs = [
        f"第{i}段无关内容远在章节开头。" if i < 3 else f"第{i}段无关内容远在章节结尾。"
        for i in range(10)
    ]
    paragraphs[5] = "前句一。前句二。墙上的钟跳到二十一点整。后句一。后句二。"
    body = "\n".join(paragraphs)

    window = extract_bounded_window(body, 5, "二十一点整", sentences_each_side=2)
    assert "二十一点整" in window
    assert "前句一" in window and "后句二" in window
    assert "第0段无关内容" not in window
    assert "第9段无关内容" not in window


@pytest.mark.asyncio
async def test_generate_local_patch_strict_json_and_bounded_prompt():
    captured_prompts: list[list[dict[str, str]]] = []

    async def fake_complete(messages: list[dict[str, str]]) -> str:
        captured_prompts.append(messages)
        return json.dumps(
            {
                "match_text": "二十一点整",
                "replacement": "二十一点十五",
                "reason": "顺延前文二十一点零七，消除倒流",
            },
            ensure_ascii=False,
        )

    far_prefix = "遥远的前文秘密段落ABCDEFG。"
    body = (
        f"{far_prefix}\n"
        "他走出大门。\n"
        "手机显示二十一点零七。\n"
        "拐进便利店。电子钟跳到二十一点整。买了一瓶水。转身离去。\n"
        "遥远的结尾段落XYZ123。"
    )
    res = await generate_local_patch(
        chapter_body=body,
        paragraph_index=3,
        match_text="二十一点整",
        rule_code="timeline_regression",
        truth="前文已推进至二十一点零七",
        reason="章内时间倒流",
        llm_complete=fake_complete,
    )
    assert set(res.keys()) == {
        "paragraph_index",
        "match_text",
        "replacement",
        "reason",
        "rule_code",
    }
    assert res["paragraph_index"] == 3
    assert res["match_text"] == "二十一点整"
    assert res["replacement"] == "二十一点十五"
    assert res["rule_code"] == "timeline_regression"

    user_prompt = captured_prompts[0][1]["content"]
    assert far_prefix not in user_prompt
    assert "遥远的结尾段落XYZ123" not in user_prompt
    assert "前文已推进至二十一点零七" in user_prompt


@pytest.mark.asyncio
async def test_generate_local_patch_supports_knowledge_leak_and_rejects_bad_rule():
    async def empty_reply(_messages: list[dict[str, str]]) -> str:
        return json.dumps(
            {"match_text": "你知道潮汐倒计时", "replacement": "", "reason": "需人工重构台词"},
            ensure_ascii=False,
        )

    res = await generate_local_patch(
        chapter_body="小马突然开口道：你知道潮汐倒计时还有两天吗？",
        paragraph_index=0,
        match_text="你知道潮汐倒计时",
        rule_code="knowledge_leak",
        truth="潮汐倒计时仅陈默独知",
        llm_complete=empty_reply,
    )
    assert res["rule_code"] == "knowledge_leak"
    assert res["replacement"] == ""

    with pytest.raises(ApiError) as exc_info:
        await generate_local_patch(
            chapter_body="正文",
            paragraph_index=0,
            match_text="正文",
            rule_code="unknown_rule",
            llm_complete=empty_reply,
        )
    assert exc_info.value.status_code == 400
