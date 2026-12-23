"""Domain service for TrendStyleProfile CRUD, freeze-from-kit, versioning & book binding."""

from __future__ import annotations

from datetime import datetime, timezone
import json
import re
from typing import Any

from app.core.errors import ApiError, ConflictError, NotFoundError
from app.modules.trend_profile.presets import default_preset_for_platform, get_preset
from app.modules.trend_profile.schemas import (
    BindBookProfileRequest,
    BookProfileBindingResponse,
    ChangeScope,
    FreezeProfileRequest,
    GoldenChapterBeat,
    PacingContract,
    PlatformTarget,
    PremiseContract,
    StyleLexicon,
    TrendProfileCreate,
    TrendProfileDraftResponse,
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


_CH_BEAT_RE = re.compile(
    r"第\s*([123一二三])\s*[章节段][:：\s]*([^→\n；;]+)"
)


def _parse_opening_three_beats(text: str) -> list[GoldenChapterBeat]:
    """Parse '第1章...→第2章...→第3章...' summaries into GoldenChapterBeat items."""
    if not text.strip():
        return []
    num_map = {"1": 1, "一": 1, "2": 2, "二": 2, "3": 3, "三": 3}
    found: dict[int, GoldenChapterBeat] = {}
    for match in _CH_BEAT_RE.finditer(text):
        ch_num = num_map.get(match.group(1))
        desc = match.group(2).strip("。；; ")
        if ch_num in (1, 2, 3) and desc and ch_num not in found:
            found[ch_num] = GoldenChapterBeat(
                chapter_num=ch_num,  # type: ignore[arg-type]
                must_hit=desc,
                hook_type="章节关键反转与强钩子收尾" if ch_num < 3 else "阶段清算与更高阶悬念断章",
            )
    return [found[k] for k in sorted(found)]


def _merge_golden_beats_with_preset(
    extracted: list[GoldenChapterBeat],
    preset_beats: list[GoldenChapterBeat],
) -> tuple[list[GoldenChapterBeat], str]:
    by_num: dict[int, GoldenChapterBeat] = {}
    for item in extracted:
        by_num[item.chapter_num] = item
    used_preset = False
    for preset_item in preset_beats:
        if preset_item.chapter_num not in by_num:
            by_num[preset_item.chapter_num] = preset_item.model_copy(deep=True)
            used_preset = True
    merged = [by_num[k] for k in sorted(by_num)]
    if extracted and not used_preset:
        source_tag = "kit"
    elif extracted and used_preset:
        source_tag = "kit+preset"
    else:
        source_tag = "preset"
    return merged, source_tag


async def build_profile_draft_from_kit(
    store: StateStore,
    *,
    workspace_id: str,
    kit_id: str,
    platform_target: PlatformTarget = "fanqie",
    preset_key: str | None = None,
) -> TrendProfileDraftResponse:
    """Derive a pre-filled TrendStyleProfile draft from upstream deconstruct/remix/radar artifacts.

    Only missing subfields fall back to the platform preset so extracted hooks,
    opening chapter beats, and tone anchor samples are preserved intact.
    """
    kit_row = await store.fetch_one(
        "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
        {"id": kit_id, "ws": workspace_id},
    )
    if kit_row is None:
        raise NotFoundError("planning kit not found")

    source_mode = str(kit_row.get("source_mode") or "spark_card")
    bp = _decode_json(kit_row.get("blueprint_data"))
    notes = _decode_json(kit_row.get("deconstruction_notes"))
    insights = _decode_json(kit_row.get("market_insights"))
    extracted_style = _decode_json(kit_row.get("extracted_style"))
    hints = notes.get("profile_draft_hints") if isinstance(notes.get("profile_draft_hints"), dict) else {}
    empirical = notes.get("empirical_metrics") if isinstance(notes.get("empirical_metrics"), dict) else {}
    emp_golden = empirical.get("golden_three_landing") if isinstance(empirical.get("golden_three_landing"), dict) else {}
    emp_climax = empirical.get("climax_cycle") if isinstance(empirical.get("climax_cycle"), dict) else {}
    emp_cost = empirical.get("golden_finger_cost_curve") if isinstance(empirical.get("golden_finger_cost_curve"), dict) else {}
    emp_fp = (
        empirical.get("dialogue_and_sentence_fingerprint")
        if isinstance(empirical.get("dialogue_and_sentence_fingerprint"), dict)
        else {}
    )

    base_preset = get_preset(preset_key) or default_preset_for_platform(platform_target)
    track_info = insights.get("track_and_tags") if isinstance(insights.get("track_and_tags"), dict) else {}
    pain_points = insights.get("reader_pain_points") if isinstance(insights.get("reader_pain_points"), dict) else {}

    field_sources: dict[str, str] = {}

    # 1. premise_contract (notes hints -> blueprint_data -> preset fallback per missing subfield)
    hint_premise = hints.get("premise_contract") if isinstance(hints.get("premise_contract"), dict) else {}
    title = str(bp.get("title") or notes.get("benchmark_title") or track_info.get("primary_track") or "未命名策划案").strip()

    subgenre = str(
        hint_premise.get("subgenre")
        or bp.get("genre")
        or notes.get("genre")
        or track_info.get("primary_track")
        or ""
    ).strip()
    core_hook = str(
        hint_premise.get("core_hook")
        or bp.get("opening_hook")
        or bp.get("synopsis")
        or ""
    ).strip()

    raw_twist = str(hint_premise.get("anti_trope_twist") or "").strip()
    if not raw_twist:
        gf = bp.get("golden_finger") if isinstance(bp.get("golden_finger"), dict) else {}
        if gf:
            raw_twist = f"{gf.get('name', '')}：{gf.get('cost_or_limit', '')}".strip("：")
        if not raw_twist and isinstance(notes.get("anti_collision_rules"), list) and notes["anti_collision_rules"]:
            raw_twist = "；".join(str(x).strip() for x in notes["anti_collision_rules"][:2] if str(x).strip())

    taboos: list[str] = [
        str(t).strip()
        for t in (hint_premise.get("hard_taboos") or [])
        if str(t).strip()
    ]
    for item in bp.get("hard_constraints") or []:
        if isinstance(item, dict) and str(item.get("rule") or "").strip():
            taboos.append(str(item["rule"]).strip())
    for pt in pain_points.get("poison_points_to_avoid") or []:
        if str(pt).strip():
            taboos.append(str(pt).strip())

    # Enrich premise & taboos from batch empirical_metrics when present (zero breaking changes)
    emp_climax_summary = str(emp_climax.get("summary") or "").strip()
    if emp_climax_summary and emp_climax.get("avg_minor_interval") is not None:
        taboos.append(f"实证节奏锚定：{emp_climax_summary}")
    emp_cost_summary = str(emp_cost.get("summary") or "").strip()
    if emp_cost_summary and int(emp_cost.get("total_cost_hits") or 0) > 0:
        taboos.append(f"实证代价约束：{emp_cost_summary}")
    if emp_climax_summary and emp_climax.get("avg_major_interval") is not None:
        climax_note = f"高潮周期参考：{emp_climax_summary}"
        if climax_note not in raw_twist:
            raw_twist = f"{raw_twist}；{climax_note}".strip("；") if raw_twist else climax_note

    from_kit_premise = bool(subgenre or core_hook or raw_twist or taboos)
    used_preset_premise = not (subgenre and core_hook and raw_twist and taboos)
    premise = PremiseContract(
        subgenre=subgenre or base_preset.premise_contract.subgenre,
        core_hook=(core_hook or base_preset.premise_contract.core_hook)[:500],
        anti_trope_twist=(raw_twist or base_preset.premise_contract.anti_trope_twist)[:400],
        hard_taboos=list(dict.fromkeys(taboos or base_preset.premise_contract.hard_taboos))[:8],
    )
    field_sources["premise_contract"] = (
        f"kit:{source_mode}" if from_kit_premise and not used_preset_premise
        else ("kit+preset" if from_kit_premise else f"preset:{base_preset.preset_key}")
    )

    # 2. pacing_contract.golden_3_chapters & chapter_rhythm
    raw_golden = notes.get("golden_3_chapters") or hints.get("golden_3_chapters") or []
    extracted_beats: list[GoldenChapterBeat] = []
    if isinstance(raw_golden, list):
        for item in raw_golden:
            if isinstance(item, dict) and item.get("chapter_num") in (1, 2, 3):
                try:
                    extracted_beats.append(GoldenChapterBeat.model_validate(item))
                except Exception:
                    continue
    if not extracted_beats:
        hook_text = str(bp.get("opening_hook") or "")
        selected_spark = notes.get("selected_spark") if isinstance(notes.get("selected_spark"), dict) else {}
        if selected_spark.get("opening_three_chapters"):
            hook_text = str(selected_spark["opening_three_chapters"])
        extracted_beats = _parse_opening_three_beats(hook_text)
    if not extracted_beats and isinstance(notes.get("chapter_beats_pattern"), list):
        for seg in notes["chapter_beats_pattern"][:3]:
            if not isinstance(seg, dict):
                continue
            seg_num = int(seg.get("segment_index") or 0)
            if seg_num in (1, 2, 3):
                opening = str(seg.get("opening_snippet") or "").strip()
                ending = str(seg.get("ending_hook_snippet") or "").strip()
                if opening or ending:
                    extracted_beats.append(
                        GoldenChapterBeat(
                            chapter_num=seg_num,  # type: ignore[arg-type]
                            must_hit=f"第{seg_num}节段切入「{opening}」" if opening else f"第{seg_num}章高密度冲突推进",
                            hook_type=f"断章锚点：「{ending}」" if ending else "危机反转断章",
                        )
                    )

    if not extracted_beats and isinstance(emp_golden.get("chapters"), list):
        for ch_item in emp_golden["chapters"][:3]:
            if not isinstance(ch_item, dict):
                continue
            ch_num = int(ch_item.get("chapter_num") or 0)
            if ch_num in (1, 2, 3):
                opening = str(ch_item.get("opening_snippet") or "").strip()
                ending = str(ch_item.get("ending_hook_snippet") or "").strip()
                signals = [str(s) for s in (ch_item.get("landing_signals") or []) if str(s)]
                signal_suffix = f"（命中：{', '.join(signals[:3])}）" if signals else ""
                extracted_beats.append(
                    GoldenChapterBeat(
                        chapter_num=ch_num,  # type: ignore[arg-type]
                        must_hit=(
                            f"第{ch_num}章切入「{opening}」{signal_suffix}"
                            if opening
                            else f"第{ch_num}章高密度冲突推进{signal_suffix}"
                        ),
                        hook_type=f"断章锚点：「{ending}」" if ending else "危机反转断章",
                    )
                )

    merged_golden, golden_src_kind = _merge_golden_beats_with_preset(
        extracted_beats, base_preset.pacing_contract.golden_3_chapters
    )
    field_sources["golden_3_chapters"] = (
        f"kit:{source_mode}" if golden_src_kind == "kit"
        else ("kit+preset" if golden_src_kind == "kit+preset" else f"preset:{base_preset.preset_key}")
    )

    pacing = base_preset.pacing_contract.model_copy(deep=True)
    pacing.golden_3_chapters = merged_golden
    style_fp = extracted_style or (bp.get("style_profile") if isinstance(bp.get("style_profile"), dict) else {}) or {}
    dialogue_ratio = (
        emp_fp.get("avg_dialogue_ratio")
        if isinstance(emp_fp.get("avg_dialogue_ratio"), (int, float))
        else style_fp.get("dialogue_ratio")
    )
    avg_sentence_len = (
        emp_fp.get("avg_sentence_length")
        if isinstance(emp_fp.get("avg_sentence_length"), (int, float))
        else style_fp.get("avg_sentence_length")
    )
    if isinstance(dialogue_ratio, (int, float)) and 0.05 <= float(dialogue_ratio) <= 0.75:
        pacing.chapter_rhythm.min_dialogue_ratio = round(max(0.16, float(dialogue_ratio) * 0.9), 2)
    if isinstance(avg_sentence_len, (int, float)):
        if float(avg_sentence_len) <= 18:
            pacing.chapter_rhythm.max_avg_paragraph_chars = min(pacing.chapter_rhythm.max_avg_paragraph_chars, 95)
        elif float(avg_sentence_len) >= 28:
            pacing.chapter_rhythm.max_avg_paragraph_chars = max(pacing.chapter_rhythm.max_avg_paragraph_chars, 145)
    if int(emp_golden.get("end_hook_hit_count") or 0) > 0:
        pacing.chapter_rhythm.cliffhanger_required = True
    if empirical:
        field_sources["empirical_metrics"] = f"kit:{source_mode}:empirical"
        if isinstance(emp_fp.get("avg_dialogue_ratio"), (int, float)) or isinstance(
            emp_fp.get("avg_sentence_length"), (int, float)
        ):
            field_sources["chapter_rhythm"] = f"kit:{source_mode}:empirical"

    # 3. style_lexicon (tone_anchor_samples + banned_phrases_top <= 15)
    raw_samples = notes.get("tone_anchor_samples") or hints.get("tone_anchor_samples") or []
    valid_samples = [
        str(s).strip()
        for s in (raw_samples if isinstance(raw_samples, list) else [])
        if len(str(s).strip()) >= 20
    ][:2]
    if valid_samples:
        tone_samples = valid_samples
        field_sources["tone_anchor_samples"] = f"kit:{source_mode}"
    else:
        tone_samples = list(base_preset.style_lexicon.tone_anchor_samples)
        field_sources["tone_anchor_samples"] = f"preset:{base_preset.preset_key}"

    custom_cliches = [
        str(c).strip()
        for c in (style_fp.get("forbidden_cliches") or [])
        if str(c).strip()
    ]
    top_phrases = list(
        dict.fromkeys([*custom_cliches, *base_preset.style_lexicon.banned_phrases_top])
    )[:15]
    field_sources["banned_phrases_top"] = "kit+preset" if custom_cliches else f"preset:{base_preset.preset_key}"

    style = StyleLexicon(
        banned_phrases_top=top_phrases,
        banned_phrases_full_ref=base_preset.style_lexicon.banned_phrases_full_ref,
        tone_anchor_samples=tone_samples,
    )

    plat_label = "番茄" if platform_target == "fanqie" else ("起点" if platform_target == "qidian" else "定制")
    return TrendProfileDraftResponse(
        kit_id=str(kit_row["id"]),
        source_mode=source_mode,
        platform_target=platform_target,
        preset_key=preset_key or base_preset.preset_key,
        name=f"{title} · {plat_label}契约"[:200],
        premise_contract=premise,
        pacing_contract=pacing,
        style_lexicon=style,
        field_sources=field_sources,
    )


async def freeze_kit_to_profile(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    kit_id: str,
    req: FreezeProfileRequest,
) -> TrendProfileSummary:
    """Freeze a planning_kit's derived draft + HITL overrides into a versioned TrendStyleProfile."""
    draft = await build_profile_draft_from_kit(
        store,
        workspace_id=workspace_id,
        kit_id=kit_id,
        platform_target=req.platform_target,
        preset_key=req.preset_key,
    )

    premise = req.premise_contract or draft.premise_contract
    pacing = (req.pacing_contract or draft.pacing_contract).model_copy(deep=True)
    if req.golden_3_chapters is not None:
        merged_map = {item.chapter_num: item for item in pacing.golden_3_chapters}
        for override_beat in req.golden_3_chapters:
            merged_map[override_beat.chapter_num] = override_beat
        pacing.golden_3_chapters = [merged_map[k] for k in sorted(merged_map)]

    base_style = req.style_lexicon or draft.style_lexicon
    top_phrases = (
        list(req.banned_phrases_top)
        if req.banned_phrases_top is not None
        else list(base_style.banned_phrases_top)
    )
    tone_samples = (
        list(req.tone_anchor_samples)
        if req.tone_anchor_samples is not None
        else list(base_style.tone_anchor_samples)
    )
    style = StyleLexicon(
        banned_phrases_top=top_phrases,
        banned_phrases_full_ref=base_style.banned_phrases_full_ref,
        tone_anchor_samples=tone_samples,
    )

    profile_name = (req.name or "").strip() or draft.name
    create_req = TrendProfileCreate(
        name=profile_name[:200],
        preset_key=req.preset_key or draft.preset_key,
        source_kit_id=draft.kit_id,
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
