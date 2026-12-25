"""P1-6 soft-archive & pin helpers for long-novel context/RAG denoising.

Design guarantees:
- Archiving NEVER deletes historical data from DB.
- `locked` core cards and `world_hard_constraints` are ALWAYS exempt from filtering.
- Explicit `pinned` entities/loops override volume/entity archive status.
- When nothing is archived, filtering functions return input unchanged (zero regression).
"""

from __future__ import annotations

from dataclasses import dataclass, field
import json
from typing import Any

from app.modules.ledger.models import FactSnapshot
from app.modules.ledger.pending import load_locked_keys
from app.repositories.base import StateStore

_DICT_ENTITY_DIMENSIONS: tuple[str, ...] = (
    "character_states",
    "character_locations",
    "character_appearances",
    "conflict_progress",
    "foreshadowing",
    "location_states",
    "location_features",
    "faction_states",
    "item_states",
    "secret_states",
    "oath_constraints",
    "deadline_constraints",
)


def _parse_json_obj(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return dict(raw)
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return dict(parsed) if isinstance(parsed, dict) else {}
        except ValueError:
            return {}
    return {}


def _extract_flag_keys(raw_map: dict[str, Any]) -> set[str]:
    out: set[str] = set()
    for k, v in raw_map.items():
        if v is True or (isinstance(v, dict) and v.get("enabled", v.get("archived", v.get("pinned", True)))):
            clean = str(k).strip()
            if clean:
                out.add(clean)
    return out


@dataclass(frozen=True)
class ArchiveState:
    archived_chapter_ranges: list[tuple[int, int]] = field(default_factory=list)
    archived_entities: set[str] = field(default_factory=set)
    pinned_entities: set[str] = field(default_factory=set)
    locked_keys: set[str] = field(default_factory=set)

    @property
    def has_archive_filters(self) -> bool:
        return bool(self.archived_chapter_ranges or self.archived_entities)

    def is_chapter_archived(self, chapter_num: int | None) -> bool:
        if chapter_num is None or chapter_num <= 0 or not self.archived_chapter_ranges:
            return False
        return any(start <= chapter_num <= end for start, end in self.archived_chapter_ranges)

    def is_key_exempt(self, dimension: str, key: str) -> bool:
        candidates = (key, f"entity:{key}", f"{dimension}:{key}")
        if any(c in self.locked_keys for c in candidates):
            return True
        if any(c in self.pinned_entities for c in candidates):
            return True
        return False

    def is_entity_archived(self, dimension: str, key: str) -> bool:
        if self.is_key_exempt(dimension, key):
            return False
        candidates = (key, f"entity:{key}", f"{dimension}:{key}")
        return any(c in self.archived_entities for c in candidates)


async def load_archive_state(
    store: StateStore, *, workspace_id: str, book_id: str
) -> ArchiveState:
    """Load archived volume chapter ranges, archived/pinned entities, and locked keys."""
    vol_rows = await store.fetch_all(
        "SELECT chapter_start, chapter_end, COALESCE((to_jsonb(book_volumes)->>'archived')::boolean, false) AS archived "
        "FROM book_volumes WHERE workspace_id = :ws AND book_id = :book",
        {"ws": workspace_id, "book": book_id},
    )
    ranges: list[tuple[int, int]] = []
    for vr in vol_rows:
        if bool(vr.get("archived")):
            s = int(vr.get("chapter_start") or 0)
            e = int(vr.get("chapter_end") or 0)
            if s > 0 and e >= s:
                ranges.append((s, e))

    book_row = await store.fetch_one(
        "SELECT to_jsonb(books)->'archived_entities' AS archived_entities, "
        "to_jsonb(books)->'pinned_entities' AS pinned_entities "
        "FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": workspace_id},
    )
    archived_entities = (
        _extract_flag_keys(_parse_json_obj(book_row.get("archived_entities")))
        if book_row
        else set()
    )
    pinned_entities = (
        _extract_flag_keys(_parse_json_obj(book_row.get("pinned_entities")))
        if book_row
        else set()
    )
    locked_keys = await load_locked_keys(store, workspace_id=workspace_id, book_id=book_id)
    return ArchiveState(
        archived_chapter_ranges=ranges,
        archived_entities=archived_entities,
        pinned_entities=pinned_entities,
        locked_keys=locked_keys,
    )


def filter_snapshot_for_context(
    snapshot: FactSnapshot, *, archive_state: ArchiveState
) -> FactSnapshot:
    """Filter archived entities/resolved archived foreshadows for prompt injection only.

    Never deletes DB records. Always preserves `world_hard_constraints`, `locked_keys`,
    and explicitly `pinned_entities`. Returns `snapshot` unchanged when nothing is archived.
    """
    if not archive_state.has_archive_filters:
        return snapshot

    data = snapshot.model_dump(mode="json")

    for dim in _DICT_ENTITY_DIMENSIONS:
        mapping = data.get(dim)
        if not isinstance(mapping, dict) or not mapping:
            continue
        filtered: dict[str, Any] = {}
        for key, value in mapping.items():
            # 1) Explicit archive (unless locked or pinned)
            if archive_state.is_entity_archived(dim, key):
                continue
            # 2) Resolved/abandoned foreshadow closed inside an archived volume (unless locked or pinned)
            if dim == "foreshadowing" and isinstance(value, dict):
                status = str(value.get("status") or "")
                payoff_ch = value.get("payoff_chapter")
                if (
                    status in {"resolved", "abandoned"}
                    and isinstance(payoff_ch, int)
                    and archive_state.is_chapter_archived(payoff_ch)
                    and not archive_state.is_key_exempt(dim, key)
                ):
                    continue
            filtered[key] = value
        data[dim] = filtered

    # 3) Filter timeline events inside archived volume ranges (keep latest event if all archived)
    timeline = data.get("timeline")
    if isinstance(timeline, list) and timeline and archive_state.archived_chapter_ranges:
        kept_tl = [
            ev
            for ev in timeline
            if not (
                isinstance(ev, dict)
                and archive_state.is_chapter_archived(ev.get("chapter_num"))
            )
        ]
        data["timeline"] = kept_tl if kept_tl else [timeline[-1]]

    # 4) Global hard constraints are ALWAYS preserved regardless of volume archiving.
    return FactSnapshot.model_validate(data)


async def load_loops_for_context(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    archive_state: ArchiveState,
) -> list[dict[str, Any]]:
    """Load open/pinned loops for prompt injection, excluding archived ones (unless locked/pinned)."""
    rows = await store.fetch_all(
        "SELECT id, code, title, status, opened_chapter, closed_chapter, "
        "COALESCE((to_jsonb(open_loops)->>'archived')::boolean, false) AS archived, "
        "COALESCE((to_jsonb(open_loops)->>'pinned')::boolean, false) AS pinned "
        "FROM open_loops "
        "WHERE workspace_id = :ws AND book_id = :book "
        "ORDER BY opened_chapter NULLS LAST",
        {"ws": workspace_id, "book": book_id},
    )
    kept: list[dict[str, Any]] = []
    for row in rows:
        code = str(row.get("code") or "")
        status = str(row.get("status") or "open")
        is_pinned = bool(row.get("pinned")) or code in archive_state.pinned_entities
        is_locked = code in archive_state.locked_keys or f"entity:{code}" in archive_state.locked_keys
        is_archived = bool(row.get("archived"))

        if is_locked or is_pinned:
            kept.append(row)
            continue
        if is_archived:
            continue
        if status != "open":
            continue
        opened_ch = row.get("opened_chapter")
        if isinstance(opened_ch, int) and archive_state.is_chapter_archived(opened_ch) and status in {"resolved", "abandoned"}:
            continue
        kept.append(row)
    return kept
