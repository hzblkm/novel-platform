"""Ledger module — fact snapshot persistence, open-loop transitions and rewrite protection."""

import json
from typing import Any

from app.core.errors import NotFoundError
from app.modules.ledger.models import FactSnapshot
from app.modules.ledger.reducer import LoopAction
from app.repositories.base import JobQueue, StateStore


async def save_snapshot(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    chapter_num: int,
    snapshot: FactSnapshot,
    user_id: str,
) -> int:
    return await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, created_by) "
        "VALUES (:ws, :book, :num, CAST(:facts AS jsonb), :uid) "
        "ON CONFLICT (book_id, chapter_num) DO UPDATE "
        "SET facts = EXCLUDED.facts, version = fact_snapshots.version + 1, updated_at = now()",
        {
            "ws": workspace_id,
            "book": book_id,
            "num": chapter_num,
            "facts": snapshot.model_dump_json(),
            "uid": user_id,
        },
    )


async def load_snapshot(
    store: StateStore, *, workspace_id: str, book_id: str, chapter_num: int
) -> FactSnapshot:
    row = await store.fetch_one(
        "SELECT facts FROM fact_snapshots WHERE workspace_id = :ws AND book_id = :book "
        "AND chapter_num = :num",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )
    if row is None:
        return FactSnapshot()
    facts = row["facts"]
    if isinstance(facts, str):
        facts = json.loads(facts)
    return FactSnapshot.model_validate(facts)


async def sync_open_loops(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    user_id: str,
    actions: list[LoopAction],
) -> int:
    """Upsert loops and drive open -> progressed -> resolved/abandoned."""
    count = 0
    for action in actions:
        await store.execute(
            "INSERT INTO open_loops (workspace_id, book_id, code, title, status, opened_chapter, "
            "closed_chapter, created_by) "
            "VALUES (:ws, :book, :code, :title, :status, :opened, :closed, :uid) "
            "ON CONFLICT (book_id, code) DO UPDATE SET "
            "status = CASE "
            "  WHEN open_loops.status IN ('resolved', 'abandoned') AND EXCLUDED.status = 'open' "
            "  THEN open_loops.status "
            "  ELSE EXCLUDED.status "
            "END, "
            "title = CASE WHEN EXCLUDED.title <> '' AND EXCLUDED.title <> open_loops.code THEN EXCLUDED.title ELSE open_loops.title END, "
            "closed_chapter = CASE "
            "  WHEN open_loops.status IN ('resolved', 'abandoned') AND EXCLUDED.status = 'open' "
            "  THEN open_loops.closed_chapter "
            "  ELSE COALESCE(EXCLUDED.closed_chapter, open_loops.closed_chapter) "
            "END, "
            "version = open_loops.version + 1, updated_at = now()",
            {
                "ws": workspace_id,
                "book": book_id,
                "code": action.code,
                "title": action.title,
                "status": action.status,
                "opened": action.chapter_num if action.status == "open" else None,
                "closed": action.chapter_num if action.status in {"resolved", "abandoned"} else None,
                "uid": user_id,
            },
        )
        count += 1
    return count


async def active_foreshadows(
    store: StateStore, *, workspace_id: str, book_id: str
) -> list[dict[str, Any]]:
    return await store.fetch_all(
        "SELECT id, code, title, status, opened_chapter FROM open_loops "
        "WHERE workspace_id = :ws AND book_id = :book AND status = 'open' "
        "ORDER BY opened_chapter NULLS LAST",
        {"ws": workspace_id, "book": book_id},
    )


async def mark_downstream_dirty(
    store: StateStore, queue: JobQueue, *, workspace_id: str, book_id: str, from_chapter: int
) -> int:
    """After a published chapter rewrite, mark later fact snapshots dirty and
    asynchronously recompute this chapter's lore chunks."""
    count = await store.execute(
        "UPDATE fact_snapshots SET is_dirty = true, version = version + 1 "
        "WHERE workspace_id = :ws AND book_id = :book AND chapter_num > :num AND is_dirty = false",
        {"ws": workspace_id, "book": book_id, "num": from_chapter},
    )
    await queue.enqueue(
        "recompute_lore_chunks",
        {"workspace_id": workspace_id, "book_id": book_id, "chapter_num": from_chapter},
    )
    return count


async def world_state(store: StateStore, workspace_id: str, book_id: str) -> dict[str, Any]:
    facts = await store.fetch_all(
        "SELECT chapter_num, facts FROM fact_snapshots "
        "WHERE workspace_id = :ws AND book_id = :book AND is_dirty = false ORDER BY chapter_num",
        {"ws": workspace_id, "book": book_id},
    )
    loops = await store.fetch_all(
        "SELECT id, code, title, status FROM open_loops "
        "WHERE workspace_id = :ws AND book_id = :book AND status = 'open'",
        {"ws": workspace_id, "book": book_id},
    )
    return {"facts": facts, "open_loops": loops}


async def get_snapshot_version(
    store: StateStore, *, workspace_id: str, book_id: str, chapter_num: int
) -> int:
    row = await store.fetch_one(
        "SELECT version FROM fact_snapshots WHERE workspace_id = :ws AND book_id = :book "
        "AND chapter_num = :num",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )
    if row is None:
        raise NotFoundError("snapshot not found")
    return int(row["version"])
