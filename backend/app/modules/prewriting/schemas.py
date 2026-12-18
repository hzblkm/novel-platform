"""Pydantic schemas for Pre-Writing Hub, Market Radar, BookBlueprint, and Plugin APIs."""

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from app.plugins.manifest import PluginManifest

StylePreset = Literal["fierce_action", "dark_mystery", "classical_elegance"]
BlueprintMode = Literal["market_radar", "single_deconstruct", "forge_remix", "spark_card"]
BranchMode = Literal["A_gold_first", "B_outline_first"]
RemixSourceType = Literal["deconstruct", "rank_item", "blueprint"]

REQUIRED_HARD_CONSTRAINT_KEYS = ("id", "category", "title", "rule", "strictness")
REQUIRED_STYLE_PROFILE_KEYS = (
    "avg_sentence_length",
    "verb_density",
    "dialogue_ratio",
    "narration_habit",
    "tone_keywords",
)
REQUIRED_SOCRATIC_KEYS = ("question", "risk", "recommendation")


class BookBlueprint(BaseModel):
    """Unified Pre-Writing handover contract returned by all four blueprint modes."""

    title: str = Field(..., min_length=1)
    genre: str = Field(..., min_length=1)
    target_words: int = Field(default=1000000, ge=10000)
    default_style_preset: StylePreset = "fierce_action"
    synopsis: str = Field(..., min_length=1)
    tags: list[str] = Field(default_factory=list)
    protagonist: dict[str, Any] = Field(default_factory=dict)
    golden_finger: dict[str, Any] = Field(default_factory=dict)
    opening_hook: str = Field(..., min_length=1)
    hard_constraints: list[dict[str, str]] = Field(default_factory=list)
    style_profile: dict[str, Any] = Field(default_factory=dict)
    deconstruction_norm_markdown: str = Field(..., min_length=1)
    socratic_checks: list[dict[str, str]] = Field(default_factory=list)
    source_mode: str = Field(..., min_length=1)
    kit_id: str = Field(..., min_length=1)

    @field_validator("hard_constraints")
    @classmethod
    def _validate_hard_constraints(cls, value: list[dict[str, str]]) -> list[dict[str, str]]:
        for idx, item in enumerate(value):
            missing = [k for k in REQUIRED_HARD_CONSTRAINT_KEYS if k not in item or not str(item[k]).strip()]
            if missing:
                raise ValueError(f"hard_constraints[{idx}] missing required keys: {missing}")
        return value

    @field_validator("style_profile")
    @classmethod
    def _validate_style_profile(cls, value: dict[str, Any]) -> dict[str, Any]:
        missing = [k for k in REQUIRED_STYLE_PROFILE_KEYS if k not in value]
        if missing:
            raise ValueError(f"style_profile missing required keys: {missing}")
        return value

    @field_validator("socratic_checks")
    @classmethod
    def _validate_socratic_checks(cls, value: list[dict[str, str]]) -> list[dict[str, str]]:
        for idx, item in enumerate(value):
            missing = [k for k in REQUIRED_SOCRATIC_KEYS if k not in item or not str(item[k]).strip()]
            if missing:
                raise ValueError(f"socratic_checks[{idx}] missing required keys: {missing}")
        return value


class BoardItem(BaseModel):
    """Canonical board ranking entry accepted by Market Radar."""

    rank: int = Field(default=1, ge=1)
    title: str = Field(..., min_length=1)
    tags: list[str] = Field(default_factory=list)
    heat_metric: dict[str, Any] = Field(default_factory=lambda: {"label": "在读", "value": 0})
    word_count: int = Field(default=0, ge=0)
    summary: str = ""
    extra: dict[str, Any] = Field(default_factory=dict)


class PrewritingIngestRequest(BaseModel):
    """Multi-source market board ingest payload (standard JSON / text-CSV / vision screenshot)."""

    source_platform: str = "fanqie_male"
    board_name: str = "男频新书榜"
    captured_at: str = ""
    ingest_plugin: str = "standard_json"
    items: list[BoardItem] = Field(default_factory=list)
    categories: list[dict[str, Any]] = Field(default_factory=list)
    raw_text: str | None = None
    csv_text: str | None = None
    image_base64: str | None = None
    screenshot_note: str | None = None


class MarketInsights(BaseModel):
    """Four-block structured commercial market analysis."""

    track_and_tags: dict[str, Any]
    title_synopsis_formulas: dict[str, Any]
    reader_pain_points: dict[str, Any]
    candidate_sparks: list[dict[str, Any]] = Field(..., min_length=3, max_length=3)


class PrewritingIngestResponse(BaseModel):
    kit_id: str
    source_mode: str = "market_radar"
    status: str = "draft"
    source_platform: str
    board_name: str
    ingest_adapters_used: list[str]
    normalized_items: list[BoardItem]
    market_insights: MarketInsights
    version: int = 1
    pua_report: dict[str, Any] | None = None
    pua_warnings: list[str] = Field(default_factory=list)


class PlanningKitSummary(BaseModel):
    id: str
    workspace_id: str
    book_id: str | None = None
    created_by: str
    version: int
    source_mode: str
    status: str
    market_insights: dict[str, Any] = Field(default_factory=dict)
    deconstruction_notes: dict[str, Any] = Field(default_factory=dict)
    extracted_style: dict[str, Any] = Field(default_factory=dict)
    blueprint_data: dict[str, Any] = Field(default_factory=dict)
    book_outline: str = ""
    created_at: str = ""
    updated_at: str = ""


class BlueprintGenerateRequest(BaseModel):
    mode: BlueprintMode
    kit_id: str | None = None
    payload: dict[str, Any] = Field(default_factory=dict)


class BlueprintGenerateResponse(BaseModel):
    kit_id: str
    source_mode: str
    status: str
    version: int
    blueprint: BookBlueprint
    deconstruction_notes: dict[str, Any] = Field(default_factory=dict)
    extracted_style: dict[str, Any] = Field(default_factory=dict)
    spark_grids: dict[str, list[dict[str, Any]]] | None = None


class SparkCardDrawRequest(BaseModel):
    channel: str = "男频"
    genre: str = "都市高武"
    tags: list[str] = Field(default_factory=list)
    seed: int | None = None
    dimensions: list[str] | None = None
    locked: dict[str, list[dict[str, Any]]] = Field(default_factory=dict)


class SparkCardDrawResponse(BaseModel):
    channel: str
    genre: str
    tags: list[str]
    world_cards: list[dict[str, Any]]
    protagonist_cards: list[dict[str, Any]]
    golden_finger_cards: list[dict[str, Any]]
    dimensions: list[str] = Field(default_factory=list)
    extra_grids: dict[str, list[dict[str, Any]]] = Field(default_factory=dict)


class RemixCandidate(BaseModel):
    """Unified benchmark candidate aggregated across deconstruct kits, board rank items, and blueprints."""

    candidate_id: str
    source_type: RemixSourceType
    kit_id: str | None = None
    title: str
    genre: str = ""
    tags: list[str] = Field(default_factory=list)
    summary: str = ""
    heat_label: str | None = None
    board_label: str | None = None
    has_style_fingerprint: bool = False
    captured_at: str = ""


class InstantiateBookRequest(BaseModel):
    branch_mode: BranchMode = "A_gold_first"
    title_override: str | None = None
    author: str = ""
    trend_profile_id: str | None = None
    platform_target: Literal["fanqie", "qidian", "custom"] | None = None


class InstantiateBookResponse(BaseModel):
    book_id: str
    kit_id: str
    branch_mode: BranchMode
    title: str
    lore_chunks_indexed: int
    hard_constraints_count: int
    custom_style_profile: dict[str, Any]
    trend_profile_id: str | None = None
    trend_profile_version: int | None = None


class PluginRecord(BaseModel):
    id: str
    workspace_id: str
    plugin_id: str
    name: str
    category: str
    plugin_version: str
    execution_type: str
    manifest: dict[str, Any]
    endpoint_config: dict[str, Any]
    is_enabled: bool
    version: int
    created_by: str
    created_at: str = ""
    updated_at: str = ""


class PluginRegisterRequest(BaseModel):
    manifest: PluginManifest
    is_enabled: bool = True


class PluginUpdateRequest(BaseModel):
    plugin_id: str | None = None
    is_enabled: bool | None = None
    plugin_version: str | None = None
    endpoint_config: dict[str, Any] | None = None
    expected_version: int | None = None


class RegenerateIdeasRequest(BaseModel):
    """Request to regenerate only the 3 candidate sparks for an existing planning kit."""

    focus_combo: str | None = None
    exclude_titles: list[str] = Field(default_factory=list)
    avoid_tropes: list[str] = Field(default_factory=list)


class RegenerateIdeasResponse(BaseModel):
    """Updated 3 candidate sparks while preserving panels 1-3 of market_insights."""

    kit_id: str
    focus_combo: str | None = None
    candidate_sparks: list[dict[str, Any]] = Field(..., min_length=3, max_length=3)
    market_insights: MarketInsights
    version: int


class DeletePlanningKitResponse(BaseModel):
    """Result of deleting a planning kit from the workspace inspiration pool."""

    kit_id: str
    deleted: bool = True
    unlinked_book_id: str | None = None
    forced: bool = False


class BatchDeletePlanningKitsRequest(BaseModel):
    """Request to batch-delete multiple planning kits in the current workspace."""

    kit_ids: list[str] = Field(default_factory=list, min_length=1)
    force: bool = False


class BatchDeletePlanningKitsResponse(BaseModel):
    """Summary of batch planning kit deletion."""

    deleted_ids: list[str] = Field(default_factory=list)
    skipped_instantiated_ids: list[str] = Field(default_factory=list)
    not_found_ids: list[str] = Field(default_factory=list)
    deleted_count: int = 0
