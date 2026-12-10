"""Ledger module — world state and historical rewrite protection."""

from typing import Any

from app.repositories.base import StateStore, JobQueue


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
