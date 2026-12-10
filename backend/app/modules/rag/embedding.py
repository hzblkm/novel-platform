"""Unified embedding port with a deterministic offline mock (1024 dims / BGE-M3 contract)."""

import hashlib
import math
from typing import Protocol, runtime_checkable

from app.core.config import Settings, get_settings

EMBEDDING_DIM = 1024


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
    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()

    async def embed(self, texts: list[str]) -> list[list[float]]:
        import litellm

        response = await litellm.aembedding(
            model=self.settings.embedding_model,
            input=texts,
            api_key=self.settings.embedding_api_key,
            base_url=self.settings.embedding_base_url,
        )
        vectors = [item["embedding"] for item in response.data]
        for vector in vectors:
            if len(vector) != EMBEDDING_DIM:
                raise ValueError(f"expected {EMBEDDING_DIM} dims, got {len(vector)}")
        return vectors


def build_embedding(settings: Settings | None = None, *, force_mock: bool = False) -> EmbeddingPort:
    settings = settings or get_settings()
    if force_mock or settings.embedding_mock:
        return MockEmbedding()
    return OpenAICompatibleEmbedding(settings)
