"""P2-9 pre-publish batch de-AI-flavor audit, format normalization, and dual-pane diff.

Strict guarantees:
- Strictly READ-ONLY: never writes to chapters, fact_snapshots, or pending_confirmations.
- `scan_only` mode is 100% deterministic local rules (zero LLM cost).
- `deslop_rewrite` mode injects the book's `deslop_polish` skill (or explicit override)
  with PRIORITY_LOCK_HEADER, forwards workspace BYOK settings, and provides deterministic
  LLM_MOCK_MODE fallback.
"""

from __future__ import annotations

import asyncio
import json
import re
from typing import Any

from app.core.config import get_settings
from app.core.errors import ApiError, NotFoundError
from app.modules.pipeline.deslop import (
    DeslopHit,
    scan_deslop,
    scan_parallel_sentence_paragraphs,
)
from app.modules.skills.injector import PRIORITY_LOCK_HEADER, render_skill_slot_block
from app.modules.skills.parser import MAX_SLOT_CHARS
from app.modules.skills.service import (
    get_skill,
    load_book_writing_skills,
    resolve_effective_style_metrics,
)
from app.modules.skills.style_metrics import evaluate_style_drift
from app.repositories.base import StateStore

MAX_BATCH_AUDIT_CHAPTERS = 30

_CJK_CHAR = r"[\u4e00-\u9fff]"
_CJK_SPACE_RE = re.compile(rf"({_CJK_CHAR})[ \t]+({_CJK_CHAR})")
_ELLIPSIS_DOTS_RE = re.compile(r"\.{3,}|。{3,}")
_MULTI_DASH_RE = re.compile(r"(?<!-)-{2,}(?!-)")
_MULTI_EXCL_RE = re.compile(r"[!！]{2,}")
_MULTI_QUEST_RE = re.compile(r"[?？]{2,}")
_CHAPTER_PREFIX_RE = re.compile(r"^第\s*[0-9一二三四五六七八九十百千零〇]+\s*章[\s:：·\-—]*")
_ASCII_QUOTE_PAIR_RE = re.compile(r'"([^"\n]{1,200})"')

# Deterministic safe substitutions for scan_only preview & mock deslop_rewrite
_SAFE_RULE_SUBSTITUTIONS: tuple[tuple[str, str], ...] = (
    ("首先，必须明确的是，", ""),
    ("首先，必须明确的是", ""),
    ("从某种意义上来说，", ""),
    ("从某种意义上来说", ""),
    ("值得一提的是，", ""),
    ("值得一提的是", ""),
    ("空气仿佛凝固了", "屋内一时死寂"),
    ("空气仿佛凝固", "屋内一时死寂"),
    ("千言万语都显得苍白无力", "他一时说不出话"),
)

_MOCK_REWRITE_SUBSTITUTIONS: tuple[tuple[str, str], ...] = (
    *_SAFE_RULE_SUBSTITUTIONS,
    ("瞳孔猛地一缩", "目光骤然一紧"),
    ("瞳孔一缩", "目光一紧"),
    ("倒吸一口凉气", "呼吸一滞"),
    ("嘴角勾起一抹弧度", "冷笑一声"),
    ("嘴角勾起", "扯了扯嘴角"),
    ("深吸了一口气", "压下心火"),
    ("深吸一口气", "压下心火"),
    ("微微皱眉", "眉头一拧"),
    ("轻轻点头", "点点头"),
    ("眼底闪过一丝", "眼中掠过"),
    ("不由得", ""),
    ("缓缓", ""),
    ("微微", ""),
)


def _parse_json_obj(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return dict(raw)
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return dict(parsed) if isinstance(parsed, dict) else {}
        except ValueError:
            return {}
    return {}


def count_non_space_chars(text: str) -> int:
    return len("".join((text or "").split()))


def normalize_chapter_title(chapter_num: int, raw_title: str) -> str:
    clean = " ".join((raw_title or "").strip().split())
    stripped = _CHAPTER_PREFIX_RE.sub("", clean).strip()
    if stripped:
        return f"第{chapter_num}章 {stripped}"
    return f"第{chapter_num}章"


def normalize_paragraph_text(paragraph: str) -> str:
    """Clean whitespace & normalize Chinese web-novel punctuation on a single paragraph."""
    s = (paragraph or "").strip()
    if not s:
        return ""
    s = _CJK_SPACE_RE.sub(r"\1\2", s)
    s = _ELLIPSIS_DOTS_RE.sub("……", s)
    s = _MULTI_DASH_RE.sub("——", s)
    s = _MULTI_EXCL_RE.sub("！", s)
    s = _MULTI_QUEST_RE.sub("？", s)
    # Convert half-width punctuation adjacent to CJK characters
    s = re.sub(rf"({_CJK_CHAR}),", r"\1，", s)
    s = re.sub(rf"({_CJK_CHAR})!", r"\1！", s)
    s = re.sub(rf"({_CJK_CHAR})\?", r"\1？", s)
    s = re.sub(rf"({_CJK_CHAR});", r"\1；", s)
    s = re.sub(rf"({_CJK_CHAR}):", r"\1：", s)
    # Convert paired ASCII double quotes containing CJK text into Chinese quotes
    def _quote_sub(match: re.Match[str]) -> str:
        inner = match.group(1)
        if re.search(_CJK_CHAR, inner):
            return f"“{inner}”"
        return match.group(0)

    s = _ASCII_QUOTE_PAIR_RE.sub(_quote_sub, s)
    return s.strip()


def split_paragraphs(text: str) -> list[str]:
    normalized = (text or "").replace("\r\n", "\n").replace("\r", "\n")
    return [line.strip() for line in normalized.splitlines() if line.strip()]


def rule_clean_paragraph(paragraph: str, *, normalize_format: bool = True) -> str:
    """Apply conservative zero-LLM punctuation & high-confidence AI filler cleanup."""
    s = normalize_paragraph_text(paragraph) if normalize_format else (paragraph or "").strip()
    if not s:
        return ""
    for old, new in _SAFE_RULE_SUBSTITUTIONS:
        if old in s:
            s = s.replace(old, new)
    # Cap excessive em-dashes (>1) or ellipsis (>1) inside a single paragraph
    if s.count("——") >= 2:
        parts = s.split("——")
        s = parts[0] + "——" + "，".join(p.lstrip("，。") for p in parts[1:])
    if s.count("……") >= 2:
        parts = s.split("……")
        s = parts[0] + "……" + "。".join(p.lstrip("，。") for p in parts[1:])
    return s.strip()


def _mock_deslop_rewrite_paragraphs(
    paragraphs: list[str], *, normalize_format: bool = True
) -> list[str]:
    rewritten: list[str] = []
    for p in paragraphs:
        s = normalize_paragraph_text(p) if normalize_format else p.strip()
        for old, new in _MOCK_REWRITE_SUBSTITUTIONS:
            if old in s:
                s = s.replace(old, new)
        if "——" in s:
            s = s.replace("——", "，")
        if s.count("……") >= 2:
            s = s.replace("……", "。", s.count("……") - 1)
        rewritten.append(s.strip() or p.strip())
    return rewritten


async def _llm_deslop_rewrite_paragraphs(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    book_title: str,
    chapter_num: int,
    paragraphs: list[str],
    deslop_skill: dict[str, Any] | None,
    hits: list[DeslopHit],
    normalize_format: bool,
    resolved_llm: dict[str, Any] | None = None,
) -> list[str]:
    settings = get_settings()
    if settings.llm_mock_mode:
        return _mock_deslop_rewrite_paragraphs(paragraphs, normalize_format=normalize_format)

    from app.modules.llm_gateway.gateway import gateway
    from app.modules.llm_gateway.routing import resolve_workspace_llm_config

    route = resolved_llm or await resolve_workspace_llm_config(
        store,
        workspace_id=workspace_id,
        user_id=user_id,
        task_type="polish_climax",
    )
    api_key = route["api_key"]
    model = route["model"]
    api_base = route["api_base"]

    skill_block = ""
    if deslop_skill is not None:
        skill_block = render_skill_slot_block(
            deslop_skill, slot="deslop_polish", max_chars=MAX_SLOT_CHARS
        )

    hit_summary = "\n".join(
        f"- 第{h.paragraph_index + 1}段 [{h.rule}] {h.message}（命中：{h.match_text[:28]}）"
        for h in hits[:20]
    ) or "- 保持自然中文网文口语节奏，清理多余破折号/省略号与 AI 腔套词。"

    numbered_body = "\n".join(f"[{i}] {p}" for i, p in enumerate(paragraphs))
    system_prompt = (
        "你是网文发布前去 AI 味精修助手。请严格逐段精修，保持人物、地名、时间、道具、剧情事实与因果完全不变，"
        "不得擅自删减或新增情节，仅消除 AI 腔套话、翻译腔、破折号/省略号过密与标点杂乱。\n"
        "输出格式要求：严格保持与输入相同的段落数与 `[索引] 精修后段落` 逐行格式，不要输出任何额外说明或代码块。\n\n"
        f"{PRIORITY_LOCK_HEADER}"
    )
    user_prompt = (
        f"作品：《{book_title}》第 {chapter_num} 章\n"
        f"【重点消痕提示】\n{hit_summary}\n"
        + (f"\n{skill_block}\n" if skill_block else "")
        + f"\n【待精修原文（共 {len(paragraphs)} 段）】\n{numbered_body}"
    )

    try:
        raw_out = await asyncio.wait_for(
            gateway.complete(
                [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                model=model,
                api_key=api_key,
                api_base=api_base,
                timeout=90.0,
                max_attempts=2,
                workspace_id=workspace_id,
                trace_name="chapters.batch_deslop_rewrite",
            ),
            timeout=95.0,
        )
    except Exception as exc:
        raise ApiError(
            f"AI 消痕改写调用失败（第 {chapter_num} 章）：{type(exc).__name__}: {exc}",
            status_code=502,
            code="BATCH_DESLOP_LLM_FAILED",
        ) from exc

    parsed_map: dict[int, str] = {}
    fallback_lines: list[str] = []
    for line in (raw_out or "").splitlines():
        s = line.strip()
        if not s:
            continue
        m = re.match(r"^\[(\d+)\]\s*(.+)$", s)
        if m:
            parsed_map[int(m.group(1))] = m.group(2).strip()
        else:
            fallback_lines.append(s)

    result: list[str] = []
    for idx, orig in enumerate(paragraphs):
        candidate = parsed_map.get(idx)
        if not candidate and idx < len(fallback_lines) and not parsed_map:
            candidate = fallback_lines[idx]
        final_p = candidate or orig
        if normalize_format:
            final_p = normalize_paragraph_text(final_p)
        result.append(final_p.strip() or orig)
    return result


def build_paragraph_diffs(
    original_paragraphs: list[str],
    revised_paragraphs: list[str],
    hits: list[DeslopHit],
) -> list[dict[str, Any]]:
    hits_by_para: dict[int, list[dict[str, Any]]] = {}
    for h in hits:
        idx = max(0, int(h.paragraph_index))
        hits_by_para.setdefault(idx, []).append(
            {
                "rule": h.rule,
                "severity": h.severity,
                "message": h.message,
                "snippet": h.snippet,
                "match_text": h.match_text,
                "paragraph_index": idx,
            }
        )

    total = max(len(original_paragraphs), len(revised_paragraphs))
    rows: list[dict[str, Any]] = []
    for i in range(total):
        orig = original_paragraphs[i] if i < len(original_paragraphs) else ""
        rev = revised_paragraphs[i] if i < len(revised_paragraphs) else ""
        para_hits = hits_by_para.get(i, [])
        changed = orig != rev
        rows.append(
            {
                "paragraph_index": i,
                "original": orig,
                "revised": rev,
                "changed": changed,
                "hits": para_hits,
                "has_issues": changed or bool(para_hits),
            }
        )
    return rows


async def run_batch_deslop_audit(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    book_id: str,
    volume_id: str | None = None,
    chapter_ids: list[str] | None = None,
    mode: str = "scan_only",
    deslop_skill_id: str | None = None,
    skill_overrides: dict[str, str | None] | None = None,
    model_profile_id: str | None = None,
    normalize_format: bool = True,
) -> dict[str, Any]:
    """Run read-only pre-publish batch deslop audit & optional AI rewrite preview."""
    if mode not in ("scan_only", "deslop_rewrite"):
        raise ApiError(f"不支持的预审模式：{mode}", status_code=400, code="INVALID_AUDIT_MODE")

    book = await store.fetch_one(
        "SELECT id, title, version FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": workspace_id},
    )
    if book is None:
        raise NotFoundError("book not found")

    clean_ids = [str(cid).strip() for cid in (chapter_ids or []) if str(cid).strip()]
    if len(clean_ids) > MAX_BATCH_AUDIT_CHAPTERS:
        raise ApiError(
            f"单批预审最多支持 {MAX_BATCH_AUDIT_CHAPTERS} 章，当前选择了 {len(clean_ids)} 章",
            status_code=400,
            code="BATCH_AUDIT_LIMIT_EXCEEDED",
        )

    truncated = False
    selected_rows: list[dict[str, Any]] = []

    if clean_ids:
        all_rows = await store.fetch_all(
            "SELECT id, num, title, content, status, word_count, version "
            "FROM chapters WHERE workspace_id = :ws AND book_id = :book ORDER BY num ASC",
            {"ws": workspace_id, "book": book_id},
        )
        id_set = set(clean_ids)
        selected_rows = [dict(r) for r in all_rows if str(r["id"]) in id_set]
    elif volume_id:
        vol = await store.fetch_one(
            "SELECT id, title, chapter_start, chapter_end FROM book_volumes "
            "WHERE id = :vid AND book_id = :book AND workspace_id = :ws",
            {"vid": volume_id, "book": book_id, "ws": workspace_id},
        )
        if vol is None:
            raise NotFoundError("volume not found")
        vol_rows = await store.fetch_all(
            "SELECT id, num, title, content, status, word_count, version "
            "FROM chapters WHERE workspace_id = :ws AND book_id = :book "
            "AND num >= :s AND num <= :e ORDER BY num ASC",
            {
                "ws": workspace_id,
                "book": book_id,
                "s": int(vol["chapter_start"]),
                "e": int(vol["chapter_end"]),
            },
        )
        if len(vol_rows) > MAX_BATCH_AUDIT_CHAPTERS:
            truncated = True
            vol_rows = vol_rows[:MAX_BATCH_AUDIT_CHAPTERS]
        selected_rows = [dict(r) for r in vol_rows]
    else:
        all_rows = await store.fetch_all(
            "SELECT id, num, title, content, status, word_count, version "
            "FROM chapters WHERE workspace_id = :ws AND book_id = :book ORDER BY num ASC",
            {"ws": workspace_id, "book": book_id},
        )
        if len(all_rows) > MAX_BATCH_AUDIT_CHAPTERS:
            truncated = True
            all_rows = all_rows[:MAX_BATCH_AUDIT_CHAPTERS]
        selected_rows = [dict(r) for r in all_rows]

    if not selected_rows:
        raise ApiError("未找到可预审的章节", status_code=400, code="BATCH_AUDIT_NO_CHAPTERS")

    # Resolve deslop_polish writing_skill (explicit deslop_skill_id > skill_overrides > book mounted slot)
    mounted_skills = await load_book_writing_skills(
        store,
        workspace_id=workspace_id,
        book_id=book_id,
        skill_overrides=skill_overrides,
    )
    deslop_skill: dict[str, Any] | None = None
    if deslop_skill_id:
        deslop_skill = await get_skill(
            store, workspace_id=workspace_id, skill_id=deslop_skill_id
        )
    else:
        deslop_skill = mounted_skills.get("deslop_polish")

    eff_target, eff_source = await resolve_effective_style_metrics(
        store,
        workspace_id=workspace_id,
        book_id=book_id,
        mounted_skills=mounted_skills,
    )

    from app.modules.llm_gateway.routing import (
        public_llm_meta,
        resolve_workspace_llm_config,
    )

    resolved_llm = await resolve_workspace_llm_config(
        store,
        workspace_id=workspace_id,
        user_id=user_id,
        task_type="polish_climax",
        override_profile_id=model_profile_id,
    )

    book_title = str(book.get("title") or "")
    chapter_results: list[dict[str, Any]] = []
    total_orig_words = 0
    total_rev_words = 0
    total_deslop_hits = 0
    total_drift_warnings = 0
    total_changed_paragraphs = 0
    high_risk_chapters: list[int] = []

    for row in selected_rows:
        ch_num = int(row["num"])
        raw_title = str(row.get("title") or "")
        raw_content = str(row.get("content") or "")
        norm_title = normalize_chapter_title(ch_num, raw_title)

        orig_paragraphs = split_paragraphs(raw_content)
        hits: list[DeslopHit] = list(scan_deslop(raw_content))
        hits.extend(scan_parallel_sentence_paragraphs(raw_content, ratio_threshold=0.6))

        drift_report = evaluate_style_drift(
            raw_content, eff_target, source_label=eff_source
        )
        drift_warnings = list(drift_report.get("warnings") or []) if drift_report else []
        drift_status = (
            str(drift_report.get("status") or "ok") if drift_report else "unconfigured"
        )

        if mode == "deslop_rewrite":
            if orig_paragraphs:
                rev_paragraphs = await _llm_deslop_rewrite_paragraphs(
                    store,
                    workspace_id=workspace_id,
                    user_id=user_id,
                    book_title=book_title,
                    chapter_num=ch_num,
                    paragraphs=orig_paragraphs,
                    deslop_skill=deslop_skill,
                    hits=hits,
                    normalize_format=normalize_format,
                    resolved_llm=resolved_llm,
                )
            else:
                rev_paragraphs = []
        else:
            rev_paragraphs = [
                rule_clean_paragraph(p, normalize_format=normalize_format)
                for p in orig_paragraphs
            ]

        para_diffs = build_paragraph_diffs(orig_paragraphs, rev_paragraphs, hits)
        revised_content = "\n\n".join(rev_paragraphs)
        orig_wc = count_non_space_chars(raw_content)
        rev_wc = count_non_space_chars(revised_content)
        changed_count = sum(1 for d in para_diffs if d["changed"])
        review_req = sum(1 for h in hits if h.severity == "review_required")

        if review_req >= 2 or len(hits) >= 6 or (len(hits) >= 3 and len(drift_warnings) >= 2):
            risk_level = "high"
            high_risk_chapters.append(ch_num)
        elif len(hits) >= 2 or len(drift_warnings) >= 1:
            risk_level = "medium"
        else:
            risk_level = "low"

        total_orig_words += orig_wc
        total_rev_words += rev_wc
        total_deslop_hits += len(hits)
        total_drift_warnings += len(drift_warnings)
        total_changed_paragraphs += changed_count

        chapter_results.append(
            {
                "chapter_id": str(row["id"]),
                "chapter_num": ch_num,
                "title": raw_title,
                "normalized_title": norm_title,
                "version": int(row.get("version") or 1),
                "status": str(row.get("status") or "draft"),
                "original_word_count": orig_wc,
                "revised_word_count": rev_wc,
                "deslop_hit_count": len(hits),
                "review_required_count": review_req,
                "style_drift_status": drift_status,
                "style_drift_warnings": drift_warnings,
                "style_drift_report": drift_report,
                "changed_paragraph_count": changed_count,
                "risk_level": risk_level,
                "hits": [
                    {
                        "rule": h.rule,
                        "severity": h.severity,
                        "message": h.message,
                        "snippet": h.snippet,
                        "match_text": h.match_text,
                        "paragraph_index": int(h.paragraph_index),
                    }
                    for h in hits
                ],
                "paragraphs": para_diffs,
                "original_content": raw_content,
                "revised_content": revised_content,
            }
        )

    skill_info = (
        {
            "id": str(deslop_skill["id"]),
            "name": str(deslop_skill["name"]),
            "slot": str(deslop_skill["slot"]),
        }
        if deslop_skill is not None
        else None
    )

    return {
        "book_id": book_id,
        "book_title": book_title,
        "mode": mode,
        "normalize_format": normalize_format,
        "truncated": truncated,
        "max_batch_chapters": MAX_BATCH_AUDIT_CHAPTERS,
        "deslop_skill": skill_info,
        "style_target_source": eff_source,
        "style_target_label": eff_target.format_summary_label() if eff_target else "",
        "resolved_llm": public_llm_meta(resolved_llm),
        "persisted": False,
        "summary": {
            "chapter_count": len(chapter_results),
            "total_original_words": total_orig_words,
            "total_revised_words": total_rev_words,
            "total_deslop_hits": total_deslop_hits,
            "total_drift_warnings": total_drift_warnings,
            "total_changed_paragraphs": total_changed_paragraphs,
            "high_risk_chapters": high_risk_chapters,
        },
        "chapters": chapter_results,
    }
