"""JobQueue implementations: ARQ (production) and inline (tests)."""

import asyncio
import uuid
from collections.abc import Awaitable, Callable
from typing import Any
from urllib.parse import urlparse

import arq

from app.repositories.base import JobQueue

Handler = Callable[[dict[str, Any]], Awaitable[None]]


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


class InlineJobQueue:
    """Deterministic in-process queue; handlers run as background tasks."""

    def __init__(self) -> None:
        self.handlers: dict[str, Handler] = {}
        self.tasks: list[asyncio.Task] = []
        self.enqueued: list[tuple[str, dict[str, Any]]] = []

    def register(self, name: str, handler: Handler) -> None:
        self.handlers[name] = handler

    async def enqueue(self, task: str, payload: dict[str, Any]) -> str:
        job_id = str(uuid.uuid4())
        self.enqueued.append((task, payload))
        handler = self.handlers.get(task)
        if handler is not None:
            self.tasks.append(asyncio.create_task(handler(payload)))
        return job_id

    async def drain(self) -> None:
        while self.tasks:
            pending = list(self.tasks)
            self.tasks.clear()
            await asyncio.gather(*pending)


def build_job_queue(redis_url: str, in_memory: bool = False) -> JobQueue:
    return InlineJobQueue() if in_memory else ArqJobQueue(redis_url)
