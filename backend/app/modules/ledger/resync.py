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
_BARE_ID_RE = re.compile(r"^(?:C|L|ITEM|FAC|N|F)\d+$", re.IGNORECASE)
_TIME_TOKEN_RE = re.compile(
    r"(?:凌晨|早上|清晨|上午|中午|下午|傍晚|晚上|深夜|夜里)?"
    r"(?:(?:[01]?\d|2[0-3])[:：][0-5]\d|"
    r"(?:二十[一二三]?|十[一二三四五六七八九]?|[零〇一二两三四五六七八九])点"
    r"(?:[二三四五]?十[一二三四五六七八九]?分?|一刻|三刻|整|半|[零〇][一二三四五六七八九]分?|[一二三四五六七八九]分?))"
)


def is_bare_entity_id(value: str | None) -> bool:
    """Return True if value looks like an internal bare ID (e.g. C5, L3, ITEM8, FAC1)."""
    return bool(_BARE_ID_RE.match((value or "").strip()))


def _filter_bare_id_changes(changes: list[Any]) -> tuple[list[Any], int]:
    """Drop entity/location/item changes whose primary identifier is a bare internal ID."""
    kept: list[Any] = []
    dropped = 0
    for ch in changes:
        kind = getattr(ch, "kind", "")
        if kind in ("location_state_change", "location_feature"):
            loc = str(getattr(ch, "location_id", "") or "")
            if is_bare_entity_id(loc):
                dropped += 1
                continue
        elif kind in ("character_state_change", "character_move"):
            cid = str(getattr(ch, "character_id", "") or "")
            if is_bare_entity_id(cid):
                dropped += 1
                continue
        elif kind == "item_transfer":
            iid = str(getattr(ch, "item_id", "") or "")
            if is_bare_entity_id(iid):
                dropped += 1
                continue
        elif kind == "faction_state_change":
            fid = str(getattr(ch, "faction_id", "") or "")
            if is_bare_entity_id(fid):
                dropped += 1
                continue
        elif kind == "plot_node":
            chars = list(getattr(ch, "characters", []) or [])
            clean_chars = [c for c in chars if not is_bare_entity_id(str(c))]
            if len(clean_chars) != len(chars):
                dropped += len(chars) - len(clean_chars)
                ch = ch.model_copy(update={"characters": clean_chars})
        kept.append(ch)
    return kept, dropped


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
            if not is_bare_entity_id(k)
        ]
        if locs:
            parts.append("地点：" + "；".join(locs))
    if previous_snapshot.character_states:
        chars = [
            f"{k}({v.realm or '未知'}|{(v.psychological or '')[:24]})"
            for k, v in list(previous_snapshot.character_states.items())[:8]
            if "{" not in k and '"' not in k and not is_bare_entity_id(k)
        ]
        if chars:
            parts.append("角色：" + "；".join(chars))
    if previous_snapshot.item_states:
        items = [
            f"{k}({v.holder})"
            for k, v in list(previous_snapshot.item_states.items())[:8]
            if not is_bare_entity_id(k)
        ]
        if items:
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
                "严格要求：\n"
                "1. 所有字符串字段填正文中的真实简洁中文短语（不要嵌套 JSON 对象）；\n"
                "2. **严禁使用内部裸编号占位符**（如 C5、C6、L3、L4、ITEM8、FAC1、N1、F1）作为角色名、地点名或道具名；\n"
                "3. 必须填写正文里的真实中文名（如「周野」「曹斌」「回收铺」「检漏仪」）；\n"
                "4. `time_advance.period` 必须写出正文中的真实时间锚点（如「十一点四十→十二点四十七」），禁止只写「第X章」；\n"
                "5. 至少覆盖时间推移、当前地点、在场核心角色境界/状态、关键持有物、以及 node_id='chapter_end_state' 的章末状态。"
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
    time_hits = _TIME_TOKEN_RE.findall(body)
    if len(time_hits) >= 2 and time_hits[0] != time_hits[-1]:
        period = f"{time_hits[0]}→{time_hits[-1]}"
    elif time_hits:
        period = time_hits[0]
    else:
        period = f"第{chapter_num}章修订同步"
    clean_prev_chars = [
        k for k in previous_snapshot.character_states.keys() if not is_bare_entity_id(k)
    ][:4]
    changes: list[dict[str, Any]] = [
        {
            "kind": "time_advance",
            "chapter_num": chapter_num,
            "period": period,
            "elapsed": "约1小时",
            "event": tail_summary or f"第{chapter_num}章正文重同步",
        },
        {
            "kind": "plot_node",
            "node_id": "chapter_end_state",
            "summary": tail_summary or f"第{chapter_num}章结束",
            "keywords": [],
            "characters": clean_prev_chars,
            "storyline": "主线",
        },
    ]
    m_loc = re.search(r"(?:来到|回到|身处|位于|进入)([\u4e00-\u9fa5A-Za-z0-9]{2,14})", body)
    if m_loc and not is_bare_entity_id(m_loc.group(1)):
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
    resolved_llm_meta: dict[str, Any] | None = None
    dropped_bare_ids = 0
    if settings.llm_mock_mode:
        raw_changes = _deterministic_mock_changes(chapter_num, body, previous)
        changes = parse_changes(json.dumps(raw_changes, ensure_ascii=False))
        changes, dropped_bare_ids = _filter_bare_id_changes(changes)
    else:
        from app.modules.llm_gateway.gateway import gateway
        from app.modules.llm_gateway.routing import (
            public_llm_meta,
            resolve_workspace_llm_config,
        )

        resolved_llm = await resolve_workspace_llm_config(
            store,
            workspace_id=workspace_id,
            user_id=user_id,
            task_type="draft_bulk",
        )
        resolved_llm_meta = public_llm_meta(resolved_llm)

        try:
            raw_reply = await asyncio.wait_for(
                gateway.complete(
                    _build_resync_prompt(chapter_num, body, previous),
                    model=resolved_llm.get("model"),
                    api_base=resolved_llm.get("api_base"),
                    api_key=resolved_llm.get("api_key"),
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
                f"按正文提取 15 维快照超时（>{int(_RESYNC_OUTER_TIMEOUT_SECONDS)}s），上游模型响应过慢，已保留原快照未覆盖。",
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
                f"按正文提取 15 维快照失败（{type(exc).__name__}：{exc}），已保留原快照未覆盖。",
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
                f"模型返回的快照变更格式异常，已保留原快照未覆盖，请重试（len={len(raw_reply)}，{exc}）",
                status_code=502,
                code="RESYNC_PARSE_FAILED",
            ) from exc

        changes, dropped_bare_ids = _filter_bare_id_changes(changes)
        if not changes:
            logger.warning(
                "resync snapshot rejected empty/placeholder-only changes (book=%s ch=%d dropped_bare_ids=%d)",
                book_id,
                chapter_num,
                dropped_bare_ids,
            )
            raise ApiError(
                "模型未提取出有效的中文状态变更（可能仅包含占位符或内部编号），已保留原快照未覆盖，请重试。",
                status_code=502,
                code="RESYNC_PLACEHOLDER_REJECTED",
            )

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
        "dropped_bare_ids": dropped_bare_ids,
        "resolved_llm": resolved_llm_meta,
        "locked_violations_count": len(locked_violations),
        "pending_confirmation_ids": [str(r["id"]) for r in pending_rows],
        "reindexed_chunks": reindexed_count,
        "rag_reindexed_async": rag_reindexed_async,
        "downstream_dirty_count": downstream_dirty,
    }
