"""Tests for P3 platform publisher draft plugin (zero migration)."""

from __future__ import annotations

from pathlib import Path
import io
import json
import zipfile

import pytest

from app.core.errors import ApiError, NotFoundError
from app.plugins.publisher.adapters import clean_fanqie_body, clean_fanqie_title
from app.plugins.publisher.service import (
    bind_chapter_url,
    get_bound_chapter_url,
    get_staged_draft_payload,
    list_platforms,
    prepare_publish_drafts,
)
from app.plugins.rank_radar.service import DEFAULT_EXTENSION_DIR, build_extension_zip


def test_list_platforms_contains_fanqie_and_planned():
    platforms = {p["id"]: p for p in list_platforms()}
    assert "fanqie" in platforms
    assert platforms["fanqie"]["enabled"] is True
    assert platforms["fanqie"]["status"] == "active"
    assert platforms["qidian"]["enabled"] is False
    assert platforms["qidian"]["status"] == "planned"
    assert platforms["qimao"]["enabled"] is False
    assert platforms["qimao"]["status"] == "planned"


def test_fanqie_format_cleaning_strips_markdown_and_normalizes_whitespace():
    raw = (
        "# 第一段标题\n\n"
        "> **陈默**缓缓抬起头，*眼神*微冷。\n\n"
        "---\n\n"
        "\u3000\u3000他看着[窗外](https://example.com)的暴雨，`倒计时`归零。\n\n\n"
        "  第三段内容。"
    )
    cleaned = clean_fanqie_body(raw)
    assert "#" not in cleaned
    assert "**" not in cleaned
    assert ">" not in cleaned
    assert "---" not in cleaned
    assert "\n\n" not in cleaned
    assert not cleaned.startswith("\u3000")
    assert cleaned.splitlines() == [
        "第一段标题",
        "陈默缓缓抬起头，眼神微冷。",
        "他看着窗外的暴雨，倒计时归零。",
        "第三段内容。",
    ]
    assert clean_fanqie_title("## **初入夜城**", 1) == "第1章 初入夜城"
    assert clean_fanqie_title("第3章 风雨欲来", 3) == "第3章 风雨欲来"


@pytest.mark.asyncio
async def test_prepare_and_pull_draft_payload_and_warnings():
    prepared = await prepare_publish_drafts(
        None,
        workspace_id="ws-1",
        platform="fanqie",
        chapters=[
            {
                "chapter_number": 1,
                "title": "",
                "content": "## **测试**\n\n\u3000\u3000这是一段极短的正文内容。",
            }
        ],
    )
    token = prepared["draft_token"]
    assert token.startswith("pub_")
    assert prepared["chapter_count"] == 1
    assert prepared["platform"] == "fanqie"
    assert prepared["target_url"] == "https://fanqienovel.com/main/writer/"
    assert len(prepared["warnings"]) == 2  # empty title + <1000 words

    # Retrieve payload twice (kept until TTL expiry for multi-chapter switching)
    pulled1 = get_staged_draft_payload(token)
    pulled2 = get_staged_draft_payload(token)
    assert pulled1["draft_token"] == token
    assert pulled2["chapters"][0]["content"] == "测试\n这是一段极短的正文内容。"
    assert "**" not in pulled2["chapters"][0]["content"]


@pytest.mark.asyncio
async def test_prepare_rejects_disabled_platform():
    with pytest.raises(ApiError) as exc:
        await prepare_publish_drafts(
            None,
            workspace_id="ws-1",
            platform="qidian",
            chapters=[{"chapter_number": 1, "title": "测试", "content": "内容"}],
        )
    assert exc.value.code == "PLATFORM_NOT_ENABLED"


def test_get_staged_draft_payload_missing_token_raises_404():
    with pytest.raises(NotFoundError):
        get_staged_draft_payload("pub_nonexistent_token")


@pytest.mark.asyncio
async def test_bind_chapter_url_persistence_and_prepare_returns_direct_url(tmp_path: Path):
    bindings_file = tmp_path / "publisher_bindings.json"
    direct_url = "https://fanqienovel.com/main/writer/book-123/publish/new"

    assert get_bound_chapter_url("book-123", "fanqie", bindings_path=bindings_file) is None

    saved = bind_chapter_url(
        book_id="book-123",
        platform="fanqie",
        target_url=direct_url,
        bindings_path=bindings_file,
    )
    assert saved["target_url"] == direct_url
    assert bindings_file.is_file()
    assert get_bound_chapter_url("book-123", "fanqie", bindings_path=bindings_file) == direct_url

    prepared = await prepare_publish_drafts(
        None,
        workspace_id="ws-1",
        platform="fanqie",
        book_id="book-123",
        book_title="问道沧溟",
        chapters=[{"chapter_number": 1, "title": "第1章 初章", "content": "正文内容"}],
        bindings_path=bindings_file,
    )
    assert prepared["book_id"] == "book-123"
    assert prepared["book_title"] == "问道沧溟"
    assert prepared["target_chapter_url"] == direct_url

    pulled = get_staged_draft_payload(prepared["draft_token"])
    assert pulled["target_chapter_url"] == direct_url
    assert pulled["book_title"] == "问道沧溟"


def test_extension_zip_manifest_version_is_1_2_0():
    raw_zip = build_extension_zip(DEFAULT_EXTENSION_DIR)
    with zipfile.ZipFile(io.BytesIO(raw_zip), "r") as zf:
        names = set(zf.namelist())
        assert "content_fanqie_writer.js" in names
        manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
        assert manifest["version"] == "1.2.0"
