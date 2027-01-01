"""Single-chapter quality analysis service (Phase 3).

Two-tier architecture:
1. Layer 1 (Deterministic, always runs): computes word count, paragraph count,
   average paragraph length, dialogue ratio, sentence-length distribution,
   AI-slop hits (`scan_deslop` + `scan_parallel_sentence_paragraphs`),
   heuristic chapter-ending hook score, and pacing/conflict tension scores.
2. Layer 2 (Optional single LLM call): checks `resolve_workspace_llm_config`
   for `task_type="polish_climax"`. When a usable API key is configured and
   not in mock mode, calls LLM once and parses structured JSON critique.
   On missing key, offline mode, parse failure, or any exception, gracefully
   degrades to the deterministic report (`analysis_mode="deterministic"`).
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from app.core.config import get_settings
from app.core.errors import NotFoundError
from app.modules.llm_gateway.routing import (
    public_llm_meta,
    resolve_workspace_llm_config,
)
from app.modules.pipeline.deslop import (
    REVIEW_REQUIRED,
    scan_deslop,
    scan_parallel_sentence_paragraphs,
)
from app.repositories.base import StateStore

logger = logging.getLogger(__name__)

_NON_SPACE_RE = re.compile(r"\S")
_DIALOGUE_RE = re.compile(r"(?:“[^”]*”|「[^」]*」|\"[^\"]*\")")
_SENTENCE_SPLIT_RE = re.compile(r"[。！？；…\n]+")

_HOOK_KEYWORDS = (
    "？",
    "?",
    "门",
    "脚步",
    "忽然",
    "突然",
    "声音",
    "影",
    "剑",
    "血",
    "秘密",
    "真相",
    "消息",
    "来人",
    "异变",
    "倒计时",
    "睁眼",
    "冷笑",
    "转身",
    "盯着",
    "抬头",
    "未完",
    "却见",
    "竟然",
    "没想到",
    "不对",
    "糟糕",
)
_CONFLICT_KEYWORDS = (
    "杀",
    "战",
    "逼",
    "怒",
    "震",
    "碎",
    "裂",
    "压",
    "阻",
    "拦",
    "夺",
    "抢",
    "背叛",
    "威胁",
    "死",
    "伤",
    "血",
    "冷",
    "狠",
    "赌",
    "搏",
    "逃",
    "追",
    "围",
    "破",
    "爆",
    "撞",
    "斩",
    "反击",
    "危机",
    "对抗",
    "质问",
    "拒绝",
)
_TRAILER_CLICHE_PATTERNS = ("才刚刚开始", "没人知道", "命运的安排", "注定")


def _clamp_score(value: float | int) -> int:
    return max(0, min(100, int(round(value))))


def _sentence_distribution(text: str) -> dict[str, int]:
    short = 0
    medium = 0
    long_cnt = 0
    for raw in _SENTENCE_SPLIT_RE.split(text):
        length = len(_NON_SPACE_RE.findall(raw))
        if length < 2:
            continue
        if length <= 12:
            short += 1
        elif length <= 30:
            medium += 1
        else:
            long_cnt += 1
    return {"short": short, "medium": medium, "long": long_cnt}


def _heuristic_hook_score(paragraphs: list[str]) -> tuple[int, list[str], list[dict[str, Any]]]:
    if not paragraphs:
        return 0, [], []
    tail_text = "\n".join(paragraphs[-2:])
    tail_idx = max(0, len(paragraphs) - 1)
    score = 52
    highlights: list[str] = []
    issues: list[dict[str, Any]] = []

    if any(p in tail_text for p in _TRAILER_CLICHE_PATTERNS):
        score -= 18
        issues.append(
            {
                "severity": "high",
                "category": "hook",
                "paragraph_index": tail_idx,
                "message": "章末存在预告式/宿命感总结套话，削弱悬念钩子张力。",
                "suggestion": "删除抽象总结句，让结尾停留在具体动作、异象或未说完的台词上。",
            }
        )

    matched_hooks = [kw for kw in _HOOK_KEYWORDS if kw in tail_text]
    if matched_hooks:
        score += min(28, len(matched_hooks) * 7)
        highlights.append(f"章末具备悬念/行动信号（命中：{'、'.join(matched_hooks[:3])}）。")
    else:
        score -= 10
        issues.append(
            {
                "severity": "medium",
                "category": "hook",
                "paragraph_index": tail_idx,
                "message": "章末钩子偏平淡，缺少明确的悬念或下一步冲突牵引。",
                "suggestion": "可在最后两段引入新变数、关键信息反转或悬而未决的抉择。",
            }
        )

    if _DIALOGUE_RE.search(paragraphs[-1]):
        score += 8
    elif len(_NON_SPACE_RE.findall(paragraphs[-1])) > 120:
        score -= 8
        issues.append(
            {
                "severity": "low",
                "category": "pacing",
                "paragraph_index": tail_idx,
                "message": "结尾段落偏长（超过120字），收束节奏略显拖沓。",
                "suggestion": "拆分为短段，在最后一拍留白或抛出关键句。",
            }
        )

    return _clamp_score(score), highlights, issues


def _deterministic_analyze(
    *,
    book_id: str,
    chapter_num: int,
    chapter_title: str,
    content: str,
) -> dict[str, Any]:
    body = content.strip()
    if not body:
        return {
            "book_id": book_id,
            "chapter_num": chapter_num,
            "chapter_title": chapter_title,
            "word_count": 0,
            "overall_score": 0,
            "analysis_mode": "deterministic",
            "dimensions": {
                "pacing": 0,
                "hook_strength": 0,
                "conflict_tension": 0,
                "character_consistency": 0,
                "prose_quality": 0,
            },
            "metrics": {
                "paragraph_count": 0,
                "avg_paragraph_chars": 0.0,
                "dialogue_ratio": 0.0,
                "deslop_hit_count": 0,
                "sentence_length_distribution": {"short": 0, "medium": 0, "long": 0},
            },
            "highlights": [],
            "issues": [
                {
                    "severity": "high",
                    "category": "content",
                    "paragraph_index": 0,
                    "message": "当前章节正文为空，无法进行有效质量评估。",
                    "suggestion": "请先生成或录入正文内容后再运行全面诊断。",
                }
            ],
            "summary": "当前章节尚无正文内容，暂无可评估指标。",
        }

    word_count = len(_NON_SPACE_RE.findall(body))
    paragraphs = [p.strip() for p in re.split(r"\n+", body) if p.strip()]
    paragraph_count = len(paragraphs)
    avg_paragraph_chars = round(word_count / max(1, paragraph_count), 1)

    dialogue_chars = sum(len(_NON_SPACE_RE.findall(m)) for m in _DIALOGUE_RE.findall(body))
    dialogue_ratio = round(min(1.0, dialogue_chars / max(1, word_count)), 4)

    sentence_dist = _sentence_distribution(body)
    deslop_hits = list(scan_deslop(body))
    parallel_hits = list(scan_parallel_sentence_paragraphs(body, ratio_threshold=0.6))
    all_hits = deslop_hits + parallel_hits
    deslop_hit_count = len(all_hits)

    highlights: list[str] = []
    issues: list[dict[str, Any]] = []

    # 1. Pacing score
    pacing = 72.0
    if 35 <= avg_paragraph_chars <= 95:
        pacing += 14
        highlights.append(f"段落节奏紧凑（段均 {avg_paragraph_chars} 字），适合移动端阅读。")
    elif avg_paragraph_chars > 140:
        pacing -= 16
        issues.append(
            {
                "severity": "medium",
                "category": "pacing",
                "paragraph_index": 0,
                "message": f"段均字数偏长（{avg_paragraph_chars} 字），可能压慢阅读速度。",
                "suggestion": "按动作/镜头切换拆短长段，控制多数段落在 40-100 字之间。",
            }
        )
    if 0.22 <= dialogue_ratio <= 0.58:
        pacing += 10
        highlights.append(f"对话占比均衡（{round(dialogue_ratio * 100, 1)}%），叙事推进流畅。")
    elif dialogue_ratio < 0.12 and word_count >= 300:
        pacing -= 12
        issues.append(
            {
                "severity": "medium",
                "category": "pacing",
                "paragraph_index": 0,
                "message": f"对话占比偏低（{round(dialogue_ratio * 100, 1)}%），叙事说明感较重。",
                "suggestion": "将部分旁白交代改写为人物交锋或动作互动。",
            }
        )
    if word_count < 300:
        pacing -= 10
        issues.append(
            {
                "severity": "low",
                "category": "pacing",
                "paragraph_index": 0,
                "message": f"本章字数偏短（{word_count} 字），场景铺陈与冲突展开可能不足。",
                "suggestion": "视剧情需要补足关键冲突回合或环境氛围细节。",
            }
        )

    # 2. Hook strength score
    hook_strength, hook_hl, hook_issues = _heuristic_hook_score(paragraphs)
    highlights.extend(hook_hl)
    issues.extend(hook_issues)

    # 3. Conflict tension score
    conflict_hits = sum(body.count(kw) for kw in _CONFLICT_KEYWORDS)
    density = conflict_hits / max(1.0, word_count / 500.0)
    conflict_tension = _clamp_score(55 + min(38, density * 6))
    if density >= 4.0:
        highlights.append("冲突与动作张力充足，戏剧推动力较强。")
    elif word_count >= 400 and density < 1.5:
        issues.append(
            {
                "severity": "low",
                "category": "conflict",
                "paragraph_index": max(0, paragraph_count // 2),
                "message": "本章冲突对抗词密度偏低，戏剧张力可能偏平缓。",
                "suggestion": "检查中段是否缺少明确的目标阻碍、立场分歧或局部反转。",
            }
        )

    # 4. Character consistency baseline (deterministic layer checks structural stability)
    character_consistency = 82
    if parallel_hits:
        character_consistency -= min(12, len(parallel_hits) * 4)

    # 5. Prose quality & de-AI-flavor score
    review_req_count = sum(1 for h in all_hits if h.severity == REVIEW_REQUIRED)
    advisory_count = deslop_hit_count - review_req_count
    prose_quality = _clamp_score(92 - review_req_count * 10 - advisory_count * 4)
    if deslop_hit_count == 0:
        highlights.append("未命中明显 AI 套话或机械排比，文风自然度良好。")
    for hit in all_hits[:8]:
        issues.append(
            {
                "severity": "high" if hit.severity == REVIEW_REQUIRED else "medium",
                "category": "deslop",
                "paragraph_index": hit.paragraph_index,
                "message": f"[{hit.rule}] {hit.message}",
                "suggestion": f"关注片段「{hit.snippet[:36]}」，建议改写为具体动作或自然口语。",
            }
        )

    dimensions = {
        "pacing": _clamp_score(pacing),
        "hook_strength": _clamp_score(hook_strength),
        "conflict_tension": _clamp_score(conflict_tension),
        "character_consistency": _clamp_score(character_consistency),
        "prose_quality": _clamp_score(prose_quality),
    }
    overall_score = _clamp_score(
        dimensions["pacing"] * 0.22
        + dimensions["hook_strength"] * 0.20
        + dimensions["conflict_tension"] * 0.20
        + dimensions["character_consistency"] * 0.16
        + dimensions["prose_quality"] * 0.22
    )

    summary = (
        f"本章共 {word_count} 字 / {paragraph_count} 段，对话占比 {round(dialogue_ratio * 100, 1)}%，"
        f"命中去 AI 味/结构提示 {deslop_hit_count} 处，综合评分 {overall_score} 分（规则引擎诊断）。"
    )
    return {
        "book_id": book_id,
        "chapter_num": chapter_num,
        "chapter_title": chapter_title,
        "word_count": word_count,
        "overall_score": overall_score,
        "analysis_mode": "deterministic",
        "dimensions": dimensions,
        "metrics": {
            "paragraph_count": paragraph_count,
            "avg_paragraph_chars": avg_paragraph_chars,
            "dialogue_ratio": dialogue_ratio,
            "deslop_hit_count": deslop_hit_count,
            "sentence_length_distribution": sentence_dist,
        },
        "highlights": highlights,
        "issues": issues,
        "summary": summary,
    }


def _extract_json_object(raw_text: str) -> dict[str, Any] | None:
    cleaned = raw_text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.IGNORECASE).strip()
    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end > start:
            try:
                parsed = json.loads(cleaned[start : end + 1])
                return parsed if isinstance(parsed, dict) else None
            except json.JSONDecodeError:
                return None
    return None


def _merge_llm_report(base: dict[str, Any], llm_data: dict[str, Any]) -> dict[str, Any]:
    dim_in = llm_data.get("dimensions")
    merged_dims = dict(base["dimensions"])
    if isinstance(dim_in, dict):
        for key in (
            "pacing",
            "hook_strength",
            "conflict_tension",
            "character_consistency",
            "prose_quality",
        ):
            val = dim_in.get(key)
            if isinstance(val, (int, float)):
                merged_dims[key] = _clamp_score(val)

    overall_in = llm_data.get("overall_score")
    if isinstance(overall_in, (int, float)):
        overall = _clamp_score(overall_in)
    else:
        overall = _clamp_score(sum(merged_dims.values()) / max(1, len(merged_dims)))

    highlights_in = llm_data.get("highlights")
    highlights = list(base["highlights"])
    if isinstance(highlights_in, list):
        clean_hl = [str(x).strip() for x in highlights_in if str(x).strip()]
        if clean_hl:
            highlights = clean_hl[:8]

    issues = list(base["issues"])
    issues_in = llm_data.get("issues")
    if isinstance(issues_in, list):
        llm_issues: list[dict[str, Any]] = []
        for item in issues_in[:10]:
            if not isinstance(item, dict):
                continue
            msg = str(item.get("message") or "").strip()
            if not msg:
                continue
            sev = str(item.get("severity") or "medium").lower()
            if sev not in ("high", "medium", "low"):
                sev = "medium"
            try:
                p_idx = max(0, int(item.get("paragraph_index") or 0))
            except (TypeError, ValueError):
                p_idx = 0
            llm_issues.append(
                {
                    "severity": sev,
                    "category": str(item.get("category") or "story").strip() or "story",
                    "paragraph_index": p_idx,
                    "message": msg,
                    "suggestion": str(item.get("suggestion") or "").strip(),
                }
            )
        if llm_issues:
            # Keep deterministic deslop issues alongside LLM story-level critiques
            issues = llm_issues + [i for i in base["issues"] if i.get("category") == "deslop"]

    summary_in = str(llm_data.get("summary") or "").strip()
    return {
        **base,
        "overall_score": overall,
        "analysis_mode": "llm",
        "dimensions": merged_dims,
        "highlights": highlights,
        "issues": issues,
        "summary": summary_in or base["summary"],
    }


async def analyze_chapter_quality(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    book_id: str,
    chapter_num: int,
    model_profile_id: str | None = None,
) -> dict[str, Any]:
    """Run two-tier quality analysis for a chapter with graceful deterministic fallback."""
    chapter = await store.fetch_one(
        "SELECT id, title, content, word_count, version FROM chapters "
        "WHERE workspace_id = :ws AND book_id = :book AND num = :num",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )
    if chapter is None:
        raise NotFoundError("chapter not found")

    chapter_title = str(chapter.get("title") or f"第{chapter_num}章")
    content = str(chapter.get("content") or "")

    report = _deterministic_analyze(
        book_id=book_id,
        chapter_num=chapter_num,
        chapter_title=chapter_title,
        content=content,
    )
    if not content.strip():
        return report

    try:
        resolved = await resolve_workspace_llm_config(
            store,
            workspace_id=workspace_id,
            user_id=user_id,
            task_type="polish_climax",
            override_profile_id=model_profile_id,
        )
        report["resolved_llm"] = public_llm_meta(resolved)
    except Exception as exc:
        logger.warning("chapter_analyze: LLM config resolve failed, falling back: %s", exc)
        return report

    settings = get_settings()
    if settings.llm_mock_mode or not str(resolved.get("api_key") or "").strip():
        return report

    try:
        from app.modules.llm_gateway.gateway import gateway

        messages = [
            {
                "role": "system",
                "content": (
                    "你是资深中文长篇网文主编。请对给定章节做一次结构化质量诊断，严格只输出一个 JSON 对象，不要附加解释文字。\n"
                    "JSON schema:\n"
                    "{\n"
                    '  "overall_score": 0-100,\n'
                    '  "dimensions": { "pacing": 0-100, "hook_strength": 0-100, "conflict_tension": 0-100, "character_consistency": 0-100, "prose_quality": 0-100 },\n'
                    '  "highlights": ["亮点1", "亮点2"],\n'
                    '  "issues": [{ "severity": "high|medium|low", "category": "pacing|hook|conflict|character|prose", "paragraph_index": 0, "message": "问题描述", "suggestion": "可执行修改建议" }],\n'
                    '  "summary": "1-2句总评"\n'
                    "}"
                ),
            },
            {
                "role": "user",
                "content": (
                    f"章节标题：第{chapter_num}章 {chapter_title}\n"
                    f"基础指标：{json.dumps(report['metrics'], ensure_ascii=False)}\n"
                    f"正文（最多截取前6000字）：\n{content[:6000]}"
                ),
            },
        ]
        raw_out = await gateway.complete(
            messages,
            timeout=60.0,
            workspace_id=workspace_id,
            trace_name="pipeline.chapter_analyze",
        )
        parsed = _extract_json_object(str(raw_out or ""))
        if parsed is not None:
            return _merge_llm_report(report, parsed)
    except Exception as exc:
        logger.warning("chapter_analyze: LLM call failed, degrading gracefully: %s", exc)

    return report
