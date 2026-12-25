"""P1-7 quantitative style metric ranges, parser, prompt directive & pure-rule drift checker.

Zero-LLM deterministic local computation. Never writes to pending_confirmations and
never blocks streaming drafts. When no style_metrics target is configured, helpers
return None / "" so unconfigured books preserve 100% original behavior.
"""

from __future__ import annotations

import json
import re
from typing import Any

from pydantic import BaseModel, Field, field_validator

_NON_SPACE_RE = re.compile(r"\S")
_DIALOGUE_RE = re.compile(r"[“\"「]([^”\"」\n]+)[”\"」]")
_SENTENCE_SPLIT_RE = re.compile(r"[。！？!?；;]+")
_RANGE_NUMS_RE = re.compile(r"(\d+(?:\.\d+)?)\s*%?")


class StyleMetricsTarget(BaseModel):
    """Optional quantitative style target ranges (kept deliberately compact to avoid overfitting)."""

    dialogue_ratio_range: list[float] | None = Field(default=None)
    avg_sentence_len_range: list[float] | None = Field(default=None)
    paragraph_len_range: list[float] | None = Field(default=None)
    banned_cliches: list[str] = Field(default_factory=list)
    max_em_dash_per_1k: float | None = Field(default=None, ge=0.0, le=100.0)

    @field_validator("dialogue_ratio_range")
    @classmethod
    def _val_dialogue_range(cls, value: list[float] | None) -> list[float] | None:
        if value is None:
            return None
        if len(value) != 2:
            raise ValueError("dialogue_ratio_range must contain exactly 2 numbers [min, max]")
        lo, hi = float(value[0]), float(value[1])
        # Allow callers passing 0..100 percentages gracefully
        if lo > 1.0 or hi > 1.0:
            lo, hi = lo / 100.0, hi / 100.0
        lo, hi = max(0.0, min(1.0, lo)), max(0.0, min(1.0, hi))
        if lo > hi:
            lo, hi = hi, lo
        return [round(lo, 3), round(hi, 3)]

    @field_validator("avg_sentence_len_range", "paragraph_len_range")
    @classmethod
    def _val_len_range(cls, value: list[float] | None) -> list[float] | None:
        if value is None:
            return None
        if len(value) != 2:
            raise ValueError("range must contain exactly 2 numbers [min, max]")
        lo, hi = max(1.0, float(value[0])), max(1.0, float(value[1]))
        if lo > hi:
            lo, hi = hi, lo
        return [round(lo, 1), round(hi, 1)]

    @field_validator("banned_cliches")
    @classmethod
    def _val_cliches(cls, value: list[str]) -> list[str]:
        return [str(v).strip() for v in value if str(v).strip()][:30]

    def is_empty(self) -> bool:
        return (
            self.dialogue_ratio_range is None
            and self.avg_sentence_len_range is None
            and self.paragraph_len_range is None
            and not self.banned_cliches
            and self.max_em_dash_per_1k is None
        )

    def format_summary_label(self) -> str:
        parts: list[str] = []
        if self.dialogue_ratio_range is not None:
            lo, hi = self.dialogue_ratio_range
            parts.append(f"对话 {round(lo * 100)}–{round(hi * 100)}%")
        if self.avg_sentence_len_range is not None:
            lo, hi = self.avg_sentence_len_range
            parts.append(f"均句 {lo:g}–{hi:g}字")
        if self.paragraph_len_range is not None:
            lo, hi = self.paragraph_len_range
            parts.append(f"段均 {lo:g}–{hi:g}字")
        if self.max_em_dash_per_1k is not None:
            parts.append(f"破折号≤{self.max_em_dash_per_1k:g}/千字")
        if self.banned_cliches:
            parts.append(f"禁口癖 {len(self.banned_cliches)}项")
        return " · ".join(parts)


def _parse_pair(raw: str | None) -> list[float] | None:
    if not raw:
        return None
    s = str(raw).strip()
    if s.startswith("["):
        try:
            arr = json.loads(s)
            if isinstance(arr, list) and len(arr) >= 2:
                return [float(arr[0]), float(arr[1])]
        except (ValueError, TypeError):
            pass
    nums = _RANGE_NUMS_RE.findall(s)
    if len(nums) >= 2:
        return [float(nums[0]), float(nums[1])]
    return None


def _parse_str_list(raw: str | None) -> list[str]:
    if not raw:
        return []
    s = str(raw).strip()
    if s.startswith("["):
        try:
            arr = json.loads(s)
            if isinstance(arr, list):
                return [str(x).strip() for x in arr if str(x).strip()]
        except ValueError:
            pass
    return [tok.strip() for tok in re.split(r"[,，、;；]+", s) if tok.strip()]


def parse_style_metrics_from_frontmatter(
    frontmatter: dict[str, str],
) -> StyleMetricsTarget | None:
    """Parse optional quantitative style ranges from SKILL.md YAML-like frontmatter."""
    if not frontmatter:
        return None
    payload: dict[str, Any] = {}
    d_range = _parse_pair(frontmatter.get("dialogue_ratio_range"))
    if d_range is not None:
        payload["dialogue_ratio_range"] = d_range
    s_range = _parse_pair(frontmatter.get("avg_sentence_len_range"))
    if s_range is not None:
        payload["avg_sentence_len_range"] = s_range
    p_range = _parse_pair(frontmatter.get("paragraph_len_range"))
    if p_range is not None:
        payload["paragraph_len_range"] = p_range
    cliches = _parse_str_list(frontmatter.get("banned_cliches"))
    if cliches:
        payload["banned_cliches"] = cliches
    raw_dash = frontmatter.get("max_em_dash_per_1k")
    if raw_dash:
        try:
            payload["max_em_dash_per_1k"] = float(str(raw_dash).strip())
        except ValueError:
            pass
    if not payload:
        return None
    target = StyleMetricsTarget.model_validate(payload)
    return None if target.is_empty() else target


def style_metrics_from_trend_profile(profile: Any) -> StyleMetricsTarget | None:
    """Derive lightweight quantitative style ranges from a bound TrendStyleProfile."""
    if profile is None:
        return None
    try:
        rhythm = profile.pacing_contract.chapter_rhythm
        min_d = float(rhythm.min_dialogue_ratio)
        max_p = float(rhythm.max_avg_paragraph_chars)
    except AttributeError:
        return None

    dialogue_lo = round(max(0.10, min_d), 2)
    dialogue_hi = round(min(0.65, max(dialogue_lo + 0.18, min_d + 0.22)), 2)
    para_lo = 25.0
    para_hi = round(max(50.0, max_p), 1)

    target = StyleMetricsTarget(
        dialogue_ratio_range=[dialogue_lo, dialogue_hi],
        paragraph_len_range=[para_lo, para_hi],
    )
    return None if target.is_empty() else target


def render_style_metrics_directive(
    target: StyleMetricsTarget | None,
    *,
    source_label: str = "",
) -> str:
    """Render a compact quantitative directive block (empty string if no target)."""
    if target is None or target.is_empty():
        return ""
    lines: list[str] = []
    if target.dialogue_ratio_range is not None:
        lo, hi = target.dialogue_ratio_range
        lines.append(f"- 对话占比控制在 {round(lo * 100)}%–{round(hi * 100)}% 之间")
    if target.avg_sentence_len_range is not None:
        lo, hi = target.avg_sentence_len_range
        lines.append(f"- 平均句长控制在 {lo:g}–{hi:g} 字之间（长短句自然交错）")
    if target.paragraph_len_range is not None:
        lo, hi = target.paragraph_len_range
        lines.append(f"- 平均段长控制在 {lo:g}–{hi:g} 字之间（适应移动端竖屏阅读）")
    if target.max_em_dash_per_1k is not None:
        lines.append(f"- 破折号（——）密度不超过 {target.max_em_dash_per_1k:g} 次 / 千字")
    if target.banned_cliches:
        lines.append(f"- 避免以下高频口癖：{'、'.join(target.banned_cliches[:15])}")
    if not lines:
        return ""
    src = f"（来源：{source_label}）" if source_label else ""
    return (
        f"【量化文风区间约束{src} · 优先级低于世界观与 15 维快照真值】\n"
        + "\n".join(lines)
    )


def compute_chapter_style_stats(text: str) -> dict[str, Any]:
    """Pure local quantitative prose stats (zero LLM cost)."""
    body = (text or "").strip()
    total_chars = len(_NON_SPACE_RE.findall(body))
    paragraphs = [p.strip() for p in re.split(r"\n+", body) if p.strip()]
    para_count = len(paragraphs)
    avg_para_chars = round(total_chars / para_count, 1) if para_count else 0.0

    dialogue_chars = sum(
        len(_NON_SPACE_RE.findall(m)) for m in _DIALOGUE_RE.findall(body)
    )
    dialogue_ratio = (
        round(min(1.0, dialogue_chars / max(1, total_chars)), 4) if total_chars else 0.0
    )

    sentences = [
        s.strip()
        for s in _SENTENCE_SPLIT_RE.split(body.replace("\n", " "))
        if len(_NON_SPACE_RE.findall(s)) >= 2
    ]
    sentence_count = len(sentences)
    sent_chars = sum(len(_NON_SPACE_RE.findall(s)) for s in sentences)
    avg_sentence_len = round(sent_chars / sentence_count, 1) if sentence_count else 0.0

    em_dash_count = body.count("——")
    em_dash_per_1k = (
        round(em_dash_count * 1000.0 / max(1, total_chars), 2) if total_chars else 0.0
    )

    return {
        "char_count": total_chars,
        "paragraph_count": para_count,
        "avg_paragraph_chars": avg_para_chars,
        "sentence_count": sentence_count,
        "avg_sentence_len": avg_sentence_len,
        "dialogue_ratio": dialogue_ratio,
        "em_dash_count": em_dash_count,
        "em_dash_per_1k": em_dash_per_1k,
    }


def evaluate_style_drift(
    text: str,
    target: StyleMetricsTarget | None,
    *,
    source_label: str = "",
) -> dict[str, Any] | None:
    """Compare measured chapter metrics against target ranges and emit non-blocking style_drift warnings.

    NEVER writes to pending_confirmations. Returns None when no target is active.
    """
    if target is None or target.is_empty():
        return None

    measured = compute_chapter_style_stats(text)
    if measured["char_count"] < 100:
        return {
            "status": "ok",
            "source": source_label,
            "target": target.model_dump(),
            "target_label": target.format_summary_label(),
            "measured": measured,
            "checks": [],
            "warnings": [],
        }

    checks: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []

    if target.dialogue_ratio_range is not None:
        lo, hi = target.dialogue_ratio_range
        actual = float(measured["dialogue_ratio"])
        ok = lo <= actual <= hi
        checks.append(
            {
                "metric": "dialogue_ratio",
                "label": "对话比",
                "actual": actual,
                "target_range": [lo, hi],
                "passed": ok,
            }
        )
        if not ok:
            direction = "偏低" if actual < lo else "偏高"
            suggestion = "适当增加角色交锋台词" if actual < lo else "适当收束台词，补充动作与环境锚点"
            warnings.append(
                {
                    "rule": "style_drift",
                    "severity": "warning",
                    "scope": "chapter",
                    "paragraph_index": -1,
                    "metric": "dialogue_ratio",
                    "actual": actual,
                    "target_range": [lo, hi],
                    "message": (
                        f"文风偏离（对话比{direction}）：实测 {round(actual * 100, 1)}% "
                        f"vs 目标 {round(lo * 100)}%–{round(hi * 100)}%（建议：{suggestion}）"
                    ),
                    "suggestion": suggestion,
                }
            )

    if target.avg_sentence_len_range is not None:
        lo, hi = target.avg_sentence_len_range
        actual = float(measured["avg_sentence_len"])
        ok = lo <= actual <= hi
        checks.append(
            {
                "metric": "avg_sentence_len",
                "label": "均句长",
                "actual": actual,
                "target_range": [lo, hi],
                "passed": ok,
            }
        )
        if not ok:
            direction = "偏短" if actual < lo else "偏长"
            suggestion = "合并过碎短句，增强画面连贯度" if actual < lo else "拆分长复合句，加快节奏"
            warnings.append(
                {
                    "rule": "style_drift",
                    "severity": "warning",
                    "scope": "chapter",
                    "paragraph_index": -1,
                    "metric": "avg_sentence_len",
                    "actual": actual,
                    "target_range": [lo, hi],
                    "message": (
                        f"文风偏离（均句长{direction}）：实测 {actual:.1f} 字 "
                        f"vs 目标 {lo:g}–{hi:g} 字（建议：{suggestion}）"
                    ),
                    "suggestion": suggestion,
                }
            )

    if target.paragraph_len_range is not None:
        lo, hi = target.paragraph_len_range
        actual = float(measured["avg_paragraph_chars"])
        ok = lo <= actual <= hi
        checks.append(
            {
                "metric": "avg_paragraph_chars",
                "label": "段均字",
                "actual": actual,
                "target_range": [lo, hi],
                "passed": ok,
            }
        )
        if not ok:
            direction = "偏碎" if actual < lo else "偏长"
            suggestion = "适当合并同镜头短段" if actual < lo else "按镜头/台词拆分长段"
            warnings.append(
                {
                    "rule": "style_drift",
                    "severity": "warning",
                    "scope": "chapter",
                    "paragraph_index": -1,
                    "metric": "avg_paragraph_chars",
                    "actual": actual,
                    "target_range": [lo, hi],
                    "message": (
                        f"文风偏离（段均字{direction}）：实测 {actual:.1f} 字 "
                        f"vs 目标 {lo:g}–{hi:g} 字（建议：{suggestion}）"
                    ),
                    "suggestion": suggestion,
                }
            )

    if target.max_em_dash_per_1k is not None:
        actual = float(measured["em_dash_per_1k"])
        ok = actual <= target.max_em_dash_per_1k
        checks.append(
            {
                "metric": "em_dash_per_1k",
                "label": "破折号密度",
                "actual": actual,
                "target_range": [0.0, target.max_em_dash_per_1k],
                "passed": ok,
            }
        )
        if not ok:
            warnings.append(
                {
                    "rule": "style_drift",
                    "severity": "warning",
                    "scope": "chapter",
                    "paragraph_index": -1,
                    "metric": "em_dash_per_1k",
                    "actual": actual,
                    "target_range": [0.0, target.max_em_dash_per_1k],
                    "message": (
                        f"文风偏离（破折号过密）：实测 {actual:.2f}/千字 "
                        f"vs 上限 {target.max_em_dash_per_1k:g}/千字（建议：改用逗号或句号断句）"
                    ),
                    "suggestion": "改用逗号或句号断句",
                }
            )

    if target.banned_cliches:
        hit_terms = [
            f"{term}({text.count(term)})"
            for term in target.banned_cliches
            if term and text.count(term) > 0
        ]
        ok = not hit_terms
        checks.append(
            {
                "metric": "banned_cliches",
                "label": "Skill禁口癖",
                "actual": len(hit_terms),
                "target_range": [0, 0],
                "passed": ok,
            }
        )
        if hit_terms:
            warnings.append(
                {
                    "rule": "style_drift",
                    "severity": "warning",
                    "scope": "chapter",
                    "paragraph_index": -1,
                    "metric": "banned_cliches",
                    "actual": len(hit_terms),
                    "target_range": [0, 0],
                    "message": f"文风偏离（命中 Skill 禁口癖）：{'、'.join(hit_terms[:6])}",
                    "suggestion": "替换为具体动作或角色口语",
                }
            )

    return {
        "status": "drift" if warnings else "ok",
        "source": source_label,
        "target": target.model_dump(),
        "target_label": target.format_summary_label(),
        "measured": measured,
        "checks": checks,
        "warnings": warnings,
    }
