from typing import Any

from app.core.errors import NotFoundError
from app.repositories.base import StateStore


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
