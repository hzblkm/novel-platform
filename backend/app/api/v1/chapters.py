from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Body, Path
from pydantic import BaseModel, Field

from app.core.deps import QueueDep, StoreDep, TenantDep, VersionDep
from app.core.errors import NotFoundError
from app.modules.ledger.service import mark_downstream_dirty
from app.modules.pipeline.style_rewrite import rewrite_chapter_style
from app.schemas.api import ChapterUpdate, SnapshotUpdate, WorkflowStartResponse
from app.workflows.state_machine import create_workflow

router = APIRouter(prefix="/api/v1", tags=["chapters"])


class WorkflowStartPayload(BaseModel):
    skill_overrides: dict[str, str | None] | None = None
    model_profile_id: str | None = None


class ChapterReviewRunPayload(BaseModel):
    skill_overrides: dict[str, str | None] | None = None
    model_profile_id: str | None = None


class ChapterAnalyzePayload(BaseModel):
    model_profile_id: str | None = None


@router.post(
    "/books/{book_id}/chapters/{num}/workflow/start",
    response_model=WorkflowStartResponse,
    status_code=202,
)
async def start_chapter_workflow(
    book_id: UUID,
    num: Annotated[int, Path(gt=0)],
    store: StoreDep,
    queue: QueueDep,
    tenant: TenantDep,
    hint: str = "",
    auto_confirm: bool = False,
    payload: WorkflowStartPayload | None = Body(default=None),
) -> Any:
    workflow = await create_workflow(
        store,
        queue,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        book_id=str(book_id),
        chapter_num=num,
        kind="write_next_chapter",
        hint=hint,
        auto_confirm=auto_confirm,
        skill_overrides=payload.skill_overrides if payload else None,
        model_profile_id=payload.model_profile_id if payload else None,
    )
    return {"workflow_id": workflow["id"], "status": workflow["status"]}


@router.patch("/books/{book_id}/chapters/{num}")
async def update_chapter(
    book_id: UUID,
    num: int,
    payload: ChapterUpdate,
    store: StoreDep,
    queue: QueueDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    values = payload.model_dump(exclude_unset=True, exclude_none=True)
    if not values:
        raise NotFoundError("no fields to update")
    if "content" in values:
        values["word_count"] = len("".join(str(values["content"]).split()))
    existing = await store.fetch_one(
        "SELECT id, is_published, version FROM chapters WHERE book_id = :book AND num = :num AND workspace_id = :ws",
        {"book": str(book_id), "num": num, "ws": tenant.workspace_id},
    )
    if existing is None:
        raise NotFoundError("chapter not found")
    ok = await store.update_versioned(
        "chapters", str(existing["id"]), tenant.workspace_id, version, values
    )
    if not ok:
        from app.core.errors import ConflictError

        raise ConflictError("chapter version conflict")
    becoming_published = values.get("is_published", existing["is_published"])
    content_changed = "content" in values
    dirty_count = 0
    if becoming_published and content_changed:
        dirty_count = await mark_downstream_dirty(
            store, queue,
            workspace_id=tenant.workspace_id,
            book_id=str(book_id),
            from_chapter=num,
        )
    return {
        "book_id": str(book_id),
        "num": num,
        "version": version + 1,
        "word_count": values.get("word_count"),
        "downstream_marked_dirty": becoming_published and content_changed,
        "downstream_dirty_count": dirty_count,
    }


@router.post("/books/{book_id}/chapters/{num}/style-rewrite")
async def style_rewrite_chapter_endpoint(
    book_id: UUID,
    num: Annotated[int, Path(gt=0)],
    store: StoreDep,
    queue: QueueDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    return await rewrite_chapter_style(
        store,
        queue,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        book_id=str(book_id),
        chapter_num=num,
        expected_version=version,
    )


def _format_review_payload(
    *,
    book_id: str,
    chapter_num: int,
    status: str,
    artifacts: dict[str, Any],
    workflow_id: str | None = None,
    updated_at: str = "",
) -> dict[str, Any]:
    return {
        "book_id": book_id,
        "chapter_num": chapter_num,
        "status": status,
        "workflow_id": workflow_id,
        "sidecar_status": str(artifacts.get("sidecar_status") or ("ok" if status == "reviewed" else "unreviewed")),
        "sidecar_elapsed_ms": int(artifacts.get("sidecar_elapsed_ms") or 0),
        "total_chars": int(artifacts.get("total_chars") or 0),
        "local_gates": artifacts.get("local_gates") or {"passed": True, "violations": [], "change_count": 0},
        "sidecar_warnings": list(artifacts.get("sidecar_warnings") or []),
        "deslop_hits": list(artifacts.get("deslop_hits") or []),
        "profile_style_metrics": artifacts.get("profile_style_metrics"),
        "style_drift_report": artifacts.get("style_drift_report"),
        "style_dirty_flag": bool(artifacts.get("style_dirty_flag") or False),
        "style_dirty_reason": str(artifacts.get("style_dirty_reason") or ""),
        "updated_at": updated_at,
    }


@router.get("/books/{book_id}/chapters/{num}/review")
async def get_chapter_review(
    book_id: UUID,
    num: Annotated[int, Path(gt=0)],
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    """Return latest persisted gate & deslop review artifacts for the given chapter."""
    import json

    wf = await store.fetch_one(
        "SELECT id, status, step_artifacts, updated_at FROM workflows "
        "WHERE workspace_id = :ws AND book_id = :book AND chapter_num = :num "
        "AND status = 'completed' ORDER BY updated_at DESC LIMIT 1",
        {"ws": tenant.workspace_id, "book": str(book_id), "num": num},
    )
    if wf is None:
        return _format_review_payload(
            book_id=str(book_id),
            chapter_num=num,
            status="unreviewed",
            artifacts={},
        )
    raw = wf["step_artifacts"]
    artifacts = json.loads(raw) if isinstance(raw, str) else dict(raw or {})
    return _format_review_payload(
        book_id=str(book_id),
        chapter_num=num,
        status="reviewed",
        artifacts=artifacts,
        workflow_id=str(wf["id"]),
        updated_at=str(wf["updated_at"] or ""),
    )


@router.post("/books/{book_id}/chapters/{num}/review/run")
async def rerun_chapter_review(
    book_id: UUID,
    num: Annotated[int, Path(gt=0)],
    store: StoreDep,
    tenant: TenantDep,
    payload: ChapterReviewRunPayload | None = Body(default=None),
) -> dict[str, Any]:
    """Deterministically rerun Layer-1 gates, deslop scan and profile style metrics."""
    from datetime import datetime, timezone
    import json
    import time

    from app.modules.pipeline.deslop import (
        scan_cross_chapter_repetition,
        scan_deslop,
        scan_parallel_sentence_paragraphs,
        scan_profile_style_metrics,
    )
    from app.modules.pipeline.gates import run_local_gates
    from app.modules.trend_profile.lexicons import resolve_full_banned_phrases
    from app.modules.trend_profile.service import load_book_active_profile

    chapter = await store.fetch_one(
        "SELECT id, content, word_count, version FROM chapters "
        "WHERE workspace_id = :ws AND book_id = :book AND num = :num",
        {"ws": tenant.workspace_id, "book": str(book_id), "num": num},
    )
    if chapter is None:
        raise NotFoundError("chapter not found")

    body = str(chapter.get("content") or "").strip()
    if not body:
        return _format_review_payload(
            book_id=str(book_id),
            chapter_num=num,
            status="unreviewed",
            artifacts={},
        )

    t0 = time.perf_counter()
    ws_row = await store.fetch_one(
        "SELECT settings FROM workspaces WHERE id = :ws",
        {"ws": tenant.workspace_id},
    )
    world_bible_empty = True
    if ws_row is not None:
        ws_settings = ws_row.get("settings")
        if isinstance(ws_settings, str):
            try:
                ws_settings = json.loads(ws_settings)
            except ValueError:
                ws_settings = {}
        if isinstance(ws_settings, dict):
            wb = (ws_settings.get("world_bibles") or {}).get(str(book_id))
            if isinstance(wb, dict) and (wb.get("hardConstraints") or str(wb.get("synopsis") or "").strip()):
                world_bible_empty = False
    gate_res = run_local_gates(
        body,
        known_entities=set(),
        min_chars=30,
        max_unknown=15,
        chapter_num=num,
        world_bible_empty=world_bible_empty,
        require_changes=False,
    )
    hits = list(scan_deslop(body))
    hits.extend(scan_parallel_sentence_paragraphs(body, ratio_threshold=0.6))
    local_warnings = list(gate_res.violations)
    from app.modules.ledger.service import load_snapshot
    from app.modules.pipeline.continuity import persist_continuity_hits, scan_continuity

    prev_snapshot = None
    if num > 1:
        try:
            prev_snapshot = await load_snapshot(
                store,
                workspace_id=tenant.workspace_id,
                book_id=str(book_id),
                chapter_num=num - 1,
            )
        except Exception:
            prev_snapshot = None
    continuity_hits = scan_continuity(body, prev_snapshot)
    for ch_hit in continuity_hits:
        local_warnings.append(ch_hit.to_violation())
    if continuity_hits:
        await persist_continuity_hits(
            store,
            workspace_id=tenant.workspace_id,
            user_id=tenant.user_id,
            book_id=str(book_id),
            chapter_num=num,
            text=body,
            hits=continuity_hits,
            source="continuity",
        )
    if num > 1:
        prev_rows = await store.fetch_all(
            "SELECT content FROM chapters WHERE workspace_id = :ws AND book_id = :book "
            "AND num >= :min_num AND num < :num ORDER BY num DESC LIMIT 3",
            {"ws": tenant.workspace_id, "book": str(book_id), "min_num": max(1, num - 3), "num": num},
        )
        prev_texts = [str(r.get("content") or "") for r in prev_rows if r.get("content")]
        rep_hits = scan_cross_chapter_repetition(body, prev_texts, ngram=12)
        hits.extend(rep_hits)
        for rh in rep_hits:
            local_warnings.append(
                {
                    "rule": rh.rule,
                    "message": rh.message,
                    "severity": "warning",
                    "scope": "paragraph",
                    "paragraph_index": rh.paragraph_index,
                    "snippet": rh.snippet,
                }
            )
    style_dirty_flag = False
    style_dirty_reason = ""
    profile_metrics_dict: dict[str, Any] | None = None

    active_profile = await load_book_active_profile(
        store, workspace_id=tenant.workspace_id, book_id=str(book_id)
    )
    if active_profile is not None:
        full_lex = resolve_full_banned_phrases(
            active_profile.style_lexicon.banned_phrases_full_ref,
            active_profile.style_lexicon.banned_phrases_top,
        )
        metrics = scan_profile_style_metrics(
            body,
            full_banned_phrases=full_lex,
            chapter_rhythm=active_profile.pacing_contract.chapter_rhythm.model_dump(),
        )
        profile_metrics_dict = {
            "char_count": metrics.char_count,
            "paragraph_count": metrics.paragraph_count,
            "avg_paragraph_chars": metrics.avg_paragraph_chars,
            "dialogue_ratio": metrics.dialogue_ratio,
            "exposition_ratio": metrics.exposition_ratio,
            "banned_hit_count": metrics.banned_hit_count,
            "banned_hits": list(metrics.banned_hits),
            "should_mark_style_dirty": metrics.should_mark_style_dirty,
            "violations": list(metrics.violations),
        }
        if metrics.should_mark_style_dirty:
            style_dirty_flag = True
            style_dirty_reason = "；".join(metrics.violations[:3])
            local_warnings.extend(metrics.violations)

    # P1-7 pure-rule quantitative style_drift check (never writes pending_confirmations)
    from app.modules.skills.service import resolve_effective_style_metrics
    from app.modules.skills.style_metrics import evaluate_style_drift

    eff_target, eff_source = await resolve_effective_style_metrics(
        store,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
        active_profile=active_profile,
        skill_overrides=payload.skill_overrides if payload else None,
    )
    style_drift_report = evaluate_style_drift(
        body, eff_target, source_label=eff_source
    )
    if style_drift_report and style_drift_report.get("warnings"):
        local_warnings.extend(style_drift_report["warnings"])

    from app.modules.llm_gateway.routing import (
        public_llm_meta,
        resolve_workspace_llm_config,
    )

    resolved_review_llm = await resolve_workspace_llm_config(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        task_type="polish_climax",
        override_profile_id=payload.model_profile_id if payload else None,
    )

    elapsed_ms = int(round((time.perf_counter() - t0) * 1000))
    now_iso = datetime.now(timezone.utc).isoformat()
    artifacts: dict[str, Any] = {
        "sidecar_status": "ok",
        "sidecar_elapsed_ms": elapsed_ms,
        "total_chars": len("".join(body.split())),
        "local_gates": {
            "passed": gate_res.passed,
            "violations": local_warnings,
            "change_count": gate_res.change_count,
        },
        "sidecar_warnings": [],
        "deslop_hits": [h.__dict__ for h in hits],
        "profile_style_metrics": profile_metrics_dict,
        "style_drift_report": style_drift_report,
        "style_dirty_flag": style_dirty_flag,
        "style_dirty_reason": style_dirty_reason,
    }

    await store.execute(
        "UPDATE chapters SET style_dirty = :dirty, style_dirty_reason = :reason, "
        "updated_at = now() WHERE id = :id AND workspace_id = :ws",
        {
            "dirty": style_dirty_flag,
            "reason": style_dirty_reason,
            "id": str(chapter["id"]),
            "ws": tenant.workspace_id,
        },
    )

    # Persist into the latest completed workflow artifact when present so refreshes match.
    wf = await store.fetch_one(
        "SELECT id, step_artifacts FROM workflows "
        "WHERE workspace_id = :ws AND book_id = :book AND chapter_num = :num "
        "AND status = 'completed' ORDER BY updated_at DESC LIMIT 1",
        {"ws": tenant.workspace_id, "book": str(book_id), "num": num},
    )
    wf_id: str | None = None
    if wf is not None:
        wf_id = str(wf["id"])
        raw = wf["step_artifacts"]
        existing_sa = json.loads(raw) if isinstance(raw, str) else dict(raw or {})
        existing_sa.update(artifacts)
        await store.execute(
            "UPDATE workflows SET step_artifacts = CAST(:sa AS jsonb), updated_at = now() "
            "WHERE id = :id AND workspace_id = :ws",
            {
                "sa": json.dumps(existing_sa, ensure_ascii=False),
                "id": wf_id,
                "ws": tenant.workspace_id,
            },
        )

    return _format_review_payload(
        book_id=str(book_id),
        chapter_num=num,
        status="reviewed",
        artifacts=artifacts,
        workflow_id=wf_id,
        updated_at=now_iso,
    ) | {"resolved_llm": public_llm_meta(resolved_review_llm)}


@router.patch("/books/{book_id}/snapshots/{num}")
async def update_snapshot(
    book_id: UUID,
    num: int,
    payload: SnapshotUpdate,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    import json

    from app.modules.ledger.models import FactSnapshot, normalize_snapshot_facts

    values = payload.model_dump(exclude_unset=True, exclude_none=True)
    if not values:
        raise NotFoundError("no fields to update")
    row = await store.fetch_one(
        "SELECT id, facts FROM fact_snapshots WHERE book_id = :book AND chapter_num = :num AND workspace_id = :ws",
        {"book": str(book_id), "num": num, "ws": tenant.workspace_id},
    )
    if row is None:
        raise NotFoundError("snapshot not found")
    validated_facts: dict[str, Any] | None = None
    if "facts" in values:
        existing_raw = row.get("facts")
        if isinstance(existing_raw, str):
            existing_raw = json.loads(existing_raw)
        existing_dict = (
            normalize_snapshot_facts(existing_raw, chapter_num=num) if existing_raw else {}
        )
        merged_dict = normalize_snapshot_facts(
            values["facts"], existing=existing_dict, chapter_num=num
        )
        validated = FactSnapshot.model_validate(merged_dict)
        validated_facts = validated.model_dump(mode="json")
        values["facts"] = validated.model_dump_json()
    ok = await store.update_versioned(
        "fact_snapshots", str(row["id"]), tenant.workspace_id, version, values
    )
    if not ok:
        from app.core.errors import ConflictError

        raise ConflictError("snapshot version conflict")
    resp: dict[str, Any] = {"book_id": str(book_id), "num": num, "version": version + 1}
    if validated_facts is not None:
        resp["facts"] = validated_facts
    return resp


@router.post("/books/{book_id}/chapters/{num}/review/patch")
async def generate_chapter_review_patch(
    book_id: UUID,
    num: Annotated[int, Path(gt=0)],
    payload: dict[str, Any],
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    """Generate a bounded local patch JSON for a continuity or knowledge_leak hit."""
    from app.modules.pipeline.patch import generate_local_patch

    chapter = await store.fetch_one(
        "SELECT content FROM chapters WHERE workspace_id = :ws AND book_id = :book AND num = :num",
        {"ws": tenant.workspace_id, "book": str(book_id), "num": num},
    )
    if chapter is None:
        raise NotFoundError("chapter not found")

    body = str(chapter.get("content") or "")
    paragraph_index = int(payload.get("paragraph_index", 0) or 0)
    match_text = str(payload.get("match_text") or "")
    rule_code = str(payload.get("rule_code") or "")
    truth = str(payload.get("truth") or "")
    reason = str(payload.get("reason") or "")

    return await generate_local_patch(
        chapter_body=body,
        paragraph_index=paragraph_index,
        match_text=match_text,
        rule_code=rule_code,
        truth=truth,
        reason=reason,
        workspace_id=tenant.workspace_id,
    )


@router.post("/books/{book_id}/chapters/{num}/snapshot/resync")
async def resync_chapter_snapshot(
    book_id: UUID,
    num: Annotated[int, Path(gt=0)],
    store: StoreDep,
    queue: QueueDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    """Re-extract chapter 15-dim snapshot from current prose and rebuild chapter RAG vectors."""
    from app.modules.ledger.resync import resync_chapter_snapshot_and_rag

    return await resync_chapter_snapshot_and_rag(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        book_id=str(book_id),
        chapter_num=num,
        queue=queue,
    )


class BatchAuditRequest(BaseModel):
    volume_id: UUID | None = None
    chapter_ids: list[UUID] = Field(default_factory=list)
    mode: Literal["scan_only", "deslop_rewrite"] = "scan_only"
    deslop_skill_id: UUID | None = None
    skill_overrides: dict[str, str | None] | None = None
    model_profile_id: str | None = None
    normalize_format: bool = True


@router.post("/books/{book_id}/chapters/batch-audit")
async def batch_audit_chapters_endpoint(
    book_id: UUID,
    payload: BatchAuditRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    """Read-only pre-publish batch deslop audit & optional AI rewrite preview."""
    from app.modules.pipeline.batch_audit import run_batch_deslop_audit

    return await run_batch_deslop_audit(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        book_id=str(book_id),
        volume_id=str(payload.volume_id) if payload.volume_id else None,
        chapter_ids=[str(cid) for cid in payload.chapter_ids],
        mode=payload.mode,
        deslop_skill_id=str(payload.deslop_skill_id) if payload.deslop_skill_id else None,
        skill_overrides=payload.skill_overrides,
        model_profile_id=payload.model_profile_id,
        normalize_format=payload.normalize_format,
    )


@router.post("/books/{book_id}/chapters/{num}/analyze")
async def analyze_chapter_endpoint(
    book_id: UUID,
    num: Annotated[int, Path(gt=0)],
    store: StoreDep,
    tenant: TenantDep,
    payload: ChapterAnalyzePayload | None = Body(default=None),
) -> dict[str, Any]:
    """Two-tier single-chapter quality analysis (deterministic + optional LLM critique)."""
    from app.modules.pipeline.chapter_analyze import analyze_chapter_quality

    return await analyze_chapter_quality(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        book_id=str(book_id),
        chapter_num=num,
        model_profile_id=payload.model_profile_id if payload else None,
    )
