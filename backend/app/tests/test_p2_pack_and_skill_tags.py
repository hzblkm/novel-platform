"""Tests for P2 skill inline creation, metadata tags filter, and P2-8b external ZIP pack importer."""

from __future__ import annotations

import io
import json
import zipfile

import pytest

from app.core.errors import ApiError
from app.modules.skills.service import (
    create_skill_from_deconstruct_cards,
    create_skill_inline,
    list_skills,
    normalize_skill_tags,
    update_skill,
)
from app.plugins.skills.deconstruct_cards import CARD_CATEGORIES
from app.plugins.skills.pack_importer import parse_external_deconstruct_pack


def _make_memory_skill_store():
    rows: dict[str, dict] = {}
    seq = {"n": 0}

    class _FakeStore:
        async def fetch_one(self, query: str, params=None):
            params = params or {}
            if "INSERT INTO writing_skills" in query:
                seq["n"] += 1
                sid = f"00000000-0000-4000-8000-{seq['n']:012d}"
                row = {
                    "id": sid,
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
                    "created_at": "2026-12-28T00:00:00+00:00",
                    "updated_at": "2026-12-28T00:00:00+00:00",
                }
                rows[sid] = row
                return row
            if "FROM writing_skills WHERE id = :id" in query:
                row = rows.get(str(params.get("id")))
                if row and row["workspace_id"] == params.get("ws"):
                    return row
                return None
            return None

        async def fetch_all(self, query: str, params=None):
            params = params or {}
            if "FROM writing_skills" in query:
                ws = params.get("ws")
                slot = params.get("slot")
                return [
                    r
                    for r in rows.values()
                    if r["workspace_id"] == ws and (slot is None or r["slot"] == slot)
                ]
            return []

        async def update_versioned(self, table: str, row_id: str, ws: str, expected_ver: int, updates: dict):
            row = rows.get(str(row_id))
            if not row or row["workspace_id"] != ws or row["version"] != expected_ver:
                return False
            row.update(updates)
            row["version"] += 1
            return True

        async def execute(self, *args, **kwargs):
            return None

    return _FakeStore(), rows


def _build_pack_zip(chapter_count: int = 35, *, include_zip_slip: bool = False) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        if include_zip_slip:
            zf.writestr("../evil.txt", "pwned")
        else:
            # state.json intentionally omits vol_05.md to test fault tolerance
            zf.writestr(
                "state.json",
                json.dumps(
                    {
                        "book_title": "长线测试神书",
                        "main_characters": ["沈夜", "顾青"],
                        "volumes": ["vol_01.md", "vol_02.md", "vol_03.md", "vol_04.md"],
                    },
                    ensure_ascii=False,
                ),
            )
            zf.writestr("novel_outline.md", "# 总纲\n沈夜在诡异末世一步步逆袭掌控秩序，对抗顾青背后的议会。")
            for v in range(1, 6):
                zf.writestr(f"volume_outlines/vol_{v:02d}.md", f"# 第{v}卷 卷纲\n核心目标与高潮闭环。")
            zf.writestr(
                "story_arcs/arcs_index.json",
                json.dumps(
                    [
                        {"title": "暗巷求生弧", "chapter_range": "1-15", "start_chapter": 1},
                        {"title": "城主府反击弧", "chapter_range": "16-35", "start_chapter": 16},
                    ],
                    ensure_ascii=False,
                ),
            )
            zf.writestr("story_arcs/arc_01.md", "# 剧情弧详档\n主角与上位对手的信息差博弈。")
            for i in range(1, chapter_count + 1):
                is_climax = i % 7 == 0
                zf.writestr(
                    f"chapter_cards/ch_{i:03d}.json",
                    json.dumps(
                        {
                            "chapter": i,
                            "title": f"第{i}章 章节测试",
                            "chapter_outline_600": ("沈夜直面顾青围攻，触发高潮反杀，章尾抛出反转悬念钩子。" * 25),
                            "chapter_rhythm": "高压爆发" if is_climax else "蓄压博弈",
                            "story_line": "主线推进",
                            "highlights": ["反转钩子", "爽点兑现"] if is_climax else ["冲突伏笔", "博弈试探"],
                        },
                        ensure_ascii=False,
                    ),
                )
            # Binary file should be silently stripped
            zf.writestr("covers/cover.png", b"\x89PNG\r\n\x1a\n\x00\x00fake")
    return buf.getvalue()


def test_normalize_skill_tags_dedup_and_cap():
    tags = normalize_skill_tags(["悬念", " 悬念 ", "开书层", "a", "b", "c", "d", "e", "f", "g", "h", "i", "j"])
    assert len(tags) == 10
    assert tags[0] == "悬念"
    assert tags[1] == "开书层"


@pytest.mark.asyncio
async def test_inline_skill_create_tags_update_and_filter():
    store, _ = _make_memory_skill_store()
    created = await create_skill_inline(
        store,  # type: ignore[arg-type]
        workspace_id="ws-1",
        user_id="u-1",
        name="冷硬对话直编包",
        slot="prose_dialogue",
        content="对话短促有力，禁止过度心理独白。",
        tags=["对话流", "冷硬", "对话流"],
        style_metrics={"dialogue_ratio_range": [0.3, 0.5]},
    )
    assert created["source_format"] == "md"
    assert created["tags"] == ["对话流", "冷硬"]
    assert created["style_metrics"]["dialogue_ratio_range"] == [0.3, 0.5]
    assert created["metadata"]["source"] == "inline_editor"

    # Second skill in different slot/tag
    await create_skill_inline(
        store,  # type: ignore[arg-type]
        workspace_id="ws-1",
        user_id="u-1",
        name="快节奏断章包",
        slot="outline_rhythm",
        content="每章末尾必须落地新悬念钩子。",
        tags=["长线样本", "钩子"],
    )

    by_tag = await list_skills(store, workspace_id="ws-1", tag="冷硬")  # type: ignore[arg-type]
    assert [s["name"] for s in by_tag] == ["冷硬对话直编包"]

    by_q = await list_skills(store, workspace_id="ws-1", q="断章")  # type: ignore[arg-type]
    assert [s["name"] for s in by_q] == ["快节奏断章包"]

    # Update tags via PATCH
    updated = await update_skill(
        store,  # type: ignore[arg-type]
        workspace_id="ws-1",
        skill_id=created["id"],
        expected_version=1,
        tags=["冷硬", "都市高武"],
        tags_provided=True,
    )
    assert updated["tags"] == ["冷硬", "都市高武"]
    assert updated["style_metrics"]["dialogue_ratio_range"] == [0.3, 0.5]


def test_pack_importer_long_arc_fault_tolerance_and_zip_slip():
    # 1) Zip Slip blocked
    with pytest.raises(ApiError) as exc:
        parse_external_deconstruct_pack("evil.zip", _build_pack_zip(include_zip_slip=True))
    assert exc.value.code == "ZIP_SLIP_DETECTED"

    # 2) Valid 35-chapter pack -> long_arc + vol_05 fault tolerance + binary stripped
    result = parse_external_deconstruct_pack("long_pack.zip", _build_pack_zip(chapter_count=35))
    assert result["sample_scope"] == "long_arc"
    assert "长线样本" in result["sample_scope_label"]
    assert result["sample_chapters"] == 35
    assert result["pack_stats"]["chapter_card_files"] == 35
    assert result["pack_stats"]["volume_outline_files"] == 5
    assert result["pack_stats"]["skipped_binary_count"] == 1
    assert any("vol_05.md" in w for w in result["warnings"])

    counts = result["card_counts"]
    assert set(counts.keys()) == set(CARD_CATEGORIES)
    assert sum(counts.values()) == len(result["asset_cards"])
    for cat in CARD_CATEGORIES:
        assert counts[cat] >= 1

    # De-naming check on emitted cards
    for card in result["asset_cards"]:
        assert card["confidence_scope"] == "long_arc"
        assert "沈夜" not in card["pattern"]
        assert "顾青" not in card["pattern"]


@pytest.mark.asyncio
async def test_from_deconstruct_cards_auto_generates_tags_for_long_arc():
    store, _ = _make_memory_skill_store()
    pack = parse_external_deconstruct_pack("long_pack.zip", _build_pack_zip(chapter_count=35))
    selected = pack["asset_cards"][:2]

    skill = await create_skill_from_deconstruct_cards(
        store,  # type: ignore[arg-type]
        workspace_id="ws-1",
        user_id="u-1",
        name="长线节奏包",
        cards=selected,
        sample_scope=pack["sample_scope"],
        sample_chapter_count=pack["sample_chapters"],
    )
    assert "长线样本" in skill["tags"]
    assert len(skill["tags"]) >= 2


def test_pack_importer_formats_dict_based_rhythm_beats_cleanly():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "state.json",
            json.dumps({"book_title": "节拍测试书"}, ensure_ascii=False),
        )
        for i in range(1, 5):
            rhythm = (
                [
                    {
                        "core_content": "危机压境",
                        "emotion_tone": "紧张压抑",
                        "beat_detail": "反派携重兵封锁城门，逼迫主角交出密令与证据。",
                    },
                    {
                        "core_content": "绝地反杀",
                        "emotion_tone": "爽感爆发",
                        "beat_detail": "主角亮出隐藏底牌当众反转局势，章尾留新悬念。",
                    },
                ]
                if i <= 3
                else {
                    "core_content": "余波布局",
                    "emotion_tone": "悬疑暗流",
                    "beat_detail": "回收旧线索并抛出更大幕后黑手。",
                }
            )
            zf.writestr(
                f"chapter_cards/ch_{i:03d}.json",
                json.dumps(
                    {
                        "chapter": i,
                        "title": f"第{i}章 测试节拍",
                        "chapter_outline_600": "章节梗概包含反转悬念与高潮兑现。",
                        "chapter_rhythm": rhythm,
                        "story_line": "主线推进",
                        "highlights": [{"core_content": "反转钩子", "emotion_tone": "惊艳"}],
                    },
                    ensure_ascii=False,
                ),
            )

    result = parse_external_deconstruct_pack("dict_beats.zip", buf.getvalue())
    cards = result["asset_cards"]
    assert cards

    for card in cards:
        for field in ("title", "pattern"):
            text = card[field]
            assert "{'core_content'" not in text
            assert "{'emotion_tone'" not in text
            assert "{'" not in text

    style_cards = [c for c in cards if c["category"] == "style_fingerprint"]
    assert any("危机压境" in c["pattern"] and "绝地反杀" in c["pattern"] for c in style_cards)

    opening_cards = [c for c in cards if c["category"] == "opening_formula"]
    assert len(opening_cards) == 3
    for c in opening_cards:
        assert "危机压境（紧张压抑）" in c["pattern"]
        assert "绝地反杀（爽感爆发）" in c["pattern"]
        assert " → " in c["pattern"]
