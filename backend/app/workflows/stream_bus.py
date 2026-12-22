"""Redis Pub/Sub real-time event bus for workflow SSE streaming.

PostgreSQL `workflows` remains the sole source of truth for state transitions and
step_artifacts checkpoints. Redis Pub/Sub only accelerates live token delivery
(`outline_delta`, `draft_delta`, `step_change`, etc.) from ARQ Worker to FastAPI SSE.

When Redis is unavailable or in in-memory/mock test environments, every operation
degrades cleanly to a no-op so FastAPI SSE falls back seamlessly to DB polling.
"""

from __future__ import annotations

from contextlib import asynccontextmanager
import json
import logging
import os
import time
from typing import Any, AsyncIterator

from app.core.config import get_settings

logger = logging.getLogger(__name__)

CHANNEL_PREFIX = "wf:stream:"
_CIRCUIT_OPEN_UNTIL: float = 0.0
_CIRCUIT_COOLDOWN_SECONDS = 10.0
_PUB_CLIENT: Any = None


def channel_name(workflow_id: str) -> str:
    return f"{CHANNEL_PREFIX}{workflow_id}"


def _pubsub_enabled() -> bool:
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return False
    if os.environ.get("WORKFLOW_STREAM_DISABLE_REDIS", "").lower() in {"1", "true", "yes"}:
        return False
    settings = get_settings()
    if settings.llm_mock_mode and not os.environ.get("WORKFLOW_STREAM_FORCE_REDIS"):
        return False
    if not settings.redis_url:
        return False
    return time.monotonic() >= _CIRCUIT_OPEN_UNTIL


def _trip_circuit(exc: Exception) -> None:
    global _CIRCUIT_OPEN_UNTIL, _PUB_CLIENT
    _CIRCUIT_OPEN_UNTIL = time.monotonic() + _CIRCUIT_COOLDOWN_SECONDS
    _PUB_CLIENT = None
    logger.debug("Redis stream bus unavailable, falling back to DB polling: %s", exc)


async def _get_pub_client() -> Any | None:
    global _PUB_CLIENT
    if not _pubsub_enabled():
        return None
    if _PUB_CLIENT is not None:
        return _PUB_CLIENT
    try:
        import redis.asyncio as aioredis

        settings = get_settings()
        client = aioredis.from_url(
            settings.redis_url,
            encoding="utf-8",
            decode_responses=True,
            socket_connect_timeout=1.0,
            socket_timeout=1.5,
        )
        await client.ping()
        _PUB_CLIENT = client
        return _PUB_CLIENT
    except Exception as exc:
        _trip_circuit(exc)
        return None


async def publish_stream_event(
    workflow_id: str,
    event: str,
    data: dict[str, Any],
    *,
    event_index: int | None = None,
) -> bool:
    """Best-effort publish of a single SSE event to `wf:stream:{workflow_id}`."""
    client = await _get_pub_client()
    if client is None:
        return False
    payload: dict[str, Any] = {
        "event": event,
        "data": data,
    }
    if event_index is not None:
        payload["event_index"] = event_index
    try:
        await client.publish(
            channel_name(workflow_id),
            json.dumps(payload, ensure_ascii=False),
        )
        return True
    except Exception as exc:
        _trip_circuit(exc)
        return False


class StreamSubscription:
    """Thin wrapper over a Redis pubsub channel with bounded get_message."""

    def __init__(self, client: Any, pubsub: Any) -> None:
        self._client = client
        self._pubsub = pubsub

    async def next_event(self, timeout: float = 0.25) -> dict[str, Any] | None:
        try:
            msg = await self._pubsub.get_message(
                ignore_subscribe_messages=True,
                timeout=timeout,
            )
        except Exception as exc:
            _trip_circuit(exc)
            return None
        if not msg or msg.get("type") != "message":
            return None
        raw = msg.get("data")
        if not isinstance(raw, str):
            return None
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else None
        except json.JSONDecodeError:
            return None

    async def close(self) -> None:
        try:
            await self._pubsub.unsubscribe()
            await self._pubsub.aclose()
        except Exception:
            pass
        try:
            await self._client.aclose()
        except Exception:
            pass


@asynccontextmanager
async def subscribe_workflow_stream(
    workflow_id: str,
) -> AsyncIterator[StreamSubscription | None]:
    """Subscribe to `wf:stream:{workflow_id}`, yielding None when Redis is unavailable."""
    if not _pubsub_enabled():
        yield None
        return

    client = None
    pubsub = None
    sub: StreamSubscription | None = None
    try:
        import redis.asyncio as aioredis

        settings = get_settings()
        client = aioredis.from_url(
            settings.redis_url,
            encoding="utf-8",
            decode_responses=True,
            socket_connect_timeout=1.0,
            socket_timeout=2.0,
        )
        pubsub = client.pubsub()
        await pubsub.subscribe(channel_name(workflow_id))
        sub = StreamSubscription(client, pubsub)
    except Exception as exc:
        _trip_circuit(exc)
        if pubsub is not None:
            try:
                await pubsub.aclose()
            except Exception:
                pass
        if client is not None:
            try:
                await client.aclose()
            except Exception:
                pass
        sub = None

    try:
        yield sub
    finally:
        if sub is not None:
            await sub.close()
