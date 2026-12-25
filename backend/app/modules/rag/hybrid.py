"""Reciprocal Rank Fusion over PG full-text (GIN) and pgvector (HNSW)."""

from dataclasses import dataclass

from app.modules.rag.embedding import EMBEDDING_DIM
from app.repositories.base import StateStore

RRF_K = 60


@dataclass(frozen=True)
class HybridHit:
    chunk_id: str
    content: str
    chapter_num: int | None
    rrf_score: float
    fulltext_rank: int | None
    vector_rank: int | None


_SQL = """
WITH kw AS (
    SELECT id, ROW_NUMBER() OVER (
        ORDER BY ts_rank(tsv, plainto_tsquery('simple', :query)) DESC, id
    ) AS kw_rank
    FROM lore_chunks
    WHERE workspace_id = :ws AND book_id = :book
      AND chapter_num < :max_chapter
      AND tsv @@ plainto_tsquery('simple', :query)
    LIMIT :candidates
),
vec AS (
    SELECT id, ROW_NUMBER() OVER (
        ORDER BY embedding <=> CAST(:vector AS vector(1024)), id
    ) AS vec_rank
    FROM lore_chunks
    WHERE workspace_id = :ws AND book_id = :book
      AND chapter_num < :max_chapter
      AND embedding IS NOT NULL
    LIMIT :candidates
)
SELECT lc.id, lc.content, lc.chapter_num,
       COALESCE(1.0 / (60 + kw.kw_rank), 0.0)
     + COALESCE(1.0 / (60 + vec.vec_rank), 0.0) AS rrf_score,
       kw.kw_rank, vec.vec_rank
FROM lore_chunks lc
LEFT JOIN kw ON kw.id = lc.id
LEFT JOIN vec ON vec.id = lc.id
WHERE kw.id IS NOT NULL OR vec.id IS NOT NULL
ORDER BY rrf_score DESC, lc.id
LIMIT :top_k
"""


_FULLTEXT_SQL = """
SELECT id, content, chapter_num,
       ROW_NUMBER() OVER (
           ORDER BY ts_rank(tsv, plainto_tsquery('simple', :query)) DESC, id
       ) AS kw_rank
FROM lore_chunks
WHERE workspace_id = :ws AND book_id = :book
  AND chapter_num < :max_chapter
  AND tsv @@ plainto_tsquery('simple', :query)
ORDER BY ts_rank(tsv, plainto_tsquery('simple', :query)) DESC, id
LIMIT :top_k
"""


def _build_archive_exclusion_clause(
    exclude_chapter_ranges: list[tuple[int, int]] | None,
    params: dict[str, object],
    *,
    col: str = "chapter_num",
) -> str:
    """Return SQL predicate excluding archived volume chapter ranges (keeps chapter_num=0 lore_docs)."""
    if not exclude_chapter_ranges:
        return ""
    checks: list[str] = []
    for idx, (start, end) in enumerate(exclude_chapter_ranges):
        sk = f"arch_s_{idx}"
        ek = f"arch_e_{idx}"
        params[sk] = int(start)
        params[ek] = int(end)
        checks.append(f"({col} BETWEEN :{sk} AND :{ek})")
    return f" AND ({col} IS NULL OR {col} = 0 OR NOT ({' OR '.join(checks)}))"


async def fulltext_search(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    query_text: str,
    max_chapter_num: int,
    top_k: int = 8,
    exclude_chapter_ranges: list[tuple[int, int]] | None = None,
) -> list[HybridHit]:
    """Keyword-only fallback over jieba-segmented tsvector (GIN) when embedding fails."""
    if max_chapter_num is None:
        raise ValueError("max_chapter_num is mandatory: never retrieve future chapters")
    params: dict[str, object] = {
        "ws": workspace_id,
        "book": book_id,
        "query": query_text,
        "max_chapter": max_chapter_num,
        "top_k": top_k,
    }
    sql = _FULLTEXT_SQL
    exclusion = _build_archive_exclusion_clause(exclude_chapter_ranges, params)
    if exclusion:
        sql = sql.replace(
            "AND chapter_num < :max_chapter",
            f"AND chapter_num < :max_chapter{exclusion}",
        )
    rows = await store.fetch_all(sql, params)
    return [
        HybridHit(
            chunk_id=str(row["id"]),
            content=row["content"],
            chapter_num=row["chapter_num"],
            rrf_score=1.0 / (RRF_K + int(row["kw_rank"])),
            fulltext_rank=int(row["kw_rank"]),
            vector_rank=None,
        )
        for row in rows
    ]


async def hybrid_search(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    query_text: str,
    query_vector: list[float],
    max_chapter_num: int,
    top_k: int = 8,
    candidates: int = 50,
    exclude_chapter_ranges: list[tuple[int, int]] | None = None,
) -> list[HybridHit]:
    if max_chapter_num is None:
        raise ValueError("max_chapter_num is mandatory: never retrieve future chapters")
    if len(query_vector) != EMBEDDING_DIM:
        raise ValueError(f"query vector must have {EMBEDDING_DIM} dims")
    vector_literal = "[" + ",".join(f"{value:.6f}" for value in query_vector) + "]"
    params: dict[str, object] = {
        "ws": workspace_id,
        "book": book_id,
        "query": query_text,
        "vector": vector_literal,
        "max_chapter": max_chapter_num,
        "top_k": top_k,
        "candidates": candidates,
    }
    sql = _SQL
    exclusion = _build_archive_exclusion_clause(exclude_chapter_ranges, params)
    if exclusion:
        sql = sql.replace(
            "AND chapter_num < :max_chapter",
            f"AND chapter_num < :max_chapter{exclusion}",
        )
    rows = await store.fetch_all(sql, params)
    return [
        HybridHit(
            chunk_id=str(row["id"]),
            content=row["content"],
            chapter_num=row["chapter_num"],
            rrf_score=float(row["rrf_score"]),
            fulltext_rank=row["kw_rank"],
            vector_rank=row["vec_rank"],
        )
        for row in rows
    ]
