from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class WorkflowStartResponse(BaseModel):
    workflow_id: UUID
    status: str


class WorkflowStatusResponse(BaseModel):
    workflow_id: UUID
    status: str
    current_step: str
    step_artifacts: dict[str, Any] = Field(default_factory=dict)
    error: str | None = None
    version: int


class HardConstraintRuleSchema(BaseModel):
    id: str
    category: str
    title: str
    rule: str
    strictness: str = "hard"
    locked: bool = False
    locked_at: str | None = None


class WorldBibleSchema(BaseModel):
    title: str
    genre: str = ""
    defaultStylePreset: str = "fierce_action"
    targetWords: int = 1000000
    synopsis: str = ""
    hardConstraints: list[HardConstraintRuleSchema] = Field(default_factory=list)
    updatedAt: str = ""


class BookCreate(BaseModel):
    title: str
    genre: str = "玄幻 · 长篇连载"
    description: str = ""
    author: str = ""
    target_words: int = 1000000
    default_style_preset: str = "fierce_action"
    hard_constraints: list[HardConstraintRuleSchema] = Field(default_factory=list)


class BookDeleteResponse(BaseModel):
    book_id: UUID
    deleted: bool = True
    unlinked_planning_kits: int = 0
    world_bible_removed: bool = False


class BookSummary(BaseModel):
    id: UUID
    workspace_id: UUID
    created_by: UUID
    title: str
    description: str
    author: str
    genre: str
    target_words: int
    status: str
    version: int
    world_bible: WorldBibleSchema
    updated_at: str
    trend_profile_id: UUID | None = None
    trend_profile_version: int | None = None
    locked_entities: dict[str, Any] = Field(default_factory=dict)


class WorldBibleUpdate(BaseModel):
    title: str | None = None
    genre: str | None = None
    defaultStylePreset: str | None = None
    targetWords: int | None = None
    synopsis: str | None = None
    hardConstraints: list[HardConstraintRuleSchema] | None = None


class ChapterCreate(BaseModel):
    num: int | None = None
    title: str = ""
    content: str = ""
    status: str = "writing"
    is_published: bool = False


class ChapterSummary(BaseModel):
    id: UUID
    workspace_id: UUID
    created_by: UUID
    book_id: UUID
    num: int
    title: str
    content: str
    status: str
    is_published: bool
    word_count: int
    version: int
    updated_at: str
    style_dirty: bool = False
    style_dirty_reason: str = ""
    applied_profile_version: int | None = None


class ChapterUpdate(BaseModel):
    title: str | None = None
    content: str | None = None
    status: str | None = None
    is_published: bool | None = None


class SnapshotSummary(BaseModel):
    id: UUID
    workspace_id: UUID
    created_by: UUID
    book_id: UUID
    chapter_num: int
    facts: Any
    is_dirty: bool
    version: int
    updated_at: str


class SnapshotUpdate(BaseModel):
    facts: list[dict[str, Any]] | dict[str, Any] | None = None
    is_dirty: bool | None = None


class OpenLoopSummary(BaseModel):
    id: UUID
    workspace_id: UUID
    created_by: UUID
    book_id: UUID
    code: str
    title: str
    description: str
    status: str
    opened_chapter: int | None = None
    closed_chapter: int | None = None
    version: int


class OpenLoopUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    status: str | None = None
    closed_chapter: int | None = None


class LoreDocumentCreate(BaseModel):
    filename: str
    content: str


class LoreDocumentSummary(BaseModel):
    id: str
    filename: str
    format: str
    size_bytes: int
    chunk_count: int
    status: str = "indexed"
    preview: str
    uploaded_at: str


class ByokSettingsUpdate(BaseModel):
    provider: str = "openai"
    model: str = "openai/deepseek-v4.1-flash"
    base_url: str = ""
    api_key: str | None = None


class ByokSettingsResponse(BaseModel):
    provider: str
    model: str
    base_url: str
    has_key: bool
    masked_key: str | None = None
    updated_at: str | None = None


class ConfirmRequest(BaseModel):
    decision: str = "approve"
    note: str = ""


class RetryRequest(BaseModel):
    from_step: str | None = None


class ApiErrorResponse(BaseModel):
    error: dict[str, str]


class TitleBlurbItem(BaseModel):
    title: str
    style: str
    hook: str = ""


class BlurbVariant(BaseModel):
    key: str
    label: str
    content: str


class TitleBlurbGenerateRequest(BaseModel):
    premise: str = ""
    use_book_context: bool = True
    genre: str = ""
    target_audience: str = ""


class TitleBlurbGenerateResponse(BaseModel):
    book_id: UUID
    source_mode: str
    context_used: dict[str, Any] = Field(default_factory=dict)
    titles: list[TitleBlurbItem] = Field(default_factory=list)
    blurbs: list[BlurbVariant] = Field(default_factory=list)


class PendingConfirmationItem(BaseModel):
    id: UUID
    workspace_id: UUID
    book_id: UUID
    chapter_num: int
    source: str
    conflict_type: str
    ledger_path: str = ""
    ledger_truth: dict[str, Any] = Field(default_factory=dict)
    paragraph_index: int = -1
    excerpt_before: str = ""
    excerpt_hit: str = ""
    excerpt_after: str = ""
    message: str = ""
    severity: str = "error"
    status: str = "pending"
    workflow_id: UUID | None = None
    locked_entity: str | None = None
    resolution_note: str = ""
    resolved_by: UUID | None = None
    resolved_at: str | None = None
    version: int
    created_by: UUID
    created_at: str = ""
    updated_at: str = ""


class PendingAcceptRequest(BaseModel):
    mode: str = "auto"  # auto | patch | ledger_only
    apply_patch: bool = False
    note: str = ""


class PendingRejectRequest(BaseModel):
    note: str = ""


class EntityLockUpdate(BaseModel):
    locked: bool
    label: str | None = None
    dimension: str | None = None


class EntityLockResponse(BaseModel):
    book_id: str
    entity_id: str
    locked: bool
    locked_at: str | None = None
    version: int


class WorkflowRollbackResponse(BaseModel):
    book_id: UUID
    workflow_id: UUID
    chapter_num: int
    chapter_version: int
    chapter_title: str
    chapter_content: str
    word_count: int
    status: str = "rolled_back"
    ledger_rolled_back: bool = False
    snapshot_version: int | None = None
    rejected_pending_count: int = 0
