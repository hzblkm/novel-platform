"""ARQ worker entrypoints.

The queue only triggers work; PostgreSQL `workflows` remains the source of
truth. Start with: `uv run arq app.workers.WorkerSettings`
"""

from urllib.parse import urlparse

from arq.connections import RedisSettings

from app.core.config import get_settings
from app.modules.pipeline.dag import recompute_lore_chunks
from app.modules.pipeline.dag import run_workflow as run_workflow_pipeline


async def run_workflow(ctx, workflow_id: str, workspace_id: str) -> None:
    await run_workflow_pipeline(workflow_id, workspace_id)


async def recompute_lore_chunks(ctx, **payload) -> None:
    await recompute_lore_chunks_payload(payload)


async def recompute_lore_chunks_payload(payload: dict) -> None:
    from app.modules.pipeline.dag import recompute_lore_chunks as impl

    await impl(payload)


def redis_settings() -> RedisSettings:
    parsed = urlparse(get_settings().redis_url)
    return RedisSettings(
        host=parsed.hostname or "localhost",
        port=parsed.port or 6379,
        database=int((parsed.path or "/0").lstrip("/") or 0),
        password=parsed.password,
        ssl=parsed.scheme == "rediss",
    )


class WorkerSettings:
    functions = [run_workflow, recompute_lore_chunks]
    redis_settings = redis_settings()
    max_jobs = 10
    job_timeout = 600
