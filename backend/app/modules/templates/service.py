"""Domain service for evidence-backed book templates."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from typing import Any
from uuid import uuid4

from app.core.errors import ApiError, NotFoundError
from app.modules.templates.schemas import (
    BookTemplateSummary,
    ImportTemplateCandidateRequest,
    TemplateFromKitRequest,
    TemplateToKitRequest,
    TemplateToKitResponse,
)
from app.modules.templates.seeds import ensure_seed_templates

REFRESH_AFTER_DAYS = 30


def _iso(val: Any) -> str:
    if isinstance(val, datetime):
        return val.astimezone(timezone.utc).isoformat()
    return str(val or "")


def _parse_json(val: Any, default: Any) -> Any:
    if isinstance(val, str):
        try:
            return json.loads(val)
        except ValueError:
            return default
    if val is None:
        return default
    return val


def _compute_needs_refresh(verified_at: Any, is_evergreen: bool) -> bool:
    if is_evergreen:
        return False
    if isinstance(verified_at, str):
        try:
            dt = datetime.fromisoformat(verified_at.replace("Z", "+00:00"))
        except ValueError:
            return False
    elif isinstance(verified_at, datetime):
        dt = verified_at
    else:
        return False
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) - dt > timedelta(days=REFRESH_AFTER_DAYS)


def _row_to_summary(row: dict[str, Any]) -> BookTemplateSummary:
    is_evergreen = bool(row.get("is_evergreen") or False)
    verified_raw = row.get("verified_at")
    return BookTemplateSummary(
        id=str(row["id"]),
        workspace_id=str(row["workspace_id"]) if row.get("workspace_id") else None,
        created_by=str(row["created_by"]) if row.get("created_by") else None,
        version=int(row.get("version") or 1),
        name=str(row["name"]),
        platform_target=row["platform_target"],
        subgenre=str(row["subgenre"]),
        source_type=row["source_type"],
        evidence_meta=dict(_parse_json(row.get("evidence_meta"), {})),
        verified_at=_iso(verified_raw),
        is_evergreen=is_evergreen,
        needs_refresh=_compute_needs_refresh(verified_raw, is_evergreen),
        structure_skeleton=dict(_parse_json(row.get("structure_skeleton"), {})),
        default_profile_preset=str(row.get("default_profile_preset") or "fanqie_gaowu_v1"),
        default_profile_overrides=dict(_parse_json(row.get("default_profile_overrides"), {})),
        status=row.get("status") or "published",
        created_at=_iso(row.get("created_at")),
        updated_at=_iso(row.get("updated_at")),
    )


def _validate_evidence_or_422(source_type: str, evidence_meta: dict[str, Any]) -> None:
    if source_type not in ("radar_verified", "deconstruct_verified", "classic_proven"):
        raise ApiError(f"unsupported template source_type: {source_type}", status_code=422)
    summary = str((evidence_meta or {}).get("summary") or "").strip()
    if not summary:
        raise ApiError(
            "template evidence_meta.summary is required (empirical provenance rule)",
            status_code=422,
        )


async def list_templates(
    store: Any,
    *,
    workspace_id: str,
    platform_target: str | None = None,
    source_type: str | None = None,
    status: str | None = "published",
) -> list[BookTemplateSummary]:
    await ensure_seed_templates(store)
    where = ["(workspace_id IS NULL OR workspace_id = :ws)"]
    params: dict[str, Any] = {"ws": workspace_id}
    if platform_target:
        where.append("platform_target = :pt")
        params["pt"] = platform_target
    if source_type:
        where.append("source_type = :st")
        params["st"] = source_type
    if status:
        where.append("status = :status")
        params["status"] = status
    sql = (
        f"SELECT * FROM book_templates WHERE {' AND '.join(where)} "
        "ORDER BY (workspace_id IS NOT NULL) DESC, is_evergreen ASC, verified_at DESC, name ASC"
    )
    rows = await store.fetch_all(sql, params)
    return [_row_to_summary(dict(r)) for r in rows]


async def get_template(
    store: Any,
    *,
    workspace_id: str,
    template_id: str,
) -> BookTemplateSummary:
    await ensure_seed_templates(store)
    row = await store.fetch_one(
        "SELECT * FROM book_templates WHERE id = :id AND (workspace_id IS NULL OR workspace_id = :ws)",
        {"id": template_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("book template not found")
    return _row_to_summary(dict(row))


async def create_template_from_kit(
    store: Any,
    *,
    workspace_id: str,
    user_id: str,
    kit_id: str,
    req: TemplateFromKitRequest,
) -> BookTemplateSummary:
    kit = await store.fetch_one(
        "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
        {"id": kit_id, "ws": workspace_id},
    )
    if kit is None:
        raise NotFoundError("planning kit not found")

    bp = dict(_parse_json(kit.get("blueprint_data"), {}))
    decon = dict(_parse_json(kit.get("deconstruction_notes"), {}))
    source_title = str(bp.get("title") or decon.get("source_title") or "立项档案")

    evidence_meta: dict[str, Any] = {
        "summary": req.evidence_summary.strip(),
        "source_platform": req.platform_target,
        "sample_date": datetime.now(timezone.utc).date().isoformat(),
        "source_kit_id": kit_id,
        "source_title": source_title,
    }
    if decon.get("sample_scope"):
        evidence_meta["sample_scope"] = str(decon["sample_scope"])
    if req.selected_cards:
        from app.plugins.skills.deconstruct_cards import TEMPLATE_SYNC_CATEGORIES

        synced = [
            c
            for c in req.selected_cards
            if isinstance(c, dict) and str(c.get("category") or "") in TEMPLATE_SYNC_CATEGORIES
        ]
        if synced:
            evidence_meta["deconstruct_cards"] = synced
    _validate_evidence_or_422(req.source_type, evidence_meta)

    if req.structure_skeleton is not None:
        skeleton = req.structure_skeleton.model_dump()
    else:
        gf = bp.get("golden_finger") if isinstance(bp.get("golden_finger"), dict) else {}
        opening_raw = bp.get("opening_three_chapters") or []
        golden_3 = []
        for idx, ch in enumerate(opening_raw[:3], start=1):
            if isinstance(ch, dict):
                golden_3.append(
                    {
                        "chapter_num": int(ch.get("chapter_num") or idx),
                        "title": str(ch.get("title") or f"第{idx}章"),
                        "must_hit": str(ch.get("conflict") or ch.get("must_hit") or ""),
                        "hook": str(ch.get("hook") or ""),
                    }
                )
        skeleton = {
            "core_promise": str(bp.get("synopsis") or bp.get("opening_hook") or ""),
            "golden_three_chapters": golden_3,
            "climax_cycle_30": "每3–5章一次小兑现，第10/20/30章阶梯式高潮。",
            "golden_finger_paradigm": str(gf.get("mechanism") or gf.get("name") or ""),
            "golden_finger_limits": str(gf.get("cost_or_limit") or ""),
            "antagonist_ladder": [],
            "tags": list(bp.get("tags") or []),
        }

    tpl_id = str(uuid4())
    row = await store.fetch_one(
        """
        INSERT INTO book_templates (
            id, workspace_id, created_by, version, name, platform_target,
            subgenre, source_type, evidence_meta, verified_at, is_evergreen,
            structure_skeleton, default_profile_preset, default_profile_overrides, status
        ) VALUES (
            :id, :ws, :uid, 1, :name, :pt,
            :subgenre, :st, CAST(:evidence AS jsonb), now(), :evergreen,
            CAST(:skeleton AS jsonb), :preset, CAST(:overrides AS jsonb), :status
        ) RETURNING *
        """,
        {
            "id": tpl_id,
            "ws": workspace_id,
            "uid": user_id,
            "name": req.name.strip(),
            "pt": req.platform_target,
            "subgenre": req.subgenre.strip(),
            "st": req.source_type,
            "evidence": json.dumps(evidence_meta, ensure_ascii=False),
            "evergreen": bool(req.is_evergreen),
            "skeleton": json.dumps(skeleton, ensure_ascii=False),
            "preset": req.default_profile_preset,
            "overrides": json.dumps(req.default_profile_overrides or {}, ensure_ascii=False),
            "status": req.status,
        },
    )
    assert row is not None
    return _row_to_summary(dict(row))


async def import_template_candidate(
    store: Any,
    *,
    workspace_id: str,
    user_id: str,
    req: ImportTemplateCandidateRequest,
) -> BookTemplateSummary:
    evidence = req.evidence_meta.model_dump()
    _validate_evidence_or_422(req.source_type, evidence)
    tpl_id = str(uuid4())
    row = await store.fetch_one(
        """
        INSERT INTO book_templates (
            id, workspace_id, created_by, version, name, platform_target,
            subgenre, source_type, evidence_meta, verified_at, is_evergreen,
            structure_skeleton, default_profile_preset, default_profile_overrides, status
        ) VALUES (
            :id, :ws, :uid, 1, :name, :pt,
            :subgenre, :st, CAST(:evidence AS jsonb), now(), :evergreen,
            CAST(:skeleton AS jsonb), :preset, CAST(:overrides AS jsonb), :status
        ) RETURNING *
        """,
        {
            "id": tpl_id,
            "ws": workspace_id,
            "uid": user_id,
            "name": req.name.strip(),
            "pt": req.platform_target,
            "subgenre": req.subgenre.strip(),
            "st": req.source_type,
            "evidence": json.dumps(evidence, ensure_ascii=False),
            "evergreen": bool(req.is_evergreen),
            "skeleton": json.dumps(req.structure_skeleton.model_dump(), ensure_ascii=False),
            "preset": req.default_profile_preset,
            "overrides": json.dumps(req.default_profile_overrides or {}, ensure_ascii=False),
            "status": req.status,
        },
    )
    assert row is not None
    return _row_to_summary(dict(row))


async def template_to_kit(
    store: Any,
    *,
    workspace_id: str,
    user_id: str,
    template_id: str,
    req: TemplateToKitRequest,
) -> TemplateToKitResponse:
    """Zero-LLM pure DB/JSON conversion from empirical template to planning_kits blueprint."""
    tpl = await get_template(store, workspace_id=workspace_id, template_id=template_id)
    skel = tpl.structure_skeleton or {}
    platform_target = req.platform_target_override or tpl.platform_target
    title = (req.title_override or "").strip() or f"{tpl.name} · 新作"
    core_promise = (req.core_hook_override or "").strip() or str(
        skel.get("core_promise") or tpl.evidence_meta.get("summary") or tpl.name
    )
    gf_text = (req.golden_finger_override or "").strip() or str(
        skel.get("golden_finger_paradigm") or "强可视化机制优势（需配合代价边界）"
    )
    gf_limit = str(skel.get("golden_finger_limits") or "每次越级调用需付出资源、冷却或暴露风险。")
    tags = [str(t) for t in (skel.get("tags") or [tpl.subgenre]) if str(t).strip()]
    golden_3 = []
    for idx, ch in enumerate(skel.get("golden_three_chapters") or [], start=1):
        if isinstance(ch, dict):
            golden_3.append(
                {
                    "chapter_num": int(ch.get("chapter_num") or idx),
                    "title": str(ch.get("title") or f"第{idx}章"),
                    "conflict": str(ch.get("must_hit") or ""),
                    "hook": str(ch.get("hook") or ""),
                }
            )

    hard_constraints = [
        {
            "id": f"hc_tpl_gf_{uuid4().hex[:6]}",
            "category": "力量体系",
            "title": "金手指代价边界",
            "rule": gf_limit,
            "strictness": "hard",
        },
        {
            "id": f"hc_tpl_ev_{uuid4().hex[:6]}",
            "category": "禁忌铁律",
            "title": "模板核心兑现承诺",
            "rule": core_promise,
            "strictness": "hard",
        },
    ]

    kit_id = str(uuid4())
    blueprint = {
        "title": title,
        "genre": tpl.subgenre,
        "target_words": 1200000 if platform_target == "qidian" else 1000000,
        "default_style_preset": "fierce_action" if platform_target == "fanqie" else "dark_mystery",
        "synopsis": core_promise,
        "golden_blurb": core_promise,
        "logline": core_promise,
        "core_selling_points": [
            core_promise,
            str(skel.get("climax_cycle_30") or "阶段性高潮循环清晰"),
        ],
        "tags": tags,
        "protagonist": {
            "name": "待命名主角",
            "identity": "开局承压的破局者",
            "personality": "清醒果决、重收益与底线",
            "golden_finger": gf_text,
            "core_motivation": "在紧迫倒计时下逆转处境并掌握主动权",
        },
        "golden_finger": {
            "name": "模板核心机制",
            "mechanism": gf_text,
            "cost_or_limit": gf_limit,
        },
        "world_setting": f"基于实证模板「{tpl.name}」构建（来源：{tpl.evidence_meta.get('summary', '')}）。",
        "opening_hook": golden_3[0]["must_hit"] if golden_3 and "must_hit" in golden_3[0] else (
            golden_3[0]["conflict"] if golden_3 else core_promise
        ),
        "opening_three_chapters": golden_3,
        "hard_constraints": hard_constraints,
        "style_profile": {
            "avg_sentence_length": 18 if platform_target == "fanqie" else 28,
            "verb_density": 0.24,
            "dialogue_ratio": 0.35 if platform_target == "fanqie" else 0.24,
            "narration_habit": "短段落强镜头" if platform_target == "fanqie" else "沉稳因果铺陈",
            "tone_keywords": tags[:4],
        },
        "deconstruction_norm_markdown": (
            f"# {tpl.name}\n\n"
            f"- **来源依据**：{tpl.evidence_meta.get('summary', '')}\n"
            f"- **核心承诺**：{core_promise}\n"
            f"- **30章高潮周期**：{skel.get('climax_cycle_30', '')}\n"
        ),
        "socratic_checks": [],
        "source_mode": "template_library",
        "template_id": tpl.id,
        "kit_id": kit_id,
    }
    deconstruction_notes = {
        "template_id": tpl.id,
        "template_name": tpl.name,
        "source_type": tpl.source_type,
        "evidence_meta": tpl.evidence_meta,
        "default_profile_preset": tpl.default_profile_preset,
        "default_profile_overrides": tpl.default_profile_overrides,
        "antagonist_ladder": skel.get("antagonist_ladder") or [],
    }

    await store.execute(
        """
        INSERT INTO planning_kits (
            id, workspace_id, created_by, version, source_mode,
            deconstruction_notes, extracted_style, blueprint_data, status
        ) VALUES (
            :id, :ws, :uid, 1, 'spark_card',
            CAST(:notes AS jsonb), CAST(:style AS jsonb), CAST(:bp AS jsonb), 'draft'
        )
        """,
        {
            "id": kit_id,
            "ws": workspace_id,
            "uid": user_id,
            "notes": json.dumps(deconstruction_notes, ensure_ascii=False),
            "style": json.dumps(blueprint["style_profile"], ensure_ascii=False),
            "bp": json.dumps(blueprint, ensure_ascii=False),
        },
    )

    return TemplateToKitResponse(
        kit_id=kit_id,
        template_id=tpl.id,
        source_mode="spark_card",
        platform_target=platform_target,
        blueprint=blueprint,
        deconstruction_notes=deconstruction_notes,
        extracted_style=blueprint["style_profile"],
    )
