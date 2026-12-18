"""Domain service for Pre-Writing Hub: Market Radar, 4 Blueprint Skills, and Book Instantiation."""

from datetime import datetime, timezone
import json
from typing import Any
from uuid import UUID, uuid4

from pydantic import ValidationError

from app.core.config import get_settings
from app.core.errors import ApiError, ConflictError, ForbiddenError, NotFoundError
from app.modules.prewriting.schemas import (
    BatchDeletePlanningKitsRequest,
    BatchDeletePlanningKitsResponse,
    BlueprintGenerateRequest,
    BlueprintGenerateResponse,
    BoardItem,
    BookBlueprint,
    DeletePlanningKitResponse,
    InstantiateBookRequest,
    InstantiateBookResponse,
    MarketInsights,
    PlanningKitSummary,
    PrewritingIngestRequest,
    PrewritingIngestResponse,
    RegenerateIdeasRequest,
    RegenerateIdeasResponse,
    RemixCandidate,
    SparkCardDrawRequest,
    SparkCardDrawResponse,
)
from app.modules.rag.embedding import build_embedding
from app.modules.rag.service import index_document
from app.modules.trend_profile.schemas import FreezeProfileRequest
from app.modules.trend_profile.service import freeze_kit_to_profile, get_profile
from app.plugins.manifest import BUILTIN_MANIFEST_BY_ID
from app.plugins.pua_guard import (
    has_pua,
    inspect_board_items_pua,
    parse_fanqie_categories_json,
)
from app.plugins.registry import get_plugin, seed_builtin_plugins
from app.plugins.sandbox import execute_sandboxed
from app.plugins.skills import (
    analyze_market_radar,
    maybe_draw_spark_grids_with_llm,
    maybe_generate_sparks_with_llm,
    parse_csv_or_text_items,
    parse_vision_screenshot_items,
    resolve_spark_dimensions,
    run_forge_remix_blueprint,
    run_market_radar_blueprint,
    run_single_deconstruct_blueprint,
    run_spark_card_blueprint,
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


def _row_to_kit_summary(row: dict[str, Any]) -> PlanningKitSummary:
    return PlanningKitSummary(
        id=str(row["id"]),
        workspace_id=str(row["workspace_id"]),
        book_id=str(row["book_id"]) if row.get("book_id") is not None else None,
        created_by=str(row["created_by"]),
        version=int(row.get("version") or 1),
        source_mode=str(row["source_mode"]),
        status=str(row["status"]),
        market_insights=_decode_json(row.get("market_insights")),
        deconstruction_notes=_decode_json(row.get("deconstruction_notes")),
        extracted_style=_decode_json(row.get("extracted_style")),
        blueprint_data=_decode_json(row.get("blueprint_data")),
        book_outline=str(row.get("book_outline") or ""),
        created_at=_iso(row.get("created_at")),
        updated_at=_iso(row.get("updated_at")),
    )


async def _load_workspace_settings(store: StateStore, workspace_id: str) -> dict[str, Any]:
    row = await store.fetch_one(
        "SELECT settings FROM workspaces WHERE id = :ws",
        {"ws": workspace_id},
    )
    if row is None:
        return {}
    return _decode_json(row.get("settings"))


async def _save_workspace_settings(
    store: StateStore,
    workspace_id: str,
    settings: dict[str, Any],
) -> None:
    await store.execute(
        "UPDATE workspaces SET settings = CAST(:settings AS jsonb), version = version + 1 "
        "WHERE id = :ws",
        {"ws": workspace_id, "settings": json.dumps(settings, ensure_ascii=False)},
    )


async def _ensure_plugin_enabled(
    store: StateStore,
    workspace_id: str,
    user_id: str,
    plugin_id: str,
) -> None:
    await seed_builtin_plugins(store, workspace_id, user_id)
    plugin = await get_plugin(store, workspace_id, plugin_id)
    if plugin is not None and not plugin["is_enabled"]:
        raise ForbiddenError(f"Plugin '{plugin_id}' is disabled in this workspace")


async def ingest_market_board(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    req: PrewritingIngestRequest,
) -> PrewritingIngestResponse:
    """Ingest market ranking data via JSON, Text/CSV, and/or Vision adapters into workspace inspiration pool."""
    await _ensure_plugin_enabled(store, workspace_id, user_id, "market_radar")
    mock_mode = get_settings().llm_mock_mode

    adapters_used: list[str] = []
    normalized_items: list[BoardItem] = []

    if req.items:
        adapters_used.append(req.ingest_plugin or "standard_json")
        normalized_items.extend(req.items)

    if req.categories:
        cat_items = parse_fanqie_categories_json({"categories": req.categories})
        if cat_items:
            adapters_used.append("fanqie_categories_json")
            normalized_items.extend(cat_items)

    raw_text_for_csv = req.raw_text
    if raw_text_for_csv and raw_text_for_csv.strip().startswith(("{", "[")):
        try:
            parsed_raw = json.loads(raw_text_for_csv.strip())
            if isinstance(parsed_raw, dict) and (
                isinstance(parsed_raw.get("categories"), list)
                or isinstance(parsed_raw.get("books"), list)
                or isinstance(parsed_raw.get("items"), list)
            ):
                if isinstance(parsed_raw.get("items"), list):
                    json_items = [BoardItem.model_validate(it) for it in parsed_raw["items"] if isinstance(it, dict)]
                else:
                    json_items = parse_fanqie_categories_json(parsed_raw)
                if json_items:
                    adapters_used.append("standard_json")
                    normalized_items.extend(json_items)
                    raw_text_for_csv = None
        except Exception:
            pass

    if (raw_text_for_csv and raw_text_for_csv.strip()) or (req.csv_text and req.csv_text.strip()):
        await _ensure_plugin_enabled(store, workspace_id, user_id, "csv_ingest_adapter")
        csv_items = await execute_sandboxed(
            BUILTIN_MANIFEST_BY_ID["csv_ingest_adapter"],
            workspace_id=workspace_id,
            user_id=user_id,
            llm_mock_mode=mock_mode,
            runner=lambda _ctx: parse_csv_or_text_items(
                raw_text=raw_text_for_csv,
                csv_text=req.csv_text,
            ),
        )
        if csv_items:
            adapters_used.append("csv_ingest_adapter")
            normalized_items.extend(csv_items)

    if (req.image_base64 and req.image_base64.strip()) or (req.screenshot_note and req.screenshot_note.strip()):
        await _ensure_plugin_enabled(store, workspace_id, user_id, "vision_board_adapter")
        vision_items = await execute_sandboxed(
            BUILTIN_MANIFEST_BY_ID["vision_board_adapter"],
            workspace_id=workspace_id,
            user_id=user_id,
            llm_mock_mode=mock_mode,
            runner=lambda ctx: parse_vision_screenshot_items(
                image_base64=req.image_base64,
                screenshot_note=req.screenshot_note,
                llm_mock_mode=ctx.llm_mock_mode,
            ),
        )
        if vision_items:
            adapters_used.append("vision_board_adapter")
            normalized_items.extend(vision_items)

    if not normalized_items:
        raise ApiError(
            "ingest requires at least one of items, categories, raw_text, csv_text, image_base64, or screenshot_note",
            status_code=400,
        )

    # Tiered Unicode PUA guard: quarantine garbled titles/intros while preserving numerical stats & last_chapter.
    pua_report = inspect_board_items_pua(normalized_items)

    insights = await execute_sandboxed(
        BUILTIN_MANIFEST_BY_ID["market_radar"],
        workspace_id=workspace_id,
        user_id=user_id,
        llm_mock_mode=mock_mode,
        runner=lambda ctx: analyze_market_radar(
            normalized_items,
            source_platform=req.source_platform,
            board_name=req.board_name,
            llm_mock_mode=ctx.llm_mock_mode,
            pua_report=pua_report,
        ),
    )

    if not mock_mode:
        track = insights.track_and_tags
        rising = [str(t.get("tag") or "") for t in (track.get("rising_tags") or []) if isinstance(t, dict)]
        primary_track = str(track.get("primary_track") or (rising[0] if rising else "都市高武"))
        secondary_tag = rising[1] if len(rising) > 1 else "反套路"
        tertiary_tag = rising[2] if len(rising) > 2 else "高智商博弈"
        live_sparks = await execute_sandboxed(
            BUILTIN_MANIFEST_BY_ID["market_radar"],
            workspace_id=workspace_id,
            user_id=user_id,
            llm_mock_mode=mock_mode,
            runner=lambda ctx: maybe_generate_sparks_with_llm(
                primary_track,
                secondary_tag,
                tertiary_tag,
                ranked_tags=rising,
                top_titles=list((insights.title_synopsis_formulas or {}).get("top_examples") or []),
                llm_mock_mode=ctx.llm_mock_mode,
            ),
        )
        insights = insights.model_copy(update={"candidate_sparks": live_sparks})

    stored_insights = {
        **insights.model_dump(),
        "ingest_meta": {
            "source_platform": req.source_platform,
            "board_name": req.board_name,
            "captured_at": req.captured_at or datetime.now(timezone.utc).isoformat(),
            "ingest_plugin": req.ingest_plugin,
            "adapters_used": adapters_used,
            "pua_report": pua_report,
        },
        "raw_items": [item.model_dump() for item in normalized_items],
    }

    row = await store.fetch_one(
        "INSERT INTO planning_kits ("
        "workspace_id, book_id, created_by, source_mode, market_insights, "
        "deconstruction_notes, extracted_style, blueprint_data, status"
        ") VALUES ("
        ":ws, NULL, :uid, 'market_radar', CAST(:insights AS jsonb), "
        "'{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'draft'"
        ") RETURNING *",
        {
            "ws": workspace_id,
            "uid": user_id,
            "insights": json.dumps(stored_insights, ensure_ascii=False),
        },
    )
    assert row is not None

    return PrewritingIngestResponse(
        kit_id=str(row["id"]),
        source_mode="market_radar",
        status=str(row["status"]),
        source_platform=req.source_platform,
        board_name=req.board_name,
        ingest_adapters_used=adapters_used,
        normalized_items=normalized_items,
        market_insights=insights,
        version=int(row["version"]),
        pua_report=pua_report,
        pua_warnings=list(pua_report.get("warnings") or []),
    )


async def list_planning_kits(
    store: StateStore,
    *,
    workspace_id: str,
    source_mode: str | None = None,
    status: str | None = None,
) -> list[PlanningKitSummary]:
    clauses = ["workspace_id = :ws"]
    params: dict[str, Any] = {"ws": workspace_id}
    if source_mode:
        clauses.append("source_mode = :source_mode")
        params["source_mode"] = source_mode
    if status:
        clauses.append("status = :status")
        params["status"] = status

    rows = await store.fetch_all(
        f"SELECT * FROM planning_kits WHERE {' AND '.join(clauses)} "
        "ORDER BY updated_at DESC, created_at DESC",
        params,
    )
    return [_row_to_kit_summary(row) for row in rows]


async def get_planning_kit(
    store: StateStore,
    *,
    workspace_id: str,
    kit_id: str,
) -> PlanningKitSummary:
    row = await store.fetch_one(
        "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
        {"id": kit_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("planning kit not found")
    return _row_to_kit_summary(row)


def _is_kit_instantiated(row: dict[str, Any]) -> tuple[bool, str | None]:
    book_id_val = str(row["book_id"]) if row.get("book_id") else None
    is_instantiated = bool(book_id_val) or str(row.get("status") or "") == "instantiated"
    return is_instantiated, book_id_val


async def _unlink_and_delete_kit_row(
    store: StateStore,
    *,
    workspace_id: str,
    row: dict[str, Any],
    is_instantiated: bool,
) -> None:
    """Safely detach any linked book_id before removing a planning_kits row (never touches books)."""
    kit_id = str(row["id"])
    if is_instantiated:
        await store.execute(
            "UPDATE planning_kits SET book_id = NULL, status = 'archived', version = version + 1 "
            "WHERE id = :id AND workspace_id = :ws",
            {"id": kit_id, "ws": workspace_id},
        )
    await store.execute(
        "DELETE FROM planning_kits WHERE id = :id AND workspace_id = :ws",
        {"id": kit_id, "ws": workspace_id},
    )


async def delete_planning_kit(
    store: StateStore,
    *,
    workspace_id: str,
    kit_id: str,
    force: bool = False,
) -> DeletePlanningKitResponse:
    """Delete a planning kit in the current workspace, protecting instantiated books."""
    row = await store.fetch_one(
        "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
        {"id": kit_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("planning kit not found")

    is_instantiated, book_id_val = _is_kit_instantiated(row)
    if is_instantiated and not force:
        raise ConflictError(
            "该档案已关联作品，如需移除请传入 ?force=true 仅解除关联并归档/删除策划档案"
        )

    await _unlink_and_delete_kit_row(
        store,
        workspace_id=workspace_id,
        row=row,
        is_instantiated=is_instantiated,
    )
    return DeletePlanningKitResponse(
        kit_id=str(row["id"]),
        deleted=True,
        unlinked_book_id=book_id_val,
        forced=bool(force and is_instantiated),
    )


async def batch_delete_planning_kits(
    store: StateStore,
    *,
    workspace_id: str,
    req: BatchDeletePlanningKitsRequest,
) -> BatchDeletePlanningKitsResponse:
    """Batch delete planning kits in the current workspace without touching books."""
    deleted_ids: list[str] = []
    skipped_instantiated_ids: list[str] = []
    not_found_ids: list[str] = []

    seen: set[str] = set()
    for raw_id in req.kit_ids:
        kid = (raw_id or "").strip()
        if not kid or kid in seen:
            continue
        seen.add(kid)
        try:
            UUID(kid)
        except ValueError:
            not_found_ids.append(kid)
            continue

        row = await store.fetch_one(
            "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
            {"id": kid, "ws": workspace_id},
        )
        if row is None:
            not_found_ids.append(kid)
            continue

        is_instantiated, _ = _is_kit_instantiated(row)
        if is_instantiated and not req.force:
            skipped_instantiated_ids.append(str(row["id"]))
            continue

        await _unlink_and_delete_kit_row(
            store,
            workspace_id=workspace_id,
            row=row,
            is_instantiated=is_instantiated,
        )
        deleted_ids.append(str(row["id"]))

    return BatchDeletePlanningKitsResponse(
        deleted_ids=deleted_ids,
        skipped_instantiated_ids=skipped_instantiated_ids,
        not_found_ids=not_found_ids,
        deleted_count=len(deleted_ids),
    )


async def regenerate_kit_ideas(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    kit_id: str,
    req: RegenerateIdeasRequest,
) -> RegenerateIdeasResponse:
    """Regenerate only the 3 candidate sparks for a kit while keeping panels 1-3 intact."""
    await _ensure_plugin_enabled(store, workspace_id, user_id, "market_radar")
    row = await store.fetch_one(
        "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
        {"id": kit_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("planning kit not found")

    existing_insights = _decode_json(row.get("market_insights"))
    if not existing_insights or not (
        existing_insights.get("track_and_tags")
        and existing_insights.get("title_synopsis_formulas")
        and existing_insights.get("reader_pain_points")
    ):
        bp = _decode_json(row.get("blueprint_data"))
        fallback_items = [
            BoardItem(
                rank=1,
                title=str(bp.get("title") or "赛道参照样本"),
                tags=list(bp.get("tags") or ["都市高武", "信息差", "快节奏"]),
                heat_metric={"label": "在读", "value": 100000},
                word_count=300000,
                summary=str(bp.get("synopsis") or "高留存长篇连载样本"),
            )
        ]
        baseline = analyze_market_radar(
            fallback_items,
            source_platform="workspace_pool",
            board_name="赛道灵感库",
            llm_mock_mode=True,
        ).model_dump()
        existing_insights = {**baseline, **existing_insights}

    track_info = dict(existing_insights.get("track_and_tags") or {})
    rising_raw = track_info.get("rising_tags") or []
    ranked_tags = [
        str(t.get("tag") or "").strip()
        for t in rising_raw
        if isinstance(t, dict) and str(t.get("tag") or "").strip()
    ]
    primary_track = str(track_info.get("primary_track") or (ranked_tags[0] if ranked_tags else "都市高武"))
    secondary_tag = ranked_tags[1] if len(ranked_tags) > 1 else "反套路"
    tertiary_tag = ranked_tags[2] if len(ranked_tags) > 2 else "高智商博弈"
    top_titles = list((existing_insights.get("title_synopsis_formulas") or {}).get("top_examples") or [])

    previous_titles = [
        str(sp.get("title") or "").strip()
        for sp in (existing_insights.get("candidate_sparks") or [])
        if isinstance(sp, dict) and str(sp.get("title") or "").strip()
    ]
    merged_excludes = list(dict.fromkeys([*previous_titles, *[t.strip() for t in req.exclude_titles if t.strip()]]))
    regen_count = int(existing_insights.get("regen_count") or 0) + 1
    mock_mode = get_settings().llm_mock_mode

    new_sparks = await execute_sandboxed(
        BUILTIN_MANIFEST_BY_ID["market_radar"],
        workspace_id=workspace_id,
        user_id=user_id,
        llm_mock_mode=mock_mode,
        runner=lambda ctx: maybe_generate_sparks_with_llm(
            primary_track,
            secondary_tag,
            tertiary_tag,
            ranked_tags=ranked_tags,
            top_titles=top_titles,
            focus_combo=req.focus_combo,
            exclude_titles=merged_excludes,
            avoid_tropes=req.avoid_tropes,
            batch_seed=regen_count,
            llm_mock_mode=ctx.llm_mock_mode,
        ),
    )

    updated_insights = {
        **existing_insights,
        "candidate_sparks": new_sparks,
        "regen_count": regen_count,
        "last_focus_combo": req.focus_combo,
    }
    expected_version = int(row["version"])
    saved = await store.fetch_one(
        "UPDATE planning_kits SET "
        "market_insights = CAST(:insights AS jsonb), "
        "version = version + 1 "
        "WHERE id = :id AND workspace_id = :ws AND version = :expected "
        "RETURNING *",
        {
            "insights": json.dumps(updated_insights, ensure_ascii=False),
            "id": kit_id,
            "ws": workspace_id,
            "expected": expected_version,
        },
    )
    if saved is None:
        raise ConflictError("planning kit version conflict while regenerating ideas")

    validated_insights = MarketInsights.model_validate(
        {
            "track_and_tags": updated_insights["track_and_tags"],
            "title_synopsis_formulas": updated_insights["title_synopsis_formulas"],
            "reader_pain_points": updated_insights["reader_pain_points"],
            "candidate_sparks": updated_insights["candidate_sparks"],
        }
    )
    return RegenerateIdeasResponse(
        kit_id=str(saved["id"]),
        focus_combo=req.focus_combo,
        candidate_sparks=new_sparks,
        market_insights=validated_insights,
        version=int(saved["version"]),
    )


def _format_heat_label(raw_metric: Any) -> str | None:
    if not raw_metric:
        return None
    if isinstance(raw_metric, dict):
        val = raw_metric.get("value")
        label = str(raw_metric.get("label") or "").strip()
        if isinstance(val, (int, float)) and val > 0:
            if val >= 10000:
                val_str = f"{val / 10000:.1f}".rstrip("0").rstrip(".") + "万"
            else:
                val_str = str(int(val))
            return f"{val_str}{label}"
        if val:
            return f"{val}{label}"
    text = str(raw_metric).strip()
    return text or None


async def list_remix_candidates(
    store: StateStore,
    *,
    workspace_id: str,
    source: str | None = None,
    q: str | None = None,
    tag: str | None = None,
    limit: int = 50,
) -> list[RemixCandidate]:
    """Aggregate benchmark candidates from deconstruct kits, radar rank items, and existing blueprints."""
    rows = await store.fetch_all(
        "SELECT * FROM planning_kits WHERE workspace_id = :ws "
        "ORDER BY updated_at DESC, created_at DESC",
        {"ws": workspace_id},
    )
    allowed_sources = {"deconstruct", "rank_item", "blueprint"}
    source_filter = source.strip().lower() if source and source.strip().lower() in allowed_sources else None
    q_norm = (q or "").strip().lower()
    tag_norm = (tag or "").strip().lower()

    candidates: list[RemixCandidate] = []
    for row in rows:
        kit_id = str(row["id"])
        source_mode = str(row.get("source_mode") or "")
        bp = _decode_json(row.get("blueprint_data"))
        notes = _decode_json(row.get("deconstruction_notes"))
        style = _decode_json(row.get("extracted_style"))
        insights = _decode_json(row.get("market_insights"))
        captured_at = _iso(row.get("updated_at") or row.get("created_at"))
        has_style = bool(style) or bool(bp.get("style_profile"))

        # 1. Deconstruct archive candidate
        if source_mode == "single_deconstruct" and (bp.get("title") or notes.get("benchmark_title")):
            if source_filter in (None, "deconstruct"):
                title = str(bp.get("title") or notes.get("benchmark_title") or f"拆书档案-{kit_id[:8]}").strip()
                genre = str(bp.get("genre") or notes.get("genre") or "拆书样本").strip()
                tags = [str(t).strip() for t in (bp.get("tags") or []) if str(t).strip()]
                summary = str(bp.get("synopsis") or bp.get("opening_hook") or "").strip()
                candidates.append(
                    RemixCandidate(
                        candidate_id=kit_id,
                        source_type="deconstruct",
                        kit_id=kit_id,
                        title=title,
                        genre=genre,
                        tags=tags[:6],
                        summary=summary[:240],
                        board_label="单本爆款拆书档案",
                        has_style_fingerprint=has_style,
                        captured_at=captured_at,
                    )
                )

        # 2. Existing blueprint candidate (non-deconstruct modes with a generated blueprint)
        elif bp.get("title"):
            if source_filter in (None, "blueprint"):
                title = str(bp.get("title") or f"立项蓝图-{kit_id[:8]}").strip()
                genre = str(bp.get("genre") or "立项蓝图").strip()
                tags = [str(t).strip() for t in (bp.get("tags") or []) if str(t).strip()]
                summary = str(bp.get("synopsis") or bp.get("opening_hook") or "").strip()
                mode_labels = {
                    "spark_card": "九宫格蓝图",
                    "forge_remix": "熔炉蓝图",
                    "market_radar": "雷达蓝图",
                }
                candidates.append(
                    RemixCandidate(
                        candidate_id=kit_id,
                        source_type="blueprint",
                        kit_id=kit_id,
                        title=title,
                        genre=genre,
                        tags=tags[:6],
                        summary=summary[:240],
                        board_label=mode_labels.get(source_mode, "立项蓝图"),
                        has_style_fingerprint=has_style,
                        captured_at=captured_at,
                    )
                )

        # 3. Rank items from market_insights.raw_items
        raw_items = insights.get("raw_items") or insights.get("normalized_items") or []
        if isinstance(raw_items, list) and raw_items and source_filter in (None, "rank_item"):
            meta = insights.get("ingest_meta") or {}
            track = insights.get("track_and_tags") or {}
            plat = str(meta.get("source_platform") or track.get("source_platform") or "榜单").strip()
            board = str(meta.get("board_name") or track.get("board_name") or "选题雷达").strip()
            board_label = f"{plat} · {board}"
            for idx, item in enumerate(raw_items):
                if not isinstance(item, dict):
                    continue
                item_title = str(item.get("title") or "").strip()
                if not item_title or has_pua(item_title):
                    continue
                rank_num = int(item.get("rank") or (idx + 1))
                extra = item.get("extra") if isinstance(item.get("extra"), dict) else {}
                item_tags = [str(t).strip() for t in (item.get("tags") or []) if str(t).strip()]
                item_genre = str(
                    extra.get("genre") or item.get("genre") or (item_tags[0] if item_tags else "") or track.get("primary_track") or ""
                ).strip()
                item_summary = str(item.get("summary") or item.get("blurb") or "").strip()
                candidates.append(
                    RemixCandidate(
                        candidate_id=f"{kit_id}#rank{rank_num}",
                        source_type="rank_item",
                        kit_id=kit_id,
                        title=item_title,
                        genre=item_genre,
                        tags=item_tags[:6],
                        summary=item_summary[:240],
                        heat_label=_format_heat_label(item.get("heat_metric") or item.get("heat_score")),
                        board_label=board_label,
                        has_style_fingerprint=False,
                        captured_at=captured_at,
                    )
                )

    filtered: list[RemixCandidate] = []
    for cand in candidates:
        if q_norm:
            hay = " ".join(
                [cand.title, cand.genre, cand.summary, cand.board_label or "", *cand.tags]
            ).lower()
            if q_norm not in hay:
                continue
        if tag_norm:
            tag_pool = {t.lower() for t in cand.tags}
            if cand.genre:
                tag_pool.add(cand.genre.lower())
            if tag_norm not in tag_pool and not any(tag_norm in t for t in tag_pool):
                continue
        filtered.append(cand)

    filtered.sort(key=lambda c: c.captured_at, reverse=True)
    return filtered[: max(1, min(200, int(limit)))]


async def draw_spark_cards(req: SparkCardDrawRequest) -> SparkCardDrawResponse:
    resolved_dims = resolve_spark_dimensions(req.channel, req.dimensions)
    grids = await maybe_draw_spark_grids_with_llm(
        channel=req.channel,
        genre=req.genre,
        tags=req.tags,
        seed=req.seed,
        dimensions=resolved_dims,
        locked=req.locked,
        llm_mock_mode=get_settings().llm_mock_mode,
    )
    extra_grids = {
        k: v
        for k, v in grids.items()
        if k not in {"world_cards", "protagonist_cards", "golden_finger_cards"}
        and isinstance(v, list)
    }
    return SparkCardDrawResponse(
        channel=req.channel,
        genre=req.genre,
        tags=req.tags,
        world_cards=grids["world_cards"],
        protagonist_cards=grids["protagonist_cards"],
        golden_finger_cards=grids["golden_finger_cards"],
        dimensions=resolved_dims,
        extra_grids=extra_grids,
    )


async def generate_blueprint(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    req: BlueprintGenerateRequest,
) -> BlueprintGenerateResponse:
    """Execute one of the 4 built-in Pre-Writing skills and persist the resulting BookBlueprint."""
    await _ensure_plugin_enabled(store, workspace_id, user_id, req.mode)
    mock_mode = get_settings().llm_mock_mode
    payload = dict(req.payload or {})

    existing_kit: dict[str, Any] | None = None
    if req.kit_id:
        existing_kit = await store.fetch_one(
            "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
            {"id": req.kit_id, "ws": workspace_id},
        )
        if existing_kit is None:
            raise NotFoundError("planning kit not found")
        target_kit_id = str(existing_kit["id"])
    else:
        target_kit_id = str(uuid4())

    spark_grids: dict[str, list[dict[str, Any]]] | None = None
    manifest = BUILTIN_MANIFEST_BY_ID[req.mode]

    if req.mode == "market_radar":
        market_insights = (
            _decode_json(existing_kit.get("market_insights"))
            if existing_kit is not None
            else dict(payload.get("market_insights") or {})
        )
        blueprint, notes, style = await execute_sandboxed(
            manifest,
            workspace_id=workspace_id,
            user_id=user_id,
            llm_mock_mode=mock_mode,
            runner=lambda ctx: run_market_radar_blueprint(
                target_kit_id,
                market_insights=market_insights,
                payload=payload,
                llm_mock_mode=ctx.llm_mock_mode,
            ),
        )
    elif req.mode == "single_deconstruct":
        blueprint, notes, style = await execute_sandboxed(
            manifest,
            workspace_id=workspace_id,
            user_id=user_id,
            llm_mock_mode=mock_mode,
            runner=lambda ctx: run_single_deconstruct_blueprint(
                target_kit_id,
                payload=payload,
                llm_mock_mode=ctx.llm_mock_mode,
            ),
        )
    elif req.mode == "forge_remix":
        source_kit_ids = list(payload.get("source_kit_ids") or [])
        raw_slots = payload.get("slots") or []
        if isinstance(raw_slots, list):
            for slot in raw_slots:
                if isinstance(slot, dict) and slot.get("type") == "kit" and slot.get("kit_id"):
                    sid = str(slot["kit_id"]).strip()
                    if sid and sid not in source_kit_ids:
                        source_kit_ids.append(sid)

        loaded_kits: list[dict[str, Any]] = []
        for src_id in source_kit_ids:
            try:
                UUID(str(src_id))
            except ValueError as exc:
                raise NotFoundError(f"source planning kit '{src_id}' not found") from exc
            src_row = await store.fetch_one(
                "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
                {"id": str(src_id), "ws": workspace_id},
            )
            if src_row is None:
                raise NotFoundError(f"source planning kit '{src_id}' not found")
            loaded_kits.append(
                {
                    "id": str(src_row["id"]),
                    "blueprint_data": _decode_json(src_row.get("blueprint_data")),
                    "deconstruction_notes": _decode_json(src_row.get("deconstruction_notes")),
                    "extracted_style": _decode_json(src_row.get("extracted_style")),
                }
            )
        blueprint, notes, style = await execute_sandboxed(
            manifest,
            workspace_id=workspace_id,
            user_id=user_id,
            llm_mock_mode=mock_mode,
            runner=lambda ctx: run_forge_remix_blueprint(
                target_kit_id,
                payload=payload,
                source_kits=loaded_kits,
                llm_mock_mode=ctx.llm_mock_mode,
            ),
        )
    elif req.mode == "spark_card":
        if (
            payload.get("finalize")
            and not payload.get("spark_grids")
            and existing_kit is not None
        ):
            saved_notes = _decode_json(existing_kit.get("deconstruction_notes"))
            saved_grids = saved_notes.get("spark_grids")
            if (
                isinstance(saved_grids, dict)
                and len(saved_grids.get("world_cards", [])) == 9
                and len(saved_grids.get("protagonist_cards", [])) == 9
                and len(saved_grids.get("golden_finger_cards", [])) == 9
            ):
                payload["spark_grids"] = saved_grids

        blueprint, notes, style, spark_grids = await execute_sandboxed(
            manifest,
            workspace_id=workspace_id,
            user_id=user_id,
            llm_mock_mode=mock_mode,
            runner=lambda ctx: run_spark_card_blueprint(
                target_kit_id,
                payload=payload,
                llm_mock_mode=ctx.llm_mock_mode,
            ),
        )
    else:
        raise ApiError(f"unsupported blueprint mode: {req.mode}", status_code=400)

    # Strictly validate canonical BookBlueprint contract before persisting.
    validated_bp = BookBlueprint.model_validate(blueprint.model_dump())

    if existing_kit is not None:
        expected_ver = int(existing_kit["version"])
        updated = await store.fetch_one(
            "UPDATE planning_kits SET "
            "source_mode = :mode, "
            "deconstruction_notes = CAST(:notes AS jsonb), "
            "extracted_style = CAST(:style AS jsonb), "
            "blueprint_data = CAST(:bp AS jsonb), "
            "version = version + 1 "
            "WHERE id = :id AND workspace_id = :ws AND version = :expected "
            "RETURNING *",
            {
                "id": target_kit_id,
                "ws": workspace_id,
                "mode": req.mode,
                "notes": json.dumps(notes, ensure_ascii=False),
                "style": json.dumps(style, ensure_ascii=False),
                "bp": json.dumps(validated_bp.model_dump(), ensure_ascii=False),
                "expected": expected_ver,
            },
        )
        if updated is None:
            raise ConflictError("planning kit version conflict")
        saved_row = updated
    else:
        saved_row = await store.fetch_one(
            "INSERT INTO planning_kits ("
            "id, workspace_id, book_id, created_by, source_mode, market_insights, "
            "deconstruction_notes, extracted_style, blueprint_data, status"
            ") VALUES ("
            ":id, :ws, NULL, :uid, :mode, '{}'::jsonb, "
            "CAST(:notes AS jsonb), CAST(:style AS jsonb), CAST(:bp AS jsonb), 'draft'"
            ") RETURNING *",
            {
                "id": target_kit_id,
                "ws": workspace_id,
                "uid": user_id,
                "mode": req.mode,
                "notes": json.dumps(notes, ensure_ascii=False),
                "style": json.dumps(style, ensure_ascii=False),
                "bp": json.dumps(validated_bp.model_dump(), ensure_ascii=False),
            },
        )
        assert saved_row is not None

    return BlueprintGenerateResponse(
        kit_id=str(saved_row["id"]),
        source_mode=str(saved_row["source_mode"]),
        status=str(saved_row["status"]),
        version=int(saved_row["version"]),
        blueprint=validated_bp,
        deconstruction_notes=notes,
        extracted_style=style,
        spark_grids=spark_grids,
    )


def _build_fallback_norm_markdown(blueprint: BookBlueprint) -> str:
    constraints_md = "\n".join(
        f"- [{c['category']}] {c['title']}：{c['rule']}" for c in blueprint.hard_constraints
    )
    return "\n".join(
        [
            f"# 《{blueprint.title}》立项设定与开篇规范",
            "",
            f"- 题材：{blueprint.genre}",
            f"- 标签：{'、'.join(blueprint.tags)}",
            f"- 简介：{blueprint.synopsis}",
            f"- 开篇切入：{blueprint.opening_hook}",
            "",
            "## 硬约束清单",
            constraints_md or "- 严格遵守世界观圣经核心设定",
        ]
    )


def _build_initial_15d_facts(blueprint: BookBlueprint) -> list[dict[str, str]]:
    protag_name = str(blueprint.protagonist.get("name") or "主角")
    protag_situation = str(blueprint.protagonist.get("initial_situation") or "故事开篇起始处境")
    protag_motivation = str(blueprint.protagonist.get("core_motivation") or "核心目标待推进")
    gf_name = str(blueprint.golden_finger.get("name") or "初始金手指")
    gf_cost = str(blueprint.golden_finger.get("cost_or_limit") or "遵循代价限制")
    rules_summary = (
        "；".join(f"{c['title']}：{c['rule']}" for c in blueprint.hard_constraints)
        or "遵循世界观圣经核心硬约束"
    )
    return [
        {"key": "timeline_anchor", "label": "01 时间锚点", "value": "故事开篇 · 第1日", "group": "scene"},
        {"key": "current_location", "label": "02 当前地点", "value": "起始场景（立项初始锚点）", "group": "scene"},
        {"key": "scene_atmosphere", "label": "03 气候与氛围", "value": blueprint.opening_hook[:80], "group": "scene"},
        {"key": "present_characters", "label": "04 在场角色", "value": protag_name, "group": "scene"},
        {"key": "previous_chapter_cliffhanger", "label": "05 上章章末状态", "value": "首章开篇，无前序遗留", "group": "scene"},
        {"key": "protagonist_power_tier", "label": "06 主角境界实力", "value": "初始阶段", "group": "character"},
        {"key": "protagonist_health_status", "label": "07 伤势与体能", "value": "状态完好", "group": "character"},
        {"key": "inventory_items", "label": "08 核心持有物", "value": f"金手指/底牌：{gf_name}", "group": "character"},
        {"key": "resources_assets", "label": "09 经济与消耗品", "value": protag_situation[:60], "group": "character"},
        {"key": "character_relationships", "label": "10 关键人际关系", "value": "开篇矛盾方待展开", "group": "character"},
        {"key": "faction_standing", "label": "11 阵营与声望", "value": "初入局中", "group": "world"},
        {"key": "character_mortality", "label": "12 角色生死红线", "value": "暂无已亡核心角色", "group": "world"},
        {"key": "active_oaths", "label": "13 已生效誓言/禁忌", "value": f"{protag_motivation[:50]}｜代价：{gf_cost[:40]}", "group": "world"},
        {"key": "world_rules_active", "label": "14 世界观硬规则", "value": rules_summary[:180], "group": "world"},
        {"key": "information_asymmetry", "label": "15 信息差与秘密", "value": f"主角独有底牌：{gf_name}", "group": "world"},
    ]


async def instantiate_kit_to_book(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    kit_id: str,
    req: InstantiateBookRequest,
) -> InstantiateBookResponse:
    """Hand over a finalized BookBlueprint into Books, World Bible, Chapter 1, 15D Snapshot, and Lore Chunks."""
    kit_row = await store.fetch_one(
        "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
        {"id": kit_id, "ws": workspace_id},
    )
    if kit_row is None:
        raise NotFoundError("planning kit not found")

    if str(kit_row.get("status")) == "instantiated" and kit_row.get("book_id") is not None:
        raise ConflictError("planning kit has already been instantiated")

    raw_bp = _decode_json(kit_row.get("blueprint_data"))
    if not raw_bp:
        raise ApiError("planning kit does not contain blueprint_data; generate a blueprint first", status_code=400)

    try:
        blueprint = BookBlueprint.model_validate(raw_bp)
    except ValidationError as exc:
        raise ApiError(f"invalid blueprint_data in planning kit: {exc}", status_code=400) from exc

    extracted_style = _decode_json(kit_row.get("extracted_style"))
    custom_style_profile = extracted_style or dict(blueprint.style_profile)
    final_title = (req.title_override or "").strip() or blueprint.title.strip() or "未命名新书"
    expected_version = int(kit_row["version"])

    # Resolve optional bound TrendStyleProfile (explicit ID or auto-freeze from platform_target).
    bound_profile_id: str | None = None
    bound_profile_version: int | None = None
    if req.trend_profile_id:
        profile_summary = await get_profile(
            store, workspace_id=workspace_id, profile_id=req.trend_profile_id
        )
        bound_profile_id = profile_summary.profile_id
        bound_profile_version = profile_summary.version
    elif req.platform_target:
        frozen = await freeze_kit_to_profile(
            store,
            workspace_id=workspace_id,
            user_id=user_id,
            kit_id=str(kit_id),
            req=FreezeProfileRequest(platform_target=req.platform_target),
        )
        bound_profile_id = frozen.profile_id
        bound_profile_version = frozen.version

    # 1. Create the book with branch_mode, custom_style_profile & optional trend_profile binding.
    book_row = await store.fetch_one(
        "INSERT INTO books ("
        "workspace_id, title, description, author, genre, target_words, status, "
        "branch_mode, custom_style_profile, trend_profile_id, trend_profile_version, created_by"
        ") VALUES ("
        ":ws, :title, :desc, :author, :genre, :target, 'writing', "
        ":branch_mode, CAST(:style AS jsonb), :trend_pid, :trend_pver, :uid"
        ") RETURNING *",
        {
            "ws": workspace_id,
            "title": final_title,
            "desc": blueprint.synopsis.strip(),
            "author": req.author.strip(),
            "genre": blueprint.genre.strip() or "玄幻 · 长篇连载",
            "target": max(10000, int(blueprint.target_words)),
            "branch_mode": req.branch_mode,
            "style": json.dumps(custom_style_profile, ensure_ascii=False),
            "trend_pid": bound_profile_id,
            "trend_pver": bound_profile_version,
            "uid": user_id,
        },
    )
    assert book_row is not None
    book_id = str(book_row["id"])

    # 2. Optimistically link planning_kits -> book_id (guarding concurrent instantiations).
    updated_kit = await store.fetch_one(
        "UPDATE planning_kits SET "
        "book_id = :book_id, status = 'instantiated', version = version + 1 "
        "WHERE id = :id AND workspace_id = :ws AND version = :expected AND status != 'instantiated' "
        "RETURNING *",
        {
            "book_id": book_id,
            "id": kit_id,
            "ws": workspace_id,
            "expected": expected_version,
        },
    )
    if updated_kit is None:
        # Roll back the newly inserted orphan book on optimistic lock conflict.
        await store.execute(
            "DELETE FROM books WHERE id = :id AND workspace_id = :ws",
            {"id": book_id, "ws": workspace_id},
        )
        raise ConflictError("planning kit version conflict or already instantiated")

    # 3. Sync workspaces.settings['world_bibles'][book_id].
    now_iso = datetime.now(timezone.utc).isoformat()
    ws_settings = await _load_workspace_settings(store, workspace_id)
    world_bibles = dict(ws_settings.get("world_bibles") or {})
    world_bibles[book_id] = {
        "title": final_title,
        "genre": blueprint.genre,
        "defaultStylePreset": blueprint.default_style_preset,
        "targetWords": int(blueprint.target_words),
        "synopsis": blueprint.synopsis,
        "hardConstraints": blueprint.hard_constraints,
        "updatedAt": now_iso,
    }
    ws_settings["world_bibles"] = world_bibles
    await _save_workspace_settings(store, workspace_id, ws_settings)

    # 4. Seed chapter 1 initial draft row.
    await store.execute(
        "INSERT INTO chapters ("
        "workspace_id, book_id, num, title, content, status, is_published, word_count, created_by"
        ") VALUES (:ws, :book, 1, '第1章 初入局中', '', 'writing', false, 0, :uid) "
        "ON CONFLICT (book_id, num) DO NOTHING",
        {"ws": workspace_id, "book": book_id, "uid": user_id},
    )

    # 5. Seed chapter 1 initial 15-dimension fact snapshot.
    initial_facts = _build_initial_15d_facts(blueprint)
    await store.execute(
        "INSERT INTO fact_snapshots ("
        "workspace_id, book_id, chapter_num, facts, is_dirty, created_by"
        ") VALUES (:ws, :book, 1, CAST(:facts AS jsonb), false, :uid) "
        "ON CONFLICT (book_id, chapter_num) DO NOTHING",
        {
            "ws": workspace_id,
            "book": book_id,
            "facts": json.dumps(initial_facts, ensure_ascii=False),
            "uid": user_id,
        },
    )

    # 6. Index deconstruction/track norm Markdown into lore_chunks (jieba + 1024-dim vector).
    norm_text = blueprint.deconstruction_norm_markdown.strip() or _build_fallback_norm_markdown(blueprint)
    size_bytes = len(norm_text.encode("utf-8"))
    preview = " ".join(norm_text.split())[:110] + ("…" if len(norm_text) > 110 else "")
    embedder = build_embedding(force_mock=get_settings().llm_mock_mode)
    inserted_chunks = await index_document(
        store,
        embedder,
        workspace_id=workspace_id,
        book_id=book_id,
        user_id=user_id,
        text=norm_text,
        chapter_num=0,
        max_chars=500,
        overlap=50,
        metadata={
            "source": "lore_doc",
            "doc_id": f"prewriting_{kit_id}",
            "filename": "赛道开篇与节奏规范.md",
            "format": "md",
            "size_bytes": size_bytes,
            "preview": preview,
            "kit_id": str(kit_id),
            "source_mode": blueprint.source_mode,
        },
    )

    return InstantiateBookResponse(
        book_id=book_id,
        kit_id=str(kit_id),
        branch_mode=req.branch_mode,
        title=final_title,
        lore_chunks_indexed=len(inserted_chunks),
        hard_constraints_count=len(blueprint.hard_constraints),
        custom_style_profile=custom_style_profile,
        trend_profile_id=bound_profile_id,
        trend_profile_version=bound_profile_version,
    )
