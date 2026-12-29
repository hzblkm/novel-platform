"""Fanqie Rank Radar plugin service (zero migration, file-backed snapshots)."""

from __future__ import annotations

from datetime import date, datetime, timezone
import io
import json
from pathlib import Path
import re
from typing import Any
import zipfile

from app.core.errors import ApiError
from app.modules.templates.service import list_templates

REPO_ROOT = Path(__file__).resolve().parents[4]
DEFAULT_SNAPSHOT_DIR = REPO_ROOT / "backend" / "data" / "rank_snapshots"
DEFAULT_EXTENSION_DIR = REPO_ROOT / "extensions" / "fanqie-rank-sync"
FRESHNESS_MAX_DAYS = 30
COOLING_DROP_PCT = -20.0

_SAFE_SOURCE_RE = re.compile(r"[^a-zA-Z0-9_-]+")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_NUM_UNIT_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(亿|万|w|W|k|K)?")


def parse_reading_count(value: Any) -> int:
    """Tolerantly parse reading/heat counts such as 180182, '18.5万', '1.2亿在读', '3.4k'."""
    if value is None or isinstance(value, bool):
        return 0
    if isinstance(value, (int, float)):
        return max(0, int(round(value)))
    text = str(value).strip().replace(",", "").replace(" ", "")
    if not text:
        return 0
    match = _NUM_UNIT_RE.search(text)
    if not match:
        return 0
    num = float(match.group(1))
    unit = (match.group(2) or "").lower()
    if unit == "亿":
        num *= 100_000_000
    elif unit in ("万", "w"):
        num *= 10_000
    elif unit == "k":
        num *= 1_000
    return max(0, int(round(num)))


def _sanitize_source(source: str | None) -> str:
    cleaned = _SAFE_SOURCE_RE.sub("_", (source or "fanqie").strip().lower()).strip("_")
    return cleaned[:32] or "fanqie"


def _normalize_date(raw_date: str | None) -> str:
    text = (raw_date or "").strip()[:10]
    if _DATE_RE.match(text):
        try:
            date.fromisoformat(text)
            return text
        except ValueError:
            pass
    return datetime.now(timezone.utc).date().isoformat()


def _normalize_items(raw_items: list[Any]) -> tuple[list[dict[str, Any]], int]:
    """Normalize and deduplicate rank snapshot items. Returns (items, dropped_duplicates)."""
    deduped: dict[tuple[str, str], dict[str, Any]] = {}
    dropped = 0
    for idx, raw in enumerate(raw_items, start=1):
        if not isinstance(raw, dict):
            continue
        title = str(raw.get("title") or raw.get("book_name") or raw.get("name") or "").strip()
        if not title:
            continue
        author = str(raw.get("author") or raw.get("author_name") or "").strip()
        category = str(raw.get("category") or raw.get("subgenre") or raw.get("genre") or "未分类").strip() or "未分类"
        reading_raw = raw.get("reading_count")
        if reading_raw is None:
            reading_raw = raw.get("heat") if raw.get("heat") is not None else raw.get("read_count")
        if reading_raw is None:
            reading_raw = raw.get("reading_text")
        reading_count = parse_reading_count(reading_raw)
        reading_text = str(raw.get("reading_text") or (reading_raw if isinstance(reading_raw, str) else "")).strip()
        if not reading_text and reading_count > 0:
            reading_text = f"{round(reading_count / 10000, 2)}万" if reading_count >= 10000 else str(reading_count)
        summary = str(raw.get("summary") or raw.get("desc") or raw.get("description") or "").strip()[:400]
        url = str(raw.get("url") or raw.get("link") or "").strip()[:300]
        raw_rank = raw.get("rank")
        try:
            rank = int(raw_rank) if raw_rank is not None else idx
        except (TypeError, ValueError):
            rank = idx

        item = {
            "rank": max(1, rank),
            "title": title[:120],
            "author": author[:80],
            "category": category[:60],
            "reading_count": reading_count,
            "reading_text": reading_text[:40],
            "summary": summary,
            "url": url,
        }
        key = (title.lower(), author.lower() or url.lower())
        existing = deduped.get(key)
        if existing is not None:
            dropped += 1
            if item["reading_count"] > existing["reading_count"] or (
                not existing["summary"] and item["summary"]
            ):
                deduped[key] = item
        else:
            deduped[key] = item

    items = sorted(deduped.values(), key=lambda x: (x["rank"], -x["reading_count"], x["title"]))
    return items, dropped


def _aggregate_categories(items: list[dict[str, Any]]) -> dict[str, dict[str, int]]:
    buckets: dict[str, list[int]] = {}
    for item in items:
        cat = str(item.get("category") or "未分类")
        buckets.setdefault(cat, []).append(int(item.get("reading_count") or 0))
    stats: dict[str, dict[str, int]] = {}
    for cat, readings in sorted(
        buckets.items(),
        key=lambda kv: (-(sum(kv[1]) / max(1, len(kv[1]))), -len(kv[1]), kv[0]),
    ):
        stats[cat] = {
            "book_count": len(readings),
            "avg_reading": int(round(sum(readings) / len(readings))) if readings else 0,
            "top1_reading": max(readings) if readings else 0,
        }
    return stats


def import_rank_snapshot(
    payload: dict[str, Any],
    *,
    snapshot_dir: Path | None = None,
) -> dict[str, Any]:
    """Validate, aggregate, deduplicate and persist a rank snapshot JSON file."""
    if not isinstance(payload, dict):
        raise ApiError("榜单快照格式必须为 JSON 对象", status_code=400, code="INVALID_SNAPSHOT")

    raw_items = payload.get("items") or payload.get("books") or payload.get("list") or []
    if not isinstance(raw_items, list):
        raise ApiError("榜单快照 items 字段必须为数组", status_code=400, code="INVALID_SNAPSHOT_ITEMS")

    source = _sanitize_source(str(payload.get("source") or "fanqie"))
    snapshot_date = _normalize_date(payload.get("snapshot_date") or payload.get("date"))
    channel = str(payload.get("channel") or "male_new").strip()[:60] or "male_new"
    items, dropped = _normalize_items(raw_items)
    if not items:
        raise ApiError("未解析到任何有效榜单条目（至少需包含 title）", status_code=400, code="EMPTY_SNAPSHOT")

    categories = _aggregate_categories(items)
    saved_at = datetime.now(timezone.utc).isoformat()
    snapshot_doc = {
        "source": source,
        "snapshot_date": snapshot_date,
        "channel": channel,
        "saved_at": saved_at,
        "total_count": len(items),
        "deduped_count": dropped,
        "categories": categories,
        "items": items,
    }

    target_dir = Path(snapshot_dir or DEFAULT_SNAPSHOT_DIR)
    target_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{snapshot_date}_{source}.json"
    out_path = target_dir / filename
    out_path.write_text(json.dumps(snapshot_doc, ensure_ascii=False, indent=2), encoding="utf-8")

    return _snapshot_summary(snapshot_doc, filename=filename)


def _snapshot_summary(doc: dict[str, Any], *, filename: str) -> dict[str, Any]:
    return {
        "filename": filename,
        "source": str(doc.get("source") or "fanqie"),
        "snapshot_date": str(doc.get("snapshot_date") or ""),
        "channel": str(doc.get("channel") or "male_new"),
        "saved_at": str(doc.get("saved_at") or ""),
        "total_count": int(doc.get("total_count") or len(doc.get("items") or [])),
        "deduped_count": int(doc.get("deduped_count") or 0),
        "categories": dict(doc.get("categories") or {}),
    }


def _load_latest_snapshot(snapshot_dir: Path) -> tuple[dict[str, Any], str] | None:
    if not snapshot_dir.exists() or not snapshot_dir.is_dir():
        return None
    files = sorted(
        (p for p in snapshot_dir.glob("*.json") if p.is_file()),
        key=lambda p: (p.name[:10], p.stat().st_mtime, p.name),
        reverse=True,
    )
    for fp in files:
        try:
            data = json.loads(fp.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(data, dict):
            return data, fp.name
    return None


def _match_category(
    categories: dict[str, dict[str, int]],
    subgenre: str,
    name: str,
    tags: list[str],
) -> tuple[str | None, dict[str, int] | None]:
    if not categories:
        return None, None
    candidates = [subgenre.strip(), name.strip(), *(str(t).strip() for t in tags)]
    # Expand compound strings like "都市高武 · 概念/机制外挂"
    tokens: list[str] = []
    for c in candidates:
        if not c:
            continue
        tokens.append(c)
        for part in re.split(r"[·/、|\s]+", c):
            p = part.strip()
            if len(p) >= 2 and p not in tokens:
                tokens.append(p)

    # 1) Exact match
    for tok in tokens:
        if tok in categories:
            return tok, categories[tok]
    # 2) Substring match
    for tok in tokens:
        if len(tok) < 2:
            continue
        for cat, stat in categories.items():
            if len(cat) >= 2 and (cat in tok or tok in cat):
                return cat, stat
    return None, None


def _extract_baseline_reading(evidence_meta: dict[str, Any]) -> int | None:
    for key in ("avg_read", "avg_reading", "baseline_reading"):
        val = evidence_meta.get(key)
        parsed = parse_reading_count(val)
        if parsed > 0:
            return parsed
    return None


def _evaluate_template_freshness(
    tpl: Any,
    snapshot: dict[str, Any] | None,
    *,
    today: date,
) -> dict[str, Any]:
    ev = tpl.evidence_meta if isinstance(tpl.evidence_meta, dict) else {}
    skel = tpl.structure_skeleton if isinstance(tpl.structure_skeleton, dict) else {}
    tags = list(skel.get("tags") or []) if isinstance(skel.get("tags"), list) else []

    is_empirical = (
        tpl.source_type in ("radar_verified", "deconstruct_verified")
        or int(ev.get("sample_count") or 0) > 0
    )

    if snapshot is None:
        return {
            "status": "needs_calibration",
            "label": "预设待校准",
            "delta_pct": None,
            "snapshot_date": None,
            "category_avg_reading": None,
            "matched_category": None,
        }

    snap_date_str = str(snapshot.get("snapshot_date") or "")
    try:
        snap_date = date.fromisoformat(snap_date_str[:10])
    except ValueError:
        snap_date = today
    days_old = (today - snap_date).days

    categories = snapshot.get("categories") if isinstance(snapshot.get("categories"), dict) else {}
    matched_cat, cat_stat = _match_category(categories, tpl.subgenre, tpl.name, tags)
    cat_avg = int(cat_stat.get("avg_reading") or 0) if isinstance(cat_stat, dict) else None
    baseline = _extract_baseline_reading(ev)

    delta_pct: float | None = None
    if cat_avg is not None and baseline and baseline > 0:
        delta_pct = round(((cat_avg - baseline) / baseline) * 100.0, 1)

    if delta_pct is not None and delta_pct < COOLING_DROP_PCT:
        return {
            "status": "cooling",
            "label": "赛道降温",
            "delta_pct": delta_pct,
            "snapshot_date": snap_date_str,
            "category_avg_reading": cat_avg,
            "matched_category": matched_cat,
        }

    if days_old <= FRESHNESS_MAX_DAYS and is_empirical:
        return {
            "status": "fresh",
            "label": "当季实证",
            "delta_pct": delta_pct,
            "snapshot_date": snap_date_str,
            "category_avg_reading": cat_avg,
            "matched_category": matched_cat,
        }

    return {
        "status": "needs_calibration",
        "label": "预设待校准",
        "delta_pct": delta_pct,
        "snapshot_date": snap_date_str,
        "category_avg_reading": cat_avg,
        "matched_category": matched_cat,
    }


async def get_latest_snapshot_with_freshness(
    store: Any,
    *,
    workspace_id: str,
    snapshot_dir: Path | None = None,
    today: date | None = None,
) -> dict[str, Any]:
    target_dir = Path(snapshot_dir or DEFAULT_SNAPSHOT_DIR)
    loaded = _load_latest_snapshot(target_dir)
    snapshot_doc = loaded[0] if loaded else None
    filename = loaded[1] if loaded else ""
    ref_today = today or datetime.now(timezone.utc).date()

    templates = await list_templates(store, workspace_id=workspace_id)
    freshness: dict[str, dict[str, Any]] = {}
    for tpl in templates:
        freshness[tpl.id] = _evaluate_template_freshness(
            tpl,
            snapshot_doc,
            today=ref_today,
        )

    return {
        "has_snapshot": snapshot_doc is not None,
        "snapshot": _snapshot_summary(snapshot_doc, filename=filename) if snapshot_doc else None,
        "freshness": freshness,
    }


def build_extension_zip(extension_dir: Path | None = None) -> bytes:
    """Zip the Chrome MV3 extension directory in memory using Python stdlib zipfile."""
    src_dir = Path(extension_dir or DEFAULT_EXTENSION_DIR).resolve()
    if not src_dir.exists() or not src_dir.is_dir():
        raise ApiError("未找到浏览器扩展目录 extensions/fanqie-rank-sync", status_code=404, code="EXTENSION_NOT_FOUND")
    manifest = src_dir / "manifest.json"
    if not manifest.is_file():
        raise ApiError("浏览器扩展目录缺少 manifest.json", status_code=404, code="EXTENSION_MANIFEST_MISSING")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(src_dir.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(src_dir).as_posix()
            zf.write(path, arcname=rel)
    return buf.getvalue()
