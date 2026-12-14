"""Lore chunk ingestion and retrieval.

content_segmented is written by the application layer with jieba; tsv is a
STORED generated column in PostgreSQL; embedding is fixed to BGE-M3 1024 dims.
"""

from typing import Any

import jieba

from app.modules.rag.chunking import chunk_text
from app.modules.rag.embedding import EmbeddingPort
from app.modules.rag.hybrid import HybridHit, hybrid_search
from app.repositories.base import StateStore


def segment(text: str) -> str:
    return " ".join(jieba.cut(text))


def vector_literal(embedding: list[float]) -> str:
    return "[" + ",".join(f"{value:.6f}" for value in embedding) + "]"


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
    metadata: dict[str, Any] | None = None,
) -> dict[str, Any]:
    import json

    segmented = segment(content)
    entity = "CAST(:embedding AS vector(1024))" if embedding is not None else "NULL"
    params: dict[str, Any] = {
        "ws": workspace_id,
        "book": book_id,
        "uid": user_id,
        "content": content,
        "segmented": segmented,
        "chapter_num": chapter_num,
        "chapter_id": chapter_id,
        "metadata": json.dumps(metadata or {}, ensure_ascii=False),
    }
    if embedding is not None:
        params["embedding"] = vector_literal(embedding)
    row = await store.fetch_one(
        "INSERT INTO lore_chunks (workspace_id, book_id, chapter_id, chapter_num, content, "
        "content_segmented, embedding, metadata, created_by) "
        f"VALUES (:ws, :book, :chapter_id, :chapter_num, :content, :segmented, {entity}, CAST(:metadata AS jsonb), :uid) "
        "RETURNING id, content_segmented, chapter_num",
        params,
    )
    assert row is not None
    return dict(row)


async def index_document(
    store: StateStore,
    embedder: EmbeddingPort,
    *,
    workspace_id: str,
    book_id: str,
    user_id: str,
    text: str,
    chapter_num: int,
    max_chars: int = 500,
    overlap: int = 50,
    metadata: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    chunks = chunk_text(text, max_chars=max_chars, overlap=overlap)
    if not chunks:
        return []
    vectors = await embedder.embed(chunks)
    result = []
    for idx, (chunk, vector) in enumerate(zip(chunks, vectors)):
        chunk_meta = {**(metadata or {}), "chunk_index": idx} if metadata else None
        result.append(
            await upsert_chunk(
                store,
                workspace_id=workspace_id,
                book_id=book_id,
                user_id=user_id,
                content=chunk,
                chapter_num=chapter_num,
                embedding=vector,
                metadata=chunk_meta,
            )
        )
    return result


async def search(
    store: StateStore,
    embedder: EmbeddingPort,
    *,
    workspace_id: str,
    book_id: str,
    query: str,
    max_chapter_num: int,
    top_k: int = 8,
) -> list[HybridHit]:
    segmented_query = segment(query)
    vector = (await embedder.embed([segmented_query]))[0]
    return await hybrid_search(
        store,
        workspace_id=workspace_id,
        book_id=book_id,
        query_text=segmented_query,
        query_vector=vector,
        max_chapter_num=max_chapter_num,
        top_k=top_k,
    )
