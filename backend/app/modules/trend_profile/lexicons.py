"""Curated de-AI-flavor banned phrase lexicons.

Only ``banned_phrases_top`` (<=15) is injected into generation prompts to avoid
Prompt dilution and the white-bear effect. The full lexicon referenced by
``banned_phrases_full_ref`` is reserved strictly for zero-LLM post-scan gates
and pacing/style evaluations.
"""

from __future__ import annotations

DEFAULT_BANNED_LEXICONS_KEY = "builtin:zh_webnovel_ai_slop_v1"

DEFAULT_BANNED_PHRASES_TOP: tuple[str, ...] = (
    "不由得",
    "嘴角勾起一抹弧度",
    "空气仿佛凝固",
    "瞳孔骤缩",
    "深吸一口气",
    "心中掀起了惊涛骇浪",
    "一丝不易察觉的",
    "宛如实质",
    "这一刻",
    "淡淡地说道",
    "微微一愣",
    "眼中闪过一丝",
)

_EXTENDED_AI_SLOP_PHRASES: tuple[str, ...] = (
    # Extended high-frequency AI clichés (post-scan only; intentionally excluded from top-15 prompt slice)
    "命运的齿轮",
    "这一切的一切",
    "从某种意义上来说",
    "值得一提的是",
    "千言万语都显得苍白无力",
    "心跳不由自主地漏了一拍",
    "打破了某种无形的枷锁",
    "蓄势待发的猎豹",
    "沉默像一张无形的网",
    "声音低沉而富有磁性",
    "在这个弱肉强食",
    "如潮水般涌",
    "镌刻在灵魂深处",
    "如遭雷击",
    "倒吸一口凉气",
    "瞳孔猛地一缩",
    "整个人愣在原地",
    "心头剧震",
    "眼底闪过一抹",
    "嘴角微微上扬",
    "空气中弥漫着",
    "时间仿佛静止",
    "令人难以置信的是",
    "不可否认的是",
    "归根结底",
    "总而言之",
    "显而易见",
    "油然而生",
    "不言而喻",
    "内心深处",
    "缓缓开口",
    "微微点头",
    "微微皱眉",
    "轻轻叹了口气",
)

FULL_BANNED_LEXICONS: dict[str, tuple[str, ...]] = {
    DEFAULT_BANNED_LEXICONS_KEY: tuple(
        dict.fromkeys([*DEFAULT_BANNED_PHRASES_TOP, *_EXTENDED_AI_SLOP_PHRASES])
    ),
}


def resolve_full_banned_phrases(
    full_ref: str | None,
    extra_top: list[str] | tuple[str, ...] | None = None,
) -> tuple[str, ...]:
    """Resolve full scan-only phrase list from a lexicon ref plus profile top overrides."""
    ref_key = (full_ref or DEFAULT_BANNED_LEXICONS_KEY).strip() or DEFAULT_BANNED_LEXICONS_KEY
    base = FULL_BANNED_LEXICONS.get(ref_key)
    if base is None:
        # Unknown ref safely falls back to the built-in full lexicon.
        base = FULL_BANNED_LEXICONS[DEFAULT_BANNED_LEXICONS_KEY]
    merged: list[str] = list(base)
    for phrase in extra_top or ():
        cleaned = str(phrase or "").strip()
        if cleaned and cleaned not in merged:
            merged.append(cleaned)
    return tuple(merged)
