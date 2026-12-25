"""P1-7 quantitative style metrics tests: parsing, priority fallback, drift check, zero regression."""

from __future__ import annotations

import json
import pytest

from app.core.deps import get_job_queue, get_store
from app.modules.pipeline.dag import LiteLLMChapterLLM, PipelineContext, rag_retrieve_node
from app.modules.skills.service import resolve_effective_style_metrics
from app.modules.skills.style_metrics import (
    StyleMetricsTarget,
    evaluate_style_drift,
    parse_style_metrics_from_frontmatter,
)
from app.modules.trend_profile.presets import default_preset_for_platform
from app.tests.conftest import USER_ID, WORKSPACE_ID


def test_frontmatter_and_drift_checker_pure_rules():
    fm = {
        "name": "冷硬对话包",
        "slot": "prose_dialogue",
        "dialogue_ratio_range": "25%-45%",
        "avg_sentence_len_range": "10-20",
        "paragraph_len_range": "20-80",
        "max_em_dash_per_1k": "1",
        "banned_cliches": "空气仿佛凝固, 嘴角勾起弧度",
    }
    target = parse_style_metrics_from_frontmatter(fm)
    assert target is not None
    assert target.dialogue_ratio_range == [0.25, 0.45]
    assert target.avg_sentence_len_range == [10.0, 20.0]
    assert target.paragraph_len_range == [20.0, 80.0]
    assert target.max_em_dash_per_1k == 1.0
    assert target.banned_cliches == ["空气仿佛凝固", "嘴角勾起弧度"]
    assert "对话 25–45%" in target.format_summary_label()

    # Unconfigured target -> None (zero regression)
    assert evaluate_style_drift("测试正文" * 60, None) is None
    assert evaluate_style_drift("测试正文" * 60, StyleMetricsTarget()) is None

    # Drifted prose: zero dialogue, very long sentences, em-dash & banned cliche
    bad_prose = (
        "他站在走廊尽头看着窗外不断飘落的细雨想着昨晚发生的那些复杂而令人难以置信的事情——"
        "空气仿佛凝固了一样让人感到无比压抑并且完全无法判断接下来究竟会发生什么更加危险的局势变化——"
        "所有人都沉默不语只是默默等待着最后时刻的到来没有任何人敢在这个时候率先开口打破眼前的沉寂。"
    ) * 2
    report = evaluate_style_drift(bad_prose, target, source_label="skill:冷硬对话包")
    assert report is not None
    assert report["status"] == "drift"
    metrics = {w["metric"] for w in report["warnings"]}
    assert "dialogue_ratio" in metrics
    assert "avg_sentence_len" in metrics
    assert "em_dash_per_1k" in metrics
    assert "banned_cliches" in metrics
    assert all(w["rule"] == "style_drift" for w in report["warnings"])


@pytest.mark.asyncio
async def test_skill_style_metrics_upload_patch_and_priority_over_profile(
    client, headers, seeded_book
):
    store = get_store()

    # Bind a built-in TrendStyleProfile to seeded_book first
    preset = default_preset_for_platform("fanqie")
    assert preset is not None
    prof_row = await store.fetch_one(
        "INSERT INTO trend_style_profiles ("
        "workspace_id, name, platform_target, status, premise_contract, pacing_contract, style_lexicon, created_by"
        ") VALUES ("
        ":ws, '番茄快节奏测试契约', :plat, 'active', "
        "CAST(:prem AS jsonb), CAST(:pace AS jsonb), CAST(:lex AS jsonb), :uid"
        ") RETURNING id",
        {
            "ws": WORKSPACE_ID,
            "plat": preset.platform_target,
            "prem": json.dumps(preset.premise_contract.model_dump(), ensure_ascii=False),
            "pace": json.dumps(preset.pacing_contract.model_dump(), ensure_ascii=False),
            "lex": json.dumps(preset.style_lexicon.model_dump(), ensure_ascii=False),
            "uid": USER_ID,
        },
    )
    assert prof_row is not None
    await store.execute(
        "UPDATE books SET trend_profile_id = :pid, trend_profile_version = 1 WHERE id = :b",
        {"pid": str(prof_row["id"]), "b": seeded_book},
    )

    # Without a prose_dialogue Skill -> falls back to bound TrendStyleProfile
    fb_target, fb_source = await resolve_effective_style_metrics(
        store, workspace_id=WORKSPACE_ID, book_id=seeded_book
    )
    assert fb_target is not None
    assert fb_source.startswith("profile:")

    # Upload a prose_dialogue Skill WITH style_metrics frontmatter
    md = (
        "---\nname: 极简冷硬包\nslot: prose_dialogue\n"
        "dialogue_ratio_range: [0.30, 0.50]\navg_sentence_len_range: [12, 22]\n---\n"
        "多用短句与动作描写。"
    ).encode("utf-8")
    r_up = await client.post(
        "/api/v1/skills/upload",
        headers=headers,
        files={"file": ("cold.md", md, "text/markdown")},
    )
    assert r_up.status_code == 201, r_up.text
    skill = r_up.json()
    assert skill["style_metrics"]["dialogue_ratio_range"] == [0.3, 0.5]
    assert "对话 30–50%" in skill["style_metrics_label"]

    # Update via PATCH API
    r_patch = await client.patch(
        f"/api/v1/skills/{skill['id']}",
        headers={**headers, "If-Match": str(skill["version"])},
        json={"style_metrics": {"dialogue_ratio_range": [0.20, 0.40], "avg_sentence_len_range": [14, 24]}},
    )
    assert r_patch.status_code == 200, r_patch.text
    assert r_patch.json()["style_metrics"]["dialogue_ratio_range"] == [0.2, 0.4]

    # Mount skill to book -> Skill MUST override TrendStyleProfile
    book_row = await store.fetch_one("SELECT version FROM books WHERE id = :id", {"id": seeded_book})
    assert book_row is not None
    r_mount = await client.put(
        f"/api/v1/books/{seeded_book}/skills",
        headers={**headers, "If-Match": str(book_row["version"])},
        json={"prose_dialogue": skill["id"]},
    )
    assert r_mount.status_code == 200

    eff_target, eff_source = await resolve_effective_style_metrics(
        store, workspace_id=WORKSPACE_ID, book_id=seeded_book
    )
    assert eff_target is not None
    assert eff_source == "skill:极简冷硬包"
    assert eff_target.dialogue_ratio_range == [0.2, 0.4]
    assert eff_target.avg_sentence_len_range == [14.0, 24.0]


@pytest.mark.asyncio
async def test_review_run_reports_style_drift_without_pending_confirmations(
    client, headers, seeded_book
):
    store = get_store()
    md = (
        "---\nname: 高对话短句包\nslot: prose_dialogue\n"
        "dialogue_ratio_range: [0.35, 0.55]\navg_sentence_len_range: [8, 16]\n---\n"
        "保持快节奏短句。"
    ).encode("utf-8")
    r_up = await client.post(
        "/api/v1/skills/upload",
        headers=headers,
        files={"file": ("fast.md", md, "text/markdown")},
    )
    assert r_up.status_code == 201
    sid = r_up.json()["id"]

    book_row = await store.fetch_one("SELECT version FROM books WHERE id = :id", {"id": seeded_book})
    assert book_row is not None
    await client.put(
        f"/api/v1/books/{seeded_book}/skills",
        headers={**headers, "If-Match": str(book_row["version"])},
        json={"prose_dialogue": sid},
    )

    prose = (
        "陈默沿着长长的楼梯一路走下去，脑海里不断盘算着接下来可能出现的每一种变数，"
        "同时仔细留意着四周每一个不起眼的角落和门缝里透出来的微弱光亮。"
    ) * 4
    await store.execute(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, word_count, created_by) "
        "VALUES (:ws, :book, 1, '测试章', :c, 'draft', false, 240, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "c": prose, "uid": USER_ID},
    )

    resp = await client.post(
        f"/api/v1/books/{seeded_book}/chapters/1/review/run",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    drift = body["style_drift_report"]
    assert drift is not None
    assert drift["status"] == "drift"
    assert any(
        isinstance(v, dict) and v.get("rule") == "style_drift"
        for v in body["local_gates"]["violations"]
    )

    # Critical invariant: style_drift MUST NOT enter pending_confirmations
    pending_resp = await client.get(
        f"/api/v1/books/{seeded_book}/pending-confirmations?status=all",
        headers=headers,
    )
    assert pending_resp.status_code == 200
    assert not any(it["conflict_type"] == "style_drift" for it in pending_resp.json())


@pytest.mark.asyncio
async def test_dag_zero_regression_when_no_style_metrics_configured(seeded_book):
    store = get_store()
    queue = get_job_queue()
    ctx = PipelineContext(
        store=store,
        queue=queue,
        workflow={"id": "wf-zero", "workspace_id": WORKSPACE_ID, "created_by": USER_ID, "book_id": seeded_book, "chapter_num": 1},
        artifacts={"style_preset": "爽点优先"},
    )
    await rag_retrieve_node(ctx)
    assert "style_metrics_target" not in ctx.artifacts
    assert "style_metrics_directive" not in ctx.artifacts
    draft_msgs = LiteLLMChapterLLM()._draft_messages(ctx)
    assert "量化文风区间约束" not in json.dumps(draft_msgs, ensure_ascii=False)
