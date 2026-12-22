"""LiteLLM unified gateway.

BYOK keys are decrypted from AES-256-GCM ciphertext on demand and are never
returned by any API. Semantic gates and de-AI-flavor share one LLM call.
"""

from collections.abc import AsyncIterator
import asyncio
import os
from typing import Any

os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")
import litellm

from app.core.config import Settings, get_settings
from app.core.security import decrypt_secret
from app.core.tracing import trace_span
from app.repositories.base import StateStore


class LiteLLMGateway:
    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()

    async def byok_key(self, store: StateStore, workspace_id: str, user_id: str, provider: str) -> str | None:
        row = await store.fetch_one(
            "SELECT encrypted_key, nonce FROM user_api_keys "
            "WHERE workspace_id = :ws AND user_id = :uid AND provider = :p AND is_active = true LIMIT 1",
            {"ws": workspace_id, "uid": user_id, "p": provider},
        )
        if row is None:
            return None
        return decrypt_secret(bytes(row["encrypted_key"]), bytes(row["nonce"]))

    def _build_kwargs(
        self,
        messages: list[dict[str, str]],
        *,
        model: str | None = None,
        api_key: str | None = None,
        api_base: str | None = None,
        timeout: float = 120.0,
        stream: bool = False,
        max_tokens: int | None = None,
        reasoning_effort: str | None = None,
    ) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "model": model or self.settings.default_llm_model,
            "messages": messages,
            "timeout": timeout,
            "stream": stream,
            "num_retries": 0,
        }
        if max_tokens is not None:
            kwargs["max_tokens"] = max_tokens
        if reasoning_effort:
            kwargs["reasoning_effort"] = reasoning_effort
        if api_key:
            kwargs["api_key"] = api_key
        elif self.settings.default_llm_api_key:
            kwargs["api_key"] = self.settings.default_llm_api_key
        resolved_base = api_base or self.settings.default_llm_base_url
        if resolved_base:
            kwargs["api_base"] = resolved_base
        return kwargs

    async def complete(
        self,
        messages: list[dict[str, str]],
        *,
        model: str | None = None,
        api_key: str | None = None,
        api_base: str | None = None,
        timeout: float = 120.0,
        max_attempts: int = 3,
        max_tokens: int | None = None,
        reasoning_effort: str | None = None,
        workspace_id: str = "",
        trace_name: str = "llm.completion",
    ) -> str:
        with trace_span(trace_name, workspace_id=workspace_id, model=model or self.settings.default_llm_model):
            kwargs = self._build_kwargs(
                messages,
                model=model,
                api_key=api_key,
                api_base=api_base,
                timeout=timeout,
                stream=False,
                max_tokens=max_tokens,
                reasoning_effort=reasoning_effort,
            )
            attempts = max(1, int(max_attempts))
            last_exc: Exception | None = None
            for attempt in range(attempts):
                try:
                    response = await litellm.acompletion(**kwargs)
                    return response.choices[0].message.content or ""
                except Exception as exc:
                    last_exc = exc
                    if attempt < attempts - 1:
                        await asyncio.sleep(1.5 * (attempt + 1))
            assert last_exc is not None
            raise last_exc

    async def stream_complete(
        self,
        messages: list[dict[str, str]],
        *,
        model: str | None = None,
        api_key: str | None = None,
        api_base: str | None = None,
        timeout: float = 180.0,
        workspace_id: str = "",
        trace_name: str = "llm.stream_completion",
    ) -> AsyncIterator[str]:
        with trace_span(trace_name, workspace_id=workspace_id, model=model or self.settings.default_llm_model):
            kwargs = self._build_kwargs(
                messages, model=model, api_key=api_key, api_base=api_base, timeout=timeout, stream=True
            )
            response = None
            last_exc: Exception | None = None
            for attempt in range(3):
                try:
                    response = await litellm.acompletion(**kwargs)
                    last_exc = None
                    break
                except Exception as exc:
                    last_exc = exc
                    if attempt < 2:
                        await asyncio.sleep(1.5 * (attempt + 1))
            if last_exc is not None:
                raise last_exc
            async for chunk in response:
                choices = getattr(chunk, "choices", None) or []
                if not choices:
                    continue
                delta = getattr(choices[0], "delta", None)
                piece = getattr(delta, "content", None) if delta is not None else None
                if piece:
                    yield piece

    async def semantic_gate_and_deslop(
        self,
        draft: str,
        *,
        store: StateStore,
        workspace_id: str,
        user_id: str,
    ) -> dict[str, Any]:
        """One combined LLM call for semantic gate + de-AI-flavor (旁路 SSE)."""
        key = await self.byok_key(store, workspace_id, user_id, "default")
        result = await self.complete(
            [
                {"role": "system", "content": "Return JSON with keys: gate_passed, warnings, deslopped_text."},
                {"role": "user", "content": draft},
            ],
            api_key=key,
            workspace_id=workspace_id,
            trace_name="pipeline.semantic_gate_deslop",
        )
        return {"raw": result, "key_source": "byok" if key else "platform"}


gateway = LiteLLMGateway()
