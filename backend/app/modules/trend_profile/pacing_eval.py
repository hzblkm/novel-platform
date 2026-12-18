"""Platform-aware deterministic pacing & craft evaluator (Fanqie vs Qidian)."""

from __future__ import annotations

import json
import re
from typing import Any

from app.modules.pipeline.deslop import scan_deslop, scan_profile_style_metrics
from app.modules.trend_profile.lexicons import (
    DEFAULT_BANNED_LEXICONS_KEY,
    resolve_full_banned_phrases,
)

_FANQIE_CONFLICT_CUES: tuple[str, ...] = (
    "危机",
    "威胁",
    "追杀",
    "查封",
    "倒计时",
    "欠",
    "赔",
    "滚",
    "交出",
    "死",
    "杀",
    "砸",
    "踹",
    "警报",
    "围",
    "堵",
    "逼",
    "亮牌",
    "底牌",
    "算账",
    "冲突",
    "破防",
    "血",
    "爆",
)

_FANQIE_PAYOFF_CUES: tuple[str, ...] = (
    "反杀",
    "逆转",
    "打脸",
    "截胡",
    "震",
    "傻眼",
    "愣",
    "惊呼",
    "到手",
    "夺回",
    "突破",
    "破境",
    "涨",
    "赢",
    "揭穿",
    "反将",
    "踩",
    "崩",
    "沉了下来",
    "硬生生",
)

_FANQIE_HOOK_CUES: tuple[str, ...] = (
    "突然",
    "忽然",
    "紧接着",
    "就在这时",
    "下一秒",
    "竟然",
    "竟是",
    "原来",
    "密信",
    "警报",
    "短信",
    "电话",
    "屏幕",
    "门外",
    "脚步",
    "冷笑",
    "是谁",
    "不对",
    "不好",
    "？！",
    "？",
    "……",
)

_QIDIAN_LOGIC_CUES: tuple[str, ...] = (
    "规矩",
    "代价",
    "反噬",
    "因果",
    "利益",
    "筹码",
    "宗门",
    "世家",
    "渡口",
    "账簿",
    "户部",
    "边军",
    "灵根",
    "境界",
    "功法",
    "禁制",
    "契约",
    "谋划",
    "推演",
    "立场",
    "底线",
)

_QIDIAN_OOC_BREAK_CUES: tuple[str, ...] = (
    "毫无理由",
    "脑子一热",
    "管不了那么多了",
    "当场原谅",
    "无条件信任仇敌",
    "直接把底牌喊了出来",
    "把保命底牌白送",
    "突然降智",
    "忘了自己重伤",
)

_CJK_TOKEN_RE = re.compile(r"[\u4e00-\u9fffA-Za-z0-9]{2,6}")
_LOOP_STOPWORDS = frozenset({"需要", "后续", "章节", "线索", "伏笔", "回收", "目前", "暂时", "可能"})


def _count_cues(text: str, cues: tuple[str, ...]) -> int:
    return sum(text.count(cue) for cue in cues)


def _extract_loop_keywords(open_loops: list[dict[str, Any]]) -> list[str]:
    terms: list[str] = []
    for loop in open_loops:
        if not isinstance(loop, dict):
            continue
        blob = " ".join(
            str(loop.get(k) or "")
            for k in ("title", "summary", "target_hint", "note", "description")
        )
        for tok in _CJK_TOKEN_RE.findall(blob):
            if tok not in _LOOP_STOPWORDS and tok not in terms:
                terms.append(tok)
    return terms


def evaluate_pacing(
    excerpt: str,
    *,
    platform_target: str = "fanqie",
    open_loops: list[dict[str, Any]] | None = None,
    world_state_snapshot: dict[str, Any] | None = None,
    profile: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Deterministically score platform-aware pacing & style craft without LLM calls."""
    text = (excerpt or "").strip()
    platform = (platform_target or "fanqie").strip().lower()
    if platform not in {"fanqie", "qidian", "custom"}:
        platform = "fanqie"

    prof = profile if isinstance(profile, dict) else {}
    lex = prof.get("style_lexicon") if isinstance(prof.get("style_lexicon"), dict) else {}
    pacing = prof.get("pacing_contract") if isinstance(prof.get("pacing_contract"), dict) else {}
    rhythm = pacing.get("chapter_rhythm") if isinstance(pacing.get("chapter_rhythm"), dict) else {}

    if platform == "qidian":
        default_rhythm = {
            "max_avg_paragraph_chars": 165,
            "min_dialogue_ratio": 0.16,
            "max_exposition_ratio": 0.40,
        }
    else:
        default_rhythm = {
            "max_avg_paragraph_chars": 110,
            "min_dialogue_ratio": 0.20,
            "max_exposition_ratio": 0.25,
        }
    merged_rhythm = {**default_rhythm, **rhythm}

    full_banned = resolve_full_banned_phrases(
        lex.get("banned_phrases_full_ref") or DEFAULT_BANNED_LEXICONS_KEY,
        lex.get("banned_phrases_top") or [],
    )
    style_metrics = scan_profile_style_metrics(
        text,
        full_banned_phrases=full_banned,
        chapter_rhythm=merged_rhythm,
    )
    deslop_hits = scan_deslop(text)

    violations: list[dict[str, Any]] = []
    if style_metrics.banned_hit_count >= 2:
        violations.append(
            {
                "rule": "pacing_banned_lexicon",
                "severity": "error",
                "message": (
                    f"命中去 AI 味禁用词 {style_metrics.banned_hit_count} 处"
                    f"（{', '.join(style_metrics.banned_hits[:4])}）"
                ),
            }
        )

    metrics: dict[str, Any] = {
        "platform_target": platform,
        "char_count": style_metrics.char_count,
        "paragraph_count": style_metrics.paragraph_count,
        "avg_paragraph_chars": style_metrics.avg_paragraph_chars,
        "dialogue_ratio": style_metrics.dialogue_ratio,
        "exposition_ratio": style_metrics.exposition_ratio,
        "banned_hit_count": style_metrics.banned_hit_count,
        "deslop_signal_count": len(deslop_hits),
    }

    if platform == "fanqie":
        front = text[:1500]
        front_cues = _count_cues(front, _FANQIE_CONFLICT_CUES) + front.count("！") + front.count("？")
        first_1500_conflict_score = round(min(1.0, front_cues / 4.0), 3)

        payoff_cues = _count_cues(text, _FANQIE_PAYOFF_CUES)
        payoff_frequency_score = round(min(1.0, payoff_cues / max(1.0, (len(text) / 500.0) * 1.2)), 3)

        tail = text[-260:] if len(text) > 260 else text
        hook_cues = _count_cues(tail, _FANQIE_HOOK_CUES)
        ending_hook_score = round(min(1.0, hook_cues / 2.0), 3)

        metrics.update(
            {
                "first_1500_conflict_score": first_1500_conflict_score,
                "payoff_frequency_score": payoff_frequency_score,
                "ending_hook_score": ending_hook_score,
            }
        )

        if first_1500_conflict_score < 0.45:
            violations.append(
                {
                    "rule": "fanqie_front_conflict_missing",
                    "severity": "error",
                    "message": "番茄模式：前 1500 字缺少即时冲突、威胁压迫或强情绪碰撞",
                }
            )
        if payoff_frequency_score < 0.35:
            violations.append(
                {
                    "rule": "fanqie_low_payoff_density",
                    "severity": "error",
                    "message": "番茄模式：缺少微爽点兑现或反转打脸反馈",
                }
            )
        if ending_hook_score < 0.40:
            violations.append(
                {
                    "rule": "fanqie_weak_ending_hook",
                    "severity": "error",
                    "message": "番茄模式：章尾最后 260 字缺乏明确悬念/反转断章钩子",
                }
            )
        if style_metrics.char_count >= 240 and style_metrics.dialogue_ratio < float(merged_rhythm["min_dialogue_ratio"]) * 0.55:
            violations.append(
                {
                    "rule": "fanqie_low_dialogue_ratio",
                    "severity": "error",
                    "message": (
                        f"番茄模式：对话占比 {round(style_metrics.dialogue_ratio * 100, 1)}% 过低，缺少台词交锋推动"
                    ),
                }
            )
        if style_metrics.char_count >= 200 and style_metrics.avg_paragraph_chars > float(merged_rhythm["max_avg_paragraph_chars"]) * 1.25:
            violations.append(
                {
                    "rule": "fanqie_bloated_paragraphs",
                    "severity": "error",
                    "message": f"番茄模式：段均 {style_metrics.avg_paragraph_chars:.0f} 字过长，影响竖屏快速追读体验",
                }
            )

        composite = round(
            0.35 * first_1500_conflict_score
            + 0.25 * payoff_frequency_score
            + 0.25 * ending_hook_score
            + 0.15 * min(1.0, style_metrics.dialogue_ratio / 0.28)
            - min(0.4, 0.15 * style_metrics.banned_hit_count),
            3,
        )
        metrics["composite_score"] = max(0.0, composite)

    else:
        # Qidian paid long-form mode: foreshadow echo, motivation consistency & logic grounding
        loops = open_loops or []
        loop_terms = _extract_loop_keywords(loops)
        echo_hits = 0
        if loop_terms:
            # Check substring matches including 2-char bigram stems for CJK compound nouns
            for term in loop_terms:
                if term in text:
                    echo_hits += 1
                elif len(term) >= 4:
                    for i in range(0, len(term) - 1):
                        if term[i : i + 2] in text:
                            echo_hits += 1
                            break
            foreshadow_echo_score = round(min(1.0, echo_hits / 1.0), 3)
        else:
            logic_foreshadow = _count_cues(text, ("线索", "伏笔", "暗纹", "旧案", "密信", "铜牌", "名册", "当年"))
            foreshadow_echo_score = round(min(1.0, 0.5 + 0.2 * logic_foreshadow), 3)

        logic_hits = _count_cues(text, _QIDIAN_LOGIC_CUES)
        ooc_hits = _count_cues(text, _QIDIAN_OOC_BREAK_CUES)
        snapshot_blob = json.dumps(world_state_snapshot or {}, ensure_ascii=False)
        if "伤" in snapshot_blob and any(w in text for w in ("全力挥斩", "毫无阻碍", "生龙活虎")):
            ooc_hits += 1

        motivation_consistency_score = round(
            max(0.0, min(1.0, (0.45 + 0.18 * logic_hits) - 0.55 * ooc_hits)), 3
        )
        worldbuilding_depth_score = round(min(1.0, logic_hits / 3.0), 3)

        metrics.update(
            {
                "foreshadow_echo_score": foreshadow_echo_score,
                "motivation_consistency_score": motivation_consistency_score,
                "worldbuilding_depth_score": worldbuilding_depth_score,
                "ooc_break_hits": ooc_hits,
            }
        )

        if loops and foreshadow_echo_score < 0.45:
            violations.append(
                {
                    "rule": "qidian_dropped_foreshadow",
                    "severity": "error",
                    "message": "起点模式：存在活跃长线伏笔，但本章正文未给出任何呼应或推进线索",
                }
            )
        if ooc_hits > 0 or motivation_consistency_score < 0.45:
            violations.append(
                {
                    "rule": "qidian_motivation_break",
                    "severity": "error",
                    "message": "起点模式：检测到人物动机断裂或无理由降智/战力伤势矛盾",
                }
            )
        if worldbuilding_depth_score < 0.34:
            violations.append(
                {
                    "rule": "qidian_thin_world_logic",
                    "severity": "error",
                    "message": "起点模式：缺少世界规则代价、派系利害或严密战力逻辑支撑",
                }
            )

        composite = round(
            0.35 * foreshadow_echo_score
            + 0.40 * motivation_consistency_score
            + 0.25 * worldbuilding_depth_score
            - min(0.4, 0.15 * style_metrics.banned_hit_count),
            3,
        )
        metrics["composite_score"] = max(0.0, composite)

    return {
        "passed": len(violations) == 0,
        "score": metrics["composite_score"],
        "platform_target": platform,
        "metrics": metrics,
        "violations": violations,
    }
