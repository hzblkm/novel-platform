"""REST APIs for P1-6 volume/entity/loop archive & pin (context denoising)."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from typing import Any
from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel

from app.core.deps import StoreDep, TenantDep, VersionDep
from app.core.errors import ConflictError, NotFoundError
from app.modules.ledger.archive import _extract_flag_keys, _parse_json_obj
from app.modules.ledger.pending import load_locked_keys

router = APIRouter(prefix="/api/v1", tags=["volume-archive"])


def _iso(val: Any) -> str | None:
    if val is None:
        return None
    if isinstance(val, datetime):
        return val.astimezone(timezone.utc).isoformat()
    return str(val)


class VolumeArchiveUpdate(BaseModel):
    archived: bool


class EntityArchiveUpdate(BaseModel):
    archived: bool | None = None
    pinned: bool | None = None


class LoopArchiveUpdate(BaseModel):
    archived: bool | None = None
    pinned: bool | None = None


@router.get("/books/{book_id}/archive")
async def get_book_archive_state(
    book_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    book = await store.fetch_one(
        "SELECT id, version, "
        "to_jsonb(books)->'archived_entities' AS archived_entities, "
        "to_jsonb(books)->'pinned_entities' AS pinned_entities "
        "FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": str(book_id), "ws": tenant.workspace_id},
    )
    if book is None:
        raise NotFoundError("book not found")

    vol_rows = await store.fetch_all(
        "SELECT id, volume_num, title, chapter_start, chapter_end, status, version, "
        "COALESCE((to_jsonb(book_volumes)->>'archived')::boolean, false) AS archived, "
        "to_jsonb(book_volumes)->>'archived_at' AS archived_at "
        "FROM book_volumes WHERE workspace_id = :ws AND book_id = :book "
        "ORDER BY volume_num ASC",
        {"ws": tenant.workspace_id, "book": str(book_id)},
    )
    loop_rows = await store.fetch_all(
        "SELECT id, code, title, status, opened_chapter, closed_chapter, version, "
        "COALESCE((to_jsonb(open_loops)->>'archived')::boolean, false) AS archived, "
        "COALESCE((to_jsonb(open_loops)->>'pinned')::boolean, false) AS pinned, "
        "to_jsonb(open_loops)->>'archived_at' AS archived_at "
        "FROM open_loops WHERE workspace_id = :ws AND book_id = :book "
        "ORDER BY opened_chapter ASC NULLS LAST, created_at ASC",
        {"ws": tenant.workspace_id, "book": str(book_id)},
    )
    locked_keys = sorted(
        await load_locked_keys(store, workspace_id=tenant.workspace_id, book_id=str(book_id))
    )

    return {
        "book_id": str(book_id),
        "book_version": int(book["version"]),
        "volumes": [
            {
                "id": str(v["id"]),
                "volume_num": int(v["volume_num"]),
                "title": str(v["title"]),
                "chapter_start": int(v["chapter_start"]),
                "chapter_end": int(v["chapter_end"]),
                "status": str(v["status"]),
                "archived": bool(v.get("archived")),
                "archived_at": _iso(v.get("archived_at")),
                "version": int(v["version"]),
            }
            for v in vol_rows
        ],
        "archived_entities": sorted(
            _extract_flag_keys(_parse_json_obj(book.get("archived_entities")))
        ),
        "pinned_entities": sorted(
            _extract_flag_keys(_parse_json_obj(book.get("pinned_entities")))
        ),
        "locked_keys": locked_keys,
        "loops": [
            {
                "id": str(l["id"]),
                "code": str(l["code"]),
                "title": str(l["title"]),
                "status": str(l["status"]),
                "opened_chapter": l["opened_chapter"],
                "closed_chapter": l["closed_chapter"],
                "archived": bool(l.get("archived")),
                "pinned": bool(l.get("pinned")),
                "archived_at": _iso(l.get("archived_at")),
                "version": int(l["version"]),
            }
            for l in loop_rows
        ],
    }


@router.patch("/books/{book_id}/volumes/{volume_id}")
async def update_volume_archive(
    book_id: UUID,
    volume_id: UUID,
    payload: VolumeArchiveUpdate,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    vol = await store.fetch_one(
        "SELECT id, volume_num, title, version FROM book_volumes "
        "WHERE id = :vid AND book_id = :book AND workspace_id = :ws",
        {"vid": str(volume_id), "book": str(book_id), "ws": tenant.workspace_id},
    )
    if vol is None:
        raise NotFoundError("volume not found")

    now = datetime.now(timezone.utc) if payload.archived else None
    ok = await store.update_versioned(
        "book_volumes",
        str(volume_id),
        tenant.workspace_id,
        version,
        {"archived": bool(payload.archived), "archived_at": now},
    )
    if not ok:
        raise ConflictError("volume version conflict")

    return {
        "id": str(volume_id),
        "book_id": str(book_id),
        "volume_num": int(vol["volume_num"]),
        "title": str(vol["title"]),
        "archived": bool(payload.archived),
        "archived_at": _iso(now),
        "version": version + 1,
    }


@router.patch("/books/{book_id}/archive/entities/{entity_id}")
async def update_entity_archive_or_pin(
    book_id: UUID,
    entity_id: str,
    payload: EntityArchiveUpdate,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    clean_id = (entity_id or "").strip()
    if not clean_id:
        raise NotFoundError("entity_id is required")

    book = await store.fetch_one(
        "SELECT id, version, "
        "to_jsonb(books)->'archived_entities' AS archived_entities, "
        "to_jsonb(books)->'pinned_entities' AS pinned_entities "
        "FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": str(book_id), "ws": tenant.workspace_id},
    )
    if book is None:
        raise NotFoundError("book not found")

    locked_keys = await load_locked_keys(
        store, workspace_id=tenant.workspace_id, book_id=str(book_id)
    )
    if payload.archived is True and (
        clean_id in locked_keys or f"entity:{clean_id}" in locked_keys
    ):
        raise ConflictError(
            f"核心卡「{clean_id}」已锁定（locked），不允许归档过滤"
        )

    archived_map = _parse_json_obj(book.get("archived_entities"))
    pinned_map = _parse_json_obj(book.get("pinned_entities"))
    now_iso = datetime.now(timezone.utc).isoformat()

    if payload.archived is not None:
        if payload.archived:
            archived_map[clean_id] = {"archived": True, "archived_at": now_iso}
            # Archiving clears explicit pin unless caller also passed pinned=True
            if payload.pinned is not True:
                pinned_map.pop(clean_id, None)
        else:
            archived_map.pop(clean_id, None)

    if payload.pinned is not None:
        if payload.pinned:
            pinned_map[clean_id] = {"pinned": True, "pinned_at": now_iso}
            archived_map.pop(clean_id, None)
        else:
            pinned_map.pop(clean_id, None)

    ok = await store.update_versioned(
        "books",
        str(book_id),
        tenant.workspace_id,
        version,
        {
            "archived_entities": json.dumps(archived_map, ensure_ascii=False),
            "pinned_entities": json.dumps(pinned_map, ensure_ascii=False),
        },
    )
    if not ok:
        raise ConflictError("book version conflict")

    return {
        "book_id": str(book_id),
        "entity_id": clean_id,
        "archived": clean_id in archived_map,
        "pinned": clean_id in pinned_map,
        "version": version + 1,
    }


@router.patch("/books/{book_id}/archive/loops/{loop_id}")
async def update_loop_archive_or_pin(
    book_id: UUID,
    loop_id: UUID,
    payload: LoopArchiveUpdate,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    loop = await store.fetch_one(
        "SELECT id, code, version FROM open_loops "
        "WHERE id = :lid AND book_id = :book AND workspace_id = :ws",
        {"lid": str(loop_id), "book": str(book_id), "ws": tenant.workspace_id},
    )
    if loop is None:
        raise NotFoundError("open_loop not found")

    updates: dict[str, Any] = {}
    if payload.archived is not None:
        updates["archived"] = bool(payload.archived)
        updates["archived_at"] = datetime.now(timezone.utc) if payload.archived else None
        if payload.archived and payload.pinned is not True:
            updates["pinned"] = False
    if payload.pinned is not None:
        updates["pinned"] = bool(payload.pinned)
        if payload.pinned:
            updates["archived"] = False
            updates["archived_at"] = None

    if not updates:
        return {
            "id": str(loop_id),
            "book_id": str(book_id),
            "code": str(loop["code"]),
            "version": int(loop["version"]),
        }

    ok = await store.update_versioned(
        "open_loops", str(loop_id), tenant.workspace_id, version, updates
    )
    if not ok:
        raise ConflictError("open_loop version conflict")

    return {
        "id": str(loop_id),
        "book_id": str(book_id),
        "code": str(loop["code"]),
        "archived": bool(updates.get("archived", False)),
        "pinned": bool(updates.get("pinned", False)),
        "version": version + 1,
    }
