"""FastAPI dependency providers."""

from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request

from app.core.config import Settings, get_settings
from app.core.errors import ConflictError
from app.repositories.base import BlobStore, JobQueue, StateStore
from app.repositories.blob_store import build_blob_store
from app.repositories.job_queue import build_job_queue
from app.repositories.state_store import SqlStateStore

_settings = get_settings()
_store = SqlStateStore(_settings.database_url)
_job_queue = build_job_queue(_settings.redis_url)
_blob_store = build_blob_store(_settings)


@dataclass(frozen=True)
class TenantContext:
    workspace_id: str
    user_id: str


def get_store() -> StateStore:
    return _store


def get_job_queue() -> JobQueue:
    return _job_queue


def set_job_queue(queue: JobQueue) -> None:
    """Replace the process-wide queue (tests use an inline deterministic queue)."""
    global _job_queue
    _job_queue = queue


def get_blob_store() -> BlobStore:
    return _blob_store


def get_tenant(request: Request) -> TenantContext:
    return TenantContext(
        workspace_id=request.state.workspace_id,
        user_id=request.state.user_id,
    )


def expected_version(request: Request) -> int:
    version = getattr(request.state, "expected_version", None)
    if version is None:
        raise ConflictError("If-Match header with current version is required", status_code=428)
    return version


SettingsDep = Annotated[Settings, Depends(get_settings)]
StoreDep = Annotated[StateStore, Depends(get_store)]
QueueDep = Annotated[JobQueue, Depends(get_job_queue)]
BlobDep = Annotated[BlobStore, Depends(get_blob_store)]
TenantDep = Annotated[TenantContext, Depends(get_tenant)]
VersionDep = Annotated[int, Depends(expected_version)]
