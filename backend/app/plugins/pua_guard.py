"""Tiered Unicode Private Use Area (PUA) detection & quarantine guard.

Handles obfuscated ranking exports (e.g., Fanqie font-obfuscated titles/intros
containing characters in [\\uE000-\\uF8FF]) with tiered enforcement:
- Market Radar ingest: quarantine garbled text fields while preserving category
  numerical statistics and plaintext fields such as ``last_chapter``.
- Single Deconstruct & RAG/Lore indexing: strict HTTP 422 rejection so garbled
  text never pollutes jieba segmentation or pgvector RRF retrieval.
"""

from __future__ import annotations

from collections import defaultdict
import re
import statistics
from typing import TYPE_CHECKING, Any

from app.core.errors import ApiError

if TYPE_CHECKING:
    from app.modules.prewriting.schemas import BoardItem

PUA_PATTERN = re.compile(r"[\uE000-\uF8FF]")
_NUMBER_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(万|w|W|千|k|K)?")


def parse_read_count(raw: Any) -> int:
    """Parse numeric or shorthand Chinese read counts (e.g. '26.1万' -> 261000)."""
    if isinstance(raw, (int, float)) and not isinstance(raw, bool):
        return max(0, int(raw))
    text = str(raw or "").strip()
    match = _NUMBER_RE.search(text)
    if not match:
        return 0
    val = float(match.group(1))
    unit = (match.group(2) or "").lower()
    if unit in {"万", "w"}:
        val *= 10000
    elif unit in {"千", "k"}:
        val *= 1000
    return max(0, int(val))


def scan_pua_text(text: str | None) -> dict[str, Any]:
    """Inspect text for Unicode Private Use Area characters ([\\uE000-\\uF8FF])."""
    raw = str(text or "")
    if not raw:
        return {
            "has_pua": False,
            "pua_count": 0,
            "total_chars": 0,
            "pua_ratio": 0.0,
            "sample_chars": [],
        }
    matches = PUA_PATTERN.findall(raw)
    total_chars = max(1, len(raw))
    unique_samples: list[str] = []
    for ch in matches:
        code_hex = f"U+{ord(ch):04X}"
        if code_hex not in unique_samples:
            unique_samples.append(code_hex)
        if len(unique_samples) >= 8:
            break
    return {
        "has_pua": bool(matches),
        "pua_count": len(matches),
        "total_chars": len(raw),
        "pua_ratio": round(len(matches) / total_chars, 4),
        "sample_chars": unique_samples,
    }


def has_pua(text: str | None) -> bool:
    return bool(PUA_PATTERN.search(str(text or "")))


def assert_no_pua_text(text: str | None, *, source: str) -> None:
    """Strictly reject PUA-garbled prose before deconstruction or lore_chunks indexing."""
    report = scan_pua_text(text)
    if report["has_pua"]:
        raise ApiError(
            (
                f"{source} 检测到 {report['pua_count']} 个 Unicode PUA 字体混淆乱码字符"
                f"（示例：{', '.join(report['sample_chars'])}），已阻断入库以免污染拆书分析与 RRF 检索。"
            ),
            status_code=422,
            code="PUA_GARBLED_TEXT",
            details={
                "source": source,
                "pua_count": report["pua_count"],
                "pua_ratio": report["pua_ratio"],
                "sample_chars": report["sample_chars"],
            },
        )


def parse_fanqie_categories_json(payload: dict[str, Any]) -> list[BoardItem]:
    """Normalize Fanqie-style ``categories[].books[]`` (or ``books[]``) JSON into BoardItem list."""
    from app.modules.prewriting.schemas import BoardItem

    items: list[BoardItem] = []

    categories = payload.get("categories")
    if isinstance(categories, list):
        for cat in categories:
            if not isinstance(cat, dict):
                continue
            cat_name = str(cat.get("name") or cat.get("category") or "未分类").strip() or "未分类"
            books = cat.get("books")
            if not isinstance(books, list):
                continue
            for idx, book in enumerate(books, start=1):
                if not isinstance(book, dict):
                    continue
                reads_val = (
                    parse_read_count(book.get("read_count"))
                    or parse_read_count(book.get("reads"))
                    or parse_read_count((book.get("heat_metric") or {}).get("value") if isinstance(book.get("heat_metric"), dict) else 0)
                )
                book_cat = str(book.get("category") or cat_name).strip() or cat_name
                extra_tags = [str(t).strip() for t in (book.get("tags") or []) if str(t).strip()]
                tags = list(dict.fromkeys([book_cat, *extra_tags]))
                title = str(book.get("title") or "").strip() or f"{book_cat}榜单样本#{idx}"
                summary = str(book.get("intro") or book.get("summary") or book.get("blurb") or "").strip()
                items.append(
                    BoardItem(
                        rank=int(book.get("rank") or idx),
                        title=title,
                        tags=tags,
                        heat_metric={"label": "在读", "value": reads_val},
                        word_count=parse_read_count(book.get("word_count") or 0),
                        summary=summary,
                        extra={
                            "category": book_cat,
                            "category_id": str(cat.get("category_id") or ""),
                            "bookid": str(book.get("bookid") or ""),
                            "author": str(book.get("author") or ""),
                            "reads": str(book.get("reads") or ""),
                            "read_count": reads_val,
                            "status": str(book.get("status") or ""),
                            "rank_diff": book.get("rank_diff", 0),
                            "last_chapter": str(book.get("last_chapter") or ""),
                            "url": str(book.get("url") or ""),
                        },
                    )
                )

    if not items and isinstance(payload.get("books"), list):
        for idx, book in enumerate(payload["books"], start=1):
            if not isinstance(book, dict):
                continue
            reads_val = parse_read_count(book.get("read_count") or book.get("reads") or 0)
            book_cat = str(book.get("category") or "热门赛道").strip()
            title = str(book.get("title") or "").strip() or f"{book_cat}榜单样本#{idx}"
            summary = str(book.get("intro") or book.get("summary") or book.get("blurb") or "").strip()
            items.append(
                BoardItem(
                    rank=int(book.get("rank") or idx),
                    title=title,
                    tags=list(dict.fromkeys([book_cat, *(str(t).strip() for t in (book.get("tags") or []) if str(t).strip())])),
                    heat_metric={"label": "在读", "value": reads_val},
                    word_count=parse_read_count(book.get("word_count") or 0),
                    summary=summary,
                    extra={
                        "category": book_cat,
                        "bookid": str(book.get("bookid") or ""),
                        "author": str(book.get("author") or ""),
                        "reads": str(book.get("reads") or ""),
                        "read_count": reads_val,
                        "status": str(book.get("status") or ""),
                        "rank_diff": book.get("rank_diff", 0),
                        "last_chapter": str(book.get("last_chapter") or ""),
                    },
                )
            )

    return items


def _item_category(item: BoardItem) -> str:
    extra = item.extra if isinstance(item.extra, dict) else {}
    raw_cat = str(extra.get("category") or "").strip()
    if raw_cat and not has_pua(raw_cat):
        return raw_cat
    for tag in item.tags:
        clean_tag = str(tag).strip()
        if clean_tag and not has_pua(clean_tag):
            return clean_tag
    return "未分类"


def _item_reads(item: BoardItem) -> int:
    extra = item.extra if isinstance(item.extra, dict) else {}
    return (
        parse_read_count(extra.get("read_count"))
        or parse_read_count(extra.get("reads"))
        or parse_read_count((item.heat_metric or {}).get("value") if isinstance(item.heat_metric, dict) else 0)
    )


def inspect_board_items_pua(items: list[BoardItem]) -> dict[str, Any]:
    """Scan board items for PUA obfuscation, preserving numerical category stats & plaintext last_chapter."""
    total_items = len(items)
    contaminated_items = 0
    contaminated_fields: dict[str, int] = {
        "title": 0,
        "summary": 0,
        "tags": 0,
        "author": 0,
        "last_chapter": 0,
    }
    grouped_reads: dict[str, list[int]] = defaultdict(list)
    grouped_surge: dict[str, int] = defaultdict(int)
    grouped_chapters: dict[str, list[str]] = defaultdict(list)
    plaintext_last_chapters: list[dict[str, Any]] = []

    for item in items:
        extra = item.extra if isinstance(item.extra, dict) else {}
        title_bad = has_pua(item.title)
        summary_bad = has_pua(item.summary)
        tags_bad = any(has_pua(tag) for tag in item.tags)
        author_bad = has_pua(str(extra.get("author") or ""))
        last_ch = str(extra.get("last_chapter") or "").strip()
        last_ch_bad = bool(last_ch and has_pua(last_ch))

        if title_bad:
            contaminated_fields["title"] += 1
        if summary_bad:
            contaminated_fields["summary"] += 1
        if tags_bad:
            contaminated_fields["tags"] += 1
        if author_bad:
            contaminated_fields["author"] += 1
        if last_ch_bad:
            contaminated_fields["last_chapter"] += 1
        if title_bad or summary_bad or tags_bad or author_bad:
            contaminated_items += 1

        category = _item_category(item)
        reads = _item_reads(item)
        grouped_reads[category].append(reads)

        rank_diff = extra.get("rank_diff", 0)
        try:
            rank_diff_num = int(rank_diff)
        except (TypeError, ValueError):
            rank_diff_num = 0
        if rank_diff_num > 0:
            grouped_surge[category] += 1

        if last_ch and not last_ch_bad:
            if len(grouped_chapters[category]) < 3:
                grouped_chapters[category].append(last_ch)
            plaintext_last_chapters.append(
                {
                    "rank": item.rank,
                    "category": category,
                    "reads": reads,
                    "rank_diff": rank_diff_num,
                    "last_chapter": last_ch,
                }
            )

    category_stats: list[dict[str, Any]] = []
    for category, reads_list in grouped_reads.items():
        non_zero = [r for r in reads_list if r > 0]
        base = non_zero or reads_list
        avg_reads = int(round(sum(base) / len(base))) if base else 0
        median_reads = int(round(statistics.median(base))) if base else 0
        max_reads = max(base) if base else 0
        category_stats.append(
            {
                "category": category,
                "book_count": len(reads_list),
                "avg_reads": avg_reads,
                "median_reads": median_reads,
                "max_reads": max_reads,
                "surge_count": grouped_surge.get(category, 0),
                "sample_last_chapters": grouped_chapters.get(category, []),
            }
        )
    category_stats.sort(key=lambda row: (-row["avg_reads"], -row["book_count"], row["category"]))

    plaintext_last_chapters.sort(key=lambda row: (-row["rank_diff"], -row["reads"], row["rank"]))
    clean_items = max(0, total_items - contaminated_items)
    contaminated_ratio = round(contaminated_items / max(1, total_items), 4) if total_items else 0.0
    has_pua_flag = contaminated_items > 0

    warnings: list[str] = []
    if has_pua_flag:
        warnings.append(
            f"检测到 {contaminated_items}/{total_items} 本榜单样本的书名或简介包含 Unicode PUA 字体混淆乱码 ([\\uE000-\\uF8FF])，"
            "已自动隔离乱码文本防止污染拆书与 RRF 检索；"
            f"已完整保留 {len(category_stats)} 个分类的在读/排名飙升数值统计与 {len(plaintext_last_chapters)} 条明文最新章节标题。"
        )
        if clean_items == 0:
            warnings.append(
                "当前导入样本书名/简介均为前端混淆编码，建议仅将分类热度指标与明文最新章节作为赛道趋势参考；"
                "如需对标拆书，请粘贴真实明文章节样本。"
            )

    return {
        "has_pua": has_pua_flag,
        "total_items": total_items,
        "contaminated_items": contaminated_items,
        "clean_items": clean_items,
        "contaminated_ratio": contaminated_ratio,
        "contaminated_fields": contaminated_fields,
        "category_stats": category_stats,
        "plaintext_last_chapters": plaintext_last_chapters[:15],
        "warnings": warnings,
    }
