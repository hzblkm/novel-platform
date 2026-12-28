"""Tests for P2-8 deconstruct quantitative discrete asset cards & one-click skill/template sync."""

from __future__ import annotations

import json
import pytest

from app.modules.skills.service import create_skill_from_deconstruct_cards
from app.modules.templates.schemas import TemplateFromKitRequest
from app.modules.templates.service import create_template_from_kit
from app.plugins.skills.deconstruct_cards import (
    CARD_CATEGORIES,
    OPENING_ONLY_LABEL,
    assemble_skill_md_from_cards,
    resolve_sample_scope,
    scrub_proper_nouns,
)
from app.plugins.skills.single_deconstruct import run_single_deconstruct_blueprint


def _sample_chapter(num: int) -> str:
    if num in (3, 6, 9, 12):
        return (
            f"第{num}章 冲突爆发\n"
            "陆沉面对赵家执事的围攻没有退缩，反手拔刀斩断铁链！\n"
            "“想动我的东西？先过这一关！”面板骤然亮起，印记强行熔炼爆发，反噬剧痛撕裂经脉。\n"
            "众人震惊僵住，忽然门外杀机逼近，究竟是谁发出的密令？"
        )
    return (
        f"第{num}章 暗巷博弈\n"
        "林夜坐在货栈木桌旁核对旧账，与黑衣线人交换筹码与线索。\n"
        "“三天后城主府大比，你敢不敢接？”执事冷笑逼迫。\n"
        "陆沉收起短刃，心中暗算代价冷却上限，骤然察觉背后异响！"
    )


def test_single_deconstruct_emits_five_category_cards_and_opening_only_scope():
    batch_text = "\n\n".join(_sample_chapter(i) for i in range(1, 13))
    blueprint, notes, style = run_single_deconstruct_blueprint(
        "kit-p2-cards",
        payload={
            "benchmark_title": "暗巷刀锋录",
            "genre": "都市高武",
            "sample_text": batch_text,
        },
        llm_mock_mode=True,
    )

    # Backward compatibility: legacy fields untouched
    assert blueprint.source_mode == "single_deconstruct"
    assert style["avg_sentence_length"] > 0
    for legacy_key in (
        "benchmark_title",
        "norm_markdown",
        "chapter_beats_pattern",
        "golden_3_chapters",
        "tone_anchor_samples",
        "profile_draft_hints",
        "hook_analysis",
        "empirical_metrics",
    ):
        assert legacy_key in notes

    # P2-8 discrete asset cards
    cards = notes["asset_cards"]
    counts = notes["card_counts"]
    assert isinstance(cards, list) and len(cards) >= 5
    assert set(counts.keys()) == set(CARD_CATEGORIES)
    assert sum(counts.values()) == len(cards)
    for cat in CARD_CATEGORIES:
        assert counts[cat] >= 1

    # Scope boundary enforcement (12 <= 30 -> opening_only)
    assert notes["sample_scope"] == "opening_only"
    assert OPENING_ONLY_LABEL in notes["sample_scope_label"]

    # Every card carries required fields and de-named content
    required_fields = {
        "id",
        "category",
        "title",
        "pattern",
        "evidence_chapters",
        "confidence_scope",
        "suggested_slot",
    }
    for card in cards:
        assert required_fields.issubset(card.keys())
        assert card["confidence_scope"] == "opening_only"
        assert "暗巷刀锋录" not in card["pattern"]
        assert "陆沉" not in card["pattern"]
        assert "林夜" not in card["pattern"]

    # style_fingerprint cards carry mappable style_metrics and prose_dialogue slot
    style_cards = [c for c in cards if c["category"] == "style_fingerprint"]
    assert style_cards[0]["suggested_slot"] == "prose_dialogue"
    sm = style_cards[0]["style_metrics"]
    assert isinstance(sm, dict)
    assert len(sm["dialogue_ratio_range"]) == 2
    assert len(sm["avg_sentence_len_range"]) == 2

    # opening_formula / suspense_hooks / payoff_beats default to outline_rhythm
    for cat in ("opening_formula", "suspense_hooks", "payoff_beats"):
        assert all(c["suggested_slot"] == "outline_rhythm" for c in cards if c["category"] == cat)


def test_sample_scope_boundary_30_vs_31_and_truncated_input():
    scope_30, label_30 = resolve_sample_scope(30)
    assert scope_30 == "opening_only"
    assert OPENING_ONLY_LABEL in label_30

    scope_31, label_31 = resolve_sample_scope(31)
    assert scope_31 == "long_arc"
    assert "长线样本" in label_31

    # Even if source input has 32 chapters, analyzed batch is capped at 30 -> MUST remain opening_only
    batch_text = "\n\n".join(_sample_chapter(i) for i in range(1, 33))
    _, notes, _ = run_single_deconstruct_blueprint(
        "kit-p2-cap",
        payload={"benchmark_title": "长样本截断测试", "sample_text": batch_text},
        llm_mock_mode=True,
    )
    assert notes["empirical_metrics"]["batch_summary"]["source_chapter_count"] == 32
    assert notes["empirical_metrics"]["batch_summary"]["chapter_count"] == 30
    assert notes["sample_scope"] == "opening_only"


def test_scrub_proper_nouns_and_assemble_skill_md():
    cleaned = scrub_proper_nouns(
        "《暗巷刀锋录》中陆沉与赵家的眼线交锋，林夜暗中协助。",
        known_names=["陆沉", "林夜", "暗巷刀锋录"],
    )
    assert "暗巷刀锋录" not in cleaned
    assert "陆沉" not in cleaned
    assert "林夜" not in cleaned
    assert "赵家" not in cleaned

    md, sanitized = assemble_skill_md_from_cards(
        name="节奏模板",
        slot="prose_dialogue",
        description="陆沉测试描述",
        cards=[
            {
                "id": "card_style_01",
                "category": "style_fingerprint",
                "title": "短句指纹",
                "pattern": "陆沉面对围攻时保持均句 14-24 字。",
                "evidence_chapters": [1, 2],
                "confidence_scope": "opening_only",
                "suggested_slot": "prose_dialogue",
            }
        ],
        sample_scope="opening_only",
        known_names=["陆沉"],
        style_metrics={
            "dialogue_ratio_range": [0.22, 0.42],
            "avg_sentence_len_range": [14.0, 24.0],
        },
    )
    assert "陆沉" not in md
    assert "dialogue_ratio_range: [0.22, 0.42]" in md
    assert "avg_sentence_len_range: [14.0, 24.0]" in md
    assert OPENING_ONLY_LABEL in md
    assert "不得" in md
    assert len(sanitized) == 1


@pytest.mark.asyncio
async def test_create_skill_from_deconstruct_cards_persists_style_metrics_and_metadata():
    inserted: list[dict] = []

    class _FakeStore:
        async def fetch_one(self, query, params):
            if "FROM planning_kits" in query:
                return {
                    "deconstruction_notes": json.dumps(
                        {
                            "benchmark_title": "暗巷刀锋录",
                            "sample_scope": "opening_only",
                            "empirical_metrics": {"batch_summary": {"chapter_count": 12}},
                        },
                        ensure_ascii=False,
                    )
                }
            if "INSERT INTO writing_skills" in query:
                row = {
                    "id": "11111111-1111-4111-8111-111111111111",
                    "workspace_id": params["ws"],
                    "name": params["name"],
                    "slot": params["slot"],
                    "description": params["desc"],
                    "source_filename": params["fname"],
                    "source_format": params["fmt"],
                    "content": params["content"],
                    "references_text": params["refs"],
                    "token_estimate": params["tok"],
                    "is_truncated": params["trunc"],
                    "metadata": params["meta"],
                    "version": 1,
                    "created_by": params["uid"],
                    "created_at": "2026-12-25T00:00:00+00:00",
                    "updated_at": "2026-12-25T00:00:00+00:00",
                }
                inserted.append(row)
                return row
            return None

    res = await create_skill_from_deconstruct_cards(
        _FakeStore(),  # type: ignore[arg-type]
        workspace_id="ws-1",
        user_id="u-1",
        name="高燃开篇与对话",
        slot=None,  # auto-pick from majority suggested_slot
        kit_id="kit-1",
        cards=[
            {
                "id": "card_style_01",
                "category": "style_fingerprint",
                "title": "句长与节奏区间指纹",
                "pattern": "陆沉在《暗巷刀锋录》中保持短句节奏。",
                "evidence_chapters": [1, 2, 3],
                "confidence_scope": "opening_only",
                "suggested_slot": "prose_dialogue",
                "style_metrics": {
                    "dialogue_ratio_range": [0.25, 0.45],
                    "avg_sentence_len_range": [14.0, 26.0],
                },
            },
            {
                "id": "card_char_01",
                "category": "character_frames",
                "title": "压迫博弈框架",
                "pattern": "高位施压者与主角信息差博弈。",
                "evidence_chapters": [1, 3],
                "confidence_scope": "opening_only",
                "suggested_slot": "prose_dialogue",
            },
        ],
        known_names=["陆沉"],
    )

    assert len(inserted) == 1
    assert res["slot"] == "prose_dialogue"
    assert res["style_metrics"]["dialogue_ratio_range"] == [0.25, 0.45]
    assert res["style_metrics"]["avg_sentence_len_range"] == [14.0, 26.0]
    assert "陆沉" not in res["content"]
    assert "暗巷刀锋录" not in res["content"]
    assert OPENING_ONLY_LABEL in res["content"]
    assert res["metadata"]["source"] == "deconstruct_cards"
    assert res["metadata"]["sample_scope"] == "opening_only"
    assert res["metadata"]["card_ids"] == ["card_style_01", "card_char_01"]


@pytest.mark.asyncio
async def test_template_from_kit_syncs_allowed_deconstruct_cards_only():
    saved_evidence: dict = {}

    class _FakeStore:
        async def fetch_one(self, query, params):
            if "FROM planning_kits" in query:
                return {
                    "id": "kit-tpl-1",
                    "workspace_id": "ws-1",
                    "blueprint_data": json.dumps({"title": "测试书", "tags": ["高武"]}),
                    "deconstruction_notes": json.dumps({"sample_scope": "opening_only"}),
                }
            if "INSERT INTO book_templates" in query:
                nonlocal saved_evidence
                saved_evidence = json.loads(params["evidence"])
                return {
                    "id": params["id"],
                    "workspace_id": params["ws"],
                    "created_by": params["uid"],
                    "version": 1,
                    "name": params["name"],
                    "platform_target": params["pt"],
                    "subgenre": params["subgenre"],
                    "source_type": params["st"],
                    "evidence_meta": params["evidence"],
                    "verified_at": "2026-12-25T00:00:00+00:00",
                    "is_evergreen": False,
                    "structure_skeleton": params["skeleton"],
                    "default_profile_preset": params["preset"],
                    "default_profile_overrides": params["overrides"],
                    "status": params["status"],
                    "created_at": "2026-12-25T00:00:00+00:00",
                    "updated_at": "2026-12-25T00:00:00+00:00",
                }
            return None

    req = TemplateFromKitRequest(
        name="拆书实证模板",
        subgenre="都市高武",
        evidence_summary="基于前 12 章拆书卡片沉淀",
        selected_cards=[
            {"id": "c1", "category": "opening_formula", "title": "开篇公式"},
            {"id": "c2", "category": "payoff_beats", "title": "爽点节拍"},
            {"id": "c3", "category": "character_frames", "title": "角色框架"},
            {"id": "c4", "category": "style_fingerprint", "title": "文风指纹"},
            {"id": "c5", "category": "suspense_hooks", "title": "断章钩子"},
        ],
    )
    tpl = await create_template_from_kit(
        _FakeStore(),
        workspace_id="ws-1",
        user_id="u-1",
        kit_id="kit-tpl-1",
        req=req,
    )
    assert saved_evidence["sample_scope"] == "opening_only"
    synced_cats = [c["category"] for c in saved_evidence["deconstruct_cards"]]
    assert synced_cats == ["opening_formula", "payoff_beats", "character_frames"]
    assert tpl.evidence_meta["deconstruct_cards"] == saved_evidence["deconstruct_cards"]
