"""Persistence helpers for locked_entities and pending_confirmations queue."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from typing import Any

from app.core.errors import ConflictError, NotFoundError
from app.modules.ledger.reducer import LockedViolation
from app.repositories.base import StateStore

_BOUNDED_EXCERPT_RADIUS = 80


def _parse_json_obj(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return dict(raw)
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
            return dict(parsed) if isinstance(parsed, dict) else {}
        except ValueError:
            return {}
    return {}


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


async def load_locked_entities_map(
    store: StateStore, *, workspace_id: str, book_id: str
) -> dict[str, dict[str, Any]]:
    """Return full locked_entities metadata map from books + locked world_bible rules."""
    result: dict[str, dict[str, Any]] = {}
    book_row = await store.fetch_one(
        "SELECT to_jsonb(books)->'locked_entities' AS locked_entities "
        "FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": workspace_id},
    )
    if book_row is not None:
        raw_map = _parse_json_obj(book_row.get("locked_entities"))
        for key, val in raw_map.items():
            if isinstance(val, dict) and val.get("locked", False):
                result[str(key)] = dict(val)
            elif val is True:
                result[str(key)] = {"locked": True, "locked_at": None}

    ws_row = await store.fetch_one(
        "SELECT settings FROM workspaces WHERE id = :ws",
        {"ws": workspace_id},
    )
    if ws_row is not None:
        settings = _parse_json_obj(ws_row.get("settings"))
        wb = (settings.get("world_bibles") or {}).get(book_id)
        if isinstance(wb, dict):
            for hc in wb.get("hardConstraints") or []:
                if isinstance(hc, dict) and hc.get("locked", False):
                    hc_id = str(hc.get("id") or "").strip()
                    if hc_id:
                        result.setdefault(
                            hc_id,
                            {
                                "locked": True,
                                "locked_at": hc.get("locked_at"),
                                "label": str(hc.get("title") or hc_id),
                                "dimension": "world_hard_constraints",
                                "rule": str(hc.get("rule") or ""),
                            },
                        )
    return result


async def load_locked_keys(
    store: StateStore, *, workspace_id: str, book_id: str
) -> set[str]:
    """Return active locked entity/rule identifiers for reducer & resync guards."""
    locked_map = await load_locked_entities_map(
        store, workspace_id=workspace_id, book_id=book_id
    )
    keys: set[str] = set()
    for key, meta in locked_map.items():
        if not meta.get("locked", False):
            continue
        keys.add(key)
        dim = str(meta.get("dimension") or "").strip()
        if dim:
            keys.add(f"{dim}:{key}")
    return keys


async def set_entity_lock(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    book_id: str,
    entity_id: str,
    locked: bool,
    expected_version: int,
    label: str | None = None,
    dimension: str | None = None,
) -> dict[str, Any]:
    """Toggle lock status on a book entity/core rule with optimistic locking."""
    clean_id = (entity_id or "").strip()
    if not clean_id:
        raise NotFoundError("entity_id is required")

    book_row = await store.fetch_one(
        "SELECT id, version, to_jsonb(books)->'locked_entities' AS locked_entities "
        "FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": workspace_id},
    )
    if book_row is None:
        raise NotFoundError("book not found")

    locked_map = _parse_json_obj(book_row.get("locked_entities"))
    now_iso = _iso_now()
    if locked:
        prev = locked_map.get(clean_id) if isinstance(locked_map.get(clean_id), dict) else {}
        locked_map[clean_id] = {
            "locked": True,
            "locked_at": now_iso,
            "locked_by": user_id,
            "label": label or str(prev.get("label") or clean_id),
            "dimension": dimension or str(prev.get("dimension") or ""),
        }
    else:
        locked_map.pop(clean_id, None)

    ok = await store.update_versioned(
        "books",
        book_id,
        workspace_id,
        expected_version,
        {"locked_entities": json.dumps(locked_map, ensure_ascii=False)},
    )
    if not ok:
        raise ConflictError("book version conflict")

    # Sync world_bible.hardConstraints[].locked when entity_id matches a hard constraint rule.
    ws_row = await store.fetch_one(
        "SELECT settings FROM workspaces WHERE id = :ws",
        {"ws": workspace_id},
    )
    if ws_row is not None:
        settings = _parse_json_obj(ws_row.get("settings"))
        bibles = dict(settings.get("world_bibles") or {})
        wb = bibles.get(book_id)
        if isinstance(wb, dict) and isinstance(wb.get("hardConstraints"), list):
            changed = False
            next_hcs = []
            for hc in wb["hardConstraints"]:
                if isinstance(hc, dict) and str(hc.get("id") or "").strip() == clean_id:
                    updated_hc = dict(hc)
                    updated_hc["locked"] = bool(locked)
                    updated_hc["locked_at"] = now_iso if locked else None
                    next_hcs.append(updated_hc)
                    changed = True
                else:
                    next_hcs.append(hc)
            if changed:
                wb = dict(wb)
                wb["hardConstraints"] = next_hcs
                wb["updatedAt"] = now_iso
                bibles[book_id] = wb
                settings["world_bibles"] = bibles
                await store.execute(
                    "UPDATE workspaces SET settings = CAST(:settings AS jsonb), version = version + 1 "
                    "WHERE id = :ws",
                    {"ws": workspace_id, "settings": json.dumps(settings, ensure_ascii=False)},
                )

    return {
        "book_id": book_id,
        "entity_id": clean_id,
        "locked": bool(locked),
        "locked_at": now_iso if locked else None,
        "version": expected_version + 1,
    }


def _bound_text(text: str, limit: int = _BOUNDED_EXCERPT_RADIUS) -> str:
    clean = (text or "").strip()
    return clean[:limit]


async def create_pending_confirmation(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    book_id: str,
    chapter_num: int,
    source: str,
    conflict_type: str,
    ledger_path: str = "",
    ledger_truth: dict[str, Any] | None = None,
    paragraph_index: int = -1,
    excerpt_before: str = "",
    excerpt_hit: str = "",
    excerpt_after: str = "",
    message: str = "",
    severity: str = "error",
    workflow_id: str | None = None,
    locked_entity: str | None = None,
) -> dict[str, Any]:
    """Insert a pending_confirmations row (idempotent on exact active duplicate)."""
    truth_payload = ledger_truth if isinstance(ledger_truth, dict) else {}
    hit_bounded = _bound_text(excerpt_hit, 160)
    before_bounded = _bound_text(excerpt_before, _BOUNDED_EXCERPT_RADIUS)
    after_bounded = _bound_text(excerpt_after, _BOUNDED_EXCERPT_RADIUS)

    existing = await store.fetch_one(
        "SELECT * FROM pending_confirmations "
        "WHERE workspace_id = :ws AND book_id = :book AND chapter_num = :num "
        "AND source = :source AND conflict_type = :ctype "
        "AND ledger_path = :lpath AND excerpt_hit = :hit AND status = 'pending' "
        "AND COALESCE(locked_entity, '') = COALESCE(:locked, '') "
        "LIMIT 1",
        {
            "ws": workspace_id,
            "book": book_id,
            "num": chapter_num,
            "source": source,
            "ctype": conflict_type,
            "lpath": ledger_path,
            "hit": hit_bounded,
            "locked": locked_entity,
        },
    )
    if existing is not None:
        return dict(existing)

    row = await store.fetch_one(
        "INSERT INTO pending_confirmations ("
        "workspace_id, book_id, chapter_num, source, conflict_type, ledger_path, "
        "ledger_truth, paragraph_index, excerpt_before, excerpt_hit, excerpt_after, "
        "message, severity, status, workflow_id, locked_entity, created_by"
        ") VALUES ("
        ":ws, :book, :num, :source, :ctype, :lpath, "
        "CAST(:truth AS jsonb), :pidx, :before, :hit, :after, "
        ":msg, :sev, 'pending', :wf, :locked, :uid"
        ") RETURNING *",
        {
            "ws": workspace_id,
            "book": book_id,
            "num": chapter_num,
            "source": source,
            "ctype": conflict_type,
            "lpath": ledger_path,
            "truth": json.dumps(truth_payload, ensure_ascii=False),
            "pidx": int(paragraph_index),
            "before": before_bounded,
            "hit": hit_bounded,
            "after": after_bounded,
            "msg": (message or conflict_type)[:400],
            "sev": severity if severity in {"error", "warning"} else "error",
            "wf": workflow_id,
            "locked": locked_entity,
            "uid": user_id,
        },
    )
    assert row is not None
    return dict(row)


async def persist_locked_violations(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    book_id: str,
    chapter_num: int,
    source: str,
    violations: list[LockedViolation],
    workflow_id: str | None = None,
) -> list[dict[str, Any]]:
    """Persist reducer/resync locked_violation records into pending_confirmations."""
    saved: list[dict[str, Any]] = []
    for v in violations:
        row = await create_pending_confirmation(
            store,
            workspace_id=workspace_id,
            user_id=user_id,
            book_id=book_id,
            chapter_num=chapter_num,
            source=source,
            conflict_type="locked_violation",
            ledger_path=v.ledger_path,
            ledger_truth={
                "summary": f"锁定真值：{v.entity_id}",
                "locked_value": v.truth,
                "proposed": v.proposed,
                "change_kind": v.change_kind,
                "dimension": v.dimension,
            },
            paragraph_index=-1,
            excerpt_before="",
            excerpt_hit=str(v.entity_id),
            excerpt_after="",
            message=v.message,
            severity="error",
            workflow_id=workflow_id,
            locked_entity=v.entity_id,
        )
        saved.append(row)
    return saved
