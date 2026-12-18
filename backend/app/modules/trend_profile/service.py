"""Domain service for TrendStyleProfile CRUD, freeze-from-kit, versioning & book binding."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from typing import Any

from app.core.errors import ApiError, ConflictError, NotFoundError
from app.modules.trend_profile.presets import default_preset_for_platform, get_preset
from app.modules.trend_profile.schemas import (
    BindBookProfileRequest,
    BookProfileBindingResponse,
    ChangeScope,
    FreezeProfileRequest,
    PacingContract,
    PlatformTarget,
    PremiseContract,
    StyleLexicon,
    TrendProfileCreate,
    TrendProfilePatch,
    TrendProfilePatchResponse,
    TrendProfileRevisionSummary,
    TrendProfileSummary,
)
from app.repositories.base import StateStore


def _iso(val: Any) -> str:
    if isinstance(val, datetime):
        return val.astimezone(timezone.utc).isoformat()
    return str(val or "")


def _decode_json(val: Any) -> dict[str, Any]:
    if isinstance(val, dict):
        return dict(val)
    if isinstance(val, str) and val.strip():
        return json.loads(val)
    return {}


def _row_to_summary(row: dict[str, Any]) -> TrendProfileSummary:
    premise = PremiseContract.model_validate(_decode_json(row.get("premise_contract")))
    pacing = PacingContract.model_validate(_decode_json(row.get("pacing_contract")))
    style = StyleLexicon.model_validate(_decode_json(row.get("style_lexicon")))
    return TrendProfileSummary(
        profile_id=str(row["id"]),
        workspace_id=str(row["workspace_id"]),
        created_by=str(row["created_by"]),
        version=int(row.get("version") or 1),
        name=str(row["name"]),
        preset_key=str(row["preset_key"]) if row.get("preset_key") else None,
        source_kit_id=str(row["source_kit_id"]) if row.get("source_kit_id") else None,
        platform_target=str(row["platform_target"]),  # type: ignore[arg-type]
        status=str(row.get("status") or "active"),  # type: ignore[arg-type]
        conflict_resolution_policy="ledger_gt_profile",
        premise_contract=premise,
        pacing_contract=pacing,
        style_lexicon=style,
        created_at=_iso(row.get("created_at")),
        updated_at=_iso(row.get("updated_at")),
    )


def _snapshot_payload(summary: TrendProfileSummary) -> dict[str, Any]:
    return summary.model_dump(mode="json")


async def _record_revision(
    store: StateStore,
    *,
    profile: TrendProfileSummary,
    user_id: str,
    change_scope: ChangeScope,
) -> None:
    await store.execute(
        "INSERT INTO trend_style_profile_revisions ("
        "profile_id, workspace_id, created_by, version, change_scope, snapshot"
        ") VALUES (:pid, :ws, :uid, :ver, :scope, CAST(:snap AS jsonb))",
        {
            "pid": profile.profile_id,
            "ws": profile.workspace_id,
            "uid": user_id,
            "ver": profile.version,
            "scope": change_scope,
            "snap": json.dumps(_snapshot_payload(profile), ensure_ascii=False),
        },
    )


async def create_profile(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    req: TrendProfileCreate,
) -> TrendProfileSummary:
    base_preset = get_preset(req.preset_key) or default_preset_for_platform(req.platform_target)
    premise = req.premise_contract or base_preset.premise_contract
    pacing = req.pacing_contract or base_preset.pacing_contract
    style = req.style_lexicon or base_preset.style_lexicon

    row = await store.fetch_one(
        "INSERT INTO trend_style_profiles ("
        "workspace_id, created_by, name, preset_key, source_kit_id, platform_target, "
        "premise_contract, pacing_contract, style_lexicon, status"
        ") VALUES ("
        ":ws, :uid, :name, :preset_key, :source_kit_id, :platform_target, "
        "CAST(:premise AS jsonb), CAST(:pacing AS jsonb), CAST(:style AS jsonb), :status"
        ") RETURNING *",
        {
            "ws": workspace_id,
            "uid": user_id,
            "name": req.name.strip(),
            "preset_key": req.preset_key,
            "source_kit_id": req.source_kit_id,
            "platform_target": req.platform_target,
            "premise": premise.model_dump_json(),
            "pacing": pacing.model_dump_json(),
            "style": style.model_dump_json(),
            "status": req.status,
        },
    )
    assert row is not None
    summary = _row_to_summary(row)
    await _record_revision(store, profile=summary, user_id=user_id, change_scope="initial")
    return summary


async def list_profiles(
    store: StateStore,
    *,
    workspace_id: str,
    platform_target: str | None = None,
    status: str | None = None,
) -> list[TrendProfileSummary]:
    clauses = ["workspace_id = :ws"]
    params: dict[str, Any] = {"ws": workspace_id}
    if platform_target:
        clauses.append("platform_target = :platform")
        params["platform"] = platform_target
    if status:
        clauses.append("status = :status")
        params["status"] = status
    rows = await store.fetch_all(
        f"SELECT * FROM trend_style_profiles WHERE {' AND '.join(clauses)} "
        "ORDER BY updated_at DESC, created_at DESC",
        params,
    )
    return [_row_to_summary(row) for row in rows]


async def get_profile(
    store: StateStore,
    *,
    workspace_id: str,
    profile_id: str,
) -> TrendProfileSummary:
    row = await store.fetch_one(
        "SELECT * FROM trend_style_profiles WHERE id = :id AND workspace_id = :ws",
        {"id": profile_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("trend style profile not found")
    return _row_to_summary(row)


async def list_profile_revisions(
    store: StateStore,
    *,
    workspace_id: str,
    profile_id: str,
) -> list[TrendProfileRevisionSummary]:
    await get_profile(store, workspace_id=workspace_id, profile_id=profile_id)
    rows = await store.fetch_all(
        "SELECT * FROM trend_style_profile_revisions "
        "WHERE profile_id = :pid AND workspace_id = :ws ORDER BY version DESC",
        {"pid": profile_id, "ws": workspace_id},
    )
    return [
        TrendProfileRevisionSummary(
            id=str(row["id"]),
            profile_id=str(row["profile_id"]),
            version=int(row["version"]),
            change_scope=str(row["change_scope"]),  # type: ignore[arg-type]
            created_by=str(row["created_by"]),
            snapshot=_decode_json(row.get("snapshot")),
            created_at=_iso(row.get("created_at")),
        )
        for row in rows
    ]


async def freeze_kit_to_profile(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    kit_id: str,
    req: FreezeProfileRequest,
) -> TrendProfileSummary:
    """Freeze a planning_kit's validated blueprint/deconstruct/radar outputs into a versioned Profile."""
    kit_row = await store.fetch_one(
        "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
        {"id": kit_id, "ws": workspace_id},
    )
    if kit_row is None:
        raise NotFoundError("planning kit not found")

    bp = _decode_json(kit_row.get("blueprint_data"))
    insights = _decode_json(kit_row.get("market_insights"))
    extracted_style = _decode_json(kit_row.get("extracted_style"))
    base_preset = get_preset(req.preset_key) or default_preset_for_platform(req.platform_target)

    track_info = insights.get("track_and_tags") if isinstance(insights.get("track_and_tags"), dict) else {}
    pain_points = insights.get("reader_pain_points") if isinstance(insights.get("reader_pain_points"), dict) else {}

    title = str(bp.get("title") or track_info.get("primary_track") or "未命名策划案").strip()
    subgenre = str(bp.get("genre") or track_info.get("primary_track") or base_preset.premise_contract.subgenre).strip()
    core_hook = str(bp.get("opening_hook") or bp.get("synopsis") or base_preset.premise_contract.core_hook).strip()

    raw_twist = ""
    gf = bp.get("golden_finger") if isinstance(bp.get("golden_finger"), dict) else {}
    if gf:
        raw_twist = f"{gf.get('name', '')}：{gf.get('cost_or_limit', '')}".strip("：")
    anti_trope_twist = raw_twist or base_preset.premise_contract.anti_trope_twist

    taboos: list[str] = []
    for item in bp.get("hard_constraints") or []:
        if isinstance(item, dict) and str(item.get("rule") or "").strip():
            taboos.append(str(item["rule"]).strip())
    for pt in pain_points.get("poison_points_to_avoid") or []:
        if str(pt).strip():
            taboos.append(str(pt).strip())
    if not taboos:
        taboos = list(base_preset.premise_contract.hard_taboos)

    premise = PremiseContract(
        subgenre=subgenre,
        core_hook=core_hook[:500],
        anti_trope_twist=anti_trope_twist[:400],
        hard_taboos=list(dict.fromkeys(taboos))[:8],
    )

    pacing = base_preset.pacing_contract.model_copy(deep=True)
    dialogue_ratio = (extracted_style or bp.get("style_profile") or {}).get("dialogue_ratio")
    if isinstance(dialogue_ratio, (int, float)) and 0.05 <= float(dialogue_ratio) <= 0.7:
        pacing.chapter_rhythm.min_dialogue_ratio = round(max(0.18, float(dialogue_ratio) * 0.9), 2)

    tone_samples = (
        [s.strip() for s in req.tone_anchor_samples if s.strip()][:2]
        if req.tone_anchor_samples
        else list(base_preset.style_lexicon.tone_anchor_samples)
    )
    if not tone_samples:
        tone_samples = list(base_preset.style_lexicon.tone_anchor_samples)

    top_phrases = (
        [p.strip() for p in req.banned_phrases_top if p.strip()][:15]
        if req.banned_phrases_top
        else list(base_preset.style_lexicon.banned_phrases_top)
    )
    style = StyleLexicon(
        banned_phrases_top=top_phrases,
        banned_phrases_full_ref=base_preset.style_lexicon.banned_phrases_full_ref,
        tone_anchor_samples=tone_samples,
    )

    profile_name = (req.name or "").strip() or f"{title} · {'番茄' if req.platform_target == 'fanqie' else ('起点' if req.platform_target == 'qidian' else '定制')}契约"
    create_req = TrendProfileCreate(
        name=profile_name[:200],
        preset_key=req.preset_key or base_preset.preset_key,
        source_kit_id=str(kit_row["id"]),
        platform_target=req.platform_target,
        status="active",
        premise_contract=premise,
        pacing_contract=pacing,
        style_lexicon=style,
    )
    return await create_profile(store, workspace_id=workspace_id, user_id=user_id, req=create_req)


def _classify_change_scope(
    before: TrendProfileSummary,
    req: TrendProfilePatch,
) -> ChangeScope:
    style_changed = (
        req.style_lexicon is not None
        and req.style_lexicon.model_dump() != before.style_lexicon.model_dump()
    )
    premise_or_platform_changed = (
        (req.platform_target is not None and req.platform_target != before.platform_target)
        or (
            req.premise_contract is not None
            and req.premise_contract.model_dump() != before.premise_contract.model_dump()
        )
        or (
            req.pacing_contract is not None
            and req.pacing_contract.model_dump() != before.pacing_contract.model_dump()
        )
    )
    if style_changed and premise_or_platform_changed:
        return "mixed"
    if style_changed:
        return "style_lexicon_only"
    if premise_or_platform_changed:
        return "premise_or_platform"
    return "style_lexicon_only" if req.style_lexicon is not None else "premise_or_platform"


async def update_profile(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    profile_id: str,
    expected_version: int,
    req: TrendProfilePatch,
) -> TrendProfilePatchResponse:
    """Update a TrendStyleProfile with optimistic locking, version sync & scoped dirty marking."""
    before = await get_profile(store, workspace_id=workspace_id, profile_id=profile_id)
    values = req.model_dump(exclude_unset=True, exclude_none=True)
    if not values:
        raise ApiError("no profile fields provided to update", status_code=400)

    change_scope = _classify_change_scope(before, req)
    db_values: dict[str, Any] = {}
    if "name" in values:
        db_values["name"] = str(values["name"]).strip()
    if "platform_target" in values:
        db_values["platform_target"] = values["platform_target"]
    if "status" in values:
        db_values["status"] = values["status"]
    if req.premise_contract is not None:
        db_values["premise_contract"] = req.premise_contract.model_dump_json()
    if req.pacing_contract is not None:
        db_values["pacing_contract"] = req.pacing_contract.model_dump_json()
    if req.style_lexicon is not None:
        db_values["style_lexicon"] = req.style_lexicon.model_dump_json()

    if not db_values:
        raise ApiError("no profile fields provided to update", status_code=400)

    # Jsonb columns need CAST(:v_col AS jsonb) or direct execute, so use parameterized SQL cleanly.
    set_clauses: list[str] = []
    params: dict[str, Any] = {
        "id": profile_id,
        "ws": workspace_id,
        "expected": expected_version,
    }
    for key, val in db_values.items():
        if key in {"premise_contract", "pacing_contract", "style_lexicon"}:
            set_clauses.append(f"{key} = CAST(:{key} AS jsonb)")
        else:
            set_clauses.append(f"{key} = :{key}")
        params[key] = val

    saved_row = await store.fetch_one(
        f"UPDATE trend_style_profiles SET {', '.join(set_clauses)}, version = version + 1 "
        "WHERE id = :id AND workspace_id = :ws AND version = :expected "
        "RETURNING *",
        params,
    )
    if saved_row is None:
        raise ConflictError("trend style profile version conflict")

    updated = _row_to_summary(saved_row)
    await _record_revision(store, profile=updated, user_id=user_id, change_scope=change_scope)

    # Version-following semantics: sync bound books' target trend_profile_version so newly generated
    # chapters read the latest active version, while leaving chapters.applied_profile_version untouched.
    synced_books_count = await store.execute(
        "UPDATE books SET trend_profile_version = :new_ver, version = version + 1 "
        "WHERE workspace_id = :ws AND trend_profile_id = :pid",
        {"new_ver": updated.version, "ws": workspace_id, "pid": profile_id},
    )

    marked_dirty = 0
    if change_scope == "style_lexicon_only":
        # Refinement 2: mark ALL existing chapters with non-empty prose (draft AND published)
        # as style_dirty = true, NEVER touching fact_snapshots.is_dirty.
        reason = f"词库/语感规则升级至 v{updated.version}，建议执行 Ledger 不变去 AI 味润色"
        marked_dirty = await store.execute(
            "UPDATE chapters c SET style_dirty = true, style_dirty_reason = :reason, "
            "version = c.version + 1, updated_at = now() "
            "FROM books b "
            "WHERE c.book_id = b.id "
            "AND c.workspace_id = :ws AND b.workspace_id = :ws "
            "AND b.trend_profile_id = :pid "
            "AND length(trim(coalesce(c.content, ''))) > 0",
            {"reason": reason, "ws": workspace_id, "pid": profile_id},
        )

    return TrendProfilePatchResponse(
        profile=updated,
        change_scope=change_scope,
        synced_books_count=int(synced_books_count or 0),
        marked_style_dirty_chapters=int(marked_dirty or 0),
        historical_chapters_preserved=(change_scope != "style_lexicon_only"),
    )


async def bind_book_profile(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    expected_book_version: int,
    req: BindBookProfileRequest,
) -> BookProfileBindingResponse:
    book_row = await store.fetch_one(
        "SELECT id, version FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": workspace_id},
    )
    if book_row is None:
        raise NotFoundError("book not found")

    profile: TrendProfileSummary | None = None
    target_version: int | None = None
    if req.profile_id:
        profile = await get_profile(store, workspace_id=workspace_id, profile_id=req.profile_id)
        target_version = profile.version

    ok = await store.update_versioned(
        "books",
        book_id,
        workspace_id,
        expected_book_version,
        {
            "trend_profile_id": req.profile_id,
            "trend_profile_version": target_version,
        },
    )
    if not ok:
        raise ConflictError("book version conflict while binding trend profile")

    return BookProfileBindingResponse(
        book_id=book_id,
        version=expected_book_version + 1,
        trend_profile_id=req.profile_id,
        trend_profile_version=target_version,
        profile=profile,
    )


async def load_book_active_profile(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
) -> TrendProfileSummary | None:
    """Resolve the active TrendStyleProfile bound to a book (None for unbound legacy books)."""
    book_row = await store.fetch_one(
        "SELECT trend_profile_id, trend_profile_version FROM books "
        "WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": workspace_id},
    )
    if book_row is None or not book_row.get("trend_profile_id"):
        return None

    pid = str(book_row["trend_profile_id"])
    row = await store.fetch_one(
        "SELECT * FROM trend_style_profiles WHERE id = :id AND workspace_id = :ws",
        {"id": pid, "ws": workspace_id},
    )
    if row is None:
        return None

    target_ver = book_row.get("trend_profile_version")
    if target_ver is not None and int(row["version"]) != int(target_ver):
        rev = await store.fetch_one(
            "SELECT snapshot FROM trend_style_profile_revisions "
            "WHERE profile_id = :pid AND workspace_id = :ws AND version = :ver",
            {"pid": pid, "ws": workspace_id, "ver": int(target_ver)},
        )
        if rev is not None:
            snap = _decode_json(rev.get("snapshot"))
            if snap:
                return TrendProfileSummary.model_validate(snap)

    return _row_to_summary(row)
