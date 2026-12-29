"""Tests for P3 Fanqie Rank Radar plugin (zero migration)."""

from __future__ import annotations

from datetime import date
import io
import json
from pathlib import Path
from types import SimpleNamespace
import zipfile

import pytest

from app.core.errors import ApiError
from app.plugins.rank_radar.service import (
    DEFAULT_EXTENSION_DIR,
    build_extension_zip,
    get_latest_snapshot_with_freshness,
    import_rank_snapshot,
    parse_reading_count,
)


def _make_tpl(
    tpl_id: str,
    name: str,
    subgenre: str,
    *,
    source_type: str = "radar_verified",
    sample_count: int = 100,
    avg_read: int | None = 100_000,
    tags: list[str] | None = None,
):
    ev = {"summary": "test", "sample_count": sample_count}
    if avg_read is not None:
        ev["avg_read"] = avg_read
    return SimpleNamespace(
        id=tpl_id,
        name=name,
        subgenre=subgenre,
        source_type=source_type,
        evidence_meta=ev,
        structure_skeleton={"tags": tags or []},
    )


def test_parse_reading_count_tolerant():
    assert parse_reading_count(180182) == 180182
    assert parse_reading_count("18.5万") == 185000
    assert parse_reading_count("81.1万在读") == 811000
    assert parse_reading_count("1.2亿") == 120000000
    assert parse_reading_count("3.5k") == 3500
    assert parse_reading_count("") == 0
    assert parse_reading_count(None) == 0


def test_import_rank_snapshot_dedup_and_aggregate(tmp_path: Path):
    payload = {
        "source": "fanqie",
        "snapshot_date": "2026-12-29",
        "channel": "male_new",
        "items": [
            {
                "rank": 1,
                "title": "高武之巅",
                "author": "张三",
                "category": "都市高武",
                "reading_count": "20万在读",
                "summary": "热血高武",
            },
            # Duplicate with lower reading count -> deduped keeping higher one
            {
                "rank": 5,
                "title": "高武之巅",
                "author": "张三",
                "category": "都市高武",
                "reading_count": "15万",
            },
            {
                "rank": 2,
                "title": "灵气复苏时代",
                "author": "李四",
                "category": "都市高武",
                "reading_count": 100000,
            },
            {
                "rank": 3,
                "title": "修仙从种田开始",
                "author": "王五",
                "category": "玄幻脑洞",
                "heat": "6万",
            },
            # Missing title -> ignored
            {"rank": 4, "title": "   ", "category": "都市高武"},
        ],
    }

    summary = import_rank_snapshot(payload, snapshot_dir=tmp_path)
    assert summary["filename"] == "2026-12-29_fanqie.json"
    assert summary["total_count"] == 3
    assert summary["deduped_count"] == 1
    assert summary["categories"]["都市高武"] == {
        "book_count": 2,
        "avg_reading": 150000,
        "top1_reading": 200000,
    }
    assert summary["categories"]["玄幻脑洞"] == {
        "book_count": 1,
        "avg_reading": 60000,
        "top1_reading": 60000,
    }
    assert (tmp_path / "2026-12-29_fanqie.json").is_file()


def test_import_rank_snapshot_empty_raises(tmp_path: Path):
    with pytest.raises(ApiError) as exc:
        import_rank_snapshot({"source": "fanqie", "items": []}, snapshot_dir=tmp_path)
    assert exc.value.code == "EMPTY_SNAPSHOT"


@pytest.mark.asyncio
async def test_latest_snapshot_three_state_freshness(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    templates = [
        _make_tpl(
            "tpl-fresh",
            "都市高武 · 概念外挂",
            "都市高武",
            source_type="radar_verified",
            sample_count=553,
            avg_read=120_000,
        ),
        _make_tpl(
            "tpl-cooling",
            "玄幻脑洞 · 种田流",
            "玄幻脑洞",
            source_type="radar_verified",
            sample_count=200,
            avg_read=100_000,
        ),
        _make_tpl(
            "tpl-preset",
            "经典三拍骨架",
            "快节奏强冲突通用骨架",
            source_type="classic_proven",
            sample_count=0,
            avg_read=None,
        ),
    ]

    async def _fake_list_templates(store, *, workspace_id):
        return templates

    monkeypatch.setattr(
        "app.plugins.rank_radar.service.list_templates",
        _fake_list_templates,
    )

    # 1) No snapshot -> all needs_calibration
    empty = await get_latest_snapshot_with_freshness(
        None,
        workspace_id="ws-1",
        snapshot_dir=tmp_path,
        today=date(2026, 12, 29),
    )
    assert empty["has_snapshot"] is False
    assert empty["snapshot"] is None
    for tid in ("tpl-fresh", "tpl-cooling", "tpl-preset"):
        assert empty["freshness"][tid]["status"] == "needs_calibration"

    # 2) Fresh snapshot with cooling玄幻脑洞 (-40%) and fresh都市高武 (+25%)
    import_rank_snapshot(
        {
            "source": "fanqie",
            "snapshot_date": "2026-12-25",
            "channel": "male_new",
            "items": [
                {"title": "A", "category": "都市高武", "reading_count": 150_000},
                {"title": "B", "category": "玄幻脑洞", "reading_count": 60_000},
            ],
        },
        snapshot_dir=tmp_path,
    )
    latest = await get_latest_snapshot_with_freshness(
        None,
        workspace_id="ws-1",
        snapshot_dir=tmp_path,
        today=date(2026, 12, 29),
    )
    assert latest["has_snapshot"] is True
    assert latest["snapshot"]["snapshot_date"] == "2026-12-25"
    assert latest["freshness"]["tpl-fresh"]["status"] == "fresh"
    assert latest["freshness"]["tpl-fresh"]["delta_pct"] == 25.0
    assert latest["freshness"]["tpl-cooling"]["status"] == "cooling"
    assert latest["freshness"]["tpl-cooling"]["delta_pct"] == -40.0
    assert latest["freshness"]["tpl-preset"]["status"] == "needs_calibration"

    # 3) Snapshot older than 30 days -> tpl-fresh downgrades to needs_calibration
    stale = await get_latest_snapshot_with_freshness(
        None,
        workspace_id="ws-1",
        snapshot_dir=tmp_path,
        today=date(2027, 2, 10),
    )
    assert stale["freshness"]["tpl-fresh"]["status"] == "needs_calibration"


def test_build_extension_zip_contains_manifest_and_scripts():
    raw_zip = build_extension_zip(DEFAULT_EXTENSION_DIR)
    assert len(raw_zip) > 500
    with zipfile.ZipFile(io.BytesIO(raw_zip), mode="r") as zf:
        names = set(zf.namelist())
        assert "manifest.json" in names
        assert "background.js" in names
        assert "content_moheng.js" in names
        assert "content_fanqie.js" in names
        assert "popup.html" in names
        assert "popup.js" in names
        manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
        assert manifest["manifest_version"] == 3
