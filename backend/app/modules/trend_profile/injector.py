"""Phase-sliced prompt rendering for TrendStyleProfile (prevents dilution & white-bear effect).

Hard invariant: ``ledger > profile`` — 15-dim fact snapshots and open loops always
override strategy/pacing preferences when any factual conflict occurs.
"""

from __future__ import annotations

from app.modules.trend_profile.schemas import TrendProfileSummary


def resolve_word_count_range(
    rhythm_min: int,
    rhythm_max: int,
    target_words: int | None = None,
) -> tuple[int, int]:
    """User-selected per-chapter target_words (±15%) overrides profile defaults."""
    if target_words and target_words >= 500:
        lo = max(500, int(round(target_words * 0.85)))
        hi = max(lo + 200, int(round(target_words * 1.15)))
        return lo, hi
    return rhythm_min, rhythm_max


def render_outline_slice(
    profile: TrendProfileSummary,
    *,
    chapter_num: int,
    target_words: int | None = None,
) -> str:
    """Render ONLY premise_contract + pacing_contract (+ golden_3_chapters beat) for outlines."""
    premise = profile.premise_contract
    pacing = profile.pacing_contract
    rhythm = pacing.chapter_rhythm
    wc_min, wc_max = resolve_word_count_range(
        rhythm.word_count_min, rhythm.word_count_max, target_words
    )

    golden_lines: list[str] = []
    if 1 <= chapter_num <= 3:
        for beat in pacing.golden_3_chapters:
            if beat.chapter_num == chapter_num:
                golden_lines.append(
                    f"- 黄金第 {beat.chapter_num} 章必中节点：{beat.must_hit}（章末钩子：{beat.hook_type}）"
                )
    if not golden_lines and pacing.golden_3_chapters and chapter_num <= 3:
        for beat in pacing.golden_3_chapters:
            golden_lines.append(f"- 第{beat.chapter_num}章：{beat.must_hit}")

    taboos_text = "；".join(premise.hard_taboos[:6]) if premise.hard_taboos else "无额外禁忌"
    cliffhanger_label = "强制章末强钩子" if rhythm.cliffhanger_required else "顺滑衔接或长线伏笔"

    lines = [
        f"【风向与节拍契约 · {profile.name}（platform={profile.platform_target}, v{profile.version}）】",
        f"- 细分赛道：{premise.subgenre}",
        f"- 核心卖点：{premise.core_hook}",
        f"- 反套路转折：{premise.anti_trope_twist or '保持逻辑自洽与新鲜感'}",
        f"- 赛道红线禁忌：{taboos_text}",
        (
            f"- 章节节拍目标：字数 {wc_min}-{wc_max} 字，"
            f"最低对话占比≥{round(rhythm.min_dialogue_ratio * 100)}%，"
            f"纯设定说明上限≤{round(rhythm.max_exposition_ratio * 100)}%，"
            f"段均上限≤{rhythm.max_avg_paragraph_chars}字，收尾：{cliffhanger_label}"
        ),
        *golden_lines,
        "【裁决优先级 ledger > profile】若本策略契约与上一章 15 维事实快照/未闭合伏笔存在冲突，强制以 15 维事实账本为准，严禁违背既有事实强行制造爽点。",
    ]
    return "\n".join(line for line in lines if line.strip())


def render_draft_slice(
    profile: TrendProfileSummary,
    *,
    chapter_num: int,
    target_words: int | None = None,
) -> str:
    """Render ONLY banned_phrases_top (<=15) + tone_anchor_samples + chapter_rhythm for drafting.

    Full banned lexicon (``banned_phrases_full_ref``) is NEVER injected here; it stays
    quarantined for zero-LLM post-generation rule scans.
    """
    rhythm = profile.pacing_contract.chapter_rhythm
    style = profile.style_lexicon
    wc_min, wc_max = resolve_word_count_range(
        rhythm.word_count_min, rhythm.word_count_max, target_words
    )

    top_banned = style.banned_phrases_top[:15]
    samples = style.tone_anchor_samples[:2]
    cliffhanger_label = "章尾最后200字必须留悬念或动作转折钩子" if rhythm.cliffhanger_required else "章尾注重情绪余韵与伏笔呼应"

    lines = [
        f"【文风与节奏约束 · 第{chapter_num}章（platform={profile.platform_target}, v{profile.version}）】",
        (
            f"- 节拍硬指标：正文 {wc_min}-{wc_max} 字，"
            f"对话占比≥{round(rhythm.min_dialogue_ratio * 100)}%，"
            f"单段尽量≤{rhythm.max_avg_paragraph_chars}字（{_cliffhanger_summary(cliffhanger_label)}）"
        ),
        "- 高频去 AI 味硬禁词（<=15条，严禁直出）：" + ("、".join(top_banned) if top_banned else "无"),
        "【语感范文锚点】",
        *[f"范例{idx}：\n{sample}" for idx, sample in enumerate(samples, start=1)],
        "【裁决优先级 ledger > profile】当文风或节拍偏好与上一章 15 维事实快照（人物状态、物品归属、生死禁忌、时间线）冲突时，强制严格服从 15 维事实账本。",
    ]
    return "\n".join(lines)


def _cliffhanger_summary(label: str) -> str:
    return label
