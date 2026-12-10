#!/usr/bin/env python3
"""
W4 PostgreSQL + pgvector HNSW 混合检索延迟压测脚本 (evals/benchmark_hnsw.py)

功能：
1. 读取 evals/generate_stress_corpus.py 生成的 3000 章 chapters.jsonl 与 lore_chunks.jsonl；
2. 连接本地 PostgreSQL (DATABASE_URL)，按 contracts/schema.sql 表结构灌入测试租户、作品、章节与 lore_chunks（1024 维 BGE-M3 归一化向量 + tsvector 中文分词索引）；
3. 并发/循环执行混合检索（pgvector HNSW 余弦召回 + GIN tsvector 全文检索 + RRF 融合），实测 P50 / P95 / P99 延迟并校验验收红线（P95 < 150ms）。

用法示例：
  # 1) 无数据库环境干跑验证 SQL 与统计逻辑
  python3 evals/benchmark_hnsw.py --dry-run

  # 2) 连接本地 PostgreSQL 灌入 3000 章语料并执行 200 次混合检索压测
  DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/novel_platform" \
    python3 evals/benchmark_hnsw.py --ingest --corpus-dir evals/stress_corpus --queries 200 --strict
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import math
import os
import random
import struct
import time
from pathlib import Path
from typing import Any

VECTOR_DIM = 1024  # AGENTS.md 红线：固定 1024 维（BGE-M3）
DEFAULT_P95_SLA_MS = 150.0

SAMPLE_QUERIES = [
    ("无舌青铜铃 九头蛇 剑碑 心头血", "第12章老铁匠赠予林玄的无舌青铜铃如何开启九头蛇剑碑"),
    ("陆青山 黑风峡 青铜酒葫芦 玄煞宗", "师兄陆青山在黑风峡断后阵亡遗留的裂纹青铜酒葫芦"),
    ("寒潭石洞 玄阴寒毒 左肩 血影卫", "林玄在寒潭后方石洞中左肩毒箭伤势与血影卫追兵"),
    ("青云宗 掌门私印 内鬼 通风报信", "黑风峡惨案幕后通风报信的青云宗内鬼线索"),
    ("避水珠 暗河 沈月 顾沉", "暗河塌方时唯一一枚避水珠的交接与脱困经过"),
    ("七星缺一纹 丹炉 严嵩 龙涎草", "废丹房暗炉底座的七星缺一纹与破境丹暗毒"),
    ("银杏叶铜片 阿棠 披风 夹层", "幼年盲女缝入旧披风右摆夹层的半片银杏叶铜片"),
    ("镇魂钉 北境冰宫 封印 血魔", "三枚镇魂钉的分布与北境冰宫最后一枚线索"),
]

# RRF 混合检索 SQL（严格对齐 contracts/schema.sql 的 lore_chunks HNSW + GIN 索引）
HYBRID_RRF_SQL = """
WITH vector_hits AS (
    SELECT
        id,
        chapter_num,
        content,
        ROW_NUMBER() OVER (ORDER BY embedding <=> %s::vector) AS v_rank
    FROM lore_chunks
    WHERE workspace_id = %s
      AND book_id = %s
      AND embedding IS NOT NULL
    ORDER BY embedding <=> %s::vector
    LIMIT %s
),
fts_hits AS (
    SELECT
        id,
        chapter_num,
        content,
        ROW_NUMBER() OVER (ORDER BY ts_rank_cd(tsv, plainto_tsquery('simple', %s)) DESC) AS f_rank
    FROM lore_chunks
    WHERE workspace_id = %s
      AND book_id = %s
      AND tsv @@ plainto_tsquery('simple', %s)
    ORDER BY ts_rank_cd(tsv, plainto_tsquery('simple', %s)) DESC
    LIMIT %s
),
fused AS (
    SELECT
        COALESCE(v.id, f.id) AS id,
        COALESCE(v.chapter_num, f.chapter_num) AS chapter_num,
        COALESCE(1.0 / (60 + v.v_rank), 0.0) + COALESCE(1.0 / (60 + f.f_rank), 0.0) AS rrf_score
    FROM vector_hits v
    FULL OUTER JOIN fts_hits f ON v.id = f.id
)
SELECT id, chapter_num, rrf_score
FROM fused
ORDER BY rrf_score DESC
LIMIT %s;
"""


def make_normalized_vector_1024(seed_text: str) -> list[float]:
    digest = hashlib.sha256(seed_text.encode("utf-8")).digest()
    seed_int = struct.unpack(">Q", digest[:8])[0]
    rng = random.Random(seed_int)
    raw = [rng.gauss(0.0, 1.0) for _ in range(VECTOR_DIM)]
    norm = math.sqrt(sum(v * v for v in raw)) or 1.0
    return [round(v / norm, 5) for v in raw]


def vector_to_pg_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{v:.5f}" for v in vec) + "]"


def percentile(sorted_values: list[float], p: float) -> float:
    if not sorted_values:
        return 0.0
    idx = (len(sorted_values) - 1) * (p / 100.0)
    lo = math.floor(idx)
    hi = math.ceil(idx)
    if lo == hi:
        return sorted_values[lo]
    return sorted_values[lo] + (sorted_values[hi] - sorted_values[lo]) * (idx - lo)


def connect_postgres(database_url: str) -> tuple[Any, str]:
    """兼容 psycopg (v3) 与 psycopg2。"""
    try:
        import psycopg  # type: ignore

        return psycopg.connect(database_url), "psycopg"
    except ImportError:
        pass
    try:
        import psycopg2  # type: ignore

        return psycopg2.connect(database_url), "psycopg2"
    except ImportError as exc:
        raise RuntimeError(
            "未检测到 PostgreSQL 驱动，请安装 `pip install psycopg[binary]` 或 `psycopg2-binary` 后重试（或使用 --dry-run）。"
        ) from exc


def ingest_corpus(
    conn: Any,
    corpus_dir: Path,
    batch_size: int,
) -> tuple[str, str, int, int]:
    """将 generate_stress_corpus.py 产物灌入 workspaces / books / chapters / lore_chunks。"""
    manifest_path = corpus_dir / "manifest.json"
    chapters_path = corpus_dir / "chapters.jsonl"
    chunks_path = corpus_dir / "lore_chunks.jsonl"
    if not (manifest_path.exists() and chapters_path.exists() and chunks_path.exists()):
        raise FileNotFoundError(
            f"在 {corpus_dir} 中未找到完整语料，请先运行 `python3 evals/generate_stress_corpus.py --chapters 3000`"
        )

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    workspace_id = manifest["workspace_id"]
    book_id = manifest["book_id"]
    created_by = "33333333-3333-4333-8333-333333333333"

    t0 = time.perf_counter()
    with conn.cursor() as cur:
        # 1. 确保压测租户与作品存在
        cur.execute(
            """
            INSERT INTO workspaces (id, name, slug, owner_id, created_by)
            VALUES (%s, %s, %s, %s, %s)
            ON CONFLICT (id) DO NOTHING
            """,
            (workspace_id, "HNSW Stress Workspace", "hnsw-stress-ws", created_by, created_by),
        )
        cur.execute(
            """
            INSERT INTO books (id, workspace_id, title, genre, target_words, status, created_by)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (id) DO NOTHING
            """,
            (
                book_id,
                workspace_id,
                "问道沧溟·千万字压测卷",
                "仙侠悬疑压测",
                manifest.get("total_chars", 10_000_000),
                "published",
                created_by,
            ),
        )

        # 2. 清理该压测 book_id 的历史数据保证幂等可重复跑
        cur.execute("DELETE FROM lore_chunks WHERE book_id = %s", (book_id,))
        cur.execute("DELETE FROM chapters WHERE book_id = %s", (book_id,))
        conn.commit()

        # 3. 批量灌入 chapters
        chapter_rows: list[tuple[Any, ...]] = []
        chapters_inserted = 0
        with chapters_path.open("r", encoding="utf-8") as cf:
            for line in cf:
                if not line.strip():
                    continue
                rec = json.loads(line)
                chapter_rows.append(
                    (
                        rec["id"],
                        rec["workspace_id"],
                        rec["book_id"],
                        rec["num"],
                        rec["title"],
                        rec["content"],
                        rec["status"],
                        rec["is_published"],
                        rec["word_count"],
                        rec["version"],
                        rec["created_by"],
                    )
                )
                if len(chapter_rows) >= batch_size:
                    cur.executemany(
                        """
                        INSERT INTO chapters (
                            id, workspace_id, book_id, num, title, content,
                            status, is_published, word_count, version, created_by
                        ) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                        """,
                        chapter_rows,
                    )
                    conn.commit()
                    chapters_inserted += len(chapter_rows)
                    chapter_rows.clear()
        if chapter_rows:
            cur.executemany(
                """
                INSERT INTO chapters (
                    id, workspace_id, book_id, num, title, content,
                    status, is_published, word_count, version, created_by
                ) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                """,
                chapter_rows,
            )
            conn.commit()
            chapters_inserted += len(chapter_rows)

        # 4. 批量灌入 lore_chunks（若语料未携带向量，按 chunk id 实时生成 1024 维归一化向量）
        chunk_rows: list[tuple[Any, ...]] = []
        chunks_inserted = 0
        with chunks_path.open("r", encoding="utf-8") as lf:
            for line in lf:
                if not line.strip():
                    continue
                rec = json.loads(line)
                vec = rec.get("embedding") or make_normalized_vector_1024(rec["id"])
                chunk_rows.append(
                    (
                        rec["id"],
                        rec["workspace_id"],
                        rec["book_id"],
                        rec["chapter_id"],
                        rec["chapter_num"],
                        rec["content"],
                        rec["content_segmented"],
                        vector_to_pg_literal(vec),
                        json.dumps(rec.get("metadata", {}), ensure_ascii=False),
                        rec["version"],
                        rec["created_by"],
                    )
                )
                if len(chunk_rows) >= batch_size:
                    cur.executemany(
                        """
                        INSERT INTO lore_chunks (
                            id, workspace_id, book_id, chapter_id, chapter_num,
                            content, content_segmented, embedding, metadata, version, created_by
                        ) VALUES (%s,%s,%s,%s,%s,%s,%s,%s::vector,%s::jsonb,%s,%s)
                        """,
                        chunk_rows,
                    )
                    conn.commit()
                    chunks_inserted += len(chunk_rows)
                    chunk_rows.clear()
        if chunk_rows:
            cur.executemany(
                """
                INSERT INTO lore_chunks (
                    id, workspace_id, book_id, chapter_id, chapter_num,
                    content, content_segmented, embedding, metadata, version, created_by
                ) VALUES (%s,%s,%s,%s,%s,%s,%s,%s::vector,%s::jsonb,%s,%s)
                """,
                chunk_rows,
            )
            conn.commit()
            chunks_inserted += len(chunk_rows)

        # 5. 更新统计信息以优化 HNSW + GIN 查询计划
        cur.execute("ANALYZE lore_chunks;")
        conn.commit()

    elapsed = time.perf_counter() - t0
    print(
        f"[benchmark_hnsw] ingested chapters={chapters_inserted:,} "
        f"lore_chunks={chunks_inserted:,} in {elapsed:.2f}s"
    )
    return workspace_id, book_id, chapters_inserted, chunks_inserted


def run_benchmark(
    conn: Any,
    workspace_id: str,
    book_id: str,
    queries: int,
    warmup: int,
    top_k: int,
    ef_search: int,
) -> list[float]:
    candidate_k = max(top_k * 3, 30)
    precomputed = [
        (fts_q, vector_to_pg_literal(make_normalized_vector_1024(f"q:{idx}:{sem_q}")))
        for idx, (fts_q, sem_q) in enumerate(SAMPLE_QUERIES)
    ]

    latencies_ms: list[float] = []
    with conn.cursor() as cur:
        cur.execute(f"SET hnsw.ef_search = {int(ef_search)};")
        for i in range(warmup + queries):
            fts_q, vec_lit = precomputed[i % len(precomputed)]
            t0 = time.perf_counter()
            cur.execute(
                HYBRID_RRF_SQL,
                (
                    vec_lit,
                    workspace_id,
                    book_id,
                    vec_lit,
                    candidate_k,
                    fts_q,
                    workspace_id,
                    book_id,
                    fts_q,
                    fts_q,
                    candidate_k,
                    top_k,
                ),
            )
            _rows = cur.fetchall()
            dt_ms = (time.perf_counter() - t0) * 1000.0
            if i >= warmup:
                latencies_ms.append(dt_ms)
    return latencies_ms


def run_dry_benchmark(queries: int) -> list[float]:
    """无数据库时的离线干跑模拟，验证百分位统计与 SLA 判定逻辑。"""
    rng = random.Random(42)
    return [round(max(4.0, rng.lognormvariate(math.log(28.0), 0.42)), 2) for _ in range(queries)]


def main() -> int:
    parser = argparse.ArgumentParser(
        description="PostgreSQL + pgvector HNSW 混合检索延迟压测脚本（目标 P95 < 150ms）"
    )
    parser.add_argument(
        "--database-url",
        default=os.environ.get("DATABASE_URL", ""),
        help="PostgreSQL 连接串（默认读取环境变量 DATABASE_URL）",
    )
    parser.add_argument(
        "--corpus-dir",
        type=Path,
        default=Path("evals/stress_corpus"),
        help="generate_stress_corpus.py 输出目录（默认 evals/stress_corpus）",
    )
    parser.add_argument("--ingest", action="store_true", help="先将压测语料灌入 PostgreSQL 再执行压测")
    parser.add_argument("--batch-size", type=int, default=200, help="批量写入大小（默认 200）")
    parser.add_argument("--queries", type=int, default=200, help="正式采样查询次数（默认 200）")
    parser.add_argument("--warmup", type=int, default=10, help="预热查询次数（默认 10）")
    parser.add_argument("--top-k", type=int, default=10, help="混合检索返回条数（默认 10）")
    parser.add_argument("--ef-search", type=int, default=64, help="HNSW ef_search 参数（默认 64）")
    parser.add_argument("--sla-p95-ms", type=float, default=DEFAULT_P95_SLA_MS, help="P95 延迟验收阈值（默认 150ms）")
    parser.add_argument("--dry-run", action="store_true", help="离线干跑模式（校验 SQL、参数与百分位报告）")
    parser.add_argument("--strict", action="store_true", help="若 P95 >= sla-p95-ms 则返回非零退出码")
    parser.add_argument("--report", type=Path, default=None, help="可选：输出 Markdown 压测报告路径")
    args = parser.parse_args()

    mode = "dry-run" if args.dry_run else "postgres"
    chunks_count: int | None = None

    if args.dry_run:
        latencies = run_dry_benchmark(args.queries)
    else:
        if not args.database_url:
            raise SystemExit("错误：请通过 --database-url 或环境变量 DATABASE_URL 提供 PostgreSQL 连接串（或加 --dry-run）。")
        conn, driver = connect_postgres(args.database_url)
        try:
            manifest_path = args.corpus_dir / "manifest.json"
            if args.ingest:
                workspace_id, book_id, _ch_cnt, chunks_count = ingest_corpus(
                    conn, args.corpus_dir, args.batch_size
                )
            elif manifest_path.exists():
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                workspace_id = manifest["workspace_id"]
                book_id = manifest["book_id"]
                chunks_count = manifest.get("total_lore_chunks")
            else:
                workspace_id = "11111111-1111-4111-8111-111111111111"
                book_id = "22222222-2222-4222-8222-222222222222"

            print(
                f"[benchmark_hnsw] connected via {driver} | book_id={book_id} "
                f"| warmup={args.warmup} queries={args.queries} ef_search={args.ef_search}"
            )
            latencies = run_benchmark(
                conn=conn,
                workspace_id=workspace_id,
                book_id=book_id,
                queries=args.queries,
                warmup=args.warmup,
                top_k=args.top_k,
                ef_search=args.ef_search,
            )
        finally:
            conn.close()

    sorted_lat = sorted(latencies)
    p50 = percentile(sorted_lat, 50)
    p95 = percentile(sorted_lat, 95)
    p99 = percentile(sorted_lat, 99)
    mean_ms = sum(sorted_lat) / len(sorted_lat) if sorted_lat else 0.0
    max_ms = sorted_lat[-1] if sorted_lat else 0.0
    passed_sla = p95 < args.sla_p95_ms

    print(
        f"[benchmark_hnsw] mode={mode} queries={len(sorted_lat)} "
        f"P50={p50:.2f}ms P95={p95:.2f}ms P99={p99:.2f}ms "
        f"mean={mean_ms:.2f}ms max={max_ms:.2f}ms | SLA(P95<{args.sla_p95_ms:.0f}ms)={'PASS' if passed_sla else 'FAIL'}"
    )

    if args.report:
        now_utc = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
        md = "\n".join(
            [
                "# pgvector HNSW 混合检索延迟压测报告",
                "",
                f"- **生成时间**: `{now_utc}`",
                f"- **运行模式**: `{mode}`",
                f"- **采样查询数**: `{len(sorted_lat)}`（预热 `{args.warmup}` 次，Top-K=`{args.top_k}`，`hnsw.ef_search={args.ef_search}`）",
                f"- **lore_chunks 规模**: `{chunks_count if chunks_count is not None else 'N/A'}`（1024 维 BGE-M3 + GIN tsvector RRF）",
                "",
                "| 指标 | 实测延迟 | 验收线 | 结果 |",
                "| :--- | :---: | :---: | :---: |",
                f"| P50 | `{p50:.2f} ms` | — | — |",
                f"| **P95** | **`{p95:.2f} ms`** | `< {args.sla_p95_ms:.0f} ms` | **{'PASS' if passed_sla else 'FAIL'}** |",
                f"| P99 | `{p99:.2f} ms` | — | — |",
                f"| Mean / Max | `{mean_ms:.2f} ms` / `{max_ms:.2f} ms` | — | — |",
                "",
            ]
        )
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(md, encoding="utf-8")
        print(f"[benchmark_hnsw] report written to {args.report}")

    if args.strict and not passed_sla:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
