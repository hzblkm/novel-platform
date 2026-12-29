"""FastAPI router for the platform publisher draft plugin."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.core.deps import StoreDep, TenantDep
from app.plugins.publisher.service import (
    bind_chapter_url,
    get_staged_draft_payload,
    list_platforms,
    prepare_publish_drafts,
)

router = APIRouter(prefix="/api/v1/plugins/publisher", tags=["publisher"])


class PublisherChapterInput(BaseModel):
    chapter_number: int = Field(..., ge=1)
    title: str = ""
    content: str = ""
    author_note: str = ""


class PublisherPrepareRequest(BaseModel):
    platform: str = "fanqie"
    book_id: str | None = None
    book_title: str | None = None
    chapter_numbers: list[int] | None = None
    chapters: list[PublisherChapterInput] | None = None


class PublisherBindUrlRequest(BaseModel):
    book_id: str = Field(..., min_length=1)
    platform: str = "fanqie"
    target_url: str = Field(..., min_length=1)


@router.get("/platforms")
async def list_publisher_platforms() -> dict[str, Any]:
    return {"platforms": list_platforms()}


@router.post("/prepare")
async def prepare_publisher_drafts_endpoint(
    payload: PublisherPrepareRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    chapters_list = (
        [c.model_dump() for c in payload.chapters] if payload.chapters is not None else None
    )
    return await prepare_publish_drafts(
        store,
        workspace_id=tenant.workspace_id,
        platform=payload.platform,
        book_id=payload.book_id,
        book_title=payload.book_title,
        chapter_numbers=payload.chapter_numbers,
        chapters=chapters_list,
    )


@router.post("/bind-url")
async def bind_publisher_chapter_url_endpoint(payload: PublisherBindUrlRequest) -> dict[str, Any]:
    """Exempt from TenantMiddleware so Chrome extension can remember the direct chapter-editor URL."""
    return bind_chapter_url(
        book_id=payload.book_id,
        platform=payload.platform,
        target_url=payload.target_url,
    )


@router.get("/payload/{draft_token}")
async def get_publisher_draft_payload_endpoint(draft_token: str) -> dict[str, Any]:
    """Exempt from TenantMiddleware so Chrome extension background.js can pull by token."""
    return get_staged_draft_payload(draft_token)
