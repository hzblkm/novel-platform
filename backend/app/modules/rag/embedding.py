"""Unified embedding port with a deterministic offline mock (1024 dims / BGE-M3 contract)."""

import asyncio
import hashlib
import logging
import math
from typing import Protocol, runtime_checkable

from app.core.config import Settings, get_settings

EMBEDDING_DIM = 1024
logger = logging.getLogger("novel.rag.embedding")


def is_rate_limit_error(exc: Exception) -> bool:
    name = type(exc).__name__.lower()
    msg = str(exc).lower()
    status = getattr(exc, "status_code", None)
    return (
        status == 429
        or "ratelimit" in name
        or "429" in msg
        or "rate limit" in msg
        or "rpm limit" in msg
    )


@runtime_checkable
class EmbeddingPort(Protocol):
    async def embed(self, texts: list[str]) -> list[list[float]]: ...


class MockEmbedding:
    """Deterministic L2-normalised vectors; no network, used by offline tests."""

    def __init__(self, dim: int = EMBEDDING_DIM) -> None:
        self.dim = dim

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return [self._one(text) for text in texts]

    def _one(self, text: str) -> list[float]:
        digest = hashlib.sha256(text.encode("utf-8")).digest()
        raw = []
        while len(raw) < self.dim:
            raw.extend(byte / 127.5 - 1.0 for byte in digest)
        vector = raw[: self.dim]
        norm = math.sqrt(sum(v * v for v in vector)) or 1.0
        return [v / norm for v in vector]


class OpenAICompatibleEmbedding:
    def __init__(
        self,
        settings: Settings | None = None,
        *,
        retry_delays: tuple[float, ...] = (2.0, 4.0, 8.0),
    ) -> None:
        self.settings = settings or get_settings()
        self.retry_delays = retry_delays

    async def _call_provider(self, texts: list[str]) -> list[list[float]]:
        import litellm

        response = await litellm.aembedding(
            model=self.settings.embedding_model,
            input=texts,
            api_key=self.settings.embedding_api_key,
            api_base=self.settings.embedding_base_url,
            custom_llm_provider="openai",
        )
        vectors = [item["embedding"] for item in response.data]
        for vector in vectors:
            if len(vector) != EMBEDDING_DIM:
                raise ValueError(f"expected {EMBEDDING_DIM} dims, got {len(vector)}")
        return vectors

    async def embed(self, texts: list[str]) -> list[list[float]]:
        last_exc: Exception | None = None
        total_attempts = len(self.retry_delays) + 1
        for attempt in range(total_attempts):
            try:
                return await self._call_provider(texts)
            except Exception as exc:
                last_exc = exc
                if is_rate_limit_error(exc) and attempt < len(self.retry_delays):
                    delay = self.retry_delays[attempt]
                    logger.warning(
                        "Embedding 429 rate limit hit (attempt %d/%d); retrying in %.1fs",
                        attempt + 1,
                        total_attempts,
                        delay,
                    )
                    await asyncio.sleep(delay)
                    continue
                raise
        assert last_exc is not None
        raise last_exc


def _is_placeholder_key(key: str) -> bool:
    stripped = key.strip()
    return not stripped or stripped.startswith("sk-your")


def build_embedding(settings: Settings | None = None, *, force_mock: bool = False) -> EmbeddingPort:
    settings = settings or get_settings()
    if force_mock or settings.embedding_mock or _is_placeholder_key(settings.embedding_api_key):
        return MockEmbedding()
    return OpenAICompatibleEmbedding(settings)
