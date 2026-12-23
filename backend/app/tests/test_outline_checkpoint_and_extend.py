"""Unit tests for outline checkpoint summary cleanup and concrete extend titles."""

from __future__ import annotations

import json
from typing import Any
from uuid import uuid4

import pytest

from app.modules.outline.schemas import CheckpointRequest, ExtendOutlineRequest
from app.modules.outline.service import (
    _format_chapter_label,
    extend_outline_chapters,
    run_outline_checkpoint,
)


class _FakeOutlineStore:
    def __init__(self, book_id: str, ws_id: str) -> None:
        self.book_id = book_id
        self.ws_id = ws_id
        self.saved_volume: dict[str, Any] | None = None
        self.inserted_chapters: list[dict[str, Any]] = []

    async def fetch_one(self, query: str, params: dict[str, Any] | None = None) -> dict[str, Any] | None:
        p = params or {}
        if "FROM books" in query:
            return {"id": self.book_id, "workspace_id": self.ws_id, "title": "规则残响", "version": 1}
        if "FROM fact_snapshots" in query:
            return {
                "chapter_num": 10,
                "facts": {
                    "character_states": {
                        "C01 陈默": {"realm": "规则残响面板 Lv0", "key_event": "反将方锐"},
                        "周铁山": {"realm": "觉醒前兆", "key_event": "强压总馆内乱"},
                    },
                    "location_states": {"当前地点": {"status": "青狼总馆会客室", "trigger_event": "对峙"}},
                    "item_states": {"ITEM02 聚气石": {"holder": "陈默", "status": "active"}},
                    "conflict_progress": {"陈默vs青狼总馆": {"status": "progress", "progress_event": "裂痕公开"}},
                    "deadline_constraints": {
                        "灵气潮汐": {"status": "active", "trigger": "灵气潮汐倒计时31小时", "due_at": "31:07:12"}
                    },
                },
            }
        if "FROM chapters" in query and "COALESCE(content" in query:
            return {
                "num": 10,
                "title": "总馆对峙",
                "content": "茶几上的名片忽然泛起冷光。方锐压低声音道：处置会提前到了今晚。",
            }
        if "FROM book_volumes" in query:
            return None
        if "INSERT INTO book_volumes" in query:
            self.saved_volume = {
                "id": str(uuid4()),
                "volume_num": p["v"],
                "title": p["title"],
                "summary": p["summary"],
                "climax_design": p["climax"],
                "chapter_start": 1,
                "chapter_end": p["cend"],
            }
            return self.saved_volume
        if "INSERT INTO chapters" in query:
            row = {
                "id": str(uuid4()),
                "book_id": p["book"],
                "num": p["num"],
                "title": p["title"],
                "status": "draft",
                "is_published": False,
                "word_count": 0,
                "beats": json.loads(p["beats"]),
                "outline_word_count": p["owc"],
                "scene_type": p["scene_type"],
                "version": 1,
            }
            self.inserted_chapters.append(row)
            return row
        return None

    async def fetch_all(self, query: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        if "FROM open_loops" in query:
            return [
                {"code": "F03", "title": "处置会替死鬼名单", "opened_chapter": 1},
                {"code": "F05", "title": "血手断臂旧事", "opened_chapter": 4},
            ]
        if "FROM chapters" in query:
            return [
                {
                    "num": i,
                    "title": f"第{i}章" if i == 5 else f"第{i}章 局势推进",
                    "is_published": True,
                    "word_count": 2100,
                    "beats_len": 4,
                    "content": "",
                    "scene_type": "压迫蓄力" if i % 2 == 1 else "信息差反转",
                }
                for i in range(1, 11)
            ]
        return []

    async def execute(self, query: str, params: dict[str, Any] | None = None) -> int:
        return 1


@pytest.mark.asyncio
async def test_checkpoint_resolves_entity_ids_and_deduplicates_chapter_titles():
    assert _format_chapter_label(5, "第5章") == "第5章"
    assert _format_chapter_label(5, "第5章 暗夜交锋") == "第5章(暗夜交锋)"

    book_id = str(uuid4())
    ws_id = str(uuid4())
    store = _FakeOutlineStore(book_id, ws_id)

    res = await run_outline_checkpoint(
        store,
        workspace_id=ws_id,
        book_id=book_id,
        payload=CheckpointRequest(window_size=10),
    )
    assert "第5章(第5章)" not in res.stage_summary
    assert "第5章" in res.stage_summary
    assert "处置会替死鬼名单" in res.stage_summary
    assert "血手断臂旧事" in res.stage_summary


@pytest.mark.asyncio
async def test_extend_outline_generates_concrete_titles_and_volume_design():
    book_id = str(uuid4())
    ws_id = str(uuid4())
    user_id = str(uuid4())
    store = _FakeOutlineStore(book_id, ws_id)

    res = await extend_outline_chapters(
        store,
        workspace_id=ws_id,
        book_id=book_id,
        user_id=user_id,
        payload=ExtendOutlineRequest(batch_size=10),
    )
    assert res.chapter_start == 11
    assert res.chapter_end == 20
    assert res.generated_count == 10

    forbidden_stems = ("越级反杀·", "危机压境·", "暗牌识破·", "入局新图·")
    for ch in res.chapters:
        assert not any(stem in ch.title for stem in forbidden_stems), f"Template title leaked: {ch.title}"

    assert store.saved_volume is not None
    assert "基于第10章15维事实账本延展的主线推进卷" not in store.saved_volume["summary"]
    assert "阶段终极反杀与关键伏笔兑现" not in store.saved_volume["climax_design"]
    assert "陈默vs青狼总馆" in store.saved_volume["summary"]
    assert "灵气潮汐" in store.saved_volume["climax_design"]
