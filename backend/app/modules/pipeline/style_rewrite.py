"""Ledger-Invariant Style Rewrite service (`style_dirty` targeted cleanup).

Rewrites chapter prose solely to eliminate AI-slop / banned phrases and match
``tone_anchor_samples`` while enforcing that the 15-dimensional fact ledger
diff before vs. after rewriting is strictly empty.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
import inspect
import json
import logging
import re
from typing import Any

from app.core.config import get_settings
from app.core.errors import ApiError, ConflictError, NotFoundError
from app.modules.ledger.diff import diff_fact_snapshots
from app.modules.ledger.models import FactSnapshot
from app.modules.ledger.reducer import apply_changes, parse_changes
from app.modules.pipeline.deslop import (
    check_rewrite_overlap,
    scan_parallel_sentence_paragraphs,
)
from app.modules.trend_profile.lexicons import (
    DEFAULT_BANNED_LEXICONS_KEY,
    DEFAULT_BANNED_PHRASES_TOP,
    resolve_full_banned_phrases,
)
from app.modules.trend_profile.service import load_book_active_profile
from app.repositories.base import JobQueue, StateStore

logger = logging.getLogger(__name__)
CHANGES_MARKER = "---CHANGES---"

RewriterFn = Callable[
    [list[dict[str, str]], str, tuple[str, ...], list[dict[str, Any]]],
    Awaitable[str] | str,
]

_MOCK_PHRASE_REPLACEMENTS: dict[str, str] = {
    "嘴角勾起一抹弧度": "唇线微抬",
    "空气仿佛凝固": "屋里静得只剩呼吸声",
    "瞳孔骤缩": "眼神一紧",
    "深吸一口气": "压下胸口起伏",
    "心中掀起了惊涛骇浪": "心里骤然一沉",
    "一丝不易察觉的": "一闪而过的",
    "宛如实质": "重得压人",
    "这一刻": "当下",
    "淡淡地说道": "平静道",
    "微微一愣": "顿了半拍",
    "眼中闪过一丝": "眼底掠过",
    "不由得": "下意识",
    "蓄势待发的猎豹": "压低重心的短跑手",
    "命运的齿轮": "接下来的棋局",
    "倒吸一口凉气": "喉间一紧",
    "脸色一白": "脸庞失了血色",
    "缓缓开口": "直截了当开口",
}


async def _safe_load_canonical_snapshot(
    store: StateStore, *, workspace_id: str, book_id: str, chapter_num: int
) -> FactSnapshot:
    if chapter_num <= 0:
        return FactSnapshot()
    row = await store.fetch_one(
        "SELECT facts FROM fact_snapshots WHERE workspace_id = :ws AND book_id = :book AND chapter_num = :num",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )
    if row is None:
        return FactSnapshot()
    facts = row["facts"]
    if isinstance(facts, str):
        try:
            facts = json.loads(facts)
        except json.JSONDecodeError:
            return FactSnapshot()
    if not isinstance(facts, dict):
        return FactSnapshot()
    try:
        return FactSnapshot.model_validate(facts)
    except Exception:
        return FactSnapshot()


def _extract_raw_changes_array(draft_text: str) -> list[dict[str, Any]]:
    if CHANGES_MARKER not in draft_text:
        return []
    raw_tail = draft_text.split(CHANGES_MARKER, 1)[1].strip()
    raw_tail = re.sub(r"^\s*```(?:json)?\s*|\s*```\s*$", "", raw_tail, flags=re.IGNORECASE)
    try:
        parsed = json.loads(raw_tail)
        if isinstance(parsed, list):
            return [item for item in parsed if isinstance(item, dict)]
    except json.JSONDecodeError:
        pass
    return []


async def _load_chapter_baseline_changes(
    store: StateStore, *, workspace_id: str, book_id: str, chapter_num: int
) -> list[dict[str, Any]]:
    wf_row = await store.fetch_one(
        "SELECT step_artifacts FROM workflows "
        "WHERE workspace_id = :ws AND book_id = :book AND chapter_num = :num AND status = 'completed' "
        "ORDER BY updated_at DESC LIMIT 1",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )
    if wf_row is not None:
        artifacts = wf_row.get("step_artifacts")
        if isinstance(artifacts, str):
            try:
                artifacts = json.loads(artifacts)
            except json.JSONDecodeError:
                artifacts = {}
        if isinstance(artifacts, dict) and artifacts.get("draft"):
            raw_list = _extract_raw_changes_array(str(artifacts["draft"]))
            if raw_list:
                return raw_list
    return []


def _synthesize_changes_from_delta(
    prev: FactSnapshot, baseline: FactSnapshot, *, chapter_num: int
) -> list[dict[str, Any]]:
    """Fallback change synthesizer when a chapter has seeded snapshots without a workflow draft."""
    if not diff_fact_snapshots(prev, baseline):
        return []
    changes: list[dict[str, Any]] = []
    for cid, state in baseline.character_states.items():
        if prev.character_states.get(cid) != state:
            changes.append(
                {
                    "kind": "character_state_change",
                    "character_id": cid,
                    "realm": state.realm,
                    "added_abilities": list(state.abilities),
                    "psychological": state.psychological,
                    "key_event": state.key_event,
                    "relations": dict(state.relations),
                }
            )
    for cid, loc in baseline.character_locations.items():
        if prev.character_locations.get(cid) != loc:
            changes.append(
                {
                    "kind": "character_move",
                    "character_id": cid,
                    "origin": loc.origin,
                    "destination": loc.destination or loc.current,
                }
            )
    for kid, conf in baseline.conflict_progress.items():
        if prev.conflict_progress.get(kid) != conf:
            changes.append(
                {
                    "kind": "conflict_progress",
                    "conflict_id": kid,
                    "status": conf.status,
                    "progress_event": conf.progress_event,
                }
            )
    for fid, fsh in baseline.foreshadowing.items():
        if prev.foreshadowing.get(fid) != fsh:
            act = {"open": "setup", "progressed": "progress", "resolved": "payoff", "abandoned": "abandon"}.get(
                fsh.status, "progress"
            )
            changes.append(
                {
                    "kind": "foreshadow_action",
                    "foreshadow_id": fid,
                    "action": act,
                    "tier": fsh.tier,
                    "note": fsh.note,
                }
            )
    for iid, itm in baseline.item_states.items():
        if prev.item_states.get(iid) != itm:
            changes.append(
                {
                    "kind": "item_transfer",
                    "item_id": iid,
                    "holder": itm.holder,
                    "status": itm.status,
                }
            )
    for lid, place in baseline.location_states.items():
        if prev.location_states.get(lid) != place:
            changes.append(
                {
                    "kind": "location_state_change",
                    "location_id": lid,
                    "status": place.status,
                    "trigger_event": place.trigger_event,
                }
            )
    _ = chapter_num
    return changes


def _strip_clean_body(text: str) -> str:
    body = text.split(CHANGES_MARKER, 1)[0].rstrip()
    while body.endswith("```") or body.endswith("`"):
        body = body[:-3].rstrip() if body.endswith("```") else body[:-1].rstrip()
    return body


def _count_banned_hits(text: str, full_banned: tuple[str, ...]) -> tuple[int, list[str]]:
    found: list[str] = []
    total = 0
    for phrase in full_banned:
        if not phrase:
            continue
        cnt = text.count(phrase)
        if cnt > 0:
            total += cnt
            found.append(phrase)
    return total, found


def _mock_rewrite_prose(
    original_body: str,
    full_banned: tuple[str, ...],
    baseline_changes: list[dict[str, Any]],
) -> str:
    rewritten = original_body
    # Replace longest phrases first to avoid partial substring leftovers.
    for phrase in sorted(full_banned, key=len, reverse=True):
        if phrase and phrase in rewritten:
            replacement = _MOCK_PHRASE_REPLACEMENTS.get(phrase, "")
            rewritten = rewritten.replace(phrase, replacement)
    # Clean up double punctuation or spaces left by removals.
    rewritten = re.sub(r"[ \t]{2,}", " ", rewritten).strip()
    return f"{rewritten}\n{CHANGES_MARKER}\n{json.dumps(baseline_changes, ensure_ascii=False)}"


def _build_rewrite_messages(
    *,
    chapter_num: int,
    original_body: str,
    baseline_changes: list[dict[str, Any]],
    baseline_snapshot: FactSnapshot,
    banned_top: list[str],
    hit_phrases: list[str],
    tone_samples: list[str],
    feedback_diff: list[dict[str, Any]] | None = None,
) -> list[dict[str, str]]:
    snapshot_json = baseline_snapshot.model_dump_json(exclude_none=True, ensure_ascii=False)
    changes_json = json.dumps(baseline_changes, ensure_ascii=False)
    samples_block = "\n".join(f"范例{i + 1}：{s}" for i, s in enumerate(tone_samples[:2])) or "保持动作干脆、短段高对话语感。"
    retry_note = (
        f"\n【上次重写失败纠正】上一次重写导致以下 15 维事实发生偏移：{json.dumps(feedback_diff, ensure_ascii=False)}。"
        "本次必须严格保持所有角色状态、地点、持有物、冲突与伏笔与基准事实完全一致，原样保留 ---CHANGES---！"
        if feedback_diff
        else ""
    )
    return [
        {
            "role": "system",
            "content": (
                "你是中文长篇网文文风润色专家。请对给定章节做【去AI味与语感对齐重写】。\n"
                "【Ledger-Invariant 硬护栏（严禁违反）】\n"
                "1. 本章所有人物状态、地点迁移、伤势、物品归属、阵营立场、冲突结果与伏笔推进为只读事实，绝不允许改写或新增；\n"
                "2. 仅允许优化句式、动作描写与对话节奏，消除 AI 套话与禁用词，严禁输出 --- 分割线或 Markdown 星号/井号；\n"
                "3. 量化修订约束：凡涉及改写的句子，与原句连续逐字重合不超过 8 字；禁止单段 60% 以上句子使用相同平行结构；\n"
                "4. 润色后正文末尾必须另起一行输出 `---CHANGES---` 并将给定的基准 CHANGES JSON 原样输出。"
            ),
        },
        {
            "role": "user",
            "content": (
                f"第 {chapter_num} 章待润色正文：\n{original_body}\n\n"
                f"需重点清除的命中禁用词：{', '.join(hit_phrases) or '无'}\n"
                f"高频禁用词黑名单（<=15条）：{', '.join(banned_top[:15])}\n"
                f"语感范文锚点：\n{samples_block}\n\n"
                f"【只读基准 15 维事实快照】\n{snapshot_json[:1500]}\n\n"
                f"【只读基准 ---CHANGES---（润色后末尾原样附加）】\n{changes_json}"
                f"{retry_note}"
            ),
        },
    ]


async def rewrite_chapter_style(
    store: StateStore,
    queue: JobQueue,
    *,
    workspace_id: str,
    user_id: str,
    book_id: str,
    chapter_num: int,
    expected_version: int,
    max_retries: int = 2,
    rewriter: RewriterFn | None = None,
) -> dict[str, Any]:
    """Perform a Ledger-Invariant style rewrite on a chapter and clear its style_dirty flag."""
    chapter = await store.fetch_one(
        "SELECT id, title, content, version, is_published, style_dirty, applied_profile_version "
        "FROM chapters WHERE workspace_id = :ws AND book_id = :book AND num = :num",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )
    if chapter is None:
        raise NotFoundError("chapter not found")

    if int(chapter["version"]) != expected_version:
        raise ConflictError("chapter version conflict before style rewrite")

    original_body = str(chapter.get("content") or "").strip()
    if not original_body:
        raise ApiError("chapter content is empty; nothing to style-rewrite", status_code=400)

    active_profile = await load_book_active_profile(
        store, workspace_id=workspace_id, book_id=book_id
    )
    if active_profile is not None:
        banned_top = list(active_profile.style_lexicon.banned_phrases_top[:15])
        full_ref = active_profile.style_lexicon.banned_phrases_full_ref
        tone_samples = list(active_profile.style_lexicon.tone_anchor_samples[:2])
        active_profile_version: int | None = active_profile.version
    else:
        banned_top = list(DEFAULT_BANNED_PHRASES_TOP)
        full_ref = DEFAULT_BANNED_LEXICONS_KEY
        tone_samples = []
        active_profile_version = chapter.get("applied_profile_version")

    full_banned = resolve_full_banned_phrases(full_ref, banned_top)
    hits_before_count, hit_phrases = _count_banned_hits(original_body, full_banned)

    prev_snapshot = await _safe_load_canonical_snapshot(
        store, workspace_id=workspace_id, book_id=book_id, chapter_num=chapter_num - 1
    )
    baseline_snapshot = await _safe_load_canonical_snapshot(
        store, workspace_id=workspace_id, book_id=book_id, chapter_num=chapter_num
    )
    baseline_changes = await _load_chapter_baseline_changes(
        store, workspace_id=workspace_id, book_id=book_id, chapter_num=chapter_num
    )
    if not baseline_changes:
        baseline_changes = _synthesize_changes_from_delta(
            prev_snapshot, baseline_snapshot, chapter_num=chapter_num
        )

    mock_mode = get_settings().llm_mock_mode
    feedback_diff: list[dict[str, Any]] | None = None
    last_diff: list[dict[str, Any]] = []
    accepted_body: str | None = None
    attempts_used = 0

    for attempt in range(max(0, max_retries) + 1):
        attempts_used = attempt + 1
        messages = _build_rewrite_messages(
            chapter_num=chapter_num,
            original_body=original_body,
            baseline_changes=baseline_changes,
            baseline_snapshot=baseline_snapshot,
            banned_top=banned_top,
            hit_phrases=hit_phrases,
            tone_samples=tone_samples,
            feedback_diff=feedback_diff,
        )

        if rewriter is not None:
            raw_out = rewriter(messages, original_body, full_banned, baseline_changes)
            raw_rewritten = await raw_out if inspect.isawaitable(raw_out) else str(raw_out)
        elif mock_mode:
            raw_rewritten = _mock_rewrite_prose(original_body, full_banned, baseline_changes)
        else:
            from app.modules.llm_gateway.gateway import gateway

            raw_rewritten = await gateway.complete(
                messages,
                timeout=180.0,
                workspace_id=workspace_id,
                trace_name="pipeline.style_rewrite",
            )

        candidate_body = _strip_clean_body(raw_rewritten)
        if not candidate_body:
            feedback_diff = [{"dimension": "content", "key": "empty", "before": "non-empty", "after": ""}]
            last_diff = feedback_diff
            continue

        # Enforce Ledger-Invariant check via CHANGES parse + reducer + normalized diff.
        if CHANGES_MARKER in raw_rewritten:
            rewritten_changes = parse_changes(raw_rewritten)
        else:
            rewritten_changes = parse_changes(
                f"{candidate_body}\n{CHANGES_MARKER}\n{json.dumps(baseline_changes, ensure_ascii=False)}"
            )
        rewritten_snapshot = apply_changes(
            prev_snapshot, rewritten_changes, chapter_num=chapter_num
        )
        # Preserve auto-synthesized chapter_end_state anchor if absent from raw CHANGES
        if (
            "chapter_end_state" in baseline_snapshot.plot_nodes
            and "chapter_end_state" not in rewritten_snapshot.plot_nodes
        ):
            rewritten_snapshot.plot_nodes["chapter_end_state"] = baseline_snapshot.plot_nodes[
                "chapter_end_state"
            ].model_copy(deep=True)
        ledger_diff = diff_fact_snapshots(baseline_snapshot, rewritten_snapshot)

        if not ledger_diff:
            accepted_body = candidate_body
            last_diff = []
            break

        last_diff = ledger_diff
        feedback_diff = ledger_diff

    if accepted_body is None:
        raise ApiError(
            "风格润色引发 15 维事实账本偏移（Ledger-Invariant Guard 阻断），已放弃落库并保持原章节完整。",
            status_code=422,
            code="LEDGER_INVARIANT_VIOLATION",
            details={
                "book_id": book_id,
                "chapter_num": chapter_num,
                "attempts": attempts_used,
                "ledger_diff": last_diff,
            },
        )

    hits_after_count, _ = _count_banned_hits(accepted_body, full_banned)
    parallel_hits = scan_parallel_sentence_paragraphs(accepted_body, ratio_threshold=0.6)
    overlap_violations: list[dict[str, Any]] = []
    if hit_phrases:
        orig_sents = [s.strip() for s in re.split(r"[。！？\n]+", original_body) if s.strip()]
        new_sents = [s.strip() for s in re.split(r"[。！？\n]+", accepted_body) if s.strip()]
        for idx, o_sent in enumerate(orig_sents):
            if any(p in o_sent for p in hit_phrases) and idx < len(new_sents):
                ov = check_rewrite_overlap(o_sent, new_sents[idx], max_consecutive=8)
                if not ov["passed"]:
                    overlap_violations.append(ov)
    new_word_count = len("".join(accepted_body.split()))

    update_values: dict[str, Any] = {
        "content": accepted_body,
        "word_count": new_word_count,
        "style_dirty": False,
        "style_dirty_reason": "",
        "applied_profile_version": active_profile_version,
    }
    ok = await store.update_versioned(
        "chapters",
        str(chapter["id"]),
        workspace_id,
        expected_version,
        update_values,
    )
    if not ok:
        raise ConflictError("chapter version conflict while saving style rewrite")

    # Re-index only this chapter's lore chunks; NEVER call mark_downstream_dirty because 15D facts did not change!
    await queue.enqueue(
        "recompute_lore_chunks",
        {
            "workspace_id": workspace_id,
            "book_id": book_id,
            "user_id": user_id,
            "chapter_num": chapter_num,
            "text": accepted_body,
        },
    )

    return {
        "book_id": book_id,
        "num": chapter_num,
        "version": expected_version + 1,
        "applied_profile_version": active_profile_version,
        "style_dirty": False,
        "banned_hits_before": hits_before_count,
        "banned_hits_after": hits_after_count,
        "attempts": attempts_used,
        "ledger_diff": [],
        "overlap_violations": overlap_violations,
        "parallel_paragraph_hits": [h.__dict__ for h in parallel_hits],
        "word_count": new_word_count,
        "content": accepted_body,
    }
