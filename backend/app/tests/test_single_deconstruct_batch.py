"""Unit test for single_deconstruct batch plaintext import (up to 30 chapters) and empirical metrics."""

import json
import pytest

from app.modules.trend_profile.service import build_profile_draft_from_kit
from app.plugins.skills.single_deconstruct import (
    MAX_BATCH_CHAPTERS,
    run_single_deconstruct_blueprint,
)


def _build_chapter(num: int) -> str:
    if num in (5, 10, 15, 20, 25):
        body = (
            "陆沉面对围攻没有退缩，反手斩出一刀！\n"
            "“想要我的命？先接下这一招！”他怒吼一声，面板骤然亮起，词条强行熔炼爆发！\n"
            "剧痛瞬间撕裂经脉，他硬扛反噬消耗寿元印记，一拳轰碎强敌底牌，全场震惊反转！"
        )
    elif num % 3 == 0:
        body = (
            "暗巷里火光微弱，林夜推演对手破绽，却感受到一阵轻微冷却负荷。\n"
            "“三天后城主府大比，你敢不敢接？”黑衣执事冷笑逼迫。\n"
            "林夜收起短刃，目光沉静如铁，忽然看见石阶尽头闪过两道杀机。"
        )
    else:
        body = (
            "清晨薄雾漫过货栈檐角，陆沉坐在木桌旁逐行核对旧账。\n"
            "他把焦黄货单压在镇纸下，思索着巡夜司与赵家之间的利益纠葛。\n"
            "“先把外门眼线清干净。”他低声自语，缓缓起身走向后院。"
        )
    if num >= 16:
        body += "\n每次强行催动印记都伴随着剧痛反噬与体力透支，代价越来越沉重。"
    return f"第{num}章 测试章节{num}\n{body}"


def test_single_deconstruct_batch_30_cap_and_empirical_metrics():
    # Generate 32 chapters of plaintext -> must split by chapter and cap at 30
    batch_text = "\n\n".join(_build_chapter(i) for i in range(1, 33))

    blueprint, notes, style = run_single_deconstruct_blueprint(
        "kit-batch-test",
        payload={
            "benchmark_title": "批量实证测试书",
            "genre": "都市高武",
            "sample_text": batch_text,
        },
        llm_mock_mode=True,
    )

    assert blueprint.source_mode == "single_deconstruct"
    assert style["avg_sentence_length"] > 0
    assert "empirical_metrics" in notes

    metrics = notes["empirical_metrics"]
    batch = metrics["batch_summary"]
    assert batch["max_chapters"] == MAX_BATCH_CHAPTERS == 30
    assert batch["source_chapter_count"] == 32
    assert batch["chapter_count"] == 30
    assert batch["truncated"] is True
    assert batch["total_chars"] > 0
    assert "已按上限 30 章截断" in batch["summary"]

    # 1. Golden 3 chapters landing points
    g3 = metrics["golden_three_landing"]
    assert g3["covered_chapters"] == 3
    assert [c["chapter_num"] for c in g3["chapters"]] == [1, 2, 3]
    assert g3["end_hook_hit_count"] >= 1
    assert g3["summary"]

    # 2. Climax cycle (minor / major climax interval chapters)
    climax = metrics["climax_cycle"]
    assert len(climax["chapter_intensity_curve"]) == 30
    assert len(climax["major_climax_chapters"]) >= 2
    assert len(climax["major_interval_chapters"]) >= 1
    assert climax["avg_major_interval"] is not None
    assert climax["avg_minor_interval"] is not None
    assert climax["summary"]

    # 3. Golden finger cost curve
    cost = metrics["golden_finger_cost_curve"]
    assert len(cost["points"]) == 30
    assert cost["total_activation_hits"] > 0
    assert cost["total_cost_hits"] > 0
    assert cost["trend"] == "rising"
    assert cost["summary"]

    # 4. Dialogue ratio & sentence length fingerprint
    fp = metrics["dialogue_and_sentence_fingerprint"]
    assert len(fp["per_chapter"]) == 30
    assert 0.0 < fp["avg_dialogue_ratio"] < 1.0
    assert fp["min_dialogue_ratio"] <= fp["avg_dialogue_ratio"] <= fp["max_dialogue_ratio"]
    assert fp["avg_sentence_length"] > 0
    assert fp["median_sentence_length"] > 0
    assert fp["p90_sentence_length"] >= fp["median_sentence_length"]
    ratio_sum = fp["short_sentence_ratio"] + fp["medium_sentence_ratio"] + fp["long_sentence_ratio"]
    assert abs(ratio_sum - 1.0) < 0.01
    assert fp["summary"]

    # Norm Markdown must include the empirical summary section
    assert "## 四、实证模板指标汇总" in blueprint.deconstruction_norm_markdown


@pytest.mark.asyncio
async def test_empirical_metrics_map_into_trend_profile_draft():
    batch_text = "\n\n".join(_build_chapter(i) for i in range(1, 21))
    blueprint, notes, style = run_single_deconstruct_blueprint(
        "kit-emp-draft",
        payload={
            "benchmark_title": "实证画像联动测试书",
            "genre": "都市高武",
            "sample_text": batch_text,
        },
        llm_mock_mode=True,
    )

    class _FakeStore:
        async def fetch_one(self, query, params):
            return {
                "id": "kit-emp-draft",
                "workspace_id": "ws-test",
                "source_mode": "single_deconstruct",
                "blueprint_data": json.dumps(blueprint.model_dump(), ensure_ascii=False),
                "deconstruction_notes": json.dumps(notes, ensure_ascii=False),
                "extracted_style": json.dumps(style, ensure_ascii=False),
                "market_insights": "{}",
            }

    draft = await build_profile_draft_from_kit(
        _FakeStore(),  # type: ignore[arg-type]
        workspace_id="ws-test",
        kit_id="kit-emp-draft",
        platform_target="fanqie",
    )

    assert draft.field_sources["empirical_metrics"] == "kit:single_deconstruct:empirical"
    assert draft.field_sources["chapter_rhythm"] == "kit:single_deconstruct:empirical"
    assert draft.pacing_contract.chapter_rhythm.cliffhanger_required is True
    assert any("实证节奏锚定：" in t for t in draft.premise_contract.hard_taboos)
    assert any("实证代价约束：" in t for t in draft.premise_contract.hard_taboos)
    assert "高潮周期参考：" in draft.premise_contract.anti_trope_twist
    emp_fp = notes["empirical_metrics"]["dialogue_and_sentence_fingerprint"]
    expected_min_dlg = round(max(0.16, float(emp_fp["avg_dialogue_ratio"]) * 0.9), 2)
    assert draft.pacing_contract.chapter_rhythm.min_dialogue_ratio == expected_min_dlg
