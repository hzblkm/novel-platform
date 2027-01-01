"""Tests for Phase 3 single-chapter quality analysis endpoint."""

import uuid

import pytest

from app.core.deps import get_store
from app.tests.conftest import BOOK_ID, USER_ID, WORKSPACE_ID


async def _seed_chapter(
    *,
    workspace_id: str = WORKSPACE_ID,
    user_id: str = USER_ID,
    book_id: str = BOOK_ID,
    chapter_num: int = 1,
    title: str = "风雨入京",
    content: str = "",
):
    store = get_store()
    await store.execute(
        "INSERT INTO chapters (id, workspace_id, created_by, book_id, num, title, content, word_count, is_published) "
        "VALUES (:cid, :ws, :u, :book, :num, :title, :content, :wc, false)",
        {
            "cid": str(uuid.uuid4()),
            "ws": workspace_id,
            "u": user_id,
            "book": book_id,
            "num": chapter_num,
            "title": title,
            "content": content,
            "wc": len("".join(content.split())),
        },
    )


@pytest.mark.asyncio
async def test_analyze_chapter_deterministic_report(client, seeded_book, headers):
    prose = (
        "暮色压低了青石长街的檐角，林砚握紧了袖中那柄微凉的短刃。\n"
        "“你确定消息没走漏？”苏晚压低声音，目光迅速扫过街口茶寮。\n"
        "“没人知道我今晚会回来。”林砚冷笑一声，抬脚踹开了后院木门。\n"
        "屋内骤然静得只剩灯花爆裂声，桌案上摊着一封尚未干透的血书，门外却突然响起了整齐而沉重的脚步声？"
    )
    await _seed_chapter(content=prose)

    resp = await client.post(
        f"/api/v1/books/{BOOK_ID}/chapters/1/analyze",
        json={},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["book_id"] == BOOK_ID
    assert data["chapter_num"] == 1
    assert data["chapter_title"] == "风雨入京"
    assert data["word_count"] > 0
    assert data["analysis_mode"] == "deterministic"
    assert 0 <= data["overall_score"] <= 100

    dims = data["dimensions"]
    for key in (
        "pacing",
        "hook_strength",
        "conflict_tension",
        "character_consistency",
        "prose_quality",
    ):
        assert key in dims
        assert 0 <= dims[key] <= 100

    metrics = data["metrics"]
    assert metrics["paragraph_count"] == 4
    assert metrics["avg_paragraph_chars"] > 0
    assert 0.0 <= metrics["dialogue_ratio"] <= 1.0
    assert isinstance(metrics["deslop_hit_count"], int)
    assert isinstance(data["highlights"], list)
    assert isinstance(data["issues"], list)
    assert isinstance(data["summary"], str) and data["summary"]


@pytest.mark.asyncio
async def test_analyze_empty_chapter(client, seeded_book, headers):
    await _seed_chapter(chapter_num=2, title="空白章", content="   ")

    resp = await client.post(
        f"/api/v1/books/{BOOK_ID}/chapters/2/analyze",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["word_count"] == 0
    assert data["overall_score"] == 0
    assert data["analysis_mode"] == "deterministic"
    assert data["metrics"]["paragraph_count"] == 0
    assert len(data["issues"]) >= 1


@pytest.mark.asyncio
async def test_analyze_cross_workspace_isolation_returns_404(client, seeded_book):
    other_ws = str(uuid.UUID(int=999))
    await _seed_chapter(content="这是仅属于原工作区的章节正文。")

    resp = await client.post(
        f"/api/v1/books/{BOOK_ID}/chapters/1/analyze",
        json={"model_profile_id": None},
        headers={"X-Workspace-Id": other_ws, "X-User-Id": USER_ID},
    )
    assert resp.status_code == 404, resp.text
