"""v1.0.2 regression tests: real chapter-44 CHANGES alias-tolerant mapping.

The fixture is the verbatim 17-item CHANGES JSON emitted for chapter 44 of
《问道沧溟》.  Before this fix the LLM's surface field names (target/after/note,
location_feature, content, from/to) were silently dropped, leaving
character_states and location_features as empty shells.
"""

from pathlib import Path

from app.modules.ledger.models import FactSnapshot, Foreshadow
from app.modules.ledger.reducer import apply_changes, parse_changes

_FIXTURE = Path(__file__).with_name("fixtures_ch44_changes.json")


def _real_changes():
    return parse_changes("---CHANGES---\n" + _FIXTURE.read_text(encoding="utf-8"))


def test_ch44_real_changes_parse_all_17_items():
    changes = _real_changes()
    assert len(changes) == 17
    kinds = {c.kind for c in changes}
    assert "location_feature" in kinds
    assert "character_state_change" in kinds


def test_ch44_character_states_have_semantic_content():
    snap = apply_changes(FactSnapshot(), _real_changes(), chapter_num=44)
    assert len(snap.character_states) >= 2
    for state in snap.character_states.values():
        assert state.key_event.strip(), "key_event must be filled from before/after"
        assert state.psychological.strip(), "psychological must be filled from note/after"


def test_ch44_location_features_have_semantic_content():
    snap = apply_changes(FactSnapshot(), _real_changes(), chapter_num=44)
    # Both L16/L17 must be populated, and location_state/location_feature must
    # collapse to the same canonical id (not create empty duplicate shells).
    assert set(snap.location_features) == {"L16", "L17"}
    for features in snap.location_features.values():
        assert features.description.strip()
        assert features.environment


def test_ch44_timeline_and_other_dimensions_filled():
    snap = apply_changes(FactSnapshot(), _real_changes(), chapter_num=44)
    assert snap.timeline and snap.timeline[0].event.strip()
    assert snap.timeline[0].period.strip()
    assert snap.secret_states and all(s.method.strip() for s in snap.secret_states.values())
    assert snap.character_locations and all(
        v.current.strip() or v.destination.strip() for v in snap.character_locations.values()
    )


def test_ch44_foreshadow_ledger_stays_monotonic():
    prev = FactSnapshot(
        foreshadowing={
            "F3": Foreshadow(status="resolved", setup_chapter=None, payoff_chapter=42),
            "F4": Foreshadow(status="open", setup_chapter=42),
        }
    )
    snap = apply_changes(prev, _real_changes(), chapter_num=44)
    assert snap.foreshadowing["F3"].status == "resolved"
    assert snap.foreshadowing["F3"].payoff_chapter == 42
    assert snap.foreshadowing["F4"].status == "open"
    assert snap.foreshadowing["F4"].payoff_chapter is None
