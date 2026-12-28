"""Single Deconstruct Skill: dual-track benchmark analysis (norm Markdown + style fingerprint + batch empirical metrics)."""

from collections import Counter
import math
import re
from statistics import median
from typing import Any

import jieba.posseg as pseg

from app.core.errors import ApiError
from app.modules.prewriting.schemas import BookBlueprint, StylePreset
from app.plugins.pua_guard import assert_no_pua_text
from app.plugins.skills.deconstruct_cards import extract_deconstruct_asset_cards
from app.plugins.skills.spark_card import run_socratic_checks

MAX_BATCH_CHAPTERS = 30

_SENTENCE_SPLIT_RE = re.compile(r"[。！？!?…\n]+")
_DIALOGUE_RE = re.compile(r"(?:“[^”]*”|「[^」]*」|\"[^\"]*\")")
_NON_SPACE_RE = re.compile(r"\S")
_CHAPTER_HEADER_RE = re.compile(
    r"(?m)^[ \t#\*【\[]*(第[一二三四五六七八九十百千零〇0-9]+章[^\n]*)$"
)
_END_HOOK_TERMS = (
    "忽然",
    "骤然",
    "竟然",
    "竟是",
    "却见",
    "只见",
    "变了",
    "冷笑",
    "逼近",
    "炸响",
    "浮现",
    "亮起",
    "破开",
    "惊变",
    "危机",
    "底牌",
    "密令",
    "杀机",
    "反转",
    "难道",
    "究竟",
)
_CONFLICT_TERMS = (
    "刀",
    "剑",
    "拳",
    "掌",
    "杀",
    "斩",
    "爆",
    "碎",
    "轰",
    "破",
    "战",
    "敌",
    "血",
    "死",
    "冷笑",
    "怒",
    "威胁",
    "逼迫",
    "反杀",
    "碾压",
    "爆发",
    "突破",
    "绝境",
    "围攻",
    "清算",
    "对决",
    "决战",
    "底牌",
    "震退",
    "横扫",
    "覆灭",
    "反转",
)
_GOLDEN_FINGER_TERMS = (
    "系统",
    "面板",
    "词条",
    "印记",
    "推演",
    "熔炼",
    "剥离",
    "金手指",
    "外挂",
    "空间",
    "觉醒",
    "异能",
    "签到",
    "提示",
    "技能",
    "传承",
    "吞噬",
    "模拟",
    "解析",
    "强化",
    "加点",
    "属性",
)
_COST_TERMS = (
    "代价",
    "消耗",
    "透支",
    "反噬",
    "寿元",
    "剧痛",
    "痛楚",
    "虚弱",
    "昏迷",
    "冷却",
    "上限",
    "限制",
    "残缺",
    "裂纹",
    "出血",
    "吐血",
    "折损",
    "燃烧",
    "献祭",
    "崩溃",
    "风险",
    "负荷",
    "亏空",
    "眩晕",
    "脱力",
)
_REVERSAL_TERMS = (
    "反转",
    "没想到",
    "竟然",
    "却见",
    "反手",
    "打脸",
    "僵住",
    "惊呆",
    "震惊",
    "不可能",
    "真相",
    "底牌",
    "亮出",
    "反客为主",
)


def extract_style_fingerprint(sample_text: str) -> dict[str, Any]:
    """Compute real quantitative prose style metrics from benchmark chapters."""
    cleaned = sample_text.strip()
    if not cleaned:
        raise ApiError("sample_text is required for single_deconstruct", status_code=400)
    assert_no_pua_text(cleaned, source="single_deconstruct")

    raw_sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(cleaned) if s.strip()]
    sentence_lengths = [len(_NON_SPACE_RE.findall(s)) for s in raw_sentences if _NON_SPACE_RE.findall(s)]
    total_chars = max(1, len(_NON_SPACE_RE.findall(cleaned)))
    sentence_count = max(1, len(sentence_lengths))
    avg_sentence_length = round(sum(sentence_lengths) / sentence_count, 2)

    dialogue_matches = _DIALOGUE_RE.findall(cleaned)
    dialogue_chars = sum(len(_NON_SPACE_RE.findall(m)) for m in dialogue_matches)
    dialogue_ratio = round(min(1.0, dialogue_chars / total_chars), 4)

    # POS-based verb density & keyword extraction using jieba.posseg.
    total_words = 0
    verb_count = 0
    keyword_counter: Counter[str] = Counter()
    for token in pseg.cut(cleaned):
        word = token.word.strip()
        if not word or not re.search(r"[\u4e00-\u9fffA-Za-z0-9]", word):
            continue
        total_words += 1
        if token.flag.startswith("v"):
            verb_count += 1
        if len(word) >= 2 and token.flag[:1] in {"n", "v", "a"}:
            keyword_counter[word] += 1

    verb_density = round(verb_count / max(1, total_words), 4)

    first_person = cleaned.count("我")
    third_person = cleaned.count("他") + cleaned.count("她")
    pov = "第一人称近距叙事" if first_person > third_person * 1.3 else "第三人称限知视角"

    if avg_sentence_length <= 18:
        pacing_desc = "短句高频切镜、强动作推进"
    elif avg_sentence_length <= 28:
        pacing_desc = "中短句均衡交替、冲突与信息并进"
    else:
        pacing_desc = "偏长句细描、氛围与心理铺垫厚重"

    dialogue_desc = (
        "高对话驱动、借台词交锋推进冲突"
        if dialogue_ratio >= 0.30
        else ("对话与旁白均衡切换" if dialogue_ratio >= 0.14 else "重心理旁白与环境描写")
    )
    narration_habit = f"{pov}；{pacing_desc}；{dialogue_desc}"

    tone_keywords = [w for w, _ in keyword_counter.most_common(6)]
    if not tone_keywords:
        tone_keywords = ["强冲突", "快节奏", "悬念推进"]

    return {
        "avg_sentence_length": avg_sentence_length,
        "verb_density": verb_density,
        "dialogue_ratio": dialogue_ratio,
        "narration_habit": narration_habit,
        "tone_keywords": tone_keywords,
        "sentence_count": sentence_count,
        "char_count": total_chars,
        "pov": pov,
    }


def split_chapters_batch(
    sample_text: str | None = None,
    *,
    chapters: list[Any] | None = None,
    max_chapters: int = MAX_BATCH_CHAPTERS,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Split batch plaintext chapters (or normalize an explicit chapter list), capped at max_chapters (default 30)."""
    limit = max(1, min(int(max_chapters or MAX_BATCH_CHAPTERS), MAX_BATCH_CHAPTERS))
    raw_items: list[dict[str, Any]] = []

    if chapters:
        for idx, item in enumerate(chapters, start=1):
            if isinstance(item, dict):
                text = str(item.get("content") or item.get("text") or "").strip()
                if not text:
                    continue
                assert_no_pua_text(text, source="single_deconstruct")
                first_line = text.splitlines()[0].strip()[:48]
                title = str(item.get("title") or first_line or f"第{idx}章").strip()
                raw_num = item.get("chapter_num")
                chapter_num = int(raw_num) if raw_num is not None and str(raw_num).isdigit() else idx
                raw_items.append({"chapter_num": chapter_num, "title": title, "content": text})
            else:
                text = str(item or "").strip()
                if not text:
                    continue
                assert_no_pua_text(text, source="single_deconstruct")
                first_line = text.splitlines()[0].strip()[:48]
                raw_items.append({"chapter_num": idx, "title": first_line or f"第{idx}章", "content": text})
    elif sample_text and sample_text.strip():
        cleaned = sample_text.strip()
        assert_no_pua_text(cleaned, source="single_deconstruct")
        matches = list(_CHAPTER_HEADER_RE.finditer(cleaned))
        if len(matches) >= 1:
            # Handle optional prologue text before first chapter header if substantial
            slices: list[tuple[str, str]] = []
            for i, match in enumerate(matches):
                start = match.start()
                end = matches[i + 1].start() if i + 1 < len(matches) else len(cleaned)
                block = cleaned[start:end].strip()
                title = match.group(1).strip()[:48]
                if block:
                    slices.append((title, block))
            for idx, (title, block) in enumerate(slices, start=1):
                raw_items.append({"chapter_num": idx, "title": title, "content": block})
        else:
            paragraphs = [p.strip() for p in cleaned.splitlines() if p.strip()]
            if len(paragraphs) <= 1:
                raw_items.append(
                    {
                        "chapter_num": 1,
                        "title": cleaned[:36],
                        "content": cleaned,
                    }
                )
            else:
                chunk_size = max(1, (len(paragraphs) + 2) // 3)
                chunks = [
                    "\n".join(paragraphs[i : i + chunk_size])
                    for i in range(0, len(paragraphs), chunk_size)
                ][:3]
                for idx, chunk in enumerate(chunks, start=1):
                    first_line = chunk.splitlines()[0].strip()[:36]
                    raw_items.append({"chapter_num": idx, "title": first_line, "content": chunk})

    if not raw_items:
        raise ApiError("single_deconstruct requires non-empty 'sample_text' or 'chapters'", status_code=400)

    source_chapter_count = len(raw_items)
    truncated = source_chapter_count > limit
    capped_items = raw_items[:limit]
    total_chars = sum(len(_NON_SPACE_RE.findall(ch["content"])) for ch in capped_items)
    avg_chars = round(total_chars / max(1, len(capped_items)), 1)

    batch_meta = {
        "chapter_count": len(capped_items),
        "source_chapter_count": source_chapter_count,
        "max_chapters": limit,
        "truncated": truncated,
        "total_chars": total_chars,
        "avg_chars_per_chapter": avg_chars,
    }
    return capped_items, batch_meta


def _sentence_lengths_and_dialogue(text: str) -> tuple[list[int], float, int]:
    """Zero-LLM sentence length list, dialogue ratio, and non-space char count."""
    raw_sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(text) if s.strip()]
    lengths = [len(_NON_SPACE_RE.findall(s)) for s in raw_sentences if _NON_SPACE_RE.findall(s)]
    if not lengths:
        lengths = [max(1, len(_NON_SPACE_RE.findall(text)))]
    total_chars = max(1, len(_NON_SPACE_RE.findall(text)))
    dialogue_chars = sum(len(_NON_SPACE_RE.findall(m)) for m in _DIALOGUE_RE.findall(text))
    dialogue_ratio = round(min(1.0, dialogue_chars / total_chars), 4)
    return lengths, dialogue_ratio, total_chars


def _count_terms(text: str, terms: tuple[str, ...]) -> int:
    return sum(text.count(term) for term in terms)


def _find_cost_excerpt(text: str) -> str:
    for line in text.splitlines():
        s = line.strip()
        if s and any(term in s for term in _COST_TERMS):
            return s[:64]
    return ""


def _intervals(chapter_nums: list[int]) -> tuple[list[int], float | None]:
    if len(chapter_nums) < 2:
        return [], None
    diffs = [chapter_nums[i] - chapter_nums[i - 1] for i in range(1, len(chapter_nums))]
    return diffs, round(sum(diffs) / len(diffs), 2)


def _percentile(sorted_vals: list[int], q: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return float(sorted_vals[0])
    pos = (len(sorted_vals) - 1) * q
    low = int(math.floor(pos))
    high = int(math.ceil(pos))
    if low == high:
        return float(sorted_vals[low])
    return round(sorted_vals[low] + (sorted_vals[high] - sorted_vals[low]) * (pos - low), 2)


def extract_empirical_metrics(
    batch_chapters: list[dict[str, Any]],
    batch_meta: dict[str, Any],
) -> dict[str, Any]:
    """Compute zero-LLM structured empirical metrics across up to 30 chapters."""
    per_chapter_stats: list[dict[str, Any]] = []
    all_sentence_lengths: list[int] = []
    intensity_curve: list[dict[str, Any]] = []
    cost_curve: list[dict[str, Any]] = []
    golden_landing_chapters: list[dict[str, Any]] = []

    for idx, ch in enumerate(batch_chapters, start=1):
        ch_num = int(ch.get("chapter_num") or idx)
        title = str(ch.get("title") or f"第{ch_num}章").strip()
        content = str(ch.get("content") or "").strip()
        lengths, dlg_ratio, char_count = _sentence_lengths_and_dialogue(content)
        all_sentence_lengths.extend(lengths)

        avg_len = round(sum(lengths) / max(1, len(lengths)), 2)
        short_ratio = round(sum(1 for x in lengths if x <= 15) / max(1, len(lengths)), 4)

        per_chapter_stats.append(
            {
                "chapter_num": ch_num,
                "title": title,
                "char_count": char_count,
                "dialogue_ratio": dlg_ratio,
                "avg_sentence_length": avg_len,
                "short_sentence_ratio": short_ratio,
            }
        )

        # Climax intensity (zero-LLM heuristic normalized by length)
        excl_count = content.count("！") + content.count("!")
        quest_count = content.count("？") + content.count("?")
        conflict_hits = _count_terms(content, _CONFLICT_TERMS)
        reversal_hits = _count_terms(content, _REVERSAL_TERMS)
        scale = max(0.35, char_count / 1000.0)
        intensity_score = round(
            (conflict_hits * 1.2 + reversal_hits * 1.8 + excl_count * 0.9 + quest_count * 0.5) / scale
            + short_ratio * 2.0
            + dlg_ratio * 1.5,
            2,
        )
        intensity_curve.append(
            {
                "chapter_num": ch_num,
                "intensity_score": intensity_score,
                "climax_level": "normal",
            }
        )

        # Golden finger cost curve
        activation_hits = _count_terms(content, _GOLDEN_FINGER_TERMS)
        cost_hits = _count_terms(content, _COST_TERMS)
        denom = max(1, activation_hits + cost_hits)
        cost_ratio = round(cost_hits / denom, 4) if (activation_hits + cost_hits) > 0 else 0.0
        cost_intensity = round(cost_hits / scale, 2)
        cost_curve.append(
            {
                "chapter_num": ch_num,
                "activation_hits": activation_hits,
                "cost_hits": cost_hits,
                "cost_ratio": cost_ratio,
                "cost_intensity": cost_intensity,
                "cost_excerpt": _find_cost_excerpt(content),
            }
        )

        # Golden 3 chapters landing points
        if idx <= 3:
            lines = [ln.strip() for ln in content.splitlines() if ln.strip()]
            opening_snippet = lines[0][:36] if lines else ""
            ending_snippet = lines[-1][-36:] if lines else ""
            has_end_hook = bool(
                ending_snippet
                and (
                    any(ch_mark in ending_snippet for ch_mark in ("！", "!", "？", "?", "…"))
                    or any(term in ending_snippet for term in _END_HOOK_TERMS)
                )
            )
            signals: list[str] = []
            if conflict_hits >= 1 or excl_count >= 1:
                signals.append("conflict_hook")
            if activation_hits >= 1:
                signals.append("golden_finger_hint")
            if reversal_hits >= 1:
                signals.append("reversal_hook")
            if dlg_ratio >= 0.25:
                signals.append("dialogue_drive")
            if has_end_hook:
                signals.append("end_hook")
            golden_landing_chapters.append(
                {
                    "chapter_num": ch_num,
                    "title": title,
                    "char_count": char_count,
                    "dialogue_ratio": dlg_ratio,
                    "avg_sentence_length": avg_len,
                    "intensity_score": intensity_score,
                    "has_end_hook": has_end_hook,
                    "landing_signals": signals,
                    "opening_snippet": opening_snippet,
                    "ending_hook_snippet": ending_snippet,
                }
            )

    # Classify minor / major climaxes adaptively across the series
    scores = [p["intensity_score"] for p in intensity_curve]
    mean_score = sum(scores) / max(1, len(scores))
    variance = sum((s - mean_score) ** 2 for s in scores) / max(1, len(scores))
    std_score = math.sqrt(variance)
    major_threshold = mean_score + max(0.8 * std_score, 1.0)
    minor_threshold = mean_score + max(0.25 * std_score, 0.35)

    minor_chapters: list[int] = []
    major_chapters: list[int] = []
    if len(intensity_curve) >= 2:
        for p in intensity_curve:
            if p["intensity_score"] >= major_threshold:
                p["climax_level"] = "major"
                major_chapters.append(p["chapter_num"])
                minor_chapters.append(p["chapter_num"])
            elif p["intensity_score"] >= minor_threshold:
                p["climax_level"] = "minor"
                minor_chapters.append(p["chapter_num"])

    minor_intervals, avg_minor_interval = _intervals(minor_chapters)
    major_intervals, avg_major_interval = _intervals(major_chapters)
    climax_summary = (
        f"识别小高潮节点 {len(minor_chapters)} 章（平均间隔 {avg_minor_interval} 章）、"
        f"大高潮节点 {len(major_chapters)} 章（平均间隔 {avg_major_interval} 章）"
        if len(intensity_curve) >= 2
        else "仅 1 章样本，暂不足以计算高潮周期"
    )
    climax_cycle = {
        "minor_climax_chapters": minor_chapters,
        "major_climax_chapters": major_chapters,
        "minor_interval_chapters": minor_intervals,
        "major_interval_chapters": major_intervals,
        "avg_minor_interval": avg_minor_interval,
        "avg_major_interval": avg_major_interval,
        "baseline_mean_intensity": round(mean_score, 2),
        "baseline_std_intensity": round(std_score, 2),
        "chapter_intensity_curve": intensity_curve,
        "summary": climax_summary,
    }

    # Golden finger cost curve trend
    total_activation = sum(c["activation_hits"] for c in cost_curve)
    total_cost = sum(c["cost_hits"] for c in cost_curve)
    if len(cost_curve) < 4:
        cost_trend = "insufficient_data"
    else:
        mid = len(cost_curve) // 2
        first_half = sum(c["cost_intensity"] for c in cost_curve[:mid]) / max(1, mid)
        second_half = sum(c["cost_intensity"] for c in cost_curve[mid:]) / max(1, len(cost_curve) - mid)
        if second_half > first_half * 1.15 and second_half - first_half >= 0.3:
            cost_trend = "rising"
        elif first_half > second_half * 1.15 and first_half - second_half >= 0.3:
            cost_trend = "falling"
        else:
            cost_trend = "stable"

    peak_cost_chapter = max(cost_curve, key=lambda c: c["cost_intensity"]) if cost_curve else None
    cost_summary = (
        f"金手指触发词 {total_activation} 次、代价词 {total_cost} 次，趋势={cost_trend}"
        + (
            f"，代价峰值在第 {peak_cost_chapter['chapter_num']} 章"
            if peak_cost_chapter and peak_cost_chapter["cost_hits"] > 0
            else ""
        )
    )
    golden_finger_cost_curve = {
        "total_activation_hits": total_activation,
        "total_cost_hits": total_cost,
        "overall_cost_ratio": round(total_cost / max(1, total_activation + total_cost), 4)
        if (total_activation + total_cost) > 0
        else 0.0,
        "trend": cost_trend,
        "points": cost_curve,
        "summary": cost_summary,
    }

    # Dialogue ratio & sentence length fingerprint
    sorted_lengths = sorted(all_sentence_lengths)
    avg_sent_len = round(sum(sorted_lengths) / max(1, len(sorted_lengths)), 2)
    sent_var = sum((x - avg_sent_len) ** 2 for x in sorted_lengths) / max(1, len(sorted_lengths))
    sent_std = round(math.sqrt(sent_var), 2)
    short_ratio_all = round(sum(1 for x in sorted_lengths if x <= 15) / max(1, len(sorted_lengths)), 4)
    medium_ratio_all = round(sum(1 for x in sorted_lengths if 16 <= x <= 30) / max(1, len(sorted_lengths)), 4)
    long_ratio_all = round(sum(1 for x in sorted_lengths if x > 30) / max(1, len(sorted_lengths)), 4)

    dlg_values = [c["dialogue_ratio"] for c in per_chapter_stats]
    avg_dlg = round(sum(dlg_values) / max(1, len(dlg_values)), 4)
    min_dlg = round(min(dlg_values), 4) if dlg_values else 0.0
    max_dlg = round(max(dlg_values), 4) if dlg_values else 0.0

    dialogue_and_sentence_fingerprint = {
        "avg_dialogue_ratio": avg_dlg,
        "min_dialogue_ratio": min_dlg,
        "max_dialogue_ratio": max_dlg,
        "avg_sentence_length": avg_sent_len,
        "median_sentence_length": round(float(median(sorted_lengths)), 2),
        "p90_sentence_length": _percentile(sorted_lengths, 0.9),
        "std_sentence_length": sent_std,
        "short_sentence_ratio": short_ratio_all,
        "medium_sentence_ratio": medium_ratio_all,
        "long_sentence_ratio": long_ratio_all,
        "sentence_count": len(sorted_lengths),
        "per_chapter": per_chapter_stats,
        "summary": (
            f"均对话占比 {round(avg_dlg * 100, 1)}%（区间 {round(min_dlg * 100, 1)}%–{round(max_dlg * 100, 1)}%），"
            f"均句长 {avg_sent_len} 字（短句≤15字占比 {round(short_ratio_all * 100, 1)}%，P90={_percentile(sorted_lengths, 0.9)} 字）"
        ),
    }

    # Golden three summary
    hook_hits = sum(1 for c in golden_landing_chapters if c["has_end_hook"])
    golden_three_summary = (
        f"已覆盖前 {len(golden_landing_chapters)} 章黄金开篇，"
        f"{hook_hits}/{len(golden_landing_chapters)} 章具备章末悬念钩子"
    )
    golden_three_landing = {
        "covered_chapters": len(golden_landing_chapters),
        "end_hook_hit_count": hook_hits,
        "chapters": golden_landing_chapters,
        "summary": golden_three_summary,
    }

    overall_summary = (
        f"共拆解 {batch_meta['chapter_count']} 章（总计 {batch_meta['total_chars']} 字"
        f"{'，已按上限 30 章截断' if batch_meta.get('truncated') else ''}）；"
        f"{golden_three_summary}；{climax_summary}；{cost_summary}；"
        f"{dialogue_and_sentence_fingerprint['summary']}。"
    )

    return {
        "batch_summary": {
            **batch_meta,
            "summary": overall_summary,
        },
        "golden_three_landing": golden_three_landing,
        "climax_cycle": climax_cycle,
        "golden_finger_cost_curve": golden_finger_cost_curve,
        "dialogue_and_sentence_fingerprint": dialogue_and_sentence_fingerprint,
    }


def _detect_chapter_segments(sample_text: str) -> list[dict[str, Any]]:
    chapters = re.split(r"(?=第[一二三四五六七八九十百千零〇0-9]+章)", sample_text.strip())
    chapters = [c.strip() for c in chapters if c.strip()]
    if len(chapters) <= 1:
        paragraphs = [p.strip() for p in sample_text.strip().splitlines() if p.strip()]
        chunk_size = max(1, (len(paragraphs) + 2) // 3)
        chapters = [
            "\n".join(paragraphs[i : i + chunk_size])
            for i in range(0, len(paragraphs), chunk_size)
        ][:3]

    beats: list[dict[str, Any]] = []
    for idx, ch in enumerate(chapters[:MAX_BATCH_CHAPTERS], start=1):
        first_line = ch.splitlines()[0][:36]
        last_line = ch.splitlines()[-1][-36:]
        beats.append(
            {
                "segment_index": idx,
                "char_count": len(_NON_SPACE_RE.findall(ch)),
                "opening_snippet": first_line,
                "ending_hook_snippet": last_line,
            }
        )
    return beats


def extract_tone_anchor_samples(sample_text: str) -> list[str]:
    """Slice 1-2 representative 120-260 char prose excerpts directly from sample_text."""
    cleaned = sample_text.strip()
    if len(cleaned) < 20:
        return []

    paragraphs = [p.strip() for p in cleaned.splitlines() if p.strip()]
    if not paragraphs:
        return [cleaned[:240]]

    windows: list[str] = []
    idx = 0
    while idx < len(paragraphs) and len(windows) < 4:
        buf = paragraphs[idx]
        idx += 1
        while idx < len(paragraphs) and len(buf) < 120:
            candidate = f"{buf}\n{paragraphs[idx]}"
            if len(candidate) > 260 and len(buf) >= 25:
                break
            buf = candidate
            idx += 1
        if len(buf) > 260:
            cut = buf[:260]
            last_punct = max(cut.rfind("。"), cut.rfind("！"), cut.rfind("？"), cut.rfind("\n"))
            if last_punct >= 60:
                cut = cut[: last_punct + 1]
            buf = cut.strip()
        if len(buf) >= 20 and buf not in windows:
            windows.append(buf)

    if not windows:
        return [cleaned[:240]] if len(cleaned) >= 20 else []

    if len(windows) == 1:
        return windows[:1]

    # Prefer opening window + the best distinct dialogue/action slice later in the sample
    first = windows[0]
    rest = sorted(
        windows[1:],
        key=lambda w: (int(bool(_DIALOGUE_RE.search(w))), len(w)),
        reverse=True,
    )
    second = rest[0]
    if second == first:
        return [first]
    return [first, second]


def extract_golden_three_beats(
    segments: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Convert deconstructed opening segments into structured golden_3_chapters beats."""
    beats: list[dict[str, Any]] = []
    for seg in segments[:3]:
        seg_num = int(seg.get("segment_index") or (len(beats) + 1))
        if seg_num not in (1, 2, 3):
            continue
        opening = str(seg.get("opening_snippet") or "").strip()
        ending = str(seg.get("ending_hook_snippet") or "").strip()
        char_count = int(seg.get("char_count") or 0)
        beats.append(
            {
                "chapter_num": seg_num,
                "must_hit": (
                    f"第{seg_num}节段（对标约{char_count}字）从「{opening}」切入冲突与现场推进"
                    if opening
                    else f"第{seg_num}章快速推进核心冲突（约{char_count}字）"
                ),
                "hook_type": (
                    f"悬念断章锚点：「{ending}」"
                    if ending
                    else "危机升级或信息差反转收尾"
                ),
            }
        )
    return beats


def run_single_deconstruct_blueprint(
    kit_id: str,
    *,
    payload: dict[str, Any],
    llm_mock_mode: bool = True,
) -> tuple[BookBlueprint, dict[str, Any], dict[str, Any]]:
    """Deconstruct a benchmark novel's opening chapters (up to 30) into Asset A (norm MD) + Asset B (style profile) + Blueprint."""
    _ = llm_mock_mode
    raw_sample_text = str(payload.get("sample_text") or "").strip()
    raw_chapters = payload.get("chapters")
    if isinstance(raw_chapters, list) and len(raw_chapters) > 0:
        batch_chapters, batch_meta = split_chapters_batch(
            None,
            chapters=raw_chapters,
            max_chapters=MAX_BATCH_CHAPTERS,
        )
        sample_text = raw_sample_text or "\n\n".join(ch["content"] for ch in batch_chapters)
    else:
        if not raw_sample_text:
            raise ApiError("single_deconstruct requires non-empty 'sample_text' or 'chapters'", status_code=400)
        assert_no_pua_text(raw_sample_text, source="single_deconstruct")
        batch_chapters, batch_meta = split_chapters_batch(
            raw_sample_text,
            max_chapters=MAX_BATCH_CHAPTERS,
        )
        sample_text = "\n\n".join(ch["content"] for ch in batch_chapters) if batch_meta["truncated"] else raw_sample_text

    benchmark_title = str(payload.get("benchmark_title") or payload.get("reference_title") or "对标爆款样章").strip()
    genre = str(payload.get("genre") or "玄幻 · 都市高武").strip()
    raw_tags = payload.get("tags") or []
    tags = [str(t).strip() for t in raw_tags if str(t).strip()]
    target_words = max(10000, int(payload.get("target_words") or 1200000))

    style_profile = extract_style_fingerprint(sample_text)
    segments = [
        {
            "segment_index": idx,
            "char_count": len(_NON_SPACE_RE.findall(ch["content"])),
            "opening_snippet": ch["content"].splitlines()[0][:36],
            "ending_hook_snippet": ch["content"].splitlines()[-1][-36:],
        }
        for idx, ch in enumerate(batch_chapters, start=1)
    ]
    tone_anchor_samples = extract_tone_anchor_samples(sample_text)
    golden_3_chapters = extract_golden_three_beats(segments)
    empirical_metrics = extract_empirical_metrics(batch_chapters, batch_meta)
    asset_cards, card_counts, sample_scope, sample_scope_label = extract_deconstruct_asset_cards(
        batch_chapters=batch_chapters,
        style_profile=style_profile,
        empirical_metrics=empirical_metrics,
        benchmark_title=benchmark_title,
    )

    if not tags:
        tags = list(dict.fromkeys([genre.split("·")[0].strip(), *style_profile["tone_keywords"][:3], "拆书仿写"]))[:5]

    preset: StylePreset = payload.get("default_style_preset") or (
        "fierce_action"
        if style_profile["avg_sentence_length"] <= 22 and style_profile["verb_density"] >= 0.16
        else ("dark_mystery" if any(k in genre for k in ("悬疑", "诡异", "怪谈")) else "classical_elegance")
    )

    new_title = str(payload.get("title") or "").strip() or f"破局录：仿《{benchmark_title}》节奏新篇"
    opening_hook = (
        f"借鉴《{benchmark_title}》前 {len(segments)} 段高密度切入法：首段即抛压迫事件，"
        f"控制平均句长在 {style_profile['avg_sentence_length']} 字左右、对话占比约 {round(style_profile['dialogue_ratio'] * 100, 1)}%，"
        "章末必须用反转或新利益钩子收尾。"
    )

    # Asset A: 《赛道开篇与节奏规范》 Markdown
    segment_lines = [
        f"- 节段 {seg['segment_index']}（约 {seg['char_count']} 字）：起手「{seg['opening_snippet']}」→ 章末钩子「{seg['ending_hook_snippet']}」"
        for seg in segments
    ]
    norm_markdown = "\n".join(
        [
            f"# 《{benchmark_title}》赛道开篇与节奏规范",
            "",
            f"- 对标样本：《{benchmark_title}》",
            f"- 适用题材：{genre}",
            f"- 核心标签：{'、'.join(tags)}",
            "",
            "## 一、文风与句式量化指纹（Asset B 复用基线）",
            f"- 平均句长：`{style_profile['avg_sentence_length']}` 字/句",
            f"- 动词密度：`{style_profile['verb_density']}`",
            f"- 对话占比：`{style_profile['dialogue_ratio']}`",
            f"- 叙事视角与习惯：{style_profile['narration_habit']}",
            f"- 高频风格词：{'、'.join(style_profile['tone_keywords'])}",
            "",
            "## 二、前几章开篇节拍与钩子拆解",
            *segment_lines,
            "",
            "## 三、防撞车微创新与正文执行纪律",
            "- 保留对标书的冲突密度与章末留存钩子，但必须彻底重构世界观、角色关系与金手指代价机制。",
            "- 单章正文须贴合上述句长与动词密度区间，严禁连续超过 400 字无对话无动作的设定说明。",
            "",
            "## 四、实证模板指标汇总（零 LLM 统计，上限 30 章）",
            f"- 批量统计：{empirical_metrics['batch_summary']['summary']}",
            f"- 黄金三章落点：{empirical_metrics['golden_three_landing']['summary']}",
            f"- 高潮周期：{empirical_metrics['climax_cycle']['summary']}",
            f"- 金手指代价曲线：{empirical_metrics['golden_finger_cost_curve']['summary']}",
            f"- 对话占比与句长指纹：{empirical_metrics['dialogue_and_sentence_fingerprint']['summary']}",
        ]
    )

    protagonist = {
        "name": str(payload.get("protagonist_name") or "陈默"),
        "persona_tags": ["冷静务实", "高执行力", "反客为主"],
        "core_motivation": f"承接《{benchmark_title}》同级别强压迫开局，在有限时间内扭转绝境并掌握话语权",
        "initial_situation": "开篇即身处险境与背叛漩涡，必须在首章拿到翻盘筹码",
    }
    golden_finger = {
        "name": str(payload.get("golden_finger_name") or "破界推演印记"),
        "mechanism": "在高压实战中解析对手破绽与规则漏洞，将一次次险胜转化为可累积的进阶底牌",
        "cost_or_limit": "每次推演须消耗对应稀缺媒介并承受体力透支，杜绝无代价碾压",
        "growth_path": "局部破绽洞察 → 秘技重构 → 规则级反制",
    }

    hard_constraints = [
        {
            "id": "hc_deconstruct_style_lock",
            "category": "style",
            "title": "拆书文风指纹对齐",
            "rule": (
                f"正文保持平均句长 {style_profile['avg_sentence_length']}±5 字、"
                f"动词密度≥{max(0.12, round(style_profile['verb_density'] * 0.85, 2))}，"
                f"叙事遵循：{style_profile['narration_habit']}。"
            ),
            "strictness": "hard",
        },
        {
            "id": "hc_deconstruct_anti_plagiarism",
            "category": "originality",
            "title": "拆书结构防撞车铁律",
            "rule": f"严禁照搬《{benchmark_title}》原有人物名、地名与具体桥段，仅复用节拍结构与情绪节奏。",
            "strictness": "hard",
        },
        {
            "id": "hc_deconstruct_hook",
            "category": "pacing",
            "title": "章末悬念强制收束",
            "rule": "每章最后 200 字必须落地新的冲突升级、底牌揭晓或利益悬念。",
            "strictness": "hard",
        },
    ]

    synopsis = (
        f"【对标《{benchmark_title}》节奏拆解立项】\n"
        f"{protagonist['name']}在绝境开局下凭借「{golden_finger['name']}」一步步撕开敌对势力封锁。\n"
        f"全书严格对齐平均句长 {style_profile['avg_sentence_length']} 字、动词密度 {style_profile['verb_density']} 的高能叙事节奏，拒绝灌水。"
    )

    socratic_checks = run_socratic_checks(
        title=new_title,
        genre=genre,
        protagonist=protagonist,
        golden_finger=golden_finger,
        opening_hook=opening_hook,
        tags=tags,
    )

    blueprint = BookBlueprint(
        title=new_title,
        genre=genre,
        target_words=target_words,
        default_style_preset=preset,
        synopsis=synopsis,
        tags=tags,
        protagonist=protagonist,
        golden_finger=golden_finger,
        opening_hook=opening_hook,
        hard_constraints=hard_constraints,
        style_profile=style_profile,
        deconstruction_norm_markdown=norm_markdown,
        socratic_checks=socratic_checks,
        source_mode="single_deconstruct",
        kit_id=kit_id,
    )

    deconstruction_notes = {
        "benchmark_title": benchmark_title,
        "genre": genre,
        "norm_markdown": norm_markdown,
        "chapter_beats_pattern": segments,
        "golden_3_chapters": golden_3_chapters,
        "tone_anchor_samples": tone_anchor_samples,
        "profile_draft_hints": {
            "premise_contract": {
                "subgenre": genre,
                "core_hook": opening_hook,
                "anti_trope_twist": f"复用《{benchmark_title}》{style_profile['narration_habit']}，彻底重构世界观与代价机制",
                "hard_taboos": [c["rule"] for c in hard_constraints],
            },
            "golden_3_chapters": golden_3_chapters,
            "tone_anchor_samples": tone_anchor_samples,
        },
        "hook_analysis": {
            "segment_count": len(segments),
            "dialogue_ratio": style_profile["dialogue_ratio"],
            "avg_sentence_length": style_profile["avg_sentence_length"],
        },
        "empirical_metrics": empirical_metrics,
        "asset_cards": asset_cards,
        "card_counts": card_counts,
        "sample_scope": sample_scope,
        "sample_scope_label": sample_scope_label,
    }
    return blueprint, deconstruction_notes, style_profile
