#!/usr/bin/env python3
"""
W4 千万字压测造数脚本 (evals/generate_stress_corpus.py)

严格对齐 contracts/schema.sql 表结构（chapters 与 lore_chunks）与 AGENTS.md 约束：
- 多租户 + 乐观锁字段：workspace_id / created_by / version
- 中文检索字段：content_segmented（优先使用 jieba 分词，未安装 jieba 时自动降级为中文词组切分）
- 向量维度锁定：1024 维归一化向量（BGE-M3），用于 PostgreSQL pgvector HNSW 检索延迟压测（目标 P95 < 150ms）

用法示例：
  # 快速验证（100 章）
  python3 evals/generate_stress_corpus.py --chapters 100

  # 默认全量千万字压测语料（3000 章 × ~3400 字 ≈ 1020 万字，18000 条 lore_chunks）
  python3 evals/generate_stress_corpus.py --chapters 3000

  # 附带 1024 维归一化向量（供直接导入 pgvector HNSW）
  python3 evals/generate_stress_corpus.py --chapters 100 --with-embeddings
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
import struct
import time
import uuid
from pathlib import Path

try:
    import jieba  # type: ignore

    HAS_JIEBA = True
except ImportError:
    HAS_JIEBA = False

VECTOR_DIM = 1024  # AGENTS.md 红线：固定 1024 维（BGE-M3）

CHARACTERS = [
    "林玄", "陆青山", "苏璃", "谢知微", "顾沉", "沈月",
    "周狂", "严嵩", "温九娘", "裴砚", "阿棠", "钱算盘",
]
FACTIONS = [
    "青云宗", "玄煞宗", "丹鼎宗", "北冥剑冢", "镇北侯府", "血影卫", "太虚门", "盐帮",
]
LOCATIONS = [
    "寒潭石洞", "黑风峡", "青州城万宝阁", "北冥剑冢第三重石阶",
    "雁门关大帐", "洛阳醉仙楼", "陨星渊底", "扬州盐仓", "雾港码头",
]
ARTIFACTS = [
    "无舌青铜铃", "残锋铁剑", "裂纹青铜酒葫芦", "玄铁断鸿刀",
    "避水珠", "血玉吊坠", "半片银杏叶铜片", "镇魂钉", "忘川古镜",
]
CONFLICT_TEMPLATES = [
    "{time}，{c1}踏入{loc}，寒雾压低檐角。{f1}的暗桩早已在石壁两侧布下锁魂铜丝，{c2}压低嗓音提醒：‘{art}绝不可落入{f2}手中。’",
    "夜雨打湿青砖，{c1}按住左肩旧伤，借着微弱灯火核对残缺玉简上的星图。{loc}外马蹄声骤急，{f2}长老亲率精锐封死了退路，唯有凭{art}破局。",
    "茶盏尚温，{c1}与{c2}在{loc}隔案对坐。表面谈的是{f1}与{f2}的商路分账，暗地里双方都在试探十年前黑风峡旧案的真正内鬼。",
    "剑气掠过石柱，火星溅入积水。{c1}单手倒提{art}贴地滑出半丈，反手逼退{f2}刺客，同时在石碑阴刻纹路里认出了第{ref_ch}章埋下的古老暗记。",
    "更鼓敲过三更，{loc}深处忽然传来低沉钟鸣。{c1}摸出怀中{art}，发现其表面裂纹竟与{c2}提供的密信印泥弧度严丝合缝，一段尘封数十章的旧约就此浮出水面。",
]


def segment_chinese(text: str) -> str:
    """优先调用 jieba 生成 content_segmented；无 jieba 时按 2-gram 中文词元回退，保持 tsvector 可用。"""
    if HAS_JIEBA:
        return " ".join(tok.strip() for tok in jieba.cut(text) if tok.strip())

    # 轻量级无依赖中文词元切分（保留专有名词与双字词，供压测离线造数）
    tokens: list[str] = []
    cleaned = text
    for term in CHARACTERS + FACTIONS + LOCATIONS + ARTIFACTS:
        if term in cleaned:
            tokens.append(term)
    buf = "".join(ch for ch in text if "\u4e00" <= ch <= "\u9fff" or ch.isalnum())
    for i in range(0, len(buf), 2):
        seg = buf[i : i + 2]
        if seg:
            tokens.append(seg)
    return " ".join(tokens)


def make_normalized_vector_1024(seed_text: str) -> list[float]:
    """
    快速生成确定性 1024 维 L2 归一化向量（模拟 BGE-M3 输出），
    供导入 PostgreSQL pgvector HNSW 索引压测使用。
    """
    digest = hashlib.sha256(seed_text.encode("utf-8")).digest()
    seed_int = struct.unpack(">Q", digest[:8])[0]
    rng = random.Random(seed_int)
    raw = [rng.gauss(0.0, 1.0) for _ in range(VECTOR_DIM)]
    norm = math.sqrt(sum(v * v for v in raw)) or 1.0
    return [round(v / norm, 5) for v in raw]


def build_chapter_content(chapter_num: int, target_chars: int, rng: random.Random) -> tuple[str, list[str]]:
    """合成指定字数规模的网文章节正文与切分后的语义段落列表。"""
    paragraphs: list[str] = []
    total_len = 0
    arc_year = 300 + (chapter_num // 120)
    month = (chapter_num % 12) + 1
    day = (chapter_num % 28) + 1
    time_anchor = f"天元历{arc_year}年{month}月{day}日"

    while total_len < target_chars:
        tpl = rng.choice(CONFLICT_TEMPLATES)
        c1, c2 = rng.sample(CHARACTERS, 2)
        f1, f2 = rng.sample(FACTIONS, 2)
        loc = rng.choice(LOCATIONS)
        art = rng.choice(ARTIFACTS)
        ref_ch = max(1, chapter_num - rng.randint(15, 65))
        # 每段拼接 3–4 句以贴近真实网文 250–450 字自然段分布
        sentences = [
            tpl.format(
                time=time_anchor,
                c1=c1,
                c2=c2,
                f1=f1,
                f2=f2,
                loc=loc,
                art=art,
                ref_ch=ref_ch,
            )
            for _ in range(rng.randint(3, 4))
        ]
        para = "".join(sentences)
        paragraphs.append(para)
        total_len += len(para)

    return "\n\n".join(paragraphs), paragraphs


def main() -> int:
    parser = argparse.ArgumentParser(description="千万字网文压测造数脚本（章节 + lore_chunks）")
    parser.add_argument("--chapters", type=int, default=3000, help="生成章节数（默认 3000 章 ≈ 1000 万字）")
    parser.add_argument("--chars-per-chapter", type=int, default=3400, help="单章目标字数（默认 3400 字）")
    parser.add_argument("--chunks-per-chapter", type=int, default=6, help="每章切分的 lore_chunks 数（默认 6）")
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path("evals/stress_corpus"),
        help="输出目录（默认 evals/stress_corpus）",
    )
    parser.add_argument(
        "--with-embeddings",
        action="store_true",
        help="为每条 lore_chunk 生成 1024 维归一化向量（BGE-M3 模拟，文件体积较大）",
    )
    parser.add_argument("--seed", type=int, default=202604, help="随机种子（保证压测语料可复现）")
    args = parser.parse_args()

    t0 = time.perf_counter()
    rng = random.Random(args.seed)

    workspace_id = "11111111-1111-4111-8111-111111111111"
    book_id = "22222222-2222-4222-8222-222222222222"
    created_by = "33333333-3333-4333-8333-333333333333"

    args.output_dir.mkdir(parents=True, exist_ok=True)
    chapters_file = args.output_dir / "chapters.jsonl"
    chunks_file = args.output_dir / "lore_chunks.jsonl"
    manifest_file = args.output_dir / "manifest.json"

    total_chars = 0
    total_chunks = 0

    with (
        chapters_file.open("w", encoding="utf-8") as cf,
        chunks_file.open("w", encoding="utf-8") as lf,
    ):
        for num in range(1, args.chapters + 1):
            chapter_id = str(uuid.uuid5(uuid.NAMESPACE_DNS, f"{book_id}:ch:{num}"))
            content, paragraphs = build_chapter_content(num, args.chars_per_chapter, rng)
            word_count = len(content.replace("\n", ""))
            total_chars += word_count

            chapter_record = {
                "id": chapter_id,
                "workspace_id": workspace_id,
                "book_id": book_id,
                "num": num,
                "title": f"沧溟劫卷第{num}章·{rng.choice(LOCATIONS)}",
                "content": content,
                "status": "published",
                "is_published": True,
                "word_count": word_count,
                "version": 1,
                "created_by": created_by,
            }
            cf.write(json.dumps(chapter_record, ensure_ascii=False) + "\n")

            # 按 chunks_per_chapter 均匀合并段落生成 lore_chunks
            group_size = max(1, math.ceil(len(paragraphs) / args.chunks_per_chapter))
            for chunk_idx in range(0, len(paragraphs), group_size):
                chunk_text = "\n".join(paragraphs[chunk_idx : chunk_idx + group_size])
                chunk_seq = chunk_idx // group_size
                chunk_id = str(uuid.uuid5(uuid.NAMESPACE_DNS, f"{chapter_id}:chunk:{chunk_seq}"))
                chunk_record: dict[str, object] = {
                    "id": chunk_id,
                    "workspace_id": workspace_id,
                    "book_id": book_id,
                    "chapter_id": chapter_id,
                    "chapter_num": num,
                    "content": chunk_text,
                    "content_segmented": segment_chinese(chunk_text),
                    "metadata": {
                        "chunk_index": chunk_seq,
                        "char_len": len(chunk_text),
                        "vector_model": "BAAI/bge-m3",
                        "vector_dim": VECTOR_DIM,
                    },
                    "version": 1,
                    "created_by": created_by,
                }
                if args.with_embeddings:
                    chunk_record["embedding"] = make_normalized_vector_1024(chunk_id)

                lf.write(json.dumps(chunk_record, ensure_ascii=False) + "\n")
                total_chunks += 1

    elapsed = time.perf_counter() - t0
    manifest = {
        "workspace_id": workspace_id,
        "book_id": book_id,
        "chapters": args.chapters,
        "total_chars": total_chars,
        "total_lore_chunks": total_chunks,
        "vector_dim": VECTOR_DIM,
        "with_embeddings": args.with_embeddings,
        "tokenizer": "jieba" if HAS_JIEBA else "fallback_zh_2gram",
        "elapsed_seconds": round(elapsed, 3),
        "target_hnsw_p95_ms": 150,
        "files": {
            "chapters": chapters_file.as_posix(),
            "lore_chunks": chunks_file.as_posix(),
        },
    }
    manifest_file.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    print(
        f"[generate_stress_corpus] chapters={args.chapters} total_chars={total_chars:,} "
        f"lore_chunks={total_chunks:,} embeddings={'1024d' if args.with_embeddings else 'skipped'} "
        f"elapsed={elapsed:.2f}s -> {args.output_dir}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
