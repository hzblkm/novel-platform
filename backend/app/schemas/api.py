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


class ChapterUpdate(BaseModel):
    title: str | None = None
    content: str | None = None
    status: str | None = None
    is_published: bool | None = None


class SnapshotUpdate(BaseModel):
    facts: list[dict[str, Any]] | None = None
    is_dirty: bool | None = None


class OpenLoopUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    status: str | None = None
    closed_chapter: int | None = None


class ConfirmRequest(BaseModel):
    decision: str = "approve"
    note: str = ""


class RetryRequest(BaseModel):
    from_step: str | None = None


class ApiErrorResponse(BaseModel):
    error: dict[str, str]
