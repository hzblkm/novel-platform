"""Acceptance tests for W5: empirical templates library, Plan Mode (5 questions), and Guided Mode (3×9)."""

from __future__ import annotations

import json
from pathlib import Path
from uuid import uuid4

from jsonschema import Draft202012Validator
import pytest

from app.core.deps import get_store

SCHEMA_PATH = Path(__file__).resolve().parents[3] / "contracts" / "book_template.schema.json"


@pytest.mark.asyncio
async def test_seed_templates_loaded_and_evidence_validated(client, headers):
    res = await client.get("/api/v1/templates", headers=headers)
    assert res.status_code == 200, res.text
    rows = res.json()
    assert len(rows) == 8

    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    validator = Draft202012Validator(schema)
    for item in rows:
        validator.validate(item)
        assert item["source_type"] in ("radar_verified", "deconstruct_verified", "classic_proven")
        assert str(item["evidence_meta"].get("summary", "")).strip()

    evergreen = [r for r in rows if r["is_evergreen"]]
    radar = [r for r in rows if r["source_type"] == "radar_verified"]
    assert len(evergreen) == 3
    assert len(radar) == 5

    # Filtering by source_type works
    f_res = await client.get("/api/v1/templates?source_type=radar_verified", headers=headers)
    assert f_res.status_code == 200
    assert len(f_res.json()) == 5

    # Template without evidence summary must be rejected with 422
    bad_res = await client.post(
        "/api/v1/templates/import-candidate",
        headers=headers,
        json={
            "name": "无依据模板",
            "platform_target": "fanqie",
            "subgenre": "测试",
            "source_type": "radar_verified",
            "evidence_meta": {"summary": "   "},
        },
    )
    assert bad_res.status_code == 422


@pytest.mark.asyncio
async def test_template_from_kit_import_and_zero_llm_to_kit(client, headers):
    # Create a planning kit via spark_card blueprint generation
    gen = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "spark_card",
            "payload": {"channel": "男频", "genre": "都市高武", "title": "测试沉淀样本", "finalize": True},
        },
    )
    assert gen.status_code == 201, gen.text
    kit_id = gen.json()["kit_id"]

    saved = await client.post(
        f"/api/v1/templates/from-kit/{kit_id}",
        headers=headers,
        json={
            "name": "我的都市高武沉淀模板",
            "platform_target": "fanqie",
            "subgenre": "都市高武",
            "source_type": "deconstruct_verified",
            "evidence_summary": "源自《测试沉淀样本》前 3 章拆书提炼。",
        },
    )
    assert saved.status_code == 201, saved.text
    tpl_id = saved.json()["id"]
    assert saved.json()["workspace_id"] is not None

    # Candidate import (reserved for novel-radar)
    cand = await client.post(
        "/api/v1/templates/import-candidate",
        headers=headers,
        json={
            "name": "novel-radar 候选热模",
            "platform_target": "fanqie",
            "subgenre": "规则求生",
            "source_type": "radar_verified",
            "evidence_meta": {"summary": "来自 novel-radar 7 日爬坡榜样本统计", "sample_count": 120},
            "status": "draft",
        },
    )
    assert cand.status_code == 201, cand.text
    assert cand.json()["status"] == "draft"

    # Zero-LLM template -> planning_kits conversion
    to_kit = await client.post(
        f"/api/v1/templates/{tpl_id}/to-kit",
        headers=headers,
        json={"title_override": "模板直开测试书"},
    )
    assert to_kit.status_code == 201, to_kit.text
    assert to_kit.json()["blueprint"]["title"] == "模板直开测试书"


@pytest.mark.asyncio
async def test_plan_mode_five_questions_and_sparks_convergence(client, headers):
    start = await client.post(
        "/api/v1/prewriting/plan-mode/start",
        headers=headers,
        json={"idea": "暴雨夜能看见对手三秒后的致命失误", "platform_target": "fanqie"},
    )
    assert start.status_code == 201, start.text
    sid = start.json()["session_id"]
    assert start.json()["current_step"] == 1
    assert len(start.json()["next_question"]["options"]) == 3

    # Draw 3 rescue sparks on step 1
    sparks = await client.post(f"/api/v1/prewriting/plan-mode/{sid}/sparks", headers=headers)
    assert sparks.status_code == 200, sparks.text
    assert len(sparks.json()["sparks"]) == 3

    last_resp = None
    for step in range(1, 6):
        ans = await client.post(
            f"/api/v1/prewriting/plan-mode/{sid}/answer",
            headers=headers,
            json={"answer": f"第{step}题确认方案"},
        )
        assert ans.status_code == 200, ans.text
        last_resp = ans.json()

    assert last_resp is not None
    assert last_resp["completed"] is True
    assert last_resp["blueprint"] is not None
    assert last_resp["trend_profile_draft"] is not None
    assert len(last_resp["answers"]) == 5


@pytest.mark.asyncio
async def test_guided_mode_group_step_skip_and_instantiate_isolation(client, headers):
    sess = await client.post(
        "/api/v1/prewriting/guided-mode/sessions",
        headers=headers,
        json={"title": "引导九步测试书", "idea": "城防夜班小人物", "platform_target": "fanqie"},
    )
    assert sess.status_code == 201, sess.text
    sid = sess.json()["session_id"]
    assert len(sess.json()["steps"]) == 9

    # Required step 1 cannot be skipped
    bad_skip = await client.patch(
        f"/api/v1/prewriting/guided-mode/{sid}/steps/1",
        headers=headers,
        json={"skip": True},
    )
    assert bad_skip.status_code == 422

    # Optional step 6 can be skipped
    ok_skip = await client.patch(
        f"/api/v1/prewriting/guided-mode/{sid}/steps/6",
        headers=headers,
        json={"skip": True},
    )
    assert ok_skip.status_code == 200
    step6 = next(s for s in ok_skip.json()["steps"] if s["step_num"] == 6)
    assert step6["status"] == "skipped"

    # Generate all 3 groups (step 6 stays skipped)
    for g in (1, 2, 3):
        gres = await client.post(
            f"/api/v1/prewriting/guided-mode/{sid}/generate-group",
            headers=headers,
            json={"group_num": g},
        )
        assert gres.status_code == 200, gres.text
        if g == 2:
            s6 = next(s for s in gres.json()["steps"] if s["step_num"] == 6)
            assert s6["status"] == "skipped"

    # Single-step regenerate works independently
    rstep = await client.post(
        f"/api/v1/prewriting/guided-mode/{sid}/steps/3/regenerate",
        headers=headers,
        json={"hint": "主角必须嘴硬心狠"},
    )
    assert rstep.status_code == 200, rstep.text
    s3 = next(s for s in rstep.json()["steps"] if s["step_num"] == 3)
    assert "嘴硬心狠" in s3["content"]["golden_finger"]

    # Instantiate persists world_bible, L1 outline, L2 volumes (planned_loops isolated), L3 empty chapters, 15-dim ledger, TrendStyleProfile
    inst = await client.post(
        f"/api/v1/prewriting/guided-mode/{sid}/instantiate",
        headers=headers,
        json={"branch_mode": "B_outline_first", "title_override": "引导九步测试书"},
    )
    assert inst.status_code == 201, inst.text
    idata = inst.json()
    book_id = idata["book_id"]
    assert idata["volumes_created"] == 2
    assert idata["chapters_seeded"] == 10
    assert idata["trend_profile_id"] is not None

    store = get_store()
    loops = await store.fetch_all("SELECT * FROM open_loops WHERE book_id = :b", {"b": book_id})
    assert len(loops) == 0, "L2 planned_loops must NEVER leak into open_loops fact table"

    vols = await store.fetch_all("SELECT * FROM book_volumes WHERE book_id = :b", {"b": book_id})
    assert len(vols) == 2

    ch1 = await store.fetch_one("SELECT content, beats FROM chapters WHERE book_id = :b AND num = 1", {"b": book_id})
    assert ch1 is not None
    assert ch1["content"] == ""
    assert len(ch1["beats"]) >= 4

    snap = await store.fetch_one("SELECT facts FROM fact_snapshots WHERE book_id = :b AND chapter_num = 1", {"b": book_id})
    assert snap is not None
    assert len(snap["facts"]) == 15
