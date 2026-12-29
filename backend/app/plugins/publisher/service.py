"""In-memory TTL draft staging service for the publisher draft plugin (zero migration)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

from app.core.errors import ApiError, NotFoundError
from app.plugins.publisher.adapters import PLATFORM_ADAPTERS, PlatformAdapter

DRAFT_TTL_SECONDS = 30 * 60

# Process-local staged draft store: token -> {"expires_at": datetime, "data": dict}
_DRAFT_STORE: dict[str, dict[str, Any]] = {}


def _prune_expired(now: datetime | None = None) -> None:
    ref = now or datetime.now(timezone.utc)
    expired = [tok for tok, entry in _DRAFT_STORE.items() if entry["expires_at"] <= ref]
    for tok in expired:
        _DRAFT_STORE.pop(tok, None)


def list_platforms() -> list[dict[str, Any]]:
    return [adapter.to_dict() for adapter in PLATFORM_ADAPTERS.values()]


def get_adapter(platform_id: str) -> PlatformAdapter:
    pid = (platform_id or "fanqie").strip().lower()
    adapter = PLATFORM_ADAPTERS.get(pid)
    if adapter is None:
        raise ApiError(f"不支持的发布平台：{platform_id}", status_code=400, code="UNSUPPORTED_PLATFORM")
    if not adapter.enabled:
        raise ApiError(
            f"平台「{adapter.name}」适配器暂为规划态（enabled=false），当前仅支持番茄作家专区",
            status_code=400,
            code="PLATFORM_NOT_ENABLED",
        )
    return adapter


async def _load_chapters_from_db(
    store: Any,
    *,
    workspace_id: str,
    book_id: str,
    chapter_numbers: list[int],
) -> list[dict[str, Any]]:
    if not chapter_numbers:
        rows = await store.fetch_all(
            "SELECT num, title, content FROM chapters "
            "WHERE workspace_id = :ws AND book_id = :bid "
            "ORDER BY num ASC LIMIT 50",
            {"ws": workspace_id, "bid": book_id},
        )
    else:
        nums = sorted({int(n) for n in chapter_numbers if int(n) > 0})
        placeholders = ", ".join(f":n{i}" for i in range(len(nums)))
        params: dict[str, Any] = {"ws": workspace_id, "bid": book_id}
        for i, n in enumerate(nums):
            params[f"n{i}"] = n
        rows = await store.fetch_all(
            f"SELECT num, title, content FROM chapters "
            f"WHERE workspace_id = :ws AND book_id = :bid AND num IN ({placeholders}) "
            f"ORDER BY num ASC",
            params,
        )
    return [
        {
            "chapter_number": int(r["num"]),
            "title": str(r.get("title") or ""),
            "content": str(r.get("content") or ""),
            "author_note": "",
        }
        for r in rows
    ]


async def prepare_publish_drafts(
    store: Any,
    *,
    workspace_id: str,
    platform: str = "fanqie",
    book_id: str | None = None,
    chapter_numbers: list[int] | None = None,
    chapters: list[dict[str, Any]] | None = None,
    ttl_seconds: int = DRAFT_TTL_SECONDS,
) -> dict[str, Any]:
    """Clean, validate, stage chapters with a 30-minute draft_token for browser extension fill."""
    adapter = get_adapter(platform)
    _prune_expired()

    raw_chapters: list[dict[str, Any]] = []
    if chapters is not None and len(chapters) > 0:
        raw_chapters = list(chapters)
    elif book_id:
        raw_chapters = await _load_chapters_from_db(
            store,
            workspace_id=workspace_id,
            book_id=book_id,
            chapter_numbers=chapter_numbers or [],
        )
    else:
        raise ApiError("请提供 chapters 或 book_id + chapter_numbers", status_code=400, code="MISSING_DRAFT_INPUT")

    if not raw_chapters:
        raise ApiError("未找到可推送的章节内容", status_code=404, code="NO_CHAPTERS_TO_PUBLISH")

    formatted_chapters: list[dict[str, Any]] = []
    warnings: list[str] = []
    total_words = 0

    for item in raw_chapters[:50]:
        ch_num = int(item.get("chapter_number") or 0)
        raw_title = str(item.get("title") or "")
        raw_content = str(item.get("content") or "")
        raw_note = str(item.get("author_note") or "")
        cleaned = adapter.format_chapter(ch_num, raw_title, raw_content, raw_note)
        formatted_chapters.append(cleaned)
        total_words += cleaned["word_count"]

        if not raw_title.strip():
            warnings.append(f"第 {ch_num or '?'} 章标题为空，请填充后补充标题")
        if len(cleaned["title"]) > adapter.max_title_len:
            warnings.append(f"第 {ch_num or '?'} 章标题超过 {adapter.max_title_len} 字建议上限")
        if cleaned["word_count"] < adapter.min_recommended_words:
            warnings.append(
                f"第 {ch_num or '?'} 章有效字数仅 {cleaned['word_count']} 字（低于 {adapter.name} 建议 {adapter.min_recommended_words} 字）"
            )

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(seconds=max(60, ttl_seconds))
    token = f"pub_{uuid4().hex}"

    payload = {
        "draft_token": token,
        "platform": adapter.id,
        "platform_name": adapter.name,
        "target_url": adapter.target_url,
        "created_at": now.isoformat(),
        "expires_at": expires_at.isoformat(),
        "chapter_count": len(formatted_chapters),
        "total_words": total_words,
        "warnings": warnings,
        "chapters": formatted_chapters,
    }
    _DRAFT_STORE[token] = {
        "expires_at": expires_at,
        "data": payload,
    }

    chapters_preview = [
        {
            "chapter_number": ch["chapter_number"],
            "title": ch["title"],
            "word_count": ch["word_count"],
            "content_preview": ch["content"][:160],
        }
        for ch in formatted_chapters
    ]

    return {
        "draft_token": token,
        "platform": adapter.id,
        "platform_name": adapter.name,
        "target_url": adapter.target_url,
        "expires_at": expires_at.isoformat(),
        "chapter_count": len(formatted_chapters),
        "total_words": total_words,
        "warnings": warnings,
        "chapters_preview": chapters_preview,
    }


def get_staged_draft_payload(draft_token: str) -> dict[str, Any]:
    """Retrieve staged draft payload by token (kept alive until TTL expiry for multi-chapter switching)."""
    _prune_expired()
    entry = _DRAFT_STORE.get((draft_token or "").strip())
    if entry is None:
        raise NotFoundError("草稿暂存已过期或不存在，请回到墨衡重新推送")
    return dict(entry["data"])
