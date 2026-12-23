"""Unit tests for FactSnapshot resync merge guards (dimensions 01 / 06 / 13)."""

from __future__ import annotations

import json

from app.modules.ledger.models import (
    CharacterState,
    DeadlineState,
    FactSnapshot,
    OathState,
    TimelineEvent,
)
from app.modules.ledger.reducer import (
    apply_changes,
    parse_changes,
    reconcile_oaths_and_tide_countdown,
)


def _make_ch9_snapshot() -> FactSnapshot:
    return FactSnapshot(
        timeline=[
            TimelineEvent(
                chapter_num=9,
                period="2027年3月16日深夜",
                elapsed="约2小时",
                event="第9章结束于青狼总馆外",
            )
        ],
        character_states={
            "陈默": CharacterState(
                realm="普通人，规则残响面板 Lv0（预载进度 72%，瞬时加速已解锁）",
                psychological="{'before': '警觉', 'after': '冷静谋划'}",
                key_event="完成第9章布局",
            )
        },
        oath_constraints={
            "active": OathState(
                status="active",
                conditions=(
                    "陈小雨手术与转院：3月15日早8:00前须交城东私人诊所800元押金；"
                    "青狼预招名额：3月15日下午15:00青狼总馆报周铁山名字；"
                    "灵气潮汐降临：当前3月15日00:15，倒计时54:02:44（终点3月17日06:17）"
                ),
            )
        },
        deadline_constraints={
            "D16": DeadlineState(
                status="active",
                trigger="3月15日早8:00前交诊所押金",
                due_at="3月15日08:00",
                overdue=False,
            ),
            "灵气潮汐降临": DeadlineState(
                status="active",
                trigger="潮汐降临",
                due_at="倒计时54:02:44",
                overdue=False,
            ),
        },
    )


def test_timeline_anchor_blocks_chapter10_regression_to_chapter1():
    prev = _make_ch9_snapshot()
    raw = json.dumps(
        [
            {
                "kind": "time_advance",
                "chapter_num": 1,
                "period": "2027年3月14日清晨",
                "elapsed": "约1小时",
                "event": "错误提取成第1章开局",
            }
        ],
        ensure_ascii=False,
    )
    changes = parse_changes(raw)
    next_snap = apply_changes(prev, changes, chapter_num=10)
    assert next_snap.timeline[-1].chapter_num == 9
    assert "第1章" not in next_snap.timeline[-1].event


def test_protagonist_preload_progress_is_monotonically_non_decreasing():
    prev = _make_ch9_snapshot()
    # Regressed value (47% < 72%) must be clamped up to 72%
    raw_down = json.dumps(
        [
            {
                "kind": "character_state_change",
                "character_id": "陈默",
                "realm": "普通人，规则残响面板 Lv0（预载进度 47%）",
            }
        ],
        ensure_ascii=False,
    )
    snap_down = apply_changes(prev, parse_changes(raw_down), chapter_num=10)
    assert "预载进度 72%" in snap_down.character_states["陈默"].realm

    # Higher value (85% > 72%) must advance normally
    raw_up = json.dumps(
        [
            {
                "kind": "character_state_change",
                "character_id": "陈默",
                "realm": "普通人，规则残响面板 Lv0（预载进度 85%）",
            }
        ],
        ensure_ascii=False,
    )
    snap_up = apply_changes(prev, parse_changes(raw_up), chapter_num=10)
    assert "预载进度 85%" in snap_up.character_states["陈默"].realm


def test_tide_countdown_synced_and_expired_march15_items_pruned():
    prev = _make_ch9_snapshot()
    body = "2027年3月16日23:10，陈默瞥了一眼面板：灵气潮汐倒计时 31:07:12。"
    raw = json.dumps(
        [
            {
                "kind": "time_advance",
                "chapter_num": 10,
                "period": "2027年3月16日深夜23:10",
                "elapsed": "约1小时",
                "event": "第10章结束",
            }
        ],
        ensure_ascii=False,
    )
    next_snap = apply_changes(prev, parse_changes(raw), chapter_num=10)
    data = next_snap.model_dump(mode="json")
    reconcile_oaths_and_tide_countdown(data, body_text=body)
    reconciled = FactSnapshot.model_validate(data)

    cond = reconciled.oath_constraints["active"].conditions
    assert "54:02:44" not in cond
    assert "倒计时31:07:12" in cond
    assert "3月15日早8:00" not in cond
    assert "3月15日下午15:00" not in cond
    assert reconciled.deadline_constraints["D16"].status == "expired"
    assert reconciled.deadline_constraints["灵气潮汐降临"].status == "active"
