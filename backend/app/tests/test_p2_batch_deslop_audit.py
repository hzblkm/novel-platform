"""Unit tests for P2-9 pre-publish batch deslop audit & rewrite preview."""

from __future__ import annotations

import json
import pytest

from app.core.errors import ApiError
from app.modules.pipeline.batch_audit import (
    MAX_BATCH_AUDIT_CHAPTERS,
    normalize_chapter_title,
    normalize_paragraph_text,
    run_batch_deslop_audit,
)


def _make_fake_store(
    *,
    chapters: list[dict] | None = None,
    volumes: list[dict] | None = None,
    skills: dict[str, dict] | None = None,
    book_slots: dict[str, str] | None = None,
    byok_settings: dict | None = None,
):
    ch_rows = chapters or [
        {
            "id": "00000000-0000-4000-8000-000000000101",
            "num": 1,
            "title": "第1章  雨夜反杀",
            "content": (
                "空气仿佛凝固了,他瞳孔一缩--这并非偶然，而是蓄谋已久的围杀...\n\n"
                "“别动!”对方嘴角勾起一抹弧度——声音低沉——气氛骤冷——杀机四伏。\n"
                "总之，这一切才刚刚开始!!!"
            ),
            "status": "draft",
            "word_count": 90,
            "version": 3,
        },
        {
            "id": "00000000-0000-4000-8000-000000000102",
            "num": 2,
            "title": "暗巷筹码",
            "content": (
                "陆沉把账本压在桌角，盯着窗外的雨幕。\n"
                "“明天午时，城西货栈见。”\n"
                "他收起短刃，推门走进雨夜。"
            ),
            "status": "published",
            "word_count": 42,
            "version": 5,
        },
    ]
    vol_rows = volumes or [
        {
            "id": "00000000-0000-4000-8000-000000000201",
            "title": "第一卷 起势",
            "chapter_start": 1,
            "chapter_end": 1,
        }
    ]
    skill_map = skills or {}
    slots = book_slots or {}
    ws_settings = {"byok": byok_settings} if byok_settings else {}

    class _FakeStore:
        def __init__(self) -> None:
            self.write_calls: list[str] = []

        async def execute(self, query: str, params=None):
            self.write_calls.append(query)
            return None

        async def update_versioned(self, *args, **kwargs):
            self.write_calls.append("update_versioned")
            return True

        async def fetch_one(self, query: str, params=None):
            params = params or {}
            if "FROM books" in query:
                return {
                    "id": params.get("id", "book-1"),
                    "title": "测试作品",
                    "version": 2,
                    "slots": json.dumps(slots, ensure_ascii=False),
                }
            if "FROM book_volumes" in query:
                vid = str(params.get("vid") or "")
                return next((v for v in vol_rows if v["id"] == vid), None)
            if "FROM writing_skills" in query:
                sid = str(params.get("id") or "")
                return skill_map.get(sid)
            if "FROM workspaces" in query:
                return {"settings": json.dumps(ws_settings, ensure_ascii=False)}
            if "FROM trend_style_profiles" in query or "trend_profile_id" in query:
                return None
            return None

        async def fetch_all(self, query: str, params=None):
            params = params or {}
            if "FROM chapters" in query:
                if "num >= :s AND num <= :e" in query:
                    s, e = int(params["s"]), int(params["e"])
                    return [c for c in ch_rows if s <= int(c["num"]) <= e]
                return list(ch_rows)
            return []

    return _FakeStore()


def test_format_normalization_title_and_punctuation():
    assert normalize_chapter_title(1, "第1章  雨夜反杀") == "第1章 雨夜反杀"
    assert normalize_chapter_title(2, "暗巷筹码") == "第2章 暗巷筹码"
    assert normalize_chapter_title(3, "") == "第3章"

    cleaned = normalize_paragraph_text('他 说:"别动!"--快退后...???')
    assert "他说：“别动！”" in cleaned
    assert "——" in cleaned
    assert "……" in cleaned
    assert "???" not in cleaned


@pytest.mark.asyncio
async def test_batch_audit_scan_only_by_chapters_and_volume_strictly_readonly():
    store = _make_fake_store()

    # 1) Multi-chapter scan_only
    res = await run_batch_deslop_audit(
        store,  # type: ignore[arg-type]
        workspace_id="ws-1",
        user_id="u-1",
        book_id="book-1",
        chapter_ids=[
            "00000000-0000-4000-8000-000000000101",
            "00000000-0000-4000-8000-000000000102",
        ],
        mode="scan_only",
        normalize_format=True,
    )
    assert res["persisted"] is False
    assert res["mode"] == "scan_only"
    assert res["summary"]["chapter_count"] == 2
    assert res["summary"]["total_deslop_hits"] > 0
    assert res["summary"]["total_changed_paragraphs"] >= 1
    assert len(res["chapters"]) == 2

    ch1 = res["chapters"][0]
    assert ch1["chapter_num"] == 1
    assert ch1["normalized_title"] == "第1章 雨夜反杀"
    assert ch1["version"] == 3
    assert ch1["deslop_hit_count"] >= 3
    assert any(p["changed"] for p in ch1["paragraphs"])
    assert "屋内一时死寂" in ch1["revised_content"]
    assert "!!!" not in ch1["revised_content"]

    # 2) Volume-scoped scan_only (volume 1 covers chapter 1 only)
    vol_res = await run_batch_deslop_audit(
        store,  # type: ignore[arg-type]
        workspace_id="ws-1",
        user_id="u-1",
        book_id="book-1",
        volume_id="00000000-0000-4000-8000-000000000201",
        mode="scan_only",
    )
    assert vol_res["summary"]["chapter_count"] == 1
    assert vol_res["chapters"][0]["chapter_num"] == 1

    # Strictly read-only: zero DB writes and never touches pending_confirmations
    assert store.write_calls == []


@pytest.mark.asyncio
async def test_batch_audit_rejects_over_30_chapters():
    store = _make_fake_store()
    too_many = [f"00000000-0000-4000-8000-{i:012d}" for i in range(MAX_BATCH_AUDIT_CHAPTERS + 1)]
    with pytest.raises(ApiError) as exc_info:
        await run_batch_deslop_audit(
            store,  # type: ignore[arg-type]
            workspace_id="ws-1",
            user_id="u-1",
            book_id="book-1",
            chapter_ids=too_many,
            mode="scan_only",
        )
    assert exc_info.value.status_code == 400
    assert exc_info.value.code == "BATCH_AUDIT_LIMIT_EXCEEDED"


@pytest.mark.asyncio
async def test_batch_audit_auto_loads_mounted_deslop_skill_and_mock_rewrite(monkeypatch):
    from app.core import config as config_mod

    monkeypatch.setenv("LLM_MOCK_MODE", "true")
    config_mod.get_settings.cache_clear()

    skill_id = "00000000-0000-4000-8000-000000000301"
    store = _make_fake_store(
        book_slots={"deslop_polish": skill_id},
        skills={
            skill_id: {
                "id": skill_id,
                "workspace_id": "ws-1",
                "name": "去 AI 味冷峻精修",
                "slot": "deslop_polish",
                "content": "禁用瞳孔一缩与空气仿佛凝固，改用冷硬动作描写。",
                "metadata": "{}",
            }
        },
    )

    res = await run_batch_deslop_audit(
        store,  # type: ignore[arg-type]
        workspace_id="ws-1",
        user_id="u-1",
        book_id="book-1",
        chapter_ids=["00000000-0000-4000-8000-000000000101"],
        mode="deslop_rewrite",
        normalize_format=True,
    )
    assert res["persisted"] is False
    assert res["deslop_skill"] is not None
    assert res["deslop_skill"]["id"] == skill_id
    assert res["deslop_skill"]["name"] == "去 AI 味冷峻精修"

    ch1 = res["chapters"][0]
    assert "空气仿佛凝固" not in ch1["revised_content"]
    assert "瞳孔一缩" not in ch1["revised_content"]
    assert ch1["changed_paragraph_count"] >= 2
    assert store.write_calls == []


@pytest.mark.asyncio
async def test_batch_audit_deslop_rewrite_forwards_byok_and_skill_block(monkeypatch):
    from app.core import config as config_mod
    from app.modules.llm_gateway import gateway as gw_mod

    monkeypatch.setenv("LLM_MOCK_MODE", "false")
    config_mod.get_settings.cache_clear()

    captured: dict = {}

    async def _fake_byok_key(store, ws_id, user_id, provider="default"):
        captured["byok_lookup"] = (ws_id, user_id, provider)
        return "sk-test-byok-secret"

    async def _fake_complete(messages, **kwargs):
        captured["messages"] = messages
        captured["kwargs"] = kwargs
        return "[0] 屋内瞬间安静下来，他眼神一紧，这绝非偶然。\n[1] “别动！”对方冷笑一声，杀意逼近。\n[2] 他反手握住刀柄。"

    monkeypatch.setattr(gw_mod.gateway, "byok_key", _fake_byok_key)
    monkeypatch.setattr(gw_mod.gateway, "complete", _fake_complete)

    skill_id = "00000000-0000-4000-8000-000000000302"
    store = _make_fake_store(
        book_slots={"deslop_polish": skill_id},
        skills={
            skill_id: {
                "id": skill_id,
                "workspace_id": "ws-1",
                "name": "去腔调精修卡",
                "slot": "deslop_polish",
                "content": "删除所有翻译腔与过度修辞，台词短促有力。",
                "metadata": "{}",
            }
        },
        byok_settings={
            "model": "openai/deepseek-v4.1-flash",
            "base_url": "https://example.invalid/v1",
        },
    )

    try:
        res = await run_batch_deslop_audit(
            store,  # type: ignore[arg-type]
            workspace_id="ws-1",
            user_id="user-42",
            book_id="book-1",
            chapter_ids=["00000000-0000-4000-8000-000000000101"],
            mode="deslop_rewrite",
            normalize_format=True,
        )
    finally:
        monkeypatch.setenv("LLM_MOCK_MODE", "true")
        config_mod.get_settings.cache_clear()

    assert captured["byok_lookup"] == ("ws-1", "user-42", "default")
    assert captured["kwargs"]["model"] == "openai/deepseek-v4.1-flash"
    assert captured["kwargs"]["api_base"] == "https://example.invalid/v1"
    assert captured["kwargs"]["api_key"] == "sk-test-byok-secret"
    assert captured["kwargs"]["workspace_id"] == "ws-1"
    assert "优先级锁" in captured["messages"][0]["content"] or "真值" in captured["messages"][0]["content"]
    assert "去腔调精修卡" in captured["messages"][1]["content"]
    assert res["chapters"][0]["revised_content"].startswith("屋内瞬间安静下来")
    assert res["persisted"] is False
    assert store.write_calls == []
