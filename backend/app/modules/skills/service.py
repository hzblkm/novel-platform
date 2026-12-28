"""Service layer for workspace writing_skills, 3-slot book mounting, and dry-run preview."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import json
from typing import Any

from app.core.config import get_settings
from app.core.errors import ApiError, ConflictError, NotFoundError
from app.modules.ledger.service import load_snapshot
from app.modules.skills.injector import PRIORITY_LOCK_HEADER, render_skill_slot_block
from app.modules.skills.style_metrics import (
    StyleMetricsTarget,
    style_metrics_from_trend_profile,
)
from app.modules.skills.parser import (
    MAX_SLOT_CHARS,
    SLOT_LABELS,
    VALID_SLOTS,
    ParsedSkill,
    truncate_for_slot,
)
from app.repositories.base import StateStore


def _iso(val: Any) -> str:
    if isinstance(val, datetime):
        return val.astimezone(timezone.utc).isoformat()
    return str(val or "")


def _parse_json_obj(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return dict(raw)
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return dict(parsed) if isinstance(parsed, dict) else {}
        except ValueError:
            return {}
    return {}


MAX_SKILL_TAGS = 10
_CARD_TAG_LABELS: dict[str, str] = {
    "style_fingerprint": "文风指纹",
    "opening_formula": "开篇公式",
    "suspense_hooks": "悬念钩子",
    "character_frames": "角色框架",
    "payoff_beats": "爽点节拍",
}


def normalize_skill_tags(raw_tags: Any) -> list[str]:
    """Clean, deduplicate and cap writing_skill metadata tags (max 10)."""
    if raw_tags is None:
        return []
    if isinstance(raw_tags, str):
        items = [t.strip() for t in raw_tags.replace("，", ",").replace("、", ",").split(",")]
    elif isinstance(raw_tags, (list, tuple, set)):
        items = [str(t or "").strip() for t in raw_tags]
    else:
        return []
    out: list[str] = []
    seen: set[str] = set()
    for item in items:
        clean = item.strip()[:24]
        if not clean:
            continue
        key = clean.lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(clean)
        if len(out) >= MAX_SKILL_TAGS:
            break
    return out


def suggest_tags_from_cards(cards: list[dict[str, Any]], sample_scope: str) -> list[str]:
    """Generate 2-3 concise default tags from selected deconstruct cards & scope."""
    tags: list[str] = ["长线样本" if sample_scope == "long_arc" else "开书层"]
    for c in cards:
        cat = str(c.get("category") or "")
        label = _CARD_TAG_LABELS.get(cat)
        if label and label not in tags:
            tags.append(label)
        if len(tags) >= 3:
            break
    return normalize_skill_tags(tags)


def serialize_skill(row: dict[str, Any], *, include_content: bool = True) -> dict[str, Any]:
    content = str(row.get("content") or "")
    meta = _parse_json_obj(row.get("metadata"))
    tags = normalize_skill_tags(meta.get("tags"))
    raw_metrics = meta.get("style_metrics")
    style_metrics_dict: dict[str, Any] | None = None
    style_metrics_label = ""
    if isinstance(raw_metrics, dict):
        try:
            target = StyleMetricsTarget.model_validate(raw_metrics)
            if not target.is_empty():
                style_metrics_dict = target.model_dump()
                style_metrics_label = target.format_summary_label()
        except Exception:
            style_metrics_dict = None
    out: dict[str, Any] = {
        "id": str(row["id"]),
        "workspace_id": str(row["workspace_id"]),
        "name": str(row["name"]),
        "slot": str(row["slot"]),
        "slot_label": SLOT_LABELS.get(str(row["slot"]), str(row["slot"])),
        "description": str(row.get("description") or ""),
        "source_filename": str(row.get("source_filename") or ""),
        "source_format": str(row.get("source_format") or "md"),
        "token_estimate": int(row.get("token_estimate") or 0),
        "is_truncated": bool(row.get("is_truncated") or False),
        "excerpt": content[:240],
        "metadata": meta,
        "tags": tags,
        "style_metrics": style_metrics_dict,
        "style_metrics_label": style_metrics_label,
        "version": int(row.get("version") or 1),
        "created_by": str(row["created_by"]),
        "created_at": _iso(row.get("created_at")),
        "updated_at": _iso(row.get("updated_at")),
    }
    if include_content:
        out["content"] = content
        out["references_text"] = str(row.get("references_text") or "")
    return out


async def list_skills(
    store: StateStore,
    *,
    workspace_id: str,
    slot: str | None = None,
    tag: str | None = None,
    q: str | None = None,
) -> list[dict[str, Any]]:
    if slot:
        if slot not in VALID_SLOTS:
            raise ApiError(f"无效槽位：{slot}", status_code=400, code="INVALID_SKILL_SLOT")
        rows = await store.fetch_all(
            "SELECT * FROM writing_skills WHERE workspace_id = :ws AND slot = :slot "
            "ORDER BY updated_at DESC, created_at DESC",
            {"ws": workspace_id, "slot": slot},
        )
    else:
        rows = await store.fetch_all(
            "SELECT * FROM writing_skills WHERE workspace_id = :ws "
            "ORDER BY updated_at DESC, created_at DESC",
            {"ws": workspace_id},
        )
    items = [serialize_skill(r, include_content=False) for r in rows]
    clean_tag = (tag or "").strip().lower()
    clean_q = (q or "").strip().lower()
    if clean_tag:
        items = [
            it
            for it in items
            if any(str(t).lower() == clean_tag for t in (it.get("tags") or []))
        ]
    if clean_q:
        items = [
            it
            for it in items
            if clean_q in str(it.get("name") or "").lower()
            or clean_q in str(it.get("description") or "").lower()
            or any(clean_q in str(t).lower() for t in (it.get("tags") or []))
        ]
    return items


async def get_skill(
    store: StateStore, *, workspace_id: str, skill_id: str
) -> dict[str, Any]:
    row = await store.fetch_one(
        "SELECT * FROM writing_skills WHERE id = :id AND workspace_id = :ws",
        {"id": skill_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("writing_skill not found")
    return dict(row)


async def create_skill_from_parsed(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    parsed: ParsedSkill,
    extra_metadata: dict[str, Any] | None = None,
) -> dict[str, Any]:
    merged_meta = dict(parsed.metadata)
    if extra_metadata:
        merged_meta.update(extra_metadata)
    row = await store.fetch_one(
        "INSERT INTO writing_skills ("
        "workspace_id, name, slot, description, source_filename, source_format, "
        "content, references_text, token_estimate, is_truncated, metadata, created_by"
        ") VALUES ("
        ":ws, :name, :slot, :desc, :fname, :fmt, "
        ":content, :refs, :tok, :trunc, CAST(:meta AS jsonb), :uid"
        ") RETURNING *",
        {
            "ws": workspace_id,
            "name": parsed.name,
            "slot": parsed.slot,
            "desc": parsed.description,
            "fname": parsed.source_filename,
            "fmt": parsed.source_format,
            "content": parsed.content,
            "refs": parsed.references_text,
            "tok": parsed.token_estimate,
            "trunc": parsed.is_truncated,
            "meta": json.dumps(merged_meta, ensure_ascii=False),
            "uid": user_id,
        },
    )
    assert row is not None
    return serialize_skill(dict(row), include_content=True)


async def create_skill_inline(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    name: str,
    slot: str,
    content: str,
    description: str = "",
    tags: list[str] | None = None,
    style_metrics: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Create a writing_skill directly from inline JSON editor input (no file upload)."""
    from app.modules.skills.parser import parse_uploaded_skill

    clean_name = (name or "").strip()
    if not clean_name:
        raise ApiError("Skill 名称不能为空", status_code=400, code="INVALID_SKILL_NAME")
    clean_slot = (slot or "").strip()
    if clean_slot not in VALID_SLOTS:
        raise ApiError(f"无效槽位：{slot}", status_code=400, code="INVALID_SKILL_SLOT")
    clean_content = (content or "").strip()
    if not clean_content:
        raise ApiError("Skill 正文内容不能为空", status_code=400, code="SKILL_EMPTY_CONTENT")

    parsed = parse_uploaded_skill(
        "inline_skill.md",
        clean_content.encode("utf-8"),
        explicit_slot=clean_slot,
        explicit_name=clean_name[:120],
        explicit_description=(description or "").strip()[:300] or None,
    )
    extra_meta: dict[str, Any] = {
        "source": "inline_editor",
        "tags": normalize_skill_tags(tags),
    }
    if style_metrics:
        validated = StyleMetricsTarget.model_validate(style_metrics)
        if not validated.is_empty():
            extra_meta["style_metrics"] = validated.model_dump()

    return await create_skill_from_parsed(
        store,
        workspace_id=workspace_id,
        user_id=user_id,
        parsed=parsed,
        extra_metadata=extra_meta,
    )


async def create_skill_from_deconstruct_cards(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    name: str,
    cards: list[dict[str, Any]],
    slot: str | None = None,
    description: str = "",
    kit_id: str | None = None,
    sample_scope: str = "opening_only",
    sample_chapter_count: int | None = None,
    known_names: list[str] | None = None,
    tags: list[str] | None = None,
) -> dict[str, Any]:
    """Assemble selected quantitative deconstruct cards into a de-named SKILL.md and persist."""
    from app.modules.skills.parser import parse_uploaded_skill
    from app.plugins.skills.deconstruct_cards import (
        assemble_skill_md_from_cards,
        pick_default_slot_for_cards,
    )

    if not cards:
        raise ApiError("请至少勾选 1 张拆书卡片", status_code=400, code="EMPTY_DECONSTRUCT_CARDS")

    clean_slot = (slot or "").strip()
    if clean_slot and clean_slot not in VALID_SLOTS:
        raise ApiError(f"无效槽位：{clean_slot}", status_code=400, code="INVALID_SKILL_SLOT")
    target_slot = clean_slot or pick_default_slot_for_cards(cards)

    names_to_scrub = list(known_names or [])
    effective_scope = sample_scope
    effective_count = sample_chapter_count
    if kit_id:
        kit_row = await store.fetch_one(
            "SELECT deconstruction_notes FROM planning_kits WHERE id = :id AND workspace_id = :ws",
            {"id": kit_id, "ws": workspace_id},
        )
        if kit_row is not None:
            notes = _parse_json_obj(kit_row.get("deconstruction_notes"))
            bm_title = str(notes.get("benchmark_title") or "").strip()
            if bm_title:
                names_to_scrub.append(bm_title)
            if not sample_chapter_count:
                emp = notes.get("empirical_metrics")
                if isinstance(emp, dict):
                    bs = emp.get("batch_summary")
                    if isinstance(bs, dict) and bs.get("chapter_count"):
                        effective_count = int(bs["chapter_count"])
            if notes.get("sample_scope"):
                effective_scope = str(notes["sample_scope"])

    # Extract first valid non-empty StyleMetricsTarget from selected style_fingerprint cards
    merged_style_metrics: dict[str, Any] | None = None
    for card in cards:
        raw_sm = card.get("style_metrics")
        if isinstance(raw_sm, dict) and raw_sm:
            try:
                validated = StyleMetricsTarget.model_validate(raw_sm)
                if not validated.is_empty():
                    merged_style_metrics = validated.model_dump()
                    break
            except Exception:
                continue

    skill_md, sanitized_cards = assemble_skill_md_from_cards(
        name=name.strip(),
        slot=target_slot,
        description=description.strip(),
        cards=cards,
        sample_scope=effective_scope,
        sample_chapter_count=effective_count,
        known_names=names_to_scrub,
        style_metrics=merged_style_metrics,
    )

    parsed = parse_uploaded_skill(
        "deconstruct_cards_skill.md",
        skill_md.encode("utf-8"),
        explicit_slot=target_slot,
        explicit_name=name.strip(),
        explicit_description=description.strip() or None,
    )
    final_scope = (
        "long_arc"
        if (effective_scope == "long_arc" or (effective_count or 0) > 30)
        else "opening_only"
    )
    clean_tags = normalize_skill_tags(tags)
    if not clean_tags:
        clean_tags = suggest_tags_from_cards(sanitized_cards, final_scope)

    extra_meta: dict[str, Any] = {
        "source": "deconstruct_cards",
        "source_kit_id": kit_id,
        "sample_scope": final_scope,
        "sample_chapter_count": effective_count,
        "card_ids": [c["id"] for c in sanitized_cards if c.get("id")],
        "card_categories": sorted({c["category"] for c in sanitized_cards if c.get("category")}),
        "tags": clean_tags,
    }
    if merged_style_metrics:
        extra_meta["style_metrics"] = merged_style_metrics

    return await create_skill_from_parsed(
        store,
        workspace_id=workspace_id,
        user_id=user_id,
        parsed=parsed,
        extra_metadata=extra_meta,
    )


async def update_skill(
    store: StateStore,
    *,
    workspace_id: str,
    skill_id: str,
    expected_version: int,
    name: str | None = None,
    slot: str | None = None,
    description: str | None = None,
    style_metrics: dict[str, Any] | None = None,
    style_metrics_provided: bool = False,
    tags: list[str] | None = None,
    tags_provided: bool = False,
) -> dict[str, Any]:
    existing = await get_skill(store, workspace_id=workspace_id, skill_id=skill_id)
    updates: dict[str, Any] = {}
    if name is not None:
        clean_name = name.strip()
        if not clean_name:
            raise ApiError("Skill 名称不能为空", status_code=400, code="INVALID_SKILL_NAME")
        updates["name"] = clean_name[:120]
    if slot is not None:
        clean_slot = slot.strip()
        if clean_slot not in VALID_SLOTS:
            raise ApiError(f"无效槽位：{slot}", status_code=400, code="INVALID_SKILL_SLOT")
        updates["slot"] = clean_slot
    if description is not None:
        updates["description"] = description.strip()[:300]
    if style_metrics_provided or tags_provided:
        meta = _parse_json_obj(existing.get("metadata"))
        if style_metrics_provided:
            if style_metrics is None:
                meta.pop("style_metrics", None)
            else:
                validated = StyleMetricsTarget.model_validate(style_metrics)
                if validated.is_empty():
                    meta.pop("style_metrics", None)
                else:
                    meta["style_metrics"] = validated.model_dump()
        if tags_provided:
            meta["tags"] = normalize_skill_tags(tags)
        updates["metadata"] = json.dumps(meta, ensure_ascii=False)
    if not updates:
        return serialize_skill(existing, include_content=True)

    ok = await store.update_versioned(
        "writing_skills", skill_id, workspace_id, expected_version, updates
    )
    if not ok:
        raise ConflictError("writing_skill version conflict")

    # If slot changed, detach stale bindings from books holding this skill on the old slot.
    if "slot" in updates and updates["slot"] != str(existing["slot"]):
        old_slot = str(existing["slot"])
        books = await store.fetch_all(
            "SELECT id, version, to_jsonb(books)->'writing_skill_slots' AS slots "
            "FROM books WHERE workspace_id = :ws",
            {"ws": workspace_id},
        )
        for b in books:
            slots = _parse_json_obj(b.get("slots"))
            if str(slots.get(old_slot) or "") == skill_id:
                slots.pop(old_slot, None)
                await store.execute(
                    "UPDATE books SET writing_skill_slots = CAST(:slots AS jsonb), "
                    "version = version + 1 WHERE id = :id AND workspace_id = :ws",
                    {
                        "slots": json.dumps(slots, ensure_ascii=False),
                        "id": str(b["id"]),
                        "ws": workspace_id,
                    },
                )

    refreshed = await get_skill(store, workspace_id=workspace_id, skill_id=skill_id)
    return serialize_skill(refreshed, include_content=True)


async def delete_skill(
    store: StateStore, *, workspace_id: str, skill_id: str
) -> dict[str, Any]:
    await get_skill(store, workspace_id=workspace_id, skill_id=skill_id)
    # Clean dangling slot bindings from books in this workspace without touching locked_entities.
    books = await store.fetch_all(
        "SELECT id, to_jsonb(books)->'writing_skill_slots' AS slots "
        "FROM books WHERE workspace_id = :ws",
        {"ws": workspace_id},
    )
    detached = 0
    for b in books:
        slots = _parse_json_obj(b.get("slots"))
        changed = False
        for k in list(slots.keys()):
            if str(slots.get(k) or "") == skill_id:
                slots.pop(k, None)
                changed = True
        if changed:
            await store.execute(
                "UPDATE books SET writing_skill_slots = CAST(:slots AS jsonb), "
                "version = version + 1 WHERE id = :id AND workspace_id = :ws",
                {
                    "slots": json.dumps(slots, ensure_ascii=False),
                    "id": str(b["id"]),
                    "ws": workspace_id,
                },
            )
            detached += 1

    await store.execute(
        "DELETE FROM writing_skills WHERE id = :id AND workspace_id = :ws",
        {"id": skill_id, "ws": workspace_id},
    )
    return {"skill_id": skill_id, "deleted": True, "detached_books": detached}


async def validate_and_resolve_skill_overrides(
    store: StateStore,
    *,
    workspace_id: str,
    skill_overrides: dict[str, Any] | None,
) -> tuple[dict[str, str | None], dict[str, dict[str, Any] | None]]:
    """Validate chapter-only temporary skill_overrides against workspace tenancy & slot rules.

    Returns (normalized_id_map, resolved_row_map) without mutating books.writing_skill_slots.
    """
    if not skill_overrides:
        return {}, {}

    normalized_ids: dict[str, str | None] = {}
    resolved_rows: dict[str, dict[str, Any] | None] = {}
    for raw_slot, raw_skill_id in skill_overrides.items():
        slot_name = str(raw_slot or "").strip()
        if slot_name not in VALID_SLOTS:
            raise ApiError(
                f"无效槽位：{raw_slot}（仅允许 {', '.join(VALID_SLOTS)}）",
                status_code=400,
                code="INVALID_SKILL_SLOT",
            )
        if raw_skill_id is None or str(raw_skill_id).strip() == "":
            normalized_ids[slot_name] = None
            resolved_rows[slot_name] = None
            continue
        sid = str(raw_skill_id).strip()
        skill_row = await get_skill(store, workspace_id=workspace_id, skill_id=sid)
        if str(skill_row["slot"]) != slot_name:
            raise ApiError(
                f"Skill「{skill_row['name']}」归属槽位为 {skill_row['slot']}，不能临时覆盖到 {slot_name}",
                status_code=400,
                code="SKILL_SLOT_MISMATCH",
            )
        normalized_ids[slot_name] = sid
        resolved_rows[slot_name] = skill_row
    return normalized_ids, resolved_rows


async def load_book_writing_skills(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    skill_overrides: dict[str, Any] | None = None,
) -> dict[str, dict[str, Any]]:
    """Return active slot -> full writing_skill dict for pipeline injection.

    Optional `skill_overrides` applies in-memory chapter-only overrides without
    ever mutating `books.writing_skill_slots`.
    """
    row = await store.fetch_one(
        "SELECT to_jsonb(books)->'writing_skill_slots' AS slots "
        "FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": workspace_id},
    )
    result: dict[str, dict[str, Any]] = {}
    if row is not None:
        raw_slots = _parse_json_obj(row.get("slots"))
        for slot_name in VALID_SLOTS:
            sid = raw_slots.get(slot_name)
            if not sid:
                continue
            skill_row = await store.fetch_one(
                "SELECT * FROM writing_skills WHERE id = :id AND workspace_id = :ws",
                {"id": str(sid), "ws": workspace_id},
            )
            if skill_row is not None:
                result[slot_name] = dict(skill_row)

    if skill_overrides:
        _, override_rows = await validate_and_resolve_skill_overrides(
            store, workspace_id=workspace_id, skill_overrides=skill_overrides
        )
        for slot_name, override_row in override_rows.items():
            if override_row is None:
                result.pop(slot_name, None)
            else:
                result[slot_name] = dict(override_row)
    return result


async def resolve_effective_style_metrics(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    mounted_skills: dict[str, dict[str, Any]] | None = None,
    active_profile: Any | None = None,
    skill_overrides: dict[str, Any] | None = None,
) -> tuple[StyleMetricsTarget | None, str]:
    """Resolve active StyleMetricsTarget with strict priority:
    1) effective `prose_dialogue` writing_skill.metadata.style_metrics (chapter override > book default)
    2) bound TrendStyleProfile empirical chapter_rhythm fallback
    3) None (zero regression when unconfigured)
    """
    skills_map = (
        mounted_skills
        if mounted_skills is not None
        else await load_book_writing_skills(
            store,
            workspace_id=workspace_id,
            book_id=book_id,
            skill_overrides=skill_overrides,
        )
    )
    prose_skill = skills_map.get("prose_dialogue")
    if prose_skill:
        meta = _parse_json_obj(prose_skill.get("metadata"))
        raw_metrics = meta.get("style_metrics")
        if isinstance(raw_metrics, dict):
            try:
                target = StyleMetricsTarget.model_validate(raw_metrics)
                if not target.is_empty():
                    return target, f"skill:{prose_skill.get('name') or prose_skill.get('id')}"
            except Exception:
                pass

    profile = active_profile
    if profile is None:
        from app.modules.trend_profile.service import load_book_active_profile

        profile = await load_book_active_profile(
            store, workspace_id=workspace_id, book_id=book_id
        )
    if profile is not None:
        fallback = style_metrics_from_trend_profile(profile)
        if fallback is not None and not fallback.is_empty():
            return fallback, f"profile:{getattr(profile, 'name', 'TrendStyleProfile')}"

    return None, ""


async def get_book_skill_slots_response(
    store: StateStore, *, workspace_id: str, book_id: str
) -> dict[str, Any]:
    book_row = await store.fetch_one(
        "SELECT id, version, to_jsonb(books)->'writing_skill_slots' AS slots "
        "FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": workspace_id},
    )
    if book_row is None:
        raise NotFoundError("book not found")

    mounted = await load_book_writing_skills(
        store, workspace_id=workspace_id, book_id=book_id
    )
    slots_payload: dict[str, dict[str, Any] | None] = {}
    for slot_name in VALID_SLOTS:
        srow = mounted.get(slot_name)
        slots_payload[slot_name] = (
            serialize_skill(srow, include_content=False) if srow else None
        )

    return {
        "book_id": book_id,
        "book_version": int(book_row["version"]),
        "slots": slots_payload,
        "priority_rule": "World Bible & 15 维快照真值 > locked 核心卡 > 挂载的 writing_skill > 默认系统 Prompt",
        "max_slot_chars": MAX_SLOT_CHARS,
    }


async def set_book_skill_slots(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    expected_version: int,
    slot_updates: dict[str, str | None],
) -> dict[str, Any]:
    """Mount/unmount up to 3 writing_skill slots on a book with optimistic lock.

    Never modifies books.locked_entities.
    """
    book_row = await store.fetch_one(
        "SELECT id, version, to_jsonb(books)->'writing_skill_slots' AS slots "
        "FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": workspace_id},
    )
    if book_row is None:
        raise NotFoundError("book not found")

    current_slots = _parse_json_obj(book_row.get("slots"))
    for slot_name, skill_id in slot_updates.items():
        if slot_name not in VALID_SLOTS:
            raise ApiError(
                f"无效槽位：{slot_name}",
                status_code=400,
                code="INVALID_SKILL_SLOT",
            )
        if skill_id is None or str(skill_id).strip() == "":
            current_slots.pop(slot_name, None)
            continue
        sid = str(skill_id).strip()
        skill_row = await get_skill(store, workspace_id=workspace_id, skill_id=sid)
        if str(skill_row["slot"]) != slot_name:
            raise ApiError(
                f"Skill「{skill_row['name']}」归属槽位为 {skill_row['slot']}，不能挂载到 {slot_name}",
                status_code=400,
                code="SKILL_SLOT_MISMATCH",
            )
        current_slots[slot_name] = sid

    ok = await store.update_versioned(
        "books",
        book_id,
        workspace_id,
        expected_version,
        {"writing_skill_slots": json.dumps(current_slots, ensure_ascii=False)},
    )
    if not ok:
        raise ConflictError("book version conflict")

    return await get_book_skill_slots_response(
        store, workspace_id=workspace_id, book_id=book_id
    )


async def preview_skill_on_book(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str = "",
    book_id: str,
    skill_id: str,
    slot: str,
    scene_prompt: str = "",
    chapter_num: int | None = None,
) -> dict[str, Any]:
    """Low-cost, strictly read-only dry-run preview. Never writes chapters or ledger."""
    if slot not in VALID_SLOTS:
        raise ApiError(f"无效槽位：{slot}", status_code=400, code="INVALID_SKILL_SLOT")
    book_row = await store.fetch_one(
        "SELECT id, title, genre FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": workspace_id},
    )
    if book_row is None:
        raise NotFoundError("book not found")

    skill_row = await get_skill(store, workspace_id=workspace_id, skill_id=skill_id)
    skill_block = render_skill_slot_block(skill_row, slot=slot, max_chars=MAX_SLOT_CHARS)
    _, was_truncated = truncate_for_slot(str(skill_row.get("content") or ""), MAX_SLOT_CHARS)

    # Read-only context excerpt (chapter prose or user-provided scene prompt)
    sample_text = (scene_prompt or "").strip()
    if not sample_text and chapter_num and chapter_num > 0:
        ch = await store.fetch_one(
            "SELECT content FROM chapters WHERE workspace_id = :ws AND book_id = :book AND num = :num",
            {"ws": workspace_id, "book": book_id, "num": chapter_num},
        )
        if ch and ch.get("content"):
            sample_text = str(ch["content"]).strip()[:600]
    if not sample_text:
        sample_text = f"《{book_row['title']}》主角推开暗门，走廊尽头灯光骤然熄灭。"

    snap = await load_snapshot(
        store,
        workspace_id=workspace_id,
        book_id=book_id,
        chapter_num=max(0, (chapter_num or 1) - 1),
    )
    snap_hint = f"角色数：{len(snap.character_states)}，时间线节点：{len(snap.timeline)}"

    settings = get_settings()
    if settings.llm_mock_mode:
        preview_output = (
            f"【试写预览 · {SLOT_LABELS[slot]} · {skill_row['name']}】\n"
            f"已应用优先级锁（World Bible & 15 维快照真值 > locked 核心卡 > Skill > 默认提示词）。\n"
            f"参考片段：{sample_text[:180]}\n"
            f"预览效果：保留原章节账本事实（{snap_hint}），按「{skill_row['name']}」规则收束句式并强化冲突钩子；"
            f"本操作为只读试写，未修改正文与 15 维快照。"
        )
    else:
        from app.modules.llm_gateway.gateway import gateway

        # Match title_blurb / settings BYOK resolution so workspace model, base_url & key are reused.
        ws_row = await store.fetch_one(
            "SELECT settings FROM workspaces WHERE id = :ws",
            {"ws": workspace_id},
        )
        ws_settings = _parse_json_obj(ws_row.get("settings")) if ws_row else {}
        byok_cfg = ws_settings.get("byok") if isinstance(ws_settings.get("byok"), dict) else {}
        api_key = (
            await gateway.byok_key(store, workspace_id, user_id, "default")
            if user_id
            else None
        )
        model = str(byok_cfg.get("model") or "").strip() or None
        api_base = str(byok_cfg.get("base_url") or "").strip() or None

        messages = [
            {
                "role": "system",
                "content": (
                    f"你是长篇网文写作预览器。仅输出 1 段（约 150-220 字）试写效果示例，不要解释。\n\n"
                    f"{PRIORITY_LOCK_HEADER}"
                ),
            },
            {
                "role": "user",
                "content": (
                    f"作品：《{book_row['title']}》（{book_row['genre'] or '长篇网文'}）\n"
                    f"账本摘要：{snap_hint}\n\n"
                    f"{skill_block}\n\n"
                    f"【试写场景】\n{sample_text[:800]}"
                ),
            },
        ]
        try:
            preview_output = await asyncio.wait_for(
                gateway.complete(
                    messages,
                    model=model,
                    api_key=api_key,
                    api_base=api_base,
                    timeout=60.0,
                    max_attempts=2,
                    workspace_id=workspace_id,
                    trace_name="skills.dry_run_preview",
                ),
                timeout=65.0,
            )
        except Exception as exc:
            raise ApiError(
                f"试写预览调用失败：{type(exc).__name__}: {exc}",
                status_code=502,
                code="SKILL_PREVIEW_FAILED",
            ) from exc

    return {
        "book_id": book_id,
        "skill_id": skill_id,
        "skill_name": str(skill_row["name"]),
        "slot": slot,
        "slot_label": SLOT_LABELS[slot],
        "is_truncated": was_truncated,
        "token_estimate": int(skill_row.get("token_estimate") or 0),
        "preview_text": preview_output.strip(),
        "persisted": False,
        "priority_rule": "World Bible & 15 维快照真值 > locked 核心卡 > 挂载的 writing_skill > 默认系统 Prompt",
    }
