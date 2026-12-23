"""Pydantic schemas for v1.5 three-tier outline tree, beats & A/B branch switching."""

from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

BranchMode = Literal["A_gold_first", "B_outline_first"]
OutlineModule = Literal["all", "mainline", "power_system", "character_tree", "faction_bonds"]
SceneType = Literal["", "压迫蓄力", "信息差反转", "爽点兑现", "换图过渡"]


class CharacterNode(BaseModel):
    id: str
    name: str
    role: str
    faction: str = ""
    power_tier: str = ""
    arc: str = ""
    traits: list[str] = Field(default_factory=list)


class FactionBond(BaseModel):
    source: str
    target: str
    relation: str
    tension: str = ""
    evolution: str = ""


class CharacterTreeData(BaseModel):
    characters: list[CharacterNode] = Field(default_factory=list)
    faction_bonds: list[FactionBond] = Field(default_factory=list)


class OutlineBookRequest(BaseModel):
    module: OutlineModule = "all"
    premise: str = ""
    target_chapters: int = Field(default=300, ge=10, le=5000)


class OutlineBookResponse(BaseModel):
    book_id: UUID
    module: OutlineModule
    branch_mode: BranchMode
    anchor_injected: bool
    anchored_chapters: list[int] = Field(default_factory=list)
    book_outline: str
    character_tree: CharacterTreeData = Field(default_factory=CharacterTreeData)
    faction_bonds: list[FactionBond] = Field(default_factory=list)
    outline_modules: dict[str, str] = Field(default_factory=dict)
    version: int


class VolumeGenerateRequest(BaseModel):
    volume_count: int = Field(default=3, ge=1, le=20)
    chapters_per_volume: int = Field(default=30, ge=5, le=300)
    premise: str = ""


class VolumeSummary(BaseModel):
    id: UUID
    book_id: UUID
    volume_num: int
    title: str
    chapter_start: int
    chapter_end: int
    summary: str
    climax_design: str
    planned_loops: list[dict[str, Any]] = Field(default_factory=list)
    status: str = "planned"
    version: int


class VolumeGenerateResponse(BaseModel):
    book_id: UUID
    volume_count: int
    volumes: list[VolumeSummary] = Field(default_factory=list)


class ChapterBeatItem(BaseModel):
    beat_index: int = Field(ge=1)
    beat_type: str
    title: str
    summary: str
    detail: str
    word_budget: int = Field(default=450, ge=100, le=3000)


class BatchBeatsRequest(BaseModel):
    chapter_start: int | None = Field(default=None, ge=1)
    chapter_count: int = Field(default=5, ge=1, le=20)


class OutlineChapterSummary(BaseModel):
    id: UUID
    book_id: UUID
    num: int
    title: str
    status: str
    is_published: bool
    word_count: int
    beats: list[ChapterBeatItem] = Field(default_factory=list)
    outline_word_count: int
    scene_type: str = ""
    version: int


class BatchBeatsResponse(BaseModel):
    book_id: UUID
    volume_num: int
    chapter_start: int
    chapter_count: int
    chapters: list[OutlineChapterSummary] = Field(default_factory=list)


class ChapterBeatsUpdate(BaseModel):
    beats: list[ChapterBeatItem]
    title: str | None = None
    scene_type: str | None = None


class ExtendOutlineRequest(BaseModel):
    batch_size: int = Field(default=10, ge=5, le=20)
    volume_num: int | None = Field(default=None, ge=1)


class ExtendOutlineResponse(BaseModel):
    book_id: UUID
    volume_num: int
    anchored_snapshot_chapter: int
    remaining_before: int
    chapter_start: int
    chapter_end: int
    generated_count: int
    chapters: list[OutlineChapterSummary] = Field(default_factory=list)
    summary: str


class DeleteOutlineChaptersRequest(BaseModel):
    chapter_nums: list[int] | None = None
    range_start: int | None = Field(default=None, ge=1)
    range_end: int | None = Field(default=None, ge=1)


class DeleteOutlineChaptersResponse(BaseModel):
    book_id: UUID
    deleted_chapters: list[int] = Field(default_factory=list)
    skipped_published: list[int] = Field(default_factory=list)
    deleted_count: int = 0


class CheckpointRequest(BaseModel):
    window_size: int = Field(default=10, ge=3, le=30)
    volume_num: int | None = Field(default=None, ge=1)


class OverdueLoopItem(BaseModel):
    code: str
    title: str
    opened_chapter: int
    age_chapters: int


class CheckpointResponse(BaseModel):
    book_id: UUID
    volume_num: int
    latest_chapter_num: int
    window_size: int
    health_score: int
    overdue_loops: list[OverdueLoopItem] = Field(default_factory=list)
    scene_distribution: dict[str, int] = Field(default_factory=dict)
    pacing_warnings: list[str] = Field(default_factory=list)
    stage_summary: str
    persisted_to_volume: bool = False


class CalibrateRequest(BaseModel):
    from_chapter: int | None = Field(default=None, ge=1)
    max_chapters: int = Field(default=10, ge=1, le=50)


class CalibrateResponse(BaseModel):
    book_id: UUID
    anchored_snapshot_chapter: int
    open_loops_count: int
    calibrated_chapters: list[int] = Field(default_factory=list)
    summary: str


class BranchSwitchRequest(BaseModel):
    branch_mode: BranchMode


class BranchSwitchResponse(BaseModel):
    book_id: UUID
    previous_branch_mode: BranchMode
    branch_mode: BranchMode
    version: int
    dirty_snapshots: list[int] = Field(default_factory=list)
    anchored_gold_chapters: list[int] = Field(default_factory=list)
    alignment_warnings: list[str] = Field(default_factory=list)
    alignment_ok: bool


class OutlineTreeResponse(BaseModel):
    book_id: UUID
    title: str
    branch_mode: BranchMode
    custom_style_profile: dict[str, Any] = Field(default_factory=dict)
    book_outline: str = ""
    character_tree: CharacterTreeData = Field(default_factory=CharacterTreeData)
    volumes: list[VolumeSummary] = Field(default_factory=list)
    chapters: list[OutlineChapterSummary] = Field(default_factory=list)
