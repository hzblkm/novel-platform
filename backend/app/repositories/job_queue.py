"""JobQueue implementations: ARQ (production) and in-memory (tests)."""

import uuid
from typing import Any
from urllib.parse import urlparse

import arq
from redis.asyncio import Redis

from app.repositories.base import JobQueue


def _settings_from_url(url: str) -> arq.connections.RedisSettings:
    parsed = urlparse(url)
    return arq.connections.RedisSettings(
        host=parsed.hostname or "localhost",
        port=parsed.port or 6379,
        database=int((parsed.path or "/0").lstrip("/") or 0),
        password=parsed.password,
        ssl=parsed.scheme == "rediss",
    )


class ArqJobQueue:
    def __init__(self, redis_url: str) -> None:
        self._settings = _settings_from_url(redis_url)
        self._pool: arq.ArqRedis | None = None

    async def connect(self) -> None:
        self._pool = await arq.create_pool(self._settings)

    async def enqueue(self, task: str, payload: dict[str, Any]) -> str:
        if self._pool is None:
            await self.connect()
        job = await self._pool.enqueue_job(task, **payload)
        return str(job.job_id) if job else str(uuid.uuid4())

    async def close(self) -> None:
        if self._pool is not None:
            await self._pool.aclose()


class InMemoryJobQueue:
    def __init__(self) -> None:
        self.jobs: list[tuple[str, dict[str, Any]]] = []

    async def enqueue(self, task: str, payload: dict[str, Any]) -> str:
        job_id = str(uuid.uuid4())
        self.jobs.append((task, {"job_id": job_id, **payload}))
        return job_id


def build_job_queue(redis_url: str, in_memory: bool = False) -> JobQueue:
    return InMemoryJobQueue() if in_memory else ArqJobQueue(redis_url)
