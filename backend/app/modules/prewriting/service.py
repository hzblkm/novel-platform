"""Domain service for Pre-Writing Hub: Market Radar, 4 Blueprint Skills, and Book Instantiation."""

from datetime import datetime, timezone
import json
from typing import Any
from uuid import uuid4

from pydantic import ValidationError

from app.core.config import get_settings
from app.core.errors import ApiError, ConflictError, ForbiddenError, NotFoundError
from app.modules.prewriting.schemas import (
    BlueprintGenerateRequest,
    BlueprintGenerateResponse,
    BoardItem,
    BookBlueprint,
    InstantiateBookRequest,
    InstantiateBookResponse,
    PlanningKitSummary,
    PrewritingIngestRequest,
    PrewritingIngestResponse,
    SparkCardDrawRequest,
    SparkCardDrawResponse,
)
from app.modules.rag.embedding import build_embedding
from app.modules.rag.service import index_document
from app.plugins.manifest import BUILTIN_MANIFEST_BY_ID
from app.plugins.registry import get_plugin, seed_builtin_plugins
from app.plugins.sandbox import execute_sandboxed
from app.plugins.skills import (
    analyze_market_radar,
    draw_spark_grids,
    parse_csv_or_text_items,
    parse_vision_screenshot_items,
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

    if (req.raw_text and req.raw_text.strip()) or (req.csv_text and req.csv_text.strip()):
        await _ensure_plugin_enabled(store, workspace_id, user_id, "csv_ingest_adapter")
        csv_items = await execute_sandboxed(
            BUILTIN_MANIFEST_BY_ID["csv_ingest_adapter"],
            workspace_id=workspace_id,
            user_id=user_id,
            llm_mock_mode=mock_mode,
            runner=lambda _ctx: parse_csv_or_text_items(
                raw_text=req.raw_text,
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
            "ingest requires at least one of items, raw_text, csv_text, image_base64, or screenshot_note",
            status_code=400,
        )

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
        ),
    )

    stored_insights = {
        **insights.model_dump(),
        "ingest_meta": {
            "source_platform": req.source_platform,
            "board_name": req.board_name,
            "captured_at": req.captured_at or datetime.now(timezone.utc).isoformat(),
            "ingest_plugin": req.ingest_plugin,
            "adapters_used": adapters_used,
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


def draw_spark_cards(req: SparkCardDrawRequest) -> SparkCardDrawResponse:
    grids = draw_spark_grids(
        channel=req.channel,
        genre=req.genre,
        tags=req.tags,
        seed=req.seed,
    )
    return SparkCardDrawResponse(
        channel=req.channel,
        genre=req.genre,
        tags=req.tags,
        world_cards=grids["world_cards"],
        protagonist_cards=grids["protagonist_cards"],
        golden_finger_cards=grids["golden_finger_cards"],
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
        source_kit_ids = payload.get("source_kit_ids") or []
        loaded_kits: list[dict[str, Any]] = []
        for src_id in source_kit_ids:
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

    # 1. Create the book with branch_mode & custom_style_profile.
    book_row = await store.fetch_one(
        "INSERT INTO books ("
        "workspace_id, title, description, author, genre, target_words, status, "
        "branch_mode, custom_style_profile, created_by"
        ") VALUES ("
        ":ws, :title, :desc, :author, :genre, :target, 'writing', "
        ":branch_mode, CAST(:style AS jsonb), :uid"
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
    )
