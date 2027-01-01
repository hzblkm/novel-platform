"""Story Bible REST endpoints (dual-layer hybrid data source).

Static profiles (character bio, origin, appearance baseline, faction overview) are stored
in ``workspaces.settings["story_bible_profiles"][book_id]`` (zero DB schema changes).
Dynamic live state (15-dim ``fact_snapshots``, ``open_loops``, entity locks/archive/pin)
is aggregated directly from existing canonical tables.
"""

from __future__ import annotations

import json
import re
from typing import Any
from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api.v1.books import _load_workspace_settings, _save_workspace_settings
from app.core.deps import StoreDep, TenantDep, VersionDep
from app.core.errors import ConflictError, NotFoundError
from app.modules.ledger.archive import _extract_flag_keys, _parse_json_obj
from app.modules.ledger.models import (
    FactSnapshot,
    empty_snapshot,
    normalize_snapshot_facts,
)

router = APIRouter(prefix="/api/v1", tags=["story-bible"])

_ALLOWED_LOOP_STATUSES = {"open", "triggered", "resolved", "abandoned"}
_LOOP_CODE_RE = re.compile(r"^LOOP-(\d+)$", re.IGNORECASE)


class StaticProfilesUpdate(BaseModel):
    characters: dict[str, dict[str, Any]] | None = None
    factions: dict[str, dict[str, Any]] | None = None


class OpenLoopCreateRequest(BaseModel):
    code: str | None = None
    title: str = Field(..., min_length=1, max_length=200)
    description: str = ""
    status: str = "open"
    opened_chapter: int | None = None


def _parse_json_value(raw: Any, default: Any) -> Any:
    if raw is None:
        return default
    if isinstance(raw, str):
        try:
            return json.loads(raw)
        except ValueError:
            return default
    return raw


def _serialize_loop(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(row["id"]),
        "code": str(row["code"]),
        "title": str(row.get("title") or ""),
        "description": str(row.get("description") or ""),
        "status": str(row.get("status") or "open"),
        "opened_chapter": row.get("opened_chapter"),
        "closed_chapter": row.get("closed_chapter"),
        "archived": bool(row.get("archived")),
        "pinned": bool(row.get("pinned")),
        "version": int(row.get("version") or 1),
    }


def _extract_book_profiles(ws_settings: dict[str, Any], book_id: str) -> dict[str, dict[str, Any]]:
    all_profiles = ws_settings.get("story_bible_profiles")
    if not isinstance(all_profiles, dict):
        return {"characters": {}, "factions": {}}
    entry = all_profiles.get(book_id)
    if not isinstance(entry, dict):
        return {"characters": {}, "factions": {}}
    chars = entry.get("characters")
    factions = entry.get("factions")
    return {
        "characters": dict(chars) if isinstance(chars, dict) else {},
        "factions": dict(factions) if isinstance(factions, dict) else {},
    }


def _build_validated_snapshot(snap_row: dict[str, Any] | None) -> dict[str, Any]:
    if snap_row is None:
        return {
            "chapter_num": 1,
            "version": 1,
            "is_dirty": False,
            "facts": empty_snapshot().model_dump(),
        }
    chapter_num = int(snap_row.get("chapter_num") or 1)
    raw_facts = _parse_json_value(snap_row.get("facts"), {})
    normalized = normalize_snapshot_facts(raw_facts, chapter_num=chapter_num)
    validated = FactSnapshot.model_validate(normalized)
    return {
        "chapter_num": chapter_num,
        "version": int(snap_row.get("version") or 1),
        "is_dirty": bool(snap_row.get("is_dirty")),
        "facts": validated.model_dump(),
    }


async def _next_loop_code(store: Any, workspace_id: str, book_id: str) -> str:
    rows = await store.fetch_all(
        "SELECT code FROM open_loops WHERE workspace_id = :ws AND book_id = :book",
        {"ws": workspace_id, "book": book_id},
    )
    max_num = 0
    for r in rows:
        code = str(r.get("code") or "")
        match = _LOOP_CODE_RE.match(code.strip())
        if match:
            max_num = max(max_num, int(match.group(1)))
    return f"LOOP-{max_num + 1:03d}"


@router.get("/books/{book_id}/story-bible")
async def get_story_bible(
    book_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    book = await store.fetch_one(
        "SELECT id, version, "
        "to_jsonb(books)->'locked_entities' AS locked_entities, "
        "to_jsonb(books)->'archived_entities' AS archived_entities, "
        "to_jsonb(books)->'pinned_entities' AS pinned_entities "
        "FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": str(book_id), "ws": tenant.workspace_id},
    )
    if book is None:
        raise NotFoundError("book not found")

    snap_row = await store.fetch_one(
        "SELECT chapter_num, facts, is_dirty, version "
        "FROM fact_snapshots "
        "WHERE workspace_id = :ws AND book_id = :book "
        "ORDER BY chapter_num DESC LIMIT 1",
        {"ws": tenant.workspace_id, "book": str(book_id)},
    )
    latest_snapshot = _build_validated_snapshot(dict(snap_row) if snap_row else None)

    ws_settings = await _load_workspace_settings(store, tenant.workspace_id)
    static_profiles = _extract_book_profiles(ws_settings, str(book_id))

    loop_rows = await store.fetch_all(
        "SELECT id, code, title, description, status, opened_chapter, closed_chapter, version, "
        "COALESCE((to_jsonb(open_loops)->>'archived')::boolean, false) AS archived, "
        "COALESCE((to_jsonb(open_loops)->>'pinned')::boolean, false) AS pinned "
        "FROM open_loops WHERE workspace_id = :ws AND book_id = :book "
        "ORDER BY opened_chapter ASC NULLS LAST, created_at ASC",
        {"ws": tenant.workspace_id, "book": str(book_id)},
    )

    locked_entities = _parse_json_obj(book.get("locked_entities"))
    archived_entities = sorted(_extract_flag_keys(_parse_json_obj(book.get("archived_entities"))))
    pinned_entities = sorted(_extract_flag_keys(_parse_json_obj(book.get("pinned_entities"))))

    return {
        "book_id": str(book_id),
        "book_version": int(book["version"]),
        "latest_snapshot": latest_snapshot,
        "static_profiles": static_profiles,
        "open_loops": [_serialize_loop(dict(r)) for r in loop_rows],
        "locked_entities": locked_entities,
        "archived_entities": archived_entities,
        "pinned_entities": pinned_entities,
    }


@router.put("/books/{book_id}/story-bible/profiles")
async def update_story_bible_profiles(
    book_id: UUID,
    payload: StaticProfilesUpdate,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    book = await store.fetch_one(
        "SELECT id, title, version FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": str(book_id), "ws": tenant.workspace_id},
    )
    if book is None:
        raise NotFoundError("book not found")

    ok = await store.update_versioned(
        "books",
        str(book_id),
        tenant.workspace_id,
        version,
        {"title": book["title"]},
    )
    if not ok:
        raise ConflictError("book version conflict")

    ws_settings = await _load_workspace_settings(store, tenant.workspace_id)
    all_profiles = dict(ws_settings.get("story_bible_profiles") or {})
    current = _extract_book_profiles(ws_settings, str(book_id))

    merged_characters = dict(current["characters"])
    if payload.characters is not None:
        for name, profile in payload.characters.items():
            clean_name = str(name).strip()
            if not clean_name:
                continue
            prev = merged_characters.get(clean_name)
            if isinstance(prev, dict) and isinstance(profile, dict):
                merged_characters[clean_name] = {**prev, **profile}
            elif isinstance(profile, dict):
                merged_characters[clean_name] = dict(profile)

    merged_factions = dict(current["factions"])
    if payload.factions is not None:
        for name, profile in payload.factions.items():
            clean_name = str(name).strip()
            if not clean_name:
                continue
            prev = merged_factions.get(clean_name)
            if isinstance(prev, dict) and isinstance(profile, dict):
                merged_factions[clean_name] = {**prev, **profile}
            elif isinstance(profile, dict):
                merged_factions[clean_name] = dict(profile)

    next_profiles = {
        "characters": merged_characters,
        "factions": merged_factions,
    }
    all_profiles[str(book_id)] = next_profiles
    ws_settings["story_bible_profiles"] = all_profiles
    await _save_workspace_settings(store, tenant.workspace_id, ws_settings)

    return {
        "book_id": str(book_id),
        "version": version + 1,
        "static_profiles": next_profiles,
    }


@router.post("/books/{book_id}/open-loops", status_code=201)
async def create_open_loop(
    book_id: UUID,
    payload: OpenLoopCreateRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    book = await store.fetch_one(
        "SELECT id FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": str(book_id), "ws": tenant.workspace_id},
    )
    if book is None:
        raise NotFoundError("book not found")

    code = (payload.code or "").strip()
    if not code:
        code = await _next_loop_code(store, tenant.workspace_id, str(book_id))

    existing_code = await store.fetch_one(
        "SELECT id FROM open_loops WHERE workspace_id = :ws AND book_id = :book AND code = :code",
        {"ws": tenant.workspace_id, "book": str(book_id), "code": code},
    )
    if existing_code is not None:
        raise ConflictError(f"open loop code '{code}' already exists")

    status = payload.status.strip().lower() if payload.status else "open"
    if status not in _ALLOWED_LOOP_STATUSES:
        status = "open"

    row = await store.fetch_one(
        "INSERT INTO open_loops "
        "(workspace_id, book_id, code, title, description, status, opened_chapter, created_by) "
        "VALUES (:ws, :book, :code, :title, :desc, :status, :opened_chapter, :uid) "
        "RETURNING id, code, title, description, status, opened_chapter, closed_chapter, version, "
        "COALESCE((to_jsonb(open_loops)->>'archived')::boolean, false) AS archived, "
        "COALESCE((to_jsonb(open_loops)->>'pinned')::boolean, false) AS pinned",
        {
            "ws": tenant.workspace_id,
            "book": str(book_id),
            "code": code,
            "title": payload.title.strip(),
            "desc": payload.description.strip(),
            "status": status,
            "opened_chapter": payload.opened_chapter,
            "uid": tenant.user_id,
        },
    )
    assert row is not None
    return _serialize_loop(dict(row))
