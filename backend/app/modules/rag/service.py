"""Lore chunk ingestion.

content_segmented is written by the application layer with jieba; tsv is a
STORED generated column in PostgreSQL; embedding is fixed to BGE-M3 1024 dims.
"""

from typing import Any

import jieba

from app.repositories.base import StateStore


def segment(text: str) -> str:
    return " ".join(jieba.cut(text))


async def upsert_chunk(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    user_id: str,
    content: str,
    chapter_num: int | None = None,
    chapter_id: str | None = None,
    embedding: list[float] | None = None,
) -> dict[str, Any]:
    segmented = segment(content)
    entity = ("CAST(:embedding AS vector(1024))" if embedding is not None else "NULL")
    params: dict[str, Any] = {
        "ws": workspace_id,
        "book": book_id,
        "uid": user_id,
        "content": content,
        "segmented": segmented,
        "chapter_num": chapter_num,
        "chapter_id": chapter_id,
    }
    if embedding is not None:
        params["embedding"] = "[" + ",".join(f"{v:.6f}" for v in embedding) + "]"
    row = await store.fetch_one(
        "INSERT INTO lore_chunks (workspace_id, book_id, chapter_id, chapter_num, content, "
        "content_segmented, embedding, created_by) "
        f"VALUES (:ws, :book, :chapter_id, :chapter_num, :content, :segmented, {entity}, :uid) "
        "RETURNING id, content_segmented, chapter_num",
        params,
    )
    assert row is not None
    return dict(row)
