"""Lore chunk ingestion and retrieval.

content_segmented is written by the application layer with jieba; tsv is a
STORED generated column in PostgreSQL; embedding is fixed to BGE-M3 1024 dims.
"""

import logging
from typing import Any

import jieba

from app.modules.rag.chunking import chunk_text
from app.modules.rag.embedding import EmbeddingPort, is_rate_limit_error
from app.modules.rag.hybrid import HybridHit, fulltext_search, hybrid_search
from app.plugins.pua_guard import assert_no_pua_text
from app.repositories.base import StateStore

logger = logging.getLogger("novel.rag.service")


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

    assert_no_pua_text(content, source="rag_lore_chunk")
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
    assert_no_pua_text(text, source="rag_lore_index")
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
    include_archived: bool = False,
    exclude_chapter_ranges: list[tuple[int, int]] | None = None,
) -> list[HybridHit]:
    effective_ranges = None if include_archived else exclude_chapter_ranges
    segmented_query = segment(query)
    try:
        vector = (await embedder.embed([segmented_query]))[0]
    except Exception as exc:
        logger.warning(
            "Embedding failed during RAG search (rate_limit=%s: %s); falling back to PostgreSQL full-text search",
            is_rate_limit_error(exc),
            exc,
        )
        return await fulltext_search(
            store,
            workspace_id=workspace_id,
            book_id=book_id,
            query_text=segmented_query,
            max_chapter_num=max_chapter_num,
            top_k=top_k,
            exclude_chapter_ranges=effective_ranges,
        )
    return await hybrid_search(
        store,
        workspace_id=workspace_id,
        book_id=book_id,
        query_text=segmented_query,
        query_vector=vector,
        max_chapter_num=max_chapter_num,
        top_k=top_k,
        exclude_chapter_ranges=effective_ranges,
    )
