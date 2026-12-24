"""Resync chapter 15-dim FactSnapshot and RAG lore_chunks from current edited prose."""

from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Any

from app.core.config import get_settings
from app.core.errors import ApiError, NotFoundError
from app.modules.ledger.models import FactSnapshot
from app.modules.ledger.pending import load_locked_keys, persist_locked_violations
from app.modules.ledger.reducer import (
    apply_changes_with_guards,
    derive_loop_actions,
    parse_changes,
    reconcile_oaths_and_tide_countdown,
)
from app.modules.ledger.service import load_snapshot, save_snapshot, sync_open_loops
from app.modules.rag.embedding import build_embedding
from app.modules.rag.service import index_document
from app.repositories.base import JobQueue, StateStore

logger = logging.getLogger(__name__)

_RESYNC_LLM_TIMEOUT_SECONDS = 75.0
_RESYNC_OUTER_TIMEOUT_SECONDS = 85.0


def _compact_previous_snapshot(previous_snapshot: FactSnapshot) -> str:
    """Compact previous snapshot summary to keep resync LLM prompt fast and bounded."""
    parts: list[str] = []
    if previous_snapshot.timeline:
        tl = previous_snapshot.timeline[-1]
        parts.append(f"时间：{tl.period}（{tl.elapsed}）{tl.event}")
    if previous_snapshot.location_states:
        locs = [
            f"{k}:{v.status}" if v.status else k
            for k, v in list(previous_snapshot.location_states.items())[:5]
        ]
        parts.append("地点：" + "；".join(locs))
    if previous_snapshot.character_states:
        chars = [
            f"{k}({v.realm or '未知'}|{(v.psychological or '')[:24]})"
            for k, v in list(previous_snapshot.character_states.items())[:8]
            if "{" not in k and '"' not in k
        ]
        parts.append("角色：" + "；".join(chars))
    if previous_snapshot.item_states:
        items = [f"{k}({v.holder})" for k, v in list(previous_snapshot.item_states.items())[:8]]
        parts.append("持有物：" + "、".join(items))
    if previous_snapshot.deadline_constraints:
        dls = [
            f"{k}:{v.due_at or v.status}"
            for k, v in list(previous_snapshot.deadline_constraints.items())[:6]
            if v.status == "active"
        ]
        if dls:
            parts.append("倒计时：" + "；".join(dls))
    return "\n".join(parts)[:1400] or "无前序快照"


def _build_resync_prompt(
    chapter_num: int,
    body: str,
    previous_snapshot: FactSnapshot,
) -> list[dict[str, str]]:
    prev_compact = _compact_previous_snapshot(previous_snapshot)
    return [
        {
            "role": "system",
            "content": (
                "你是长篇网文事实账本同步器。请对照上一章快照摘要和本章最新正文，"
                "快速提取本章真实发生的核心状态变更，仅输出极简合法 JSON 数组（不要解释，不要 Markdown 代码块）。\n"
                "每项含 `kind`：time_advance / location_state_change / location_feature / "
                "character_state_change / character_move / item_transfer / conflict_progress / "
                "plot_node / foreshadow_action / faction_state_change / secret_reveal / "
                "oath_constraint_change / deadline_constraint_change。\n"
                "要求：所有字符串字段填简洁中文短语（不要嵌套 JSON 对象）；至少覆盖时间推移、当前地点、"
                "在场核心角色境界/状态、关键持有物、以及 node_id='chapter_end_state' 的章末状态。"
            ),
        },
        {
            "role": "user",
            "content": (
                f"【第 {max(0, chapter_num - 1)} 章快照摘要】\n{prev_compact}\n\n"
                f"【第 {chapter_num} 章最新正文】\n{body[:4200]}"
            ),
        },
    ]


def _deterministic_mock_changes(
    chapter_num: int,
    body: str,
    previous_snapshot: FactSnapshot,
) -> list[dict[str, Any]]:
    """Zero-LLM deterministic change extraction for mock/test mode."""
    lines = [ln.strip() for ln in body.splitlines() if ln.strip()]
    tail_summary = (lines[-1] if lines else body.strip())[:80]
    changes: list[dict[str, Any]] = [
        {
            "kind": "time_advance",
            "chapter_num": chapter_num,
            "period": f"第{chapter_num}章修订同步",
            "elapsed": "约1小时",
            "event": tail_summary or f"第{chapter_num}章正文重同步",
        },
        {
            "kind": "plot_node",
            "node_id": "chapter_end_state",
            "summary": tail_summary or f"第{chapter_num}章结束",
            "keywords": [],
            "characters": list(previous_snapshot.character_states.keys())[:4],
            "storyline": "主线",
        },
    ]
    m_loc = re.search(r"(?:来到|回到|身处|位于|进入)([\u4e00-\u9fa5A-Za-z0-9]{2,14})", body)
    if m_loc:
        changes.append(
            {
                "kind": "location_state_change",
                "location_id": "当前地点",
                "status": m_loc.group(1),
                "trigger_event": f"第{chapter_num}章正文同步",
            }
        )
    return changes


async def resync_chapter_snapshot_and_rag(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    book_id: str,
    chapter_num: int,
    queue: JobQueue | None = None,
) -> dict[str, Any]:
    """Re-extract chapter 15-dim FactSnapshot from current prose and rebuild chapter RAG chunks."""
    chapter = await store.fetch_one(
        "SELECT id, content, title, created_by FROM chapters "
        "WHERE workspace_id = :ws AND book_id = :book AND num = :num",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )
    if chapter is None:
        raise NotFoundError("chapter not found")

    body = str(chapter.get("content") or "").strip()
    if not body:
        raise NotFoundError("chapter content is empty")

    previous = await load_snapshot(
        store,
        workspace_id=workspace_id,
        book_id=book_id,
        chapter_num=max(0, chapter_num - 1),
    )

    settings = get_settings()
    if settings.llm_mock_mode:
        raw_changes = _deterministic_mock_changes(chapter_num, body, previous)
        changes = parse_changes(json.dumps(raw_changes, ensure_ascii=False))
    else:
        from app.modules.llm_gateway.gateway import gateway

        try:
            raw_reply = await asyncio.wait_for(
                gateway.complete(
                    _build_resync_prompt(chapter_num, body, previous),
                    timeout=_RESYNC_LLM_TIMEOUT_SECONDS,
                    max_attempts=1,
                    reasoning_effort="low",
                    workspace_id=workspace_id,
                    trace_name="ledger.resync_snapshot",
                ),
                timeout=_RESYNC_OUTER_TIMEOUT_SECONDS,
            )
        except asyncio.TimeoutError as exc:
            logger.warning(
                "resync snapshot LLM timed out after %.0fs (book=%s ch=%d)",
                _RESYNC_OUTER_TIMEOUT_SECONDS,
                book_id,
                chapter_num,
            )
            raise ApiError(
                f"按正文提取 15 维快照超时（>{int(_RESYNC_OUTER_TIMEOUT_SECONDS)}s），上游模型响应过慢，请稍后重试。",
                status_code=504,
                code="RESYNC_LLM_TIMEOUT",
            ) from exc
        except Exception as exc:
            logger.warning(
                "resync snapshot LLM failed (book=%s ch=%d): %s: %s",
                book_id,
                chapter_num,
                type(exc).__name__,
                exc,
            )
            raise ApiError(
                f"按正文提取 15 维快照失败（{type(exc).__name__}：{exc}）",
                status_code=502,
                code="RESYNC_LLM_FAILED",
            ) from exc

        try:
            changes = parse_changes(raw_reply)
        except Exception as exc:
            logger.warning(
                "resync snapshot CHANGES parse failed (book=%s ch=%d len=%d preview=%r): %s",
                book_id,
                chapter_num,
                len(raw_reply),
                raw_reply[:200],
                exc,
            )
            raise ApiError(
                f"模型返回的快照变更格式异常，请重试（len={len(raw_reply)}，{exc}）",
                status_code=502,
                code="RESYNC_PARSE_FAILED",
            ) from exc

    locked_keys = await load_locked_keys(
        store, workspace_id=workspace_id, book_id=book_id
    )
    snapshot, locked_violations = apply_changes_with_guards(
        previous, changes, chapter_num=chapter_num, locked_keys=locked_keys
    )
    # Apply resync-specific body reconciliation (e.g. tide countdown sync & expired date pruning)
    snap_data = snapshot.model_dump(mode="json")
    reconcile_oaths_and_tide_countdown(snap_data, body_text=body, locked_keys=locked_keys)
    snapshot = FactSnapshot.model_validate(snap_data)
    pending_rows = []
    if locked_violations:
        pending_rows = await persist_locked_violations(
            store,
            workspace_id=workspace_id,
            user_id=user_id,
            book_id=book_id,
            chapter_num=chapter_num,
            source="resync",
            violations=locked_violations,
        )
    await save_snapshot(
        store,
        workspace_id=workspace_id,
        book_id=book_id,
        chapter_num=chapter_num,
        snapshot=snapshot,
        user_id=user_id,
    )
    await store.execute(
        "UPDATE fact_snapshots SET is_dirty = false, updated_at = now() "
        "WHERE workspace_id = :ws AND book_id = :book AND chapter_num = :num",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )

    loop_actions = derive_loop_actions(changes, chapter_num)
    if loop_actions:
        await sync_open_loops(
            store,
            workspace_id=workspace_id,
            book_id=book_id,
            user_id=user_id,
            actions=loop_actions,
        )

    # Clear stale chapter chunks immediately so outdated prose can never be retrieved by RAG.
    await store.execute(
        "DELETE FROM lore_chunks "
        "WHERE workspace_id = :ws AND book_id = :book AND chapter_num = :num "
        "AND COALESCE(metadata->>'source', '') <> 'lore_doc'",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )

    reindexed_count = 0
    rag_reindexed_async = False
    if queue is not None and not settings.llm_mock_mode:
        # Enqueue BGE-M3 embedding rebuild to ARQ Worker so HTTP response returns immediately.
        await queue.enqueue(
            "recompute_lore_chunks",
            {
                "workspace_id": workspace_id,
                "book_id": book_id,
                "user_id": str(chapter.get("created_by") or user_id),
                "chapter_num": chapter_num,
                "text": body,
            },
        )
        rag_reindexed_async = True
    else:
        try:
            embedder = build_embedding(force_mock=settings.llm_mock_mode)
            reindexed_chunks = await asyncio.wait_for(
                index_document(
                    store,
                    embedder,
                    workspace_id=workspace_id,
                    book_id=book_id,
                    user_id=str(chapter.get("created_by") or user_id),
                    text=body,
                    chapter_num=chapter_num,
                ),
                timeout=20.0,
            )
            reindexed_count = (
                len(reindexed_chunks)
                if isinstance(reindexed_chunks, list)
                else int(reindexed_chunks or 0)
            )
        except Exception as exc:
            logger.warning(
                "sync RAG reindex failed after snapshot resync (book=%s ch=%d): %s",
                book_id,
                chapter_num,
                exc,
            )

    # Mark downstream chapters dirty so author knows later snapshots may need reconciliation
    downstream_dirty = await store.execute(
        "UPDATE fact_snapshots SET is_dirty = true, version = version + 1 "
        "WHERE workspace_id = :ws AND book_id = :book AND chapter_num > :num AND is_dirty = false",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )

    snap_row = await store.fetch_one(
        "SELECT id, version, is_dirty, updated_at FROM fact_snapshots "
        "WHERE workspace_id = :ws AND book_id = :book AND chapter_num = :num",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )
    return {
        "book_id": book_id,
        "chapter_num": chapter_num,
        "version": int(snap_row["version"]) if snap_row else 1,
        "is_dirty": False,
        "facts": snapshot.model_dump(mode="json"),
        "changes_count": len(changes),
        "locked_violations_count": len(locked_violations),
        "pending_confirmation_ids": [str(r["id"]) for r in pending_rows],
        "reindexed_chunks": reindexed_count,
        "rag_reindexed_async": rag_reindexed_async,
        "downstream_dirty_count": downstream_dirty,
    }
