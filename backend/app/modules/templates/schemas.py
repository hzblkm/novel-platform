"""Pydantic schemas for evidence-backed book templates."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

PlatformTarget = Literal["fanqie", "qidian", "custom"]
TemplateSourceType = Literal["radar_verified", "deconstruct_verified", "classic_proven"]
TemplateStatus = Literal["draft", "published", "archived"]


class EvidenceMeta(BaseModel):
    """Mandatory empirical provenance for every template (anti-hallucination rule)."""

    summary: str = Field(..., min_length=1, max_length=500)
    source_platform: str = ""
    board_name: str = ""
    sample_date: str = ""
    sample_count: int = Field(default=0, ge=0)
    avg_read: float | None = Field(default=None, ge=0)
    top1_read: float | None = Field(default=None, ge=0)
    rank_note: str = ""
    source_kit_id: str | None = None
    source_title: str = ""


class GoldenChapterSkeleton(BaseModel):
    chapter_num: int = Field(..., ge=1, le=3)
    title: str = ""
    must_hit: str = ""
    hook: str = ""


class StructureSkeleton(BaseModel):
    core_promise: str = ""
    golden_three_chapters: list[GoldenChapterSkeleton] = Field(default_factory=list)
    climax_cycle_30: str = ""
    golden_finger_paradigm: str = ""
    golden_finger_limits: str = ""
    antagonist_ladder: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)


class BookTemplateSummary(BaseModel):
    id: str
    workspace_id: str | None = None
    created_by: str | None = None
    version: int = 1
    name: str
    platform_target: PlatformTarget
    subgenre: str
    source_type: TemplateSourceType
    evidence_meta: dict[str, Any]
    verified_at: str
    is_evergreen: bool = False
    needs_refresh: bool = False
    structure_skeleton: dict[str, Any] = Field(default_factory=dict)
    default_profile_preset: str = "fanqie_gaowu_v1"
    default_profile_overrides: dict[str, Any] = Field(default_factory=dict)
    status: TemplateStatus = "published"
    created_at: str = ""
    updated_at: str = ""


class TemplateFromKitRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    platform_target: PlatformTarget = "fanqie"
    subgenre: str = Field(..., min_length=1, max_length=120)
    source_type: TemplateSourceType = "deconstruct_verified"
    evidence_summary: str = Field(..., min_length=1, max_length=500)
    is_evergreen: bool = False
    default_profile_preset: str = "fanqie_gaowu_v1"
    default_profile_overrides: dict[str, Any] = Field(default_factory=dict)
    structure_skeleton: StructureSkeleton | None = None
    selected_cards: list[dict[str, Any]] | None = None
    status: TemplateStatus = "published"


class ImportTemplateCandidateRequest(BaseModel):
    """Reserved payload for novel-radar to push draft empirical template candidates."""

    name: str = Field(..., min_length=1, max_length=200)
    platform_target: PlatformTarget = "fanqie"
    subgenre: str = Field(..., min_length=1, max_length=120)
    source_type: TemplateSourceType = "radar_verified"
    evidence_meta: EvidenceMeta
    is_evergreen: bool = False
    structure_skeleton: StructureSkeleton = Field(default_factory=StructureSkeleton)
    default_profile_preset: str = "fanqie_gaowu_v1"
    default_profile_overrides: dict[str, Any] = Field(default_factory=dict)
    status: TemplateStatus = "draft"

    @field_validator("evidence_meta")
    @classmethod
    def _validate_evidence_summary(cls, value: EvidenceMeta) -> EvidenceMeta:
        if not value.summary.strip():
            raise ValueError("evidence_meta.summary is required")
        return value


class TemplateToKitRequest(BaseModel):
    title_override: str | None = None
    core_hook_override: str | None = None
    golden_finger_override: str | None = None
    platform_target_override: PlatformTarget | None = None


class TemplateToKitResponse(BaseModel):
    kit_id: str
    template_id: str
    source_mode: str = "spark_card"
    platform_target: PlatformTarget
    blueprint: dict[str, Any]
    deconstruction_notes: dict[str, Any] = Field(default_factory=dict)
    extracted_style: dict[str, Any] = Field(default_factory=dict)
