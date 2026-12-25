from typing import Any

from sqlalchemy import bindparam, text

from app.core.errors import ConflictError, NotFoundError
from app.repositories.base import StateStore
from app.workflows.state_machine import TERMINAL_STATUSES


async def create_book(store: StateStore, *, workspace_id: str, user_id: str, title: str,
                      description: str = "", author: str = "") -> dict[str, Any]:
    row = await store.fetch_one(
        "INSERT INTO books (workspace_id, title, description, author, created_by) "
        "VALUES (:ws, :title, :description, :author, :uid) RETURNING *",
        {"ws": workspace_id, "title": title, "description": description, "author": author, "uid": user_id},
    )
    assert row is not None
    return dict(row)


async def get_book(store: StateStore, workspace_id: str, book_id: str) -> dict[str, Any]:
    row = await store.fetch_one(
        "SELECT * FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("book not found")
    return dict(row)


async def delete_book(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
) -> dict[str, Any]:
    """Hard-delete a book in a single transaction while preserving planning_kits.

    Rejects deletion with HTTP 409 if any non-terminal workflow is active for the book.
    """
    terminal_list = sorted(TERMINAL_STATUSES)
    engine = getattr(store, "engine", None)
    if engine is None:
        raise RuntimeError("delete_book requires a transactional SQL StateStore engine")

    async with engine.begin() as conn:
        book_row = (
            await conn.execute(
                text(
                    "SELECT id FROM books "
                    "WHERE id = :book_id AND workspace_id = :ws FOR UPDATE"
                ),
                {"book_id": book_id, "ws": workspace_id},
            )
        ).mappings().first()
        if book_row is None:
            raise NotFoundError("book not found")

        active_stmt = text(
            "SELECT COUNT(*) AS cnt FROM workflows "
            "WHERE workspace_id = :ws AND book_id = :book_id "
            "AND status NOT IN :terminal_statuses"
        ).bindparams(bindparam("terminal_statuses", expanding=True))
        active_count = int(
            (
                await conn.execute(
                    active_stmt,
                    {
                        "ws": workspace_id,
                        "book_id": book_id,
                        "terminal_statuses": terminal_list,
                    },
                )
            ).scalar_one()
        )
        if active_count > 0:
            raise ConflictError(
                "该作品存在进行中的写作任务，请先等待完成或停止后再删除"
            )

        # 1) Unlink planning_kits so prewriting blueprints are preserved (not cascaded).
        unlink_res = await conn.execute(
            text(
                "UPDATE planning_kits SET book_id = NULL, version = version + 1 "
                "WHERE workspace_id = :ws AND book_id = :book_id"
            ),
            {"ws": workspace_id, "book_id": book_id},
        )
        unlinked_kits = int(unlink_res.rowcount or 0)

        # 2) Remove <book_id> key from workspaces.settings -> 'world_bibles'.
        wb_res = await conn.execute(
            text(
                "UPDATE workspaces "
                "SET settings = jsonb_set("
                "    settings, "
                "    '{world_bibles}', "
                "    COALESCE(settings->'world_bibles', '{}'::jsonb) - :book_id, "
                "    false"
                "), version = version + 1 "
                "WHERE id = :ws "
                "AND settings ? 'world_bibles' "
                "AND (settings->'world_bibles') ? :book_id"
            ),
            {"ws": workspace_id, "book_id": book_id},
        )
        world_bible_removed = bool((wb_res.rowcount or 0) > 0)

        # 3) Hard-delete the book; dependent tables cascade via ON DELETE CASCADE.
        await conn.execute(
            text("DELETE FROM books WHERE id = :book_id AND workspace_id = :ws"),
            {"book_id": book_id, "ws": workspace_id},
        )

    return {
        "book_id": book_id,
        "deleted": True,
        "unlinked_planning_kits": unlinked_kits,
        "world_bible_removed": world_bible_removed,
    }
