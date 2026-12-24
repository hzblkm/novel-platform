"""P0 REST APIs: pending_confirmations, entity lock toggles, and workflow rollback."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Query

from app.core.deps import QueueDep, StoreDep, TenantDep, VersionDep
from app.core.errors import ApiError, ConflictError, NotFoundError
from app.modules.ledger.models import FactSnapshot
from app.modules.ledger.pending import load_locked_entities_map, set_entity_lock
from app.modules.ledger.reducer import apply_changes_with_guards, parse_changes
from app.modules.ledger.service import load_snapshot, save_snapshot
from app.modules.pipeline.continuity import PATCH_ALLOWED_RULES
from app.modules.pipeline.patch import generate_local_patch
from app.schemas.api import (
    EntityLockResponse,
    EntityLockUpdate,
    PendingAcceptRequest,
    PendingConfirmationItem,
    PendingRejectRequest,
    WorkflowRollbackResponse,
)
from app.workflows.state_machine import load_workflow, persist_progress

router = APIRouter(prefix="/api/v1", tags=["p0-guards"])


def _iso(val: Any) -> str:
    if isinstance(val, datetime):
        return val.astimezone(timezone.utc).isoformat()
    return str(val or "")


def _parse_json(raw: Any, default: Any) -> Any:
    if raw is None:
        return default
    if isinstance(raw, (dict, list)):
        return raw
    if isinstance(raw, str):
        try:
            return json.loads(raw)
        except ValueError:
            return default
    return default


def _to_pending_item(row: dict[str, Any]) -> PendingConfirmationItem:
    return PendingConfirmationItem(
        id=row["id"],
        workspace_id=row["workspace_id"],
        book_id=row["book_id"],
        chapter_num=int(row["chapter_num"]),
        source=str(row.get("source") or "continuity"),
        conflict_type=str(row["conflict_type"]),
        ledger_path=str(row.get("ledger_path") or ""),
        ledger_truth=_parse_json(row.get("ledger_truth"), {}),
        paragraph_index=int(row.get("paragraph_index") if row.get("paragraph_index") is not None else -1),
        excerpt_before=str(row.get("excerpt_before") or ""),
        excerpt_hit=str(row.get("excerpt_hit") or ""),
        excerpt_after=str(row.get("excerpt_after") or ""),
        message=str(row.get("message") or ""),
        severity=str(row.get("severity") or "error"),
        status=str(row.get("status") or "pending"),
        workflow_id=row.get("workflow_id"),
        locked_entity=row.get("locked_entity"),
        resolution_note=str(row.get("resolution_note") or ""),
        resolved_by=row.get("resolved_by"),
        resolved_at=_iso(row["resolved_at"]) if row.get("resolved_at") else None,
        version=int(row["version"]),
        created_by=row["created_by"],
        created_at=_iso(row.get("created_at")),
        updated_at=_iso(row.get("updated_at")),
    )


@router.get(
    "/books/{book_id}/pending-confirmations",
    response_model=list[PendingConfirmationItem],
)
async def list_pending_confirmations(
    book_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
    status: str = Query(default="pending"),
    chapter_num: int | None = Query(default=None, gt=0),
) -> list[PendingConfirmationItem]:
    params: dict[str, Any] = {"ws": tenant.workspace_id, "book": str(book_id)}
    clauses = ["workspace_id = :ws", "book_id = :book"]
    norm_status = (status or "pending").strip().lower()
    if norm_status and norm_status != "all":
        clauses.append("status = :status")
        params["status"] = norm_status
    if chapter_num is not None:
        clauses.append("chapter_num = :cnum")
        params["cnum"] = chapter_num
    sql = (
        "SELECT * FROM pending_confirmations WHERE "
        + " AND ".join(clauses)
        + " ORDER BY created_at DESC, chapter_num ASC"
    )
    rows = await store.fetch_all(sql, params)
    return [_to_pending_item(r) for r in rows]


@router.post(
    "/books/{book_id}/pending-confirmations/{pending_id}/accept",
)
async def accept_pending_confirmation(
    book_id: UUID,
    pending_id: UUID,
    payload: PendingAcceptRequest,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    row = await store.fetch_one(
        "SELECT * FROM pending_confirmations "
        "WHERE id = :id AND book_id = :book AND workspace_id = :ws",
        {"id": str(pending_id), "book": str(book_id), "ws": tenant.workspace_id},
    )
    if row is None:
        raise NotFoundError("pending confirmation not found")
    if row["status"] != "pending":
        raise ConflictError(f"pending confirmation already {row['status']}")

    now = datetime.now(timezone.utc)
    note = (payload.note or "").strip()
    ok = await store.update_versioned(
        "pending_confirmations",
        str(pending_id),
        tenant.workspace_id,
        version,
        {
            "status": "accepted",
            "resolution_note": note,
            "resolved_by": tenant.user_id,
            "resolved_at": now,
        },
    )
    if not ok:
        raise ConflictError("pending confirmation version conflict")

    ctype = str(row["conflict_type"])
    chapter_num = int(row["chapter_num"])
    truth = _parse_json(row.get("ledger_truth"), {})
    patch_result: dict[str, Any] | None = None
    chapter_applied = False
    chapter_version: int | None = None
    ledger_updated = False
    snapshot_version: int | None = None

    # 1) Locked violation accept: explicitly apply the proposed change (author override).
    if ctype == "locked_violation" and isinstance(truth, dict) and truth.get("proposed"):
        proposed_raw = truth["proposed"]
        changes = parse_changes(json.dumps([proposed_raw], ensure_ascii=False))
        prev = await load_snapshot(
            store,
            workspace_id=tenant.workspace_id,
            book_id=str(book_id),
            chapter_num=chapter_num,
        )
        # Passing empty locked_keys intentionally lets the author's explicit accept commit.
        updated_snap, _ = apply_changes_with_guards(
            prev, changes, chapter_num=chapter_num, locked_keys=set()
        )
        await save_snapshot(
            store,
            workspace_id=tenant.workspace_id,
            book_id=str(book_id),
            chapter_num=chapter_num,
            snapshot=updated_snap,
            user_id=tenant.user_id,
        )
        snap_row = await store.fetch_one(
            "SELECT version FROM fact_snapshots WHERE workspace_id = :ws AND book_id = :book AND chapter_num = :num",
            {"ws": tenant.workspace_id, "book": str(book_id), "num": chapter_num},
        )
        ledger_updated = True
        snapshot_version = int(snap_row["version"]) if snap_row else 1

    # 2) Continuity conflict accept: generate bounded local patch (optionally apply directly).
    elif payload.mode != "ledger_only" and ctype in PATCH_ALLOWED_RULES:
        chapter = await store.fetch_one(
            "SELECT id, content, version FROM chapters "
            "WHERE workspace_id = :ws AND book_id = :book AND num = :num",
            {"ws": tenant.workspace_id, "book": str(book_id), "num": chapter_num},
        )
        if chapter is not None:
            body = str(chapter.get("content") or "")
            needle = str(row.get("excerpt_hit") or "").strip()
            p_idx = max(0, int(row.get("paragraph_index") or 0))
            if needle:
                patch_result = await generate_local_patch(
                    chapter_body=body,
                    paragraph_index=p_idx,
                    match_text=needle,
                    rule_code=ctype,
                    truth=str(truth.get("summary") or "") if isinstance(truth, dict) else "",
                    reason=str(row.get("message") or ""),
                    workspace_id=tenant.workspace_id,
                )
                replacement = str(patch_result.get("replacement") or "").strip()
                if payload.apply_patch and replacement and patch_result["match_text"] in body:
                    new_body = body.replace(patch_result["match_text"], replacement, 1)
                    new_wc = len("".join(new_body.split()))
                    ch_ver = int(chapter["version"])
                    applied_ok = await store.update_versioned(
                        "chapters",
                        str(chapter["id"]),
                        tenant.workspace_id,
                        ch_ver,
                        {"content": new_body, "word_count": new_wc},
                    )
                    if applied_ok:
                        chapter_applied = True
                        chapter_version = ch_ver + 1

    updated = await store.fetch_one(
        "SELECT * FROM pending_confirmations WHERE id = :id AND workspace_id = :ws",
        {"id": str(pending_id), "ws": tenant.workspace_id},
    )
    assert updated is not None
    return {
        "item": _to_pending_item(dict(updated)).model_dump(mode="json"),
        "patch": patch_result,
        "chapter_applied": chapter_applied,
        "chapter_version": chapter_version,
        "ledger_updated": ledger_updated,
        "snapshot_version": snapshot_version,
    }


@router.post(
    "/books/{book_id}/pending-confirmations/{pending_id}/reject",
    response_model=PendingConfirmationItem,
)
async def reject_pending_confirmation(
    book_id: UUID,
    pending_id: UUID,
    payload: PendingRejectRequest,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> PendingConfirmationItem:
    row = await store.fetch_one(
        "SELECT * FROM pending_confirmations "
        "WHERE id = :id AND book_id = :book AND workspace_id = :ws",
        {"id": str(pending_id), "book": str(book_id), "ws": tenant.workspace_id},
    )
    if row is None:
        raise NotFoundError("pending confirmation not found")
    if row["status"] != "pending":
        raise ConflictError(f"pending confirmation already {row['status']}")

    ok = await store.update_versioned(
        "pending_confirmations",
        str(pending_id),
        tenant.workspace_id,
        version,
        {
            "status": "rejected",
            "resolution_note": (payload.note or "").strip(),
            "resolved_by": tenant.user_id,
            "resolved_at": datetime.now(timezone.utc),
        },
    )
    if not ok:
        raise ConflictError("pending confirmation version conflict")

    updated = await store.fetch_one(
        "SELECT * FROM pending_confirmations WHERE id = :id AND workspace_id = :ws",
        {"id": str(pending_id), "ws": tenant.workspace_id},
    )
    assert updated is not None
    return _to_pending_item(dict(updated))


@router.get("/books/{book_id}/entities/locks")
async def get_book_entity_locks(
    book_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    book = await store.fetch_one(
        "SELECT id, version FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": str(book_id), "ws": tenant.workspace_id},
    )
    if book is None:
        raise NotFoundError("book not found")
    locked_map = await load_locked_entities_map(
        store, workspace_id=tenant.workspace_id, book_id=str(book_id)
    )
    return {
        "book_id": str(book_id),
        "book_version": int(book["version"]),
        "locked_entities": locked_map,
    }


@router.patch(
    "/books/{book_id}/entities/{entity_id}",
    response_model=EntityLockResponse,
)
async def toggle_entity_lock(
    book_id: UUID,
    entity_id: str,
    payload: EntityLockUpdate,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> EntityLockResponse:
    res = await set_entity_lock(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        book_id=str(book_id),
        entity_id=entity_id,
        locked=payload.locked,
        expected_version=version,
        label=payload.label,
        dimension=payload.dimension,
    )
    return EntityLockResponse(**res)


@router.post(
    "/books/{book_id}/workflows/{workflow_id}/rollback",
    response_model=WorkflowRollbackResponse,
)
async def rollback_workflow_round(
    book_id: UUID,
    workflow_id: UUID,
    store: StoreDep,
    queue: QueueDep,
    tenant: TenantDep,
    version: VersionDep,
) -> WorkflowRollbackResponse:
    wf = await load_workflow(store, str(workflow_id), tenant.workspace_id)
    if str(wf["book_id"]) != str(book_id):
        raise NotFoundError("workflow does not belong to this book")
    if str(wf["status"]) == "rolled_back":
        raise ConflictError("workflow already rolled back")

    artifacts = dict(_parse_json(wf.get("step_artifacts"), {}))
    has_draft = bool(artifacts.get("draft")) or bool(artifacts.get("ledger_committed"))
    if not has_draft:
        raise ApiError(
            "workflow has not produced a draft artifact yet",
            status_code=400,
            code="NO_DRAFT_ARTIFACT",
        )

    pre_snap = artifacts.get("pre_write_snapshot")
    if not isinstance(pre_snap, dict):
        raise ApiError(
            "workflow lacks pre_write_snapshot and cannot be safely rolled back",
            status_code=409,
            code="MISSING_PRE_WRITE_SNAPSHOT",
        )

    chapter_num = int(wf["chapter_num"])
    chapter = await store.fetch_one(
        "SELECT id, version FROM chapters WHERE workspace_id = :ws AND book_id = :book AND num = :num",
        {"ws": tenant.workspace_id, "book": str(book_id), "num": chapter_num},
    )
    if chapter is None:
        raise NotFoundError("chapter not found")

    restored_title = str(pre_snap.get("chapter_title") or "")
    restored_content = str(pre_snap.get("chapter_content") or "")
    restored_status = str(pre_snap.get("chapter_status") or "writing")
    restored_pub = bool(pre_snap.get("chapter_is_published", False))
    restored_wc = int(pre_snap.get("chapter_word_count") or len("".join(restored_content.split())))
    restored_style_dirty = bool(pre_snap.get("chapter_style_dirty", False))
    restored_style_reason = str(pre_snap.get("chapter_style_dirty_reason") or "")
    restored_applied_ver = pre_snap.get("chapter_applied_profile_version")

    # 1) Optimistically lock and restore chapter row first (409 on version conflict).
    ok = await store.update_versioned(
        "chapters",
        str(chapter["id"]),
        tenant.workspace_id,
        version,
        {
            "title": restored_title,
            "content": restored_content,
            "status": restored_status,
            "is_published": restored_pub,
            "word_count": restored_wc,
            "style_dirty": restored_style_dirty,
            "style_dirty_reason": restored_style_reason,
            "applied_profile_version": restored_applied_ver,
        },
    )
    if not ok:
        raise ConflictError("chapter version conflict")

    new_chapter_version = version + 1

    # 2) Ledger sync guardrail: rollback fact_snapshots if ledger_commit already ran.
    ledger_rolled_back = False
    snapshot_version: int | None = None
    if artifacts.get("ledger_committed"):
        snap_existed = bool(pre_snap.get("snapshot_existed", False))
        if snap_existed:
            raw_facts = pre_snap.get("snapshot_facts")
            if raw_facts is None:
                raw_facts = {}
            validated_facts = FactSnapshot.model_validate(raw_facts)
            await store.execute(
                "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, created_by) "
                "VALUES (:ws, :book, :num, CAST(:facts AS jsonb), :dirty, :uid) "
                "ON CONFLICT (book_id, chapter_num) DO UPDATE SET "
                "facts = EXCLUDED.facts, is_dirty = EXCLUDED.is_dirty, "
                "version = fact_snapshots.version + 1, updated_at = now()",
                {
                    "ws": tenant.workspace_id,
                    "book": str(book_id),
                    "num": chapter_num,
                    "facts": validated_facts.model_dump_json(),
                    "dirty": bool(pre_snap.get("snapshot_is_dirty", False)),
                    "uid": tenant.user_id,
                },
            )
            snap_row = await store.fetch_one(
                "SELECT version FROM fact_snapshots WHERE workspace_id = :ws AND book_id = :book AND chapter_num = :num",
                {"ws": tenant.workspace_id, "book": str(book_id), "num": chapter_num},
            )
            snapshot_version = int(snap_row["version"]) if snap_row else None
        else:
            await store.execute(
                "DELETE FROM fact_snapshots WHERE workspace_id = :ws AND book_id = :book AND chapter_num = :num",
                {"ws": tenant.workspace_id, "book": str(book_id), "num": chapter_num},
            )
            snapshot_version = None
        await store.execute(
            "UPDATE fact_snapshots SET is_dirty = true, version = version + 1 "
            "WHERE workspace_id = :ws AND book_id = :book AND chapter_num > :num AND is_dirty = false",
            {"ws": tenant.workspace_id, "book": str(book_id), "num": chapter_num},
        )
        ledger_rolled_back = True

    # 3) Batch reject pending_confirmations produced by this workflow round (audit trail kept).
    rejected_count = await store.execute(
        "UPDATE pending_confirmations "
        "SET status = 'rejected', resolution_note = 'workflow rolled back', "
        "resolved_by = :uid, resolved_at = now(), version = version + 1 "
        "WHERE workspace_id = :ws AND book_id = :book AND workflow_id = :wf AND status = 'pending'",
        {
            "ws": tenant.workspace_id,
            "book": str(book_id),
            "wf": str(workflow_id),
            "uid": tenant.user_id,
        },
    )

    # 4) Invalidate workflow artifacts and mark workflow status = rolled_back.
    now_iso = datetime.now(timezone.utc).isoformat()
    artifacts.pop("draft", None)
    artifacts["rolled_back"] = True
    artifacts["rolled_back_at"] = now_iso
    artifacts["rolled_back_by"] = tenant.user_id
    artifacts["ledger_committed"] = False
    await persist_progress(
        store,
        str(workflow_id),
        tenant.workspace_id,
        int(wf["version"]),
        status="rolled_back",
        current_step="rolled_back",
        artifacts=artifacts,
        error=None,
    )

    # 5) Recompute lore chunks asynchronously to match restored chapter prose.
    await queue.enqueue(
        "recompute_lore_chunks",
        {
            "workspace_id": tenant.workspace_id,
            "book_id": str(book_id),
            "user_id": tenant.user_id,
            "chapter_num": chapter_num,
            "text": restored_content,
        },
    )

    return WorkflowRollbackResponse(
        book_id=book_id,
        workflow_id=workflow_id,
        chapter_num=chapter_num,
        chapter_version=new_chapter_version,
        chapter_title=restored_title,
        chapter_content=restored_content,
        word_count=restored_wc,
        status="rolled_back",
        ledger_rolled_back=ledger_rolled_back,
        snapshot_version=snapshot_version,
        rejected_pending_count=rejected_count,
    )
