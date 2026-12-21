"""Pydantic schemas for Trend & Style Profiles (mirrors contracts/trend_style_profile.schema.json)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.modules.trend_profile.lexicons import (
    DEFAULT_BANNED_LEXICONS_KEY,
    DEFAULT_BANNED_PHRASES_TOP,
)

PlatformTarget = Literal["fanqie", "qidian", "custom"]
ProfileStatus = Literal["draft", "active", "archived"]
ChangeScope = Literal["initial", "style_lexicon_only", "premise_or_platform", "mixed"]


class GoldenChapterBeat(BaseModel):
    chapter_num: Literal[1, 2, 3]
    must_hit: str = Field(..., min_length=1)
    hook_type: str = Field(..., min_length=1)


class ChapterRhythm(BaseModel):
    word_count_min: int = Field(default=2000, ge=500, le=12000)
    word_count_max: int = Field(default=2500, ge=800, le=15000)
    max_exposition_ratio: float = Field(default=0.2, ge=0.0, le=1.0)
    min_dialogue_ratio: float = Field(default=0.3, ge=0.0, le=1.0)
    max_avg_paragraph_chars: int = Field(default=100, ge=20, le=600)
    cliffhanger_required: bool = True


class PremiseContract(BaseModel):
    subgenre: str = Field(..., min_length=1)
    core_hook: str = Field(..., min_length=1)
    anti_trope_twist: str = ""
    hard_taboos: list[str] = Field(default_factory=list)


class PacingContract(BaseModel):
    golden_3_chapters: list[GoldenChapterBeat] = Field(default_factory=list)
    chapter_rhythm: ChapterRhythm = Field(default_factory=ChapterRhythm)


class StyleLexicon(BaseModel):
    banned_phrases_top: list[str] = Field(
        default_factory=lambda: list(DEFAULT_BANNED_PHRASES_TOP)
    )
    banned_phrases_full_ref: str = DEFAULT_BANNED_LEXICONS_KEY
    tone_anchor_samples: list[str] = Field(default_factory=list)

    @field_validator("banned_phrases_top")
    @classmethod
    def _validate_top_limit(cls, value: list[str]) -> list[str]:
        cleaned = [str(item).strip() for item in value if str(item).strip()]
        if len(cleaned) > 15:
            raise ValueError("banned_phrases_top must contain at most 15 phrases to prevent prompt dilution")
        return cleaned

    @field_validator("tone_anchor_samples")
    @classmethod
    def _validate_anchor_samples(cls, value: list[str]) -> list[str]:
        cleaned = [str(item).strip() for item in value if str(item).strip()]
        if not 1 <= len(cleaned) <= 2:
            raise ValueError("tone_anchor_samples must contain 1 to 2 sample excerpts")
        return cleaned


class TrendProfilePreset(BaseModel):
    preset_key: str
    name: str
    description: str
    platform_target: PlatformTarget
    premise_contract: PremiseContract
    pacing_contract: PacingContract
    style_lexicon: StyleLexicon


class TrendProfileCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    preset_key: str | None = None
    source_kit_id: str | None = None
    platform_target: PlatformTarget = "fanqie"
    status: ProfileStatus = "active"
    premise_contract: PremiseContract | None = None
    pacing_contract: PacingContract | None = None
    style_lexicon: StyleLexicon | None = None


class TrendProfilePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    platform_target: PlatformTarget | None = None
    status: ProfileStatus | None = None
    premise_contract: PremiseContract | None = None
    pacing_contract: PacingContract | None = None
    style_lexicon: StyleLexicon | None = None


class TrendProfileSummary(BaseModel):
    profile_id: str
    workspace_id: str
    created_by: str
    version: int = 1
    name: str
    preset_key: str | None = None
    source_kit_id: str | None = None
    platform_target: PlatformTarget
    status: ProfileStatus = "active"
    conflict_resolution_policy: Literal["ledger_gt_profile"] = "ledger_gt_profile"
    premise_contract: PremiseContract
    pacing_contract: PacingContract
    style_lexicon: StyleLexicon
    created_at: str = ""
    updated_at: str = ""


class TrendProfileRevisionSummary(BaseModel):
    id: str
    profile_id: str
    version: int
    change_scope: ChangeScope
    created_by: str
    snapshot: dict
    created_at: str = ""


class TrendProfilePatchResponse(BaseModel):
    profile: TrendProfileSummary
    change_scope: ChangeScope
    synced_books_count: int = 0
    marked_style_dirty_chapters: int = 0
    historical_chapters_preserved: bool = True


class TrendProfileDraftResponse(BaseModel):
    kit_id: str
    source_mode: str
    platform_target: PlatformTarget
    preset_key: str
    name: str
    premise_contract: PremiseContract
    pacing_contract: PacingContract
    style_lexicon: StyleLexicon
    field_sources: dict[str, str] = Field(default_factory=dict)


class FreezeProfileRequest(BaseModel):
    platform_target: PlatformTarget = "fanqie"
    preset_key: str | None = None
    name: str | None = None
    premise_contract: PremiseContract | None = None
    pacing_contract: PacingContract | None = None
    golden_3_chapters: list[GoldenChapterBeat] | None = None
    style_lexicon: StyleLexicon | None = None
    tone_anchor_samples: list[str] | None = None
    banned_phrases_top: list[str] | None = None

    @field_validator("banned_phrases_top")
    @classmethod
    def _validate_freeze_banned(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        cleaned = [str(item).strip() for item in value if str(item).strip()]
        if len(cleaned) > 15:
            raise ValueError("banned_phrases_top must contain at most 15 phrases")
        return cleaned

    @field_validator("tone_anchor_samples")
    @classmethod
    def _validate_freeze_samples(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        cleaned = [str(item).strip() for item in value if str(item).strip()]
        if not 1 <= len(cleaned) <= 2:
            raise ValueError("tone_anchor_samples must contain 1 to 2 sample excerpts")
        for sample in cleaned:
            if len(sample) < 20:
                raise ValueError("each tone_anchor_sample must be at least 20 characters")
        return cleaned


class BindBookProfileRequest(BaseModel):
    profile_id: str | None = None


class BookProfileBindingResponse(BaseModel):
    book_id: str
    version: int
    trend_profile_id: str | None = None
    trend_profile_version: int | None = None
    profile: TrendProfileSummary | None = None
