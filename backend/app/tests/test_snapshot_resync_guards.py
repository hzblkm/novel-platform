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


def test_resync_filters_bare_entity_ids_from_prompt_and_changes():
    from app.modules.ledger.models import ItemState, PlaceState
    from app.modules.ledger.resync import (
        _compact_previous_snapshot,
        _filter_bare_id_changes,
        _deterministic_mock_changes,
    )

    prev = FactSnapshot(
        location_states={
            "L3": PlaceState(status="旧仓库"),
            "回收铺": PlaceState(status="铁门半掩"),
        },
        character_states={
            "C5": CharacterState(realm="普通人"),
            "周野": CharacterState(realm="警觉"),
        },
        item_states={
            "ITEM8": ItemState(holder="C5", status="旧物品"),
            "检漏仪": ItemState(holder="周野", status="正常"),
        },
    )
    compact = _compact_previous_snapshot(prev)
    assert "L3" not in compact
    assert "C5" not in compact
    assert "ITEM8" not in compact
    assert "回收铺" in compact
    assert "周野" in compact
    assert "检漏仪" in compact

    raw_changes = [
        {"kind": "location_state_change", "location_id": "L3", "status": "昏暗"},
        {"kind": "character_state_change", "character_id": "C5", "realm": "普通人"},
        {"kind": "item_transfer", "item_id": "ITEM8", "from_holder": "C5", "to_holder": "C6"},
        {"kind": "character_state_change", "character_id": "曹斌", "realm": "试探"},
        {"kind": "location_state_change", "location_id": "回收铺", "status": "卷帘门锁上"},
        {"kind": "item_transfer", "item_id": "检漏仪", "from_holder": "钱老板娘", "to_holder": "周野"},
    ]
    cleaned, dropped = _filter_bare_id_changes(parse_changes(json.dumps(raw_changes, ensure_ascii=False)))
    assert dropped == 3
    assert len(cleaned) == 3

    mock_changes = _deterministic_mock_changes(
        2,
        "十一点四十，周野走进回收铺。\n十二点四十七，他收起检漏仪离开。",
        prev,
    )
    assert mock_changes[0]["period"] == "十一点四十→十二点四十七"
    assert "C5" not in mock_changes[1]["characters"]
    assert "周野" in mock_changes[1]["characters"]


import pytest


@pytest.mark.asyncio
async def test_resync_real_mode_uses_p3_routing_and_never_overwrites_on_failure(
    monkeypatch: pytest.MonkeyPatch,
):
    from types import SimpleNamespace
    from app.core.errors import ApiError
    from app.modules.ledger import resync as resync_mod

    saved_calls = []

    class _FakeStore:
        async def fetch_one(self, query: str, params=None):
            if "FROM chapters" in query:
                return {
                    "id": "ch-2",
                    "title": "第2章 夜探",
                    "content": "十一点四十，周野来到回收铺。\n十二点四十七，曹斌与钱老板娘核对检漏仪。",
                    "created_by": "u-1",
                }
            if "FROM fact_snapshots" in query:
                return {"id": "snap-2", "version": 3, "is_dirty": False, "updated_at": ""}
            return None

        async def execute(self, query: str, params=None):
            return 0

    async def _fake_load_snapshot(store, *, workspace_id, book_id, chapter_num):
        return FactSnapshot()

    async def _fake_load_locked_keys(store, *, workspace_id, book_id):
        return set()

    async def _fake_save_snapshot(store, **kwargs):
        saved_calls.append(kwargs)

    async def _fake_resolve_llm(store, *, workspace_id, user_id, task_type):
        assert task_type == "draft_bulk"
        return {
            "model": "openai/deepseek-v4.1-flash",
            "api_base": "https://relay.example.com/v1",
            "api_key": "sk-test-secret",
            "profile_id": "draft_ds",
            "profile_name": "日常初稿",
            "task_type": "draft_bulk",
            "source": "task_routing",
        }

    gateway_kwargs = {}

    async def _fake_complete_placeholder(messages, **kwargs):
        gateway_kwargs.update(kwargs)
        # Only bare IDs -> must be rejected without overwriting existing snapshot
        return json.dumps(
            [
                {"kind": "location_state_change", "location_id": "L3", "status": "昏暗"},
                {"kind": "character_state_change", "character_id": "C5", "realm": "普通人"},
                {"kind": "item_transfer", "item_id": "ITEM8", "from_holder": "C5", "to_holder": "C6"},
            ],
            ensure_ascii=False,
        )

    monkeypatch.setattr(resync_mod, "get_settings", lambda: SimpleNamespace(llm_mock_mode=False))
    monkeypatch.setattr(resync_mod, "load_snapshot", _fake_load_snapshot)
    monkeypatch.setattr(resync_mod, "load_locked_keys", _fake_load_locked_keys)
    monkeypatch.setattr(resync_mod, "save_snapshot", _fake_save_snapshot)
    monkeypatch.setattr(
        "app.modules.llm_gateway.routing.resolve_workspace_llm_config",
        _fake_resolve_llm,
    )
    monkeypatch.setattr(
        "app.modules.llm_gateway.gateway.gateway.complete",
        _fake_complete_placeholder,
    )

    with pytest.raises(ApiError) as exc:
        await resync_mod.resync_chapter_snapshot_and_rag(
            _FakeStore(),  # type: ignore[arg-type]
            workspace_id="ws-1",
            user_id="u-1",
            book_id="book-1",
            chapter_num=2,
        )
    assert exc.value.code == "RESYNC_PLACEHOLDER_REJECTED"
    assert saved_calls == []
    assert gateway_kwargs["model"] == "openai/deepseek-v4.1-flash"
    assert gateway_kwargs["api_base"] == "https://relay.example.com/v1"
    assert gateway_kwargs["api_key"] == "sk-test-secret"

    # LLM runtime failure must also preserve existing snapshot
    async def _fake_complete_error(messages, **kwargs):
        raise RuntimeError("upstream 502")

    monkeypatch.setattr(
        "app.modules.llm_gateway.gateway.gateway.complete",
        _fake_complete_error,
    )
    with pytest.raises(ApiError) as exc2:
        await resync_mod.resync_chapter_snapshot_and_rag(
            _FakeStore(),  # type: ignore[arg-type]
            workspace_id="ws-1",
            user_id="u-1",
            book_id="book-1",
            chapter_num=2,
        )
    assert exc2.value.code == "RESYNC_LLM_FAILED"
    assert saved_calls == []
