"""Bounded local-patch generator for continuity and knowledge_leak violations.

Strictly sends ONLY the conflict sentence plus 2 sentences before/after and ONE
ledger truth line — never the full chapter — and returns strict 5-field JSON:
{paragraph_index, match_text, replacement, reason, rule_code}.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Any

from app.core.config import get_settings
from app.core.errors import ApiError
from app.modules.pipeline.continuity import PATCH_ALLOWED_RULES, extract_bounded_window

logger = logging.getLogger(__name__)

_PATCH_TIMEOUT_SECONDS = 35.0


def build_patch_prompt(
    *,
    window_text: str,
    match_text: str,
    truth: str,
    rule_code: str,
    reason: str = "",
) -> list[dict[str, str]]:
    """Build a strictly bounded single-conflict patch prompt."""
    return [
        {
            "role": "system",
            "content": (
                "你是长篇网文局部修订器。只针对给定冲突片段输出最小替换文本，严禁重写整段或添加剧情。\n"
                "要求：仅输出合法 JSON 对象（不要解释，不要 Markdown 代码块），字段固定为：\n"
                '{"match_text": "原样抄录待替换片段", "replacement": "最小修正后的中文片段", "reason": "不超过30字修正说明"}。\n'
                "如果无法在不改变剧情的前提下安全修正，将 replacement 设为空字符串 \"\"。"
            ),
        },
        {
            "role": "user",
            "content": (
                f"【规则】{rule_code}\n"
                f"【账本真值】{truth or '以当前上下文事实为准'}\n"
                f"【冲突说明】{reason or rule_code}\n"
                f"【待替换片段】{match_text}\n"
                f"【冲突前后各2句】\n{window_text}"
            ),
        },
    ]


def _parse_patch_json(raw: str) -> dict[str, Any]:
    cleaned = re.sub(r"^\s*```(?:json)?\s*|\s*```\s*$", "", (raw or "").strip())
    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError:
        m = re.search(r"\{[\s\S]*\}", cleaned)
        if not m:
            raise ValueError(f"patch output is not valid JSON: {cleaned[:120]}")
        data = json.loads(m.group(0))
    if not isinstance(data, dict):
        raise ValueError("patch output must be a JSON object")
    return data


def _mock_patch_reply(
    *, match_text: str, rule_code: str, truth: str
) -> dict[str, str]:
    if rule_code == "timeline_regression":
        if "整" in match_text:
            return {
                "match_text": match_text,
                "replacement": match_text.replace("整", "十五"),
                "reason": "按前文时刻顺延，消除时间倒流",
            }
        return {
            "match_text": match_text,
            "replacement": "",
            "reason": "请参考前文时刻手工顺延",
        }
    if rule_code == "counter_regression":
        m_ratio = re.search(r"(\d+)\s*/\s*(\d+)", match_text)
        m_truth = re.search(r"(\d+)\s*/\s*(\d+)", truth)
        if m_ratio and m_truth:
            fixed = match_text.replace(m_ratio.group(0), m_truth.group(0))
            return {
                "match_text": match_text,
                "replacement": fixed,
                "reason": f"对齐上一章快照计数 {m_truth.group(0)}",
            }
    if rule_code == "state_conflict":
        if any(k in match_text for k in ("关在", "锁在", "关押", "囚禁", "押在")):
            return {
                "match_text": match_text,
                "replacement": "已获释暂避在外的",
                "reason": "对齐上一章角色已获释状态",
            }
    return {
        "match_text": match_text,
        "replacement": "",
        "reason": "未能自动生成安全替换文本，请手工微调",
    }


async def generate_local_patch(
    *,
    chapter_body: str,
    paragraph_index: int,
    match_text: str,
    rule_code: str,
    truth: str = "",
    reason: str = "",
    workspace_id: str = "",
    llm_complete: Any | None = None,
) -> dict[str, Any]:
    """Generate a strict 5-field local patch JSON for one flagged issue."""
    code = (rule_code or "").strip()
    if code not in PATCH_ALLOWED_RULES:
        raise ApiError(
            f"unsupported rule_code for local patch: {code}",
            status_code=400,
            code="INVALID_PATCH_RULE",
        )
    needle = (match_text or "").strip()
    if not needle:
        raise ApiError(
            "match_text is required for local patch",
            status_code=400,
            code="MISSING_MATCH_TEXT",
        )

    window_text = extract_bounded_window(
        chapter_body,
        paragraph_index,
        needle,
        sentences_each_side=2,
    )
    prompt = build_patch_prompt(
        window_text=window_text,
        match_text=needle,
        truth=truth.strip(),
        rule_code=code,
        reason=reason.strip(),
    )

    settings = get_settings()
    if llm_complete is not None:
        raw_reply = await llm_complete(prompt)
        try:
            parsed = _parse_patch_json(raw_reply)
        except Exception as exc:
            logger.warning("local patch parse failed (rule=%s): %s", code, exc)
            parsed = {}
        replacement = str(parsed.get("replacement") or "").strip()
        out_reason = str(parsed.get("reason") or reason or code).strip()
        out_match = str(parsed.get("match_text") or needle).strip() or needle
    elif settings.llm_mock_mode:
        mocked = _mock_patch_reply(match_text=needle, rule_code=code, truth=truth)
        out_match = mocked["match_text"]
        replacement = mocked["replacement"]
        out_reason = mocked["reason"]
    else:
        from app.modules.llm_gateway.gateway import gateway

        try:
            raw_reply = await asyncio.wait_for(
                gateway.complete(
                    prompt,
                    timeout=_PATCH_TIMEOUT_SECONDS,
                    max_attempts=1,
                    reasoning_effort="low",
                    workspace_id=workspace_id,
                    trace_name="pipeline.local_patch",
                ),
                timeout=_PATCH_TIMEOUT_SECONDS + 5.0,
            )
            parsed = _parse_patch_json(raw_reply)
            replacement = str(parsed.get("replacement") or "").strip()
            out_reason = str(parsed.get("reason") or reason or code).strip()
            out_match = str(parsed.get("match_text") or needle).strip() or needle
        except Exception as exc:
            logger.warning(
                "local patch LLM failed (rule=%s): %s: %s",
                code,
                type(exc).__name__,
                exc,
            )
            out_match = needle
            replacement = ""
            out_reason = f"局部修订生成失败：{type(exc).__name__}"

    return {
        "paragraph_index": int(paragraph_index),
        "match_text": out_match,
        "replacement": replacement,
        "reason": out_reason,
        "rule_code": code,
    }
