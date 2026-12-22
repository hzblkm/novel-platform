"""Regression tests for 15-dim FactSnapshot legacy list compat, partial merge PATCH,
and RAG_RETRIEVE_ERROR retryWorkflow checkpointing."""

import json
import uuid

import pytest
from pydantic import ValidationError

from app.core.deps import get_store
from app.modules.ledger.models import FactSnapshot, normalize_snapshot_facts
from app.modules.ledger.service import load_snapshot
from app.tests.conftest import USER_ID, WORKSPACE_ID
from app.workflows.state_machine import retry


def test_fact_snapshot_coerces_legacy_list_and_preserves_strict_extra():
    legacy_list = [
        {
            "key": "timeline_anchor",
            "group": "scene",
            "label": "01 时间锚点",
            "value": json.dumps(
                {
                    "event": "从重生睁眼到刀哥上门反杀再到整理底牌等待青狼",
                    "period": "2027年3月14日清晨6:17至约9:30前",
                    "elapsed": "约三小时",
                    "chapter_num": 1,
                },
                ensure_ascii=False,
            ),
        },
        {
            "key": "current_location",
            "group": "scene",
            "label": "02 当前地点",
            "value": "幸福里 7 号楼 402（青狼多辆车已停在楼下）",
        },
        {"key": "scene_atmosphere", "group": "scene", "label": "03 气候与氛围", "value": "待记录"},
        {
            "key": "present_characters",
            "group": "scene",
            "label": "04 在场角色",
            "value": (
                '张彪: {"realm":"低阶武者（未觉醒）","abilities":[],"key_event":"被陈默用甩棍击中太阳穴，重伤昏迷",'
                '"relations":{},"psychological":"昏迷"}；'
                '陈默: {"realm":"普通人（觉醒规则残响Lv0）","abilities":[],"key_event":"重生回2027年3月14日，觉醒规则残响面板",'
                '"relations":{},"psychological":"决绝冷厉"}'
            ),
        },
        {
            "key": "previous_chapter_cliffhanger",
            "group": "scene",
            "label": "05 上章章末状态",
            "value": "陈默握甩棍起身迎敌，时间 9:30",
        },
        {
            "key": "protagonist_power_tier",
            "group": "character",
            "label": "06 主角境界实力",
            "value": "普通人，觉醒规则残响面板 Lv0（首次实体重构未解锁）",
        },
        {"key": "protagonist_health_status", "group": "character", "label": "07 伤势与体能", "value": "状态完好"},
        {
            "key": "inventory_items",
            "group": "character",
            "label": "08 核心持有物",
            "value": "甩棍、聚气石（贴身衣兜）、收据（口袋）",
        },
        {"key": "world_rules_active", "group": "world", "label": "14 世界观硬规则", "value": "遵循世界观圣经硬约束"},
    ]

    snap = FactSnapshot.model_validate(legacy_list)
    assert len(snap.timeline) == 1
    assert snap.timeline[0].chapter_num == 1
    assert "2027年3月14日" in snap.timeline[0].period
    assert "陈默" in snap.character_states and "张彪" in snap.character_states
    assert snap.character_states["陈默"].realm == "普通人，觉醒规则残响面板 Lv0（首次实体重构未解锁）"
    # Legacy list default '状态完好' must NOT wipe existing psychological state
    assert snap.character_states["陈默"].psychological == "决绝冷厉"
    assert snap.location_states["当前地点"].status == "幸福里 7 号楼 402（青狼多辆车已停在楼下）"
    assert snap.plot_nodes["chapter_end_state"].summary == "陈默握甩棍起身迎敌，时间 9:30"
    assert snap.item_states["核心持有物"].status == "甩棍、聚气石（贴身衣兜）、收据（口袋）"
    assert snap.world_hard_constraints == []

    # Strict extra='forbid' remains intact for unknown arbitrary keys
    with pytest.raises(ValidationError):
        FactSnapshot.model_validate({"not_a_real_dimension": 123})


@pytest.mark.asyncio
async def test_patch_snapshot_partial_dict_merge_preserves_untouched_anchors(
    client, headers, seeded_book
):
    store = get_store()
    initial = FactSnapshot.model_validate(
        {
            "timeline": [
                {
                    "chapter_num": 1,
                    "period": "2027年3月14日清晨6:17至约9:30前",
                    "elapsed": "约三小时",
                    "event": "重生反杀",
                }
            ],
            "character_states": {
                "陈默": {
                    "realm": "普通人",
                    "abilities": [],
                    "psychological": "冷静",
                    "relations": {},
                    "key_event": "觉醒面板",
                },
                "张彪": {
                    "realm": "低阶武者",
                    "abilities": [],
                    "psychological": "昏迷",
                    "relations": {},
                    "key_event": "被反杀",
                },
            },
        }
    )
    await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, created_by) "
        "VALUES (:ws, :book, 1, CAST(:facts AS jsonb), false, :uid)",
        {
            "ws": WORKSPACE_ID,
            "book": seeded_book,
            "facts": initial.model_dump_json(),
            "uid": USER_ID,
        },
    )

    # Partial PATCH #1: only update 02 current_location
    r1 = await client.patch(
        f"/api/v1/books/{seeded_book}/snapshots/1",
        headers={**headers, "If-Match": "1"},
        json={"facts": {"current_location": "幸福里 7 号楼 402"}, "is_dirty": False},
    )
    assert r1.status_code == 200, r1.text
    assert r1.json()["version"] == 2

    # Partial PATCH #2: only update 08 inventory_items
    r2 = await client.patch(
        f"/api/v1/books/{seeded_book}/snapshots/1",
        headers={**headers, "If-Match": "2"},
        json={"facts": {"inventory_items": "甩棍、聚气石、收据"}},
    )
    assert r2.status_code == 200, r2.text
    assert r2.json()["version"] == 3

    # Verify stored DB value is a JSON object (dict), not a list, and 01/04 anchors remain intact
    row = await store.fetch_one(
        "SELECT facts, jsonb_typeof(facts) AS jtype FROM fact_snapshots WHERE book_id = :b AND chapter_num = 1",
        {"b": seeded_book},
    )
    assert row is not None
    assert row["jtype"] == "object"

    loaded = await load_snapshot(store, workspace_id=WORKSPACE_ID, book_id=seeded_book, chapter_num=1)
    assert len(loaded.timeline) == 1
    assert loaded.timeline[0].event == "重生反杀"
    assert set(loaded.character_states.keys()) == {"陈默", "张彪"}
    assert loaded.location_states["当前地点"].status == "幸福里 7 号楼 402"
    assert loaded.item_states["核心持有物"].status == "甩棍、聚气石、收据"


@pytest.mark.asyncio
async def test_rag_retrieve_error_retry_resumes_from_rag_retrieve(
    client, headers, seeded_book
):
    store = get_store()
    wf_id = str(uuid.uuid4())
    stale_artifacts = {
        "hint": "继续写第2章",
        "auto_confirm": False,
        "style_preset": "fierce_action",
        "stream_events": [
            [
                "error",
                {
                    "workflow_id": wf_id,
                    "code": "RAG_RETRIEVE_ERROR",
                    "step": "rag_retrieve",
                    "message": "[rag_retrieve] ValidationError",
                },
            ]
        ],
    }
    await store.execute(
        "INSERT INTO workflows (id, workspace_id, book_id, chapter_num, kind, status, current_step, "
        "step_artifacts, error, created_by) "
        "VALUES (:id, :ws, :book, 2, 'write_next_chapter', 'failed', 'rag_retrieve', "
        "CAST(:sa AS jsonb), '[rag_retrieve] ValidationError', :uid)",
        {
            "id": wf_id,
            "ws": WORKSPACE_ID,
            "book": seeded_book,
            "sa": json.dumps(stale_artifacts, ensure_ascii=False),
            "uid": USER_ID,
        },
    )

    # Case A: even if an older client passes from_step='outline_generation' without context_prompt,
    # guardrail forces resume from 'rag_retrieve' and strips stale error stream_events.
    resumed = await retry(
        store, wf_id, WORKSPACE_ID, expected_version=1, from_step="outline_generation"
    )
    assert resumed["status"] == "running"
    assert resumed["current_step"] == "rag_retrieve"
    assert resumed["error"] is None
    assert resumed["step_artifacts"]["stream_events"] == []
    assert resumed["step_artifacts"]["retry_count"] == 1

    # Case B: API endpoint accepts from_step='rag_retrieve' and runs through to wait_confirm.
    await store.execute(
        "UPDATE workflows SET status = 'failed', current_step = 'rag_retrieve', error = 'err' "
        "WHERE id = :id",
        {"id": wf_id},
    )
    resp = await client.post(
        f"/api/v1/workflows/{wf_id}/retry",
        headers={**headers, "If-Match": str(resumed["version"])},
        json={"from_step": "rag_retrieve"},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["current_step"] == "rag_retrieve"
    assert body["status"] == "running"
