"""Reducer guards for chapter-45 regressions (no empty shells, no enum leaks).

Two defects were found when validating v1.0.2 against the real chapter-45
snapshot:

1. ``location_feature`` / ``location_state_change`` could materialise an empty
   ``location_features`` shell (``description=""``, ``environment=[]``) or, if a
   later change carried no payload, leave stale shells behind.
2. A status-only ``conflict_progress`` CHANGES item (e.g. ``{"status":
   "in_progress"}`` with no narrative) leaked the literal enum into
   ``progress_event`` and clobbered the previous chapter's real text.
"""

import pytest

from app.modules.ledger.models import (
    Conflict,
    FactSnapshot,
    LocationFeatureChange,
    LocationStateChange,
    PlaceFeatures,
)
from app.modules.ledger.reducer import apply_changes, parse_changes


def _prev_with_feature():
    return FactSnapshot(
        location_features={
            "L16": PlaceFeatures(
                description="已有描述：腔室有铁门轮廓",
                environment=["热臭、烂草混腐血味"],
            )
        },
        conflict_progress={
            "主角×黑风峡内鬼线": Conflict(
                status="in_progress",
                progress_event="第44章实质进展：崖台上坐实封门搜杀由执事级人物下令",
            )
        },
    )


# ---------------------------------------------------------------------------
# location_features: never write empty shells, never clobber real values
# ---------------------------------------------------------------------------


def test_empty_location_feature_does_not_create_shell():
    change = LocationFeatureChange(
        kind="location_feature",
        location_id="铁门内侧",
        description="",
        environment=[],
    )
    snap = apply_changes(FactSnapshot(), [change], chapter_num=45)
    assert "铁门内侧" not in snap.location_features


def test_whitespace_only_location_feature_does_not_create_shell():
    change = LocationFeatureChange(
        kind="location_feature",
        location_id="铁门后窄道",
        description="   ",
        environment=["", "  "],
    )
    snap = apply_changes(FactSnapshot(), [change], chapter_num=45)
    assert "铁门后窄道" not in snap.location_features


def test_empty_location_feature_does_not_clobber_existing_values():
    change = LocationFeatureChange(
        kind="location_feature",
        location_id="L16",
        description="",
        environment=[],
    )
    snap = apply_changes(_prev_with_feature(), [change], chapter_num=45)
    features = snap.location_features["L16"]
    assert features.description == "已有描述：腔室有铁门轮廓"
    assert features.environment == ["热臭、烂草混腐血味"]


def test_partial_location_feature_only_fills_non_empty_part():
    change = LocationFeatureChange(
        kind="location_feature",
        location_id="L16",
        description="",
        environment=["新增气味"],
    )
    snap = apply_changes(_prev_with_feature(), [change], chapter_num=45)
    features = snap.location_features["L16"]
    # description stays intact, environment accumulates.
    assert features.description == "已有描述：腔室有铁门轮廓"
    assert set(features.environment) == {"热臭、烂草混腐血味", "新增气味"}


def test_location_state_change_does_not_create_empty_feature_shell():
    change = LocationStateChange(
        kind="location_state_change",
        location_id="铁门内侧",
        status="changed",
        trigger_event="铁门被圆铜片从内侧别死",
    )
    snap = apply_changes(FactSnapshot(), [change], chapter_num=45)
    assert "铁门内侧" in snap.location_states
    assert "铁门内侧" not in snap.location_features


# ---------------------------------------------------------------------------
# conflict_progress: status enum words never enter progress_event
# ---------------------------------------------------------------------------


def test_status_only_conflict_item_normalises_to_empty_progress():
    changes = parse_changes(
        '---CHANGES---\n[{"kind":"conflict_progress","conflict":"主角×黑风峡内鬼线",'
        '"status":"in_progress"}]'
    )
    assert changes[0].progress_event == ""


def test_status_only_conflict_item_preserves_previous_progress():
    changes = parse_changes(
        '---CHANGES---\n[{"kind":"conflict_progress","conflict":"主角×黑风峡内鬼线",'
        '"status":"in_progress"}]'
    )
    snap = apply_changes(_prev_with_feature(), changes, chapter_num=45)
    entry = snap.conflict_progress["主角×黑风峡内鬼线"]
    assert entry.progress_event == (
        "第44章实质进展：崖台上坐实封门搜杀由执事级人物下令"
    )
    assert entry.status == "in_progress"


@pytest.mark.parametrize("word", ["in_progress", "open", "resolved", "active"])
def test_status_enum_word_in_strict_progress_event_is_rejected(word):
    # Strict-schema path: progress_event is present but is only a status word.
    changes = parse_changes(
        '---CHANGES---\n[{"kind":"conflict_progress","conflict_id":"主角×黑风峡内鬼线",'
        f'"status":"in_progress","progress_event":"{word}"}}]'
    )
    snap = apply_changes(_prev_with_feature(), changes, chapter_num=45)
    entry = snap.conflict_progress["主角×黑风峡内鬼线"]
    assert entry.progress_event == (
        "第44章实质进展：崖台上坐实封门搜杀由执事级人物下令"
    )


def test_new_substantive_conflict_progress_still_replaces_previous():
    changes = parse_changes(
        '---CHANGES---\n[{"kind":"conflict_progress","conflict":"主角×黑风峡内鬼线",'
        '"change":"本章新的实质进展：灭口者暴露内部分歧","status":"in_progress"}]'
    )
    snap = apply_changes(_prev_with_feature(), changes, chapter_num=45)
    assert snap.conflict_progress["主角×黑风峡内鬼线"].progress_event == (
        "本章新的实质进展：灭口者暴露内部分歧"
    )


def test_ch44_real_fixture_keeps_narrative_and_clean_features():
    from pathlib import Path

    fixture = Path(__file__).with_name("fixtures_ch44_changes.json")
    changes = parse_changes("---CHANGES---\n" + fixture.read_text(encoding="utf-8"))
    snap = apply_changes(FactSnapshot(), changes, chapter_num=44)
    entry = snap.conflict_progress["主角×黑风峡内鬼线"]
    assert entry.progress_event.startswith("与曹敬对峙中确认")
    assert set(snap.location_features) == {"L16", "L17"}
    for features in snap.location_features.values():
        assert features.description.strip()
        assert features.environment
