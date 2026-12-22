"""Resync chapter 15-dim FactSnapshot and RAG lore_chunks from current edited prose."""

from __future__ import annotations

import json
import re
from typing import Any

from app.core.config import get_settings
from app.core.errors import NotFoundError
from app.modules.ledger.models import FactSnapshot
from app.modules.ledger.reducer import apply_changes, derive_loop_actions, parse_changes
from app.modules.ledger.service import load_snapshot, save_snapshot, sync_open_loops
from app.modules.rag.embedding import build_embedding
from app.modules.rag.service import index_document
from app.repositories.base import StateStore


def _build_resync_prompt(
    chapter_num: int,
    body: str,
    previous_snapshot: FactSnapshot,
) -> list[dict[str, str]]:
    prev_json = previous_snapshot.model_dump_json(exclude_none=True, ensure_ascii=False)[:3000]
    return [
        {
            "role": "system",
            "content": (
                "你是长篇网文事实账本同步器。请对照上一章15维快照和本章最新定稿正文，"
                "提取本章所有真实发生的状态变更，仅输出合法 JSON 数组（不要解释，不要 Markdown 代码块）。\n"
                "每项必须包含 `kind`，可选值：character_state_change / conflict_progress / plot_node / "
                "foreshadow_action / location_state_change / location_feature / faction_state_change / "
                "time_advance / character_move / item_transfer / secret_reveal / "
                "oath_constraint_change / deadline_constraint_change。\n"
                "务必提取：本章时间推移(time_advance)、当前地点(location_state_change)、"
                "在场角色状态与境界(character_state_change)、核心持有物(item_transfer)、"
                "章末状态节点(plot_node, node_id='chapter_end_state')、以及新埋设或已回收的伏笔/倒计时。"
            ),
        },
        {
            "role": "user",
            "content": (
                f"【第 {max(0, chapter_num - 1)} 章快照】\n{prev_json}\n\n"
                f"【第 {chapter_num} 章最新正文】\n{body[:6000]}"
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
    # Detect explicit location/item updates if mentioned in edited prose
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

        raw_reply = await gateway.complete(
            _build_resync_prompt(chapter_num, body, previous),
            timeout=120.0,
            workspace_id=workspace_id,
            trace_name="ledger.resync_snapshot",
        )
        changes = parse_changes(raw_reply)

    snapshot = apply_changes(previous, changes, chapter_num=chapter_num)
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

    # Rebuild current chapter RAG lore_chunks immediately so stale edits never pollute next chapter
    await store.execute(
        "DELETE FROM lore_chunks "
        "WHERE workspace_id = :ws AND book_id = :book AND chapter_num = :num "
        "AND COALESCE(metadata->>'source', '') <> 'lore_doc'",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )
    embedder = build_embedding(force_mock=settings.llm_mock_mode)
    reindexed_chunks = await index_document(
        store,
        embedder,
        workspace_id=workspace_id,
        book_id=book_id,
        user_id=str(chapter.get("created_by") or user_id),
        text=body,
        chapter_num=chapter_num,
    )

    reindexed_count = len(reindexed_chunks) if isinstance(reindexed_chunks, list) else int(reindexed_chunks or 0)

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
        "reindexed_chunks": reindexed_count,
        "downstream_dirty_count": downstream_dirty,
    }
