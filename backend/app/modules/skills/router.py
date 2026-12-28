"""REST API router for P1-5 writing_skill asset library, 3-slot mounting & dry-run preview."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, File, Form, Query, UploadFile
from pydantic import BaseModel, Field

from app.core.deps import StoreDep, TenantDep, VersionDep
from app.modules.skills.parser import parse_uploaded_skill
from app.modules.skills.service import (
    create_skill_from_deconstruct_cards,
    create_skill_from_parsed,
    create_skill_inline,
    delete_skill,
    get_book_skill_slots_response,
    get_skill,
    list_skills,
    preview_skill_on_book,
    serialize_skill,
    set_book_skill_slots,
    update_skill,
)

router = APIRouter(prefix="/api/v1", tags=["writing-skills"])


class SkillUpdateRequest(BaseModel):
    name: str | None = None
    slot: str | None = None
    description: str | None = None
    tags: list[str] | None = None
    style_metrics: dict[str, Any] | None = None


class SkillCreateInlineRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    slot: str
    content: str = Field(..., min_length=1)
    description: str = ""
    tags: list[str] = Field(default_factory=list)
    style_metrics: dict[str, Any] | None = None


class BookSkillSlotsUpdate(BaseModel):
    outline_rhythm: UUID | None = None
    prose_dialogue: UUID | None = None
    deslop_polish: UUID | None = None


class SkillPreviewRequest(BaseModel):
    skill_id: UUID
    slot: str
    scene_prompt: str = Field(default="")
    chapter_num: int | None = Field(default=None, gt=0)


class DeconstructCardInput(BaseModel):
    id: str = ""
    category: str
    title: str
    pattern: str
    evidence_chapters: list[int] = Field(default_factory=list)
    confidence_scope: str = "opening_only"
    suggested_slot: str = "outline_rhythm"
    style_metrics: dict[str, Any] | None = None


class SkillFromDeconstructCardsRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    slot: str | None = None
    description: str = ""
    cards: list[DeconstructCardInput] = Field(..., min_length=1)
    kit_id: str | None = None
    sample_scope: str = "opening_only"
    sample_chapter_count: int | None = Field(default=None, gt=0)
    known_names: list[str] = Field(default_factory=list)
    tags: list[str] | None = None


@router.get("/skills")
async def list_writing_skills_endpoint(
    store: StoreDep,
    tenant: TenantDep,
    slot: str | None = Query(default=None),
    tag: str | None = Query(default=None),
    q: str | None = Query(default=None),
) -> list[dict[str, Any]]:
    return await list_skills(
        store,
        workspace_id=tenant.workspace_id,
        slot=slot,
        tag=tag,
        q=q,
    )


@router.get("/skills/{skill_id}")
async def get_writing_skill_endpoint(
    skill_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    row = await get_skill(store, workspace_id=tenant.workspace_id, skill_id=str(skill_id))
    return serialize_skill(row, include_content=True)


@router.post("/skills/create", status_code=201)
async def create_writing_skill_inline_endpoint(
    payload: SkillCreateInlineRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    return await create_skill_inline(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        name=payload.name,
        slot=payload.slot,
        content=payload.content,
        description=payload.description,
        tags=payload.tags,
        style_metrics=payload.style_metrics,
    )


@router.post("/skills/upload", status_code=201)
async def upload_writing_skill_endpoint(
    store: StoreDep,
    tenant: TenantDep,
    file: UploadFile = File(...),
    slot: str | None = Form(default=None),
    name: str | None = Form(default=None),
    description: str | None = Form(default=None),
) -> dict[str, Any]:
    raw = await file.read()
    parsed = parse_uploaded_skill(
        file.filename or "skill.md",
        raw,
        explicit_slot=slot,
        explicit_name=name,
        explicit_description=description,
    )
    return await create_skill_from_parsed(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        parsed=parsed,
    )


@router.post("/skills/from-deconstruct-cards", status_code=201)
async def create_skill_from_deconstruct_cards_endpoint(
    payload: SkillFromDeconstructCardsRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    return await create_skill_from_deconstruct_cards(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        name=payload.name,
        cards=[c.model_dump() for c in payload.cards],
        slot=payload.slot,
        description=payload.description,
        kit_id=payload.kit_id,
        sample_scope=payload.sample_scope,
        sample_chapter_count=payload.sample_chapter_count,
        known_names=payload.known_names,
        tags=payload.tags,
    )


@router.post("/deconstruct/import-pack")
async def import_external_deconstruct_pack_endpoint(
    tenant: TenantDep,
    file: UploadFile = File(...),
) -> dict[str, Any]:
    from app.plugins.skills.pack_importer import parse_external_deconstruct_pack

    _ = tenant  # enforces authenticated workspace context
    raw = await file.read()
    return parse_external_deconstruct_pack(file.filename or "deconstruct_pack.zip", raw)


@router.patch("/skills/{skill_id}")
async def update_writing_skill_endpoint(
    skill_id: UUID,
    payload: SkillUpdateRequest,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    return await update_skill(
        store,
        workspace_id=tenant.workspace_id,
        skill_id=str(skill_id),
        expected_version=version,
        name=payload.name,
        slot=payload.slot,
        description=payload.description,
        style_metrics=payload.style_metrics,
        style_metrics_provided="style_metrics" in payload.model_fields_set,
        tags=payload.tags,
        tags_provided="tags" in payload.model_fields_set,
    )


@router.delete("/skills/{skill_id}")
async def delete_writing_skill_endpoint(
    skill_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    return await delete_skill(
        store, workspace_id=tenant.workspace_id, skill_id=str(skill_id)
    )


@router.get("/books/{book_id}/skills")
async def get_book_skills_endpoint(
    book_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    return await get_book_skill_slots_response(
        store, workspace_id=tenant.workspace_id, book_id=str(book_id)
    )


@router.put("/books/{book_id}/skills")
async def update_book_skills_endpoint(
    book_id: UUID,
    payload: BookSkillSlotsUpdate,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    raw_updates = payload.model_dump(exclude_unset=True)
    slot_updates: dict[str, str | None] = {
        k: (str(v) if v is not None else None) for k, v in raw_updates.items()
    }
    return await set_book_skill_slots(
        store,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
        expected_version=version,
        slot_updates=slot_updates,
    )


@router.post("/books/{book_id}/skills/preview")
async def preview_book_skill_endpoint(
    book_id: UUID,
    payload: SkillPreviewRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    return await preview_skill_on_book(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        book_id=str(book_id),
        skill_id=str(payload.skill_id),
        slot=payload.slot,
        scene_prompt=payload.scene_prompt,
        chapter_num=payload.chapter_num,
    )
