"""Layer 2: ADR-006 side-car single structured LLM call.

Semantic consistency gate and de-AI-flavor suggestions are merged into ONE call.
It runs as a side-car via asyncio.create_task and only emits the two SSE events
`gate_warning` and `deslop_diff`; it never blocks the draft stream.
"""

import asyncio
import json
import re
from typing import Any, Protocol, runtime_checkable

from pydantic import BaseModel, ConfigDict, Field

from app.core.config import get_settings
from app.core.tracing import trace_span

SSE_EVENTS = ("gate_warning", "deslop_diff")


class StructuredVerdict(BaseModel):
    model_config = ConfigDict(extra="forbid")

    gate_passed: bool
    warnings: list[str] = Field(default_factory=list)
    deslop_diff: list[dict[str, Any]] = Field(default_factory=list)


@runtime_checkable
class JsonLLM(Protocol):
    async def complete_json(self, messages: list[dict[str, str]]) -> str: ...


class MockLLM:
    """Offline deterministic stand-in for the structured LLM call."""

    def __init__(self, response: str | None = None) -> None:
        self.response = response or json.dumps(
            {
                "gate_passed": False,
                "warnings": ["角色位置与上一章快照矛盾"],
                "deslop_diff": [{"before": "才刚刚开始", "after": "他推门走了出去"}],
            },
            ensure_ascii=False,
        )

    async def complete_json(self, messages: list[dict[str, str]]) -> str:
        return self.response


def build_prompt(draft: str, snapshot_summary: str) -> list[dict[str, str]]:
    return [
        {
            "role": "system",
            "content": (
                "Return ONLY JSON with keys: gate_passed(bool), warnings(array of string), "
                "deslop_diff(array of {before, after, reason}). "
                "Combine semantic consistency and de-AI-flavor suggestions in this single call."
            ),
        },
        {"role": "user", "content": f"上一章快照：\n{snapshot_summary}\n\n本章草稿：\n{draft}"},
    ]


def parse_verdict(raw: str) -> StructuredVerdict:
    payload = re.sub(r"^\s*```(?:json)?\s*|\s*```\s*$", "", raw.strip())
    try:
        data = json.loads(payload)
    except json.JSONDecodeError as exc:
        raise ValueError(f"LLM structured output is not valid JSON: {exc.msg}") from exc
    return StructuredVerdict.model_validate(data)


async def run_sidecar(
    draft: str,
    snapshot_summary: str,
    *,
    llm: JsonLLM | None = None,
    model: str | None = None,
) -> list[tuple[str, dict[str, Any]]]:
    """Execute the single structured call and return SSE-ready events."""
    client = llm or _build_litellm_client(model)
    with trace_span("pipeline.semantic_gate_deslop", execution="sidecar"):
        raw = await client.complete_json(build_prompt(draft, snapshot_summary))
    verdict = parse_verdict(raw)
    events: list[tuple[str, dict[str, Any]]] = []
    if verdict.warnings:
        events.append(("gate_warning", {"warnings": verdict.warnings, "gate_passed": verdict.gate_passed}))
    if verdict.deslop_diff:
        events.append(("deslop_diff", {"diff": verdict.deslop_diff}))
    return events


def schedule_sidecar(
    draft: str, snapshot_summary: str, *, llm: JsonLLM | None = None
) -> asyncio.Task[list[tuple[str, dict[str, Any]]]]:
    """Fire-and-forget scheduling; caller keeps the draft stream unblocked."""
    return asyncio.create_task(run_sidecar(draft, snapshot_summary, llm=llm))


class _LiteLLMStructuredClient:
    def __init__(self, model: str | None = None) -> None:
        self.model = model or get_settings().default_llm_model

    async def complete_json(self, messages: list[dict[str, str]]) -> str:
        import litellm

        response = await litellm.acompletion(model=self.model, messages=messages)
        return response.choices[0].message.content or ""


def _build_litellm_client(model: str | None = None) -> JsonLLM:
    return _LiteLLMStructuredClient(model)
