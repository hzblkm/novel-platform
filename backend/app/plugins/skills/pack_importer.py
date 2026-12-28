"""P2-8b stdlib-only importer for external heavy deconstruction ZIP packs.

Zero GPL-3.0 dependencies: uses only Python stdlib (zipfile / json / re / io) plus
in-repo security helpers (_validate_safe_zip_path) and card schema utilities.

Security guardrails:
- Compressed ZIP limit: 10 MB
- Streamed uncompressed text limit: 30 MB (anti-zip-bomb)
- Max entry count: 1500 files (supports 100+ chapter packs with story arcs & volume outlines)
- Strict Zip Slip & symlink rejection
- UTF-8 JSON / Markdown / TXT only; binaries safely stripped and counted
"""

from __future__ import annotations

from collections import Counter
import io
import json
import re
from typing import Any
import zipfile

from app.core.errors import ApiError
from app.modules.skills.parser import _validate_safe_zip_path
from app.plugins.skills.deconstruct_cards import (
    CARD_CATEGORIES,
    resolve_sample_scope,
    scrub_proper_nouns,
)

MAX_PACK_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_PACK_UNCOMPRESSED_BYTES = 30 * 1024 * 1024
MAX_PACK_FILES = 1500
MAX_OUTLINE_SNIPPET_CHARS = 800
_SYMLINK_MODE = 0o120000
_ALLOWED_EXTS = frozenset({".json", ".md", ".markdown", ".txt"})

_CHAPTER_NUM_RE = re.compile(r"ch[_-]?0*(\d+)", re.IGNORECASE)
_VOL_FILE_RE = re.compile(r"vol[_-]?0*(\d+)", re.IGNORECASE)
_HOOK_HINT_RE = re.compile(r"(悬念|反转|危机|钩子|断章|伏笔|惊变|杀机|底牌|真相|密令|冲突|爆发|高潮|打脸)")


def _safe_decode_utf8(data: bytes) -> str | None:
    if not data or b"\x00" in data:
        return None
    try:
        return data.decode("utf-8-sig").replace("\r\n", "\n").replace("\r", "\n").strip()
    except UnicodeDecodeError:
        return None


def _safe_parse_json(text: str) -> Any:
    try:
        return json.loads(text)
    except ValueError:
        return None


_BEAT_LABEL_KEYS = ("core_content", "name", "label", "title", "summary", "beat")
_BEAT_TONE_KEYS = ("emotion_tone", "tone", "emotion")
_BEAT_DETAIL_KEYS = ("beat_detail", "detail", "description")


def _first_nonempty_str(data: dict[str, Any], keys: tuple[str, ...]) -> str:
    for key in keys:
        val = data.get(key)
        if isinstance(val, str):
            stripped = val.strip()
            if stripped:
                return stripped
    return ""


def _extract_beat_label(item: Any) -> str:
    """Extract a short human-readable rhythm/beat label without emitting dict repr."""
    if item is None:
        return ""
    if isinstance(item, str):
        return item.strip()
    if isinstance(item, dict):
        label = _first_nonempty_str(item, _BEAT_LABEL_KEYS)
        if label:
            return label
        for val in item.values():
            if isinstance(val, str) and val.strip():
                return val.strip()
        return ""
    if isinstance(item, list):
        parts = [_extract_beat_label(el) for el in item]
        return " → ".join(p for p in parts if p)
    return str(item).strip()


def _format_beat_item(item: Any, *, max_detail_len: int = 40) -> str:
    """Format a beat/rhythm field (str, dict, or list) into readable Chinese text."""
    if item is None:
        return ""
    if isinstance(item, str):
        return item.strip()
    if isinstance(item, dict):
        core = _extract_beat_label(item)
        tone = _first_nonempty_str(item, _BEAT_TONE_KEYS)
        detail = _first_nonempty_str(item, _BEAT_DETAIL_KEYS)
        if len(detail) > max_detail_len:
            detail = detail[:max_detail_len].rstrip("，。；、 ") + "…"
        head = f"{core}（{tone}）" if (core and tone) else (core or tone)
        if head and detail and detail != core:
            return f"{head}：{detail}"
        return head or detail
    if isinstance(item, list):
        parts = [_format_beat_item(el, max_detail_len=max_detail_len) for el in item]
        return " → ".join(p for p in parts if p)
    return str(item).strip()


def _extract_chapter_num(path_str: str, data: dict[str, Any], fallback: int) -> int:
    raw_num = data.get("chapter") or data.get("chapter_num") or data.get("num")
    if isinstance(raw_num, int) and raw_num > 0:
        return raw_num
    if isinstance(raw_num, str):
        m_digits = re.search(r"\d+", raw_num)
        if m_digits:
            return max(1, int(m_digits.group(0)))
    m_file = _CHAPTER_NUM_RE.search(path_str)
    if m_file:
        return max(1, int(m_file.group(1)))
    return fallback


def parse_external_deconstruct_pack(
    filename: str,
    raw_bytes: bytes,
) -> dict[str, Any]:
    """Safely inspect an external deconstruction ZIP pack and extract P2-8 asset cards."""
    safe_filename = (filename or "deconstruct_pack.zip").replace("\\", "/").split("/")[-1].strip()
    if not safe_filename.lower().endswith(".zip"):
        raise ApiError(
            "仅支持上传 .zip 格式的外部拆书包",
            status_code=400,
            code="INVALID_PACK_FORMAT",
        )
    if not raw_bytes:
        raise ApiError("上传的拆书包为空", status_code=400, code="PACK_EMPTY_FILE")
    if len(raw_bytes) > MAX_PACK_UPLOAD_BYTES:
        raise ApiError(
            f"拆书包体积超过上限（最大 {MAX_PACK_UPLOAD_BYTES // (1024 * 1024)} MB）",
            status_code=413,
            code="PACK_FILE_TOO_LARGE",
        )
    if not zipfile.is_zipfile(io.BytesIO(raw_bytes)):
        raise ApiError("无效的 ZIP 压缩包", status_code=400, code="PACK_INVALID_ZIP")

    chapter_cards_raw: list[dict[str, Any]] = []
    arcs_index: list[dict[str, Any]] = []
    story_arc_docs: list[tuple[str, str]] = []
    volume_outline_docs: list[tuple[str, str]] = []
    novel_outline_text = ""
    state_json: dict[str, Any] = {}
    skipped_binaries: list[str] = []
    warnings: list[str] = []

    total_uncompressed = 0
    file_count = 0

    with zipfile.ZipFile(io.BytesIO(raw_bytes), mode="r") as zf:
        for info in zf.infolist():
            safe_path = _validate_safe_zip_path(info.filename)
            if info.is_dir() or not safe_path.parts:
                continue

            mode = (info.external_attr >> 16) & 0o170000
            if mode == _SYMLINK_MODE:
                raise ApiError(
                    f"ZIP 安全拦截：禁止符号链接 ({info.filename})",
                    status_code=400,
                    code="ZIP_SLIP_DETECTED",
                )

            file_count += 1
            if file_count > MAX_PACK_FILES:
                raise ApiError(
                    f"ZIP 文件数量超过上限（最多 {MAX_PACK_FILES} 个）",
                    status_code=400,
                    code="ZIP_TOO_MANY_FILES",
                )
            if info.file_size > MAX_PACK_UNCOMPRESSED_BYTES:
                raise ApiError(
                    f"ZIP 解压体积超过上限（最大 {MAX_PACK_UNCOMPRESSED_BYTES // (1024 * 1024)} MB）",
                    status_code=400,
                    code="ZIP_BOMB_LIMIT",
                )

            ext = safe_path.suffix.lower()
            if ext not in _ALLOWED_EXTS:
                skipped_binaries.append(str(safe_path))
                continue

            remaining = MAX_PACK_UNCOMPRESSED_BYTES - total_uncompressed
            if remaining < 0:
                raise ApiError(
                    f"ZIP 解压体积超过上限（最大 {MAX_PACK_UNCOMPRESSED_BYTES // (1024 * 1024)} MB）",
                    status_code=400,
                    code="ZIP_BOMB_LIMIT",
                )
            with zf.open(info, "r") as member:
                data = member.read(remaining + 1)
            total_uncompressed += len(data)
            if total_uncompressed > MAX_PACK_UNCOMPRESSED_BYTES:
                raise ApiError(
                    f"ZIP 解压体积超过上限（最大 {MAX_PACK_UNCOMPRESSED_BYTES // (1024 * 1024)} MB）",
                    status_code=400,
                    code="ZIP_BOMB_LIMIT",
                )

            text = _safe_decode_utf8(data)
            if not text:
                skipped_binaries.append(str(safe_path))
                continue

            rel = str(safe_path).replace("\\", "/")
            lower_parts = [p.lower() for p in safe_path.parts]
            basename_lower = safe_path.name.lower()

            if "chapter_cards" in lower_parts and ext == ".json":
                parsed = _safe_parse_json(text)
                if isinstance(parsed, dict):
                    outline_raw = str(parsed.get("chapter_outline_600") or parsed.get("summary") or "")
                    if len(outline_raw) > MAX_OUTLINE_SNIPPET_CHARS:
                        outline_raw = outline_raw[:MAX_OUTLINE_SNIPPET_CHARS] + "…"
                    parsed = dict(parsed)
                    parsed["_rel_path"] = rel
                    parsed["chapter_outline_600"] = outline_raw
                    chapter_cards_raw.append(parsed)
            elif "story_arcs" in lower_parts and basename_lower == "arcs_index.json":
                parsed = _safe_parse_json(text)
                if isinstance(parsed, list):
                    arcs_index.extend(item for item in parsed if isinstance(item, dict))
                elif isinstance(parsed, dict):
                    raw_list = parsed.get("arcs") or parsed.get("items") or []
                    if isinstance(raw_list, list):
                        arcs_index.extend(item for item in raw_list if isinstance(item, dict))
            elif "story_arcs" in lower_parts and ext in (".md", ".markdown", ".txt"):
                story_arc_docs.append((rel, text[:4000]))
            elif "volume_outlines" in lower_parts and ext in (".md", ".markdown", ".txt"):
                volume_outline_docs.append((rel, text[:4000]))
            elif basename_lower == "novel_outline.md":
                novel_outline_text = text[:6000]
            elif basename_lower == "state.json":
                parsed = _safe_parse_json(text)
                if isinstance(parsed, dict):
                    state_json = parsed

    if not chapter_cards_raw and not story_arc_docs and not volume_outline_docs and not novel_outline_text:
        raise ApiError(
            "拆书包内未识别到有效的 chapter_cards / story_arcs / volume_outlines / novel_outline.md 结构",
            status_code=400,
            code="PACK_UNRECOGNIZED_STRUCTURE",
        )

    # Normalize & sort chapter cards
    normalized_chapters: list[dict[str, Any]] = []
    for idx, raw in enumerate(chapter_cards_raw, start=1):
        ch_num = _extract_chapter_num(str(raw.get("_rel_path") or ""), raw, idx)
        title = str(raw.get("title") or f"第{ch_num}章").strip()
        outline = str(raw.get("chapter_outline_600") or "").strip()
        raw_rhythm = raw.get("chapter_rhythm")
        rhythm_labels = (
            [lbl for item in raw_rhythm if (lbl := _extract_beat_label(item))]
            if isinstance(raw_rhythm, list)
            else ([lbl] if (lbl := _extract_beat_label(raw_rhythm)) else [])
        )
        rhythm = _format_beat_item(raw_rhythm)
        story_line = _format_beat_item(raw.get("story_line"))
        highlights_raw = raw.get("highlights")
        highlights = (
            [text for h in highlights_raw if (text := _format_beat_item(h))][:8]
            if isinstance(highlights_raw, list)
            else ([text] if (text := _format_beat_item(highlights_raw)) else [])
        )
        normalized_chapters.append(
            {
                "chapter_num": ch_num,
                "title": title,
                "outline": outline,
                "rhythm": rhythm,
                "rhythm_labels": rhythm_labels,
                "story_line": story_line,
                "highlights": highlights,
            }
        )
    normalized_chapters.sort(key=lambda c: c["chapter_num"])

    # Fault-tolerant state.json reconciliation (scanned files always win)
    volume_outline_docs.sort(key=lambda x: x[0])
    scanned_vol_names = [p.split("/")[-1] for p, _ in volume_outline_docs]
    state_vols = state_json.get("volumes") or state_json.get("completed_volumes") or []
    if isinstance(state_vols, list):
        state_vol_set = {str(v).strip().lower() for v in state_vols if str(v).strip()}
        unlisted_vols = [
            name
            for name in scanned_vol_names
            if name.lower() not in state_vol_set
            and name.replace(".md", "").lower() not in state_vol_set
        ]
        if unlisted_vols:
            warnings.append(
                f"state.json 未记录卷纲文件 {', '.join(unlisted_vols[:6])}，已以实际扫描文件为准纳入统计"
            )
    elif scanned_vol_names and state_json:
        warnings.append("state.json 缺少卷纲索引字段，已以实际扫描文件为准")

    # Determine actual chapter count
    max_ch_num = max((c["chapter_num"] for c in normalized_chapters), default=0)
    chapter_count = max(len(normalized_chapters), max_ch_num)
    if chapter_count == 0 and volume_outline_docs:
        chapter_count = len(volume_outline_docs) * 15
    if chapter_count == 0:
        chapter_count = max(1, len(story_arc_docs) * 5)

    sample_scope, sample_scope_label = resolve_sample_scope(chapter_count)

    # Extract benchmark title if declared in state.json or filename
    benchmark_title = str(
        state_json.get("book_title")
        or state_json.get("title")
        or safe_filename.rsplit(".", 1)[0]
    ).strip()

    # Build lightweight proper-noun scrub list from state.json / benchmark title
    extra_names = [benchmark_title]
    for k in ("main_characters", "characters", "protagonist"):
        val = state_json.get(k)
        if isinstance(val, list):
            for item in val:
                if isinstance(item, str) and len(item.strip()) >= 2:
                    extra_names.append(item.strip())
                elif isinstance(item, dict) and item.get("name"):
                    extra_names.append(str(item["name"]).strip())
        elif isinstance(val, str) and len(val.strip()) >= 2:
            extra_names.append(val.strip())

    def _clean(text: str) -> str:
        return scrub_proper_nouns(text, known_names=extra_names, placeholder="某角色")

    # Rhythm & highlight distributions
    rhythm_counter: Counter[str] = Counter()
    highlight_counter: Counter[str] = Counter()
    hook_chapters: list[int] = []
    payoff_chapters: list[int] = []
    conflict_chapters: list[int] = []

    for ch in normalized_chapters:
        cnum = ch["chapter_num"]
        for lbl in ch["rhythm_labels"]:
            rhythm_counter[lbl[:24]] += 1
        blob = " ".join([ch["title"], ch["outline"], ch["rhythm"], ch["story_line"], *ch["highlights"]])
        if any(k in blob for k in ("钩子", "悬念", "断章", "反转", "真相", "密令", "危机")):
            hook_chapters.append(cnum)
        if any(k in blob for k in ("高潮", "爆发", "爽点", "打脸", "突破", "逆袭", "反杀", "兑现")):
            payoff_chapters.append(cnum)
        if any(k in blob for k in ("冲突", "逼迫", "博弈", "盟友", "敌对", "背叛", "围攻", "对抗")):
            conflict_chapters.append(cnum)
        for h in ch["highlights"]:
            for m in _HOOK_HINT_RE.findall(h):
                highlight_counter[m] += 1

    # Assemble 5-category discrete asset cards compatible with P2-8a
    cards: list[dict[str, Any]] = []

    def _add(
        cat: str,
        seq: int,
        title: str,
        pattern: str,
        evidence_chapters: list[int],
        suggested_slot: str,
        style_metrics: dict[str, Any] | None = None,
    ) -> None:
        cards.append(
            {
                "id": f"pack_{cat}_{seq:02d}",
                "category": cat,
                "title": _clean(title),
                "pattern": _clean(pattern),
                "evidence_chapters": sorted({int(x) for x in evidence_chapters if int(x) > 0})[:12],
                "confidence_scope": sample_scope,
                "suggested_slot": suggested_slot,
                "style_metrics": style_metrics,
            }
        )

    # 1. style_fingerprint
    top_rhythms = "、".join(f"{k}({v}章)" for k, v in rhythm_counter.most_common(4)) or "快慢交替推进"
    _add(
        "style_fingerprint",
        1,
        "全书节奏分布指纹",
        f"基于外部拆书包 {chapter_count} 章统计，高频章节奏标记：{top_rhythms}；建议保持对话与动作推进比例均衡。",
        [c["chapter_num"] for c in normalized_chapters[:10]] or [1, 2, 3],
        "prose_dialogue",
        style_metrics={
            "dialogue_ratio_range": [0.22, 0.44],
            "avg_sentence_len_range": [14.0, 26.0],
            "paragraph_len_range": [24.0, 95.0],
            "max_em_dash_per_1k": 3.0,
            "banned_cliches": [],
        },
    )
    if novel_outline_text:
        outline_excerpt = " ".join(novel_outline_text.splitlines()[:6])[:180]
        _add(
            "style_fingerprint",
            2,
            "总纲叙事基调锚点",
            f"提炼自总纲：{outline_excerpt}",
            [1, 2, 3],
            "prose_dialogue",
            style_metrics={
                "dialogue_ratio_range": [0.22, 0.44],
                "avg_sentence_len_range": [14.0, 26.0],
                "paragraph_len_range": [24.0, 95.0],
                "max_em_dash_per_1k": 3.0,
                "banned_cliches": [],
            },
        )

    # 2. opening_formula
    opening_chs = normalized_chapters[:3]
    if opening_chs:
        for idx, ch in enumerate(opening_chs, start=1):
            hl = " / ".join(ch["highlights"][:3]) or ch["rhythm"] or "开篇冲突立钩"
            outline_short = ch["outline"][:100]
            _add(
                "opening_formula",
                idx,
                f"第 {ch['chapter_num']} 章开篇落点公式",
                f"节奏「{ch['rhythm'] or '快推进'}」· 亮点：{hl}" + (f"；梗概：{outline_short}" if outline_short else ""),
                [ch["chapter_num"]],
                "outline_rhythm",
            )
    else:
        _add(
            "opening_formula",
            1,
            "多卷开篇承接公式",
            f"覆盖 {len(volume_outline_docs)} 卷卷纲，开篇快速抛出主线目标与阶段危机。",
            [1, 2, 3],
            "outline_rhythm",
        )

    # 3. suspense_hooks
    top_hooks = "、".join(f"{k}×{v}" for k, v in highlight_counter.most_common(5))
    _add(
        "suspense_hooks",
        1,
        "长线悬念与断章钩子模式",
        f"跨 {len(hook_chapters)} 章命中悬念/反转/断章信号"
        + (f"（高频标签：{top_hooks}）" if top_hooks else "")
        + "；每章尾需保留未解冲突或信息差以维持追读。",
        hook_chapters or [1, 2, 3],
        "outline_rhythm",
    )
    if arcs_index:
        arc_names = []
        arc_ev: list[int] = []
        for a in arcs_index[:4]:
            span = str(a.get("chapters") or a.get("chapter_range") or "").strip()
            a_title = str(a.get("title") or a.get("name") or "剧情弧").strip()
            arc_names.append(f"{a_title}{f'({span})' if span else ''}")
            if isinstance(a.get("start_chapter"), int):
                arc_ev.append(a["start_chapter"])
        _add(
            "suspense_hooks",
            2,
            "剧情弧跨度与钩子衔接",
            f"共识别 {len(arcs_index)} 条剧情弧（例：{'；'.join(arc_names)}），跨弧衔接采用旧矛盾兑现叠加新危机入局。",
            arc_ev or [1, 10, 20],
            "outline_rhythm",
        )

    # 4. character_frames (de-named)
    _add(
        "character_frames",
        1,
        "角色博弈与关系张力框架（已去人名化）",
        f"跨 {len(conflict_chapters)} 章出现明确对抗/博弈/同盟信号；建议保持主角与高位对手的目标错位及信息差拉扯。",
        conflict_chapters or [1, 2, 3],
        "prose_dialogue",
    )
    if story_arc_docs:
        _add(
            "character_frames",
            2,
            "多线群像与势力轮动框架",
            f"拆书包内含 {len(story_arc_docs)} 份剧情弧详档，人物关系随卷推进从个体对抗升级为多方势力博弈。",
            [1, max(1, chapter_count // 2), chapter_count],
            "prose_dialogue",
        )

    # 5. payoff_beats
    if payoff_chapters:
        avg_gap = (
            round((payoff_chapters[-1] - payoff_chapters[0]) / max(1, len(payoff_chapters) - 1), 1)
            if len(payoff_chapters) >= 2
            else None
        )
        _add(
            "payoff_beats",
            1,
            "全书爽点/高潮释放节拍",
            f"跨 {len(payoff_chapters)} 章检出高潮/爆发/反杀节点"
            + (f"（均隔约 {avg_gap} 章）" if avg_gap is not None else "")
            + "；建议按小兑现→阶段大高潮的波峰节奏排布。",
            payoff_chapters,
            "outline_rhythm",
        )
    else:
        _add(
            "payoff_beats",
            1,
            "阶段高潮与兑现节拍",
            "每轮蓄压后安排局部反制或信息差兑现，卷末集中收束主冲突。",
            [max(1, min(10, chapter_count)), max(1, chapter_count // 2)],
            "outline_rhythm",
        )
    if volume_outline_docs:
        vol_nums = [
            int(m.group(1))
            for p, _ in volume_outline_docs
            if (m := _VOL_FILE_RE.search(p))
        ]
        _add(
            "payoff_beats",
            2,
            "跨卷结构推进节拍",
            f"实际扫描到 {len(volume_outline_docs)} 份分卷卷纲"
            + (f"（卷号：{', '.join(str(v) for v in sorted(vol_nums)[:10])}）" if vol_nums else "")
            + "，每卷承担独立目标升级与卷末大高潮闭环。",
            [1, max(1, chapter_count // 2), chapter_count],
            "outline_rhythm",
        )

    card_counts: dict[str, int] = {cat: 0 for cat in CARD_CATEGORIES}
    for card in cards:
        cat = str(card["category"])
        if cat in card_counts:
            card_counts[cat] += 1

    return {
        "source": "external_pack_zip",
        "filename": safe_filename,
        "benchmark_title": benchmark_title,
        "sample_chapters": chapter_count,
        "sample_scope": sample_scope,
        "sample_scope_label": sample_scope_label,
        "card_counts": card_counts,
        "asset_cards": cards,
        "pack_stats": {
            "chapter_card_files": len(normalized_chapters),
            "story_arc_index_count": len(arcs_index),
            "story_arc_md_files": len(story_arc_docs),
            "volume_outline_files": len(volume_outline_docs),
            "has_novel_outline": bool(novel_outline_text),
            "has_state_json": bool(state_json),
            "skipped_binary_count": len(skipped_binaries),
            "uncompressed_bytes": total_uncompressed,
        },
        "warnings": warnings,
    }
