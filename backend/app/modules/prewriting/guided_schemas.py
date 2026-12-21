"""Pydantic schemas for Plan Mode (5-question editor interview) and Guided Mode (3 groups × 9 steps)."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

PlatformTarget = Literal["fanqie", "qidian", "custom"]
BranchMode = Literal["A_gold_first", "B_outline_first"]


# ==================== 计划模式：AI 5 问编辑审稿法 ====================

class PlanQuestion(BaseModel):
    step: int = Field(..., ge=1, le=5)
    key: str
    title: str
    prompt: str
    options: list[str] = Field(..., min_length=3, max_length=3)


class PlanAnswerEntry(BaseModel):
    step: int
    key: str
    question: str
    answer: str


class PlanModeStartRequest(BaseModel):
    idea: str = Field(..., min_length=1, max_length=1000)
    platform_target: PlatformTarget = "fanqie"
    title_hint: str | None = None


class PlanModeAnswerRequest(BaseModel):
    answer: str = Field(..., min_length=1, max_length=1500)


class PlanModeResponse(BaseModel):
    session_id: str
    kit_id: str
    platform_target: PlatformTarget
    idea: str
    current_step: int = Field(..., ge=1, le=5)
    completed: bool = False
    answers: list[PlanAnswerEntry] = Field(default_factory=list)
    next_question: PlanQuestion | None = None
    blueprint: dict[str, Any] | None = None
    trend_profile_draft: dict[str, Any] | None = None


class PlanModeSparksResponse(BaseModel):
    session_id: str
    step: int
    sparks: list[str] = Field(..., min_length=3, max_length=3)


# ==================== 引导模式：3 大组 × 9 步结构化搭大纲 ====================

class GuidedStepState(BaseModel):
    step_num: int = Field(..., ge=1, le=9)
    group_num: int = Field(..., ge=1, le=3)
    group_title: str
    title: str
    description: str
    optional: bool = False
    status: Literal["empty", "draft", "edited", "skipped"] = "empty"
    content: dict[str, Any] = Field(default_factory=dict)


class GuidedSessionCreateRequest(BaseModel):
    title: str = ""
    idea: str = ""
    platform_target: PlatformTarget = "fanqie"
    template_id: str | None = None


class GuidedSessionResponse(BaseModel):
    session_id: str
    kit_id: str
    title: str
    idea: str
    platform_target: PlatformTarget
    steps: list[GuidedStepState]
    version: int = 1


class GuidedGenerateGroupRequest(BaseModel):
    group_num: int = Field(..., ge=1, le=3)


class GuidedStepRegenerateRequest(BaseModel):
    hint: str = ""


class GuidedStepPatchRequest(BaseModel):
    content: dict[str, Any] | None = None
    skip: bool | None = None


class GuidedInstantiateRequest(BaseModel):
    branch_mode: BranchMode = "B_outline_first"
    title_override: str | None = None
    author: str = ""


class GuidedInstantiateResponse(BaseModel):
    book_id: str
    kit_id: str
    title: str
    branch_mode: BranchMode
    volumes_created: int
    chapters_seeded: int
    trend_profile_id: str | None = None
    trend_profile_version: int | None = None
    blueprint: dict[str, Any]
