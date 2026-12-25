"""Layer 2: ADR-006 side-car single structured LLM call.

Semantic consistency gate and de-AI-flavor suggestions are merged into ONE call.
It runs as a side-car via asyncio.create_task and only emits the two SSE events
`gate_warning` and `deslop_diff`; it never blocks the draft stream.
"""

import asyncio
import json
import logging
import re
import time
from typing import Any, Protocol, runtime_checkable

from pydantic import BaseModel, ConfigDict, Field

from app.core.config import get_settings
from app.core.tracing import trace_span

logger = logging.getLogger(__name__)

# Bounded context for the sidecar. The full chapter context prompt (~10k chars)
# previously fed into this call was the primary cause of the 120s TimeoutError:
# the reasoning model spent most of its budget re-reading irrelevant lore.
_MAX_SNAPSHOT_CHARS = 1200
_MAX_DRAFT_CHARS = 4000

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


def build_prompt(
    draft: str,
    snapshot_summary: str,
    *,
    deslop_skill_block: str = "",
) -> list[dict[str, str]]:
    # Keep only what the reviewer actually needs: hard constraints, active loops
    # and the current chapter body. Truncation is on char boundaries and never
    # touches the source artifacts used elsewhere.
    short_snapshot = snapshot_summary.strip()[:_MAX_SNAPSHOT_CHARS]
    short_draft = draft.strip()[:_MAX_DRAFT_CHARS]
    user_parts = [f"快照与伏笔（精简）：\n{short_snapshot}"]
    skill_slice = (deslop_skill_block or "").strip()
    if skill_slice:
        user_parts.append(skill_slice)
    user_parts.append(f"本章正文：\n{short_draft}")
    return [
        {
            "role": "system",
            "content": (
                "你是长篇网文一致性与去AI味审校专家。对照快照/伏笔与本章草稿，核查5类冲突："
                "1) 硬约束违背（已死角色非回忆复活、身份/物品归属/地理/时间/物理矛盾）；"
                "2) 远距离伏笔遗忘/违背禁忌/跳步吞线；"
                "3) 状态连续性断裂（重伤失能却满状态发力、绝境瞬移、已离场人物无交代原地出现、已毁装备使用）；"
                "4) 人设/阵营/世界观代价崩坏；"
                "5) 信息差泄露（knowledge_leak：快照标明仅主角独知的底牌/面板/重生秘密，不知情配角却在对话或行为中直接说破或透视）。"
                "防误报：快照已注明痊愈/赎回/结盟、已向该配角公开、或明确为主角内心独白/回忆段落则不算冲突（gate_passed=true）。"
                "仅输出极简合法 JSON："
                '{"gate_passed": bool, "warnings": [string], "deslop_diff": [{"before": string, "after": string, "reason": string}]}。'
                "通过则 warnings=[]；不通过给1-2条≤40字核心冲突（信息差泄露请在开头标 [knowledge_leak]）；仅明显AI腔给1条 deslop_diff，否则 []。"
            ),
        },
        {"role": "user", "content": "\n\n".join(user_parts)},
    ]


def parse_verdict(raw: str) -> StructuredVerdict:
    payload = re.sub(r"^\s*```(?:json)?\s*|\s*```\s*$", "", raw.strip())
    try:
        data = json.loads(payload)
    except json.JSONDecodeError:
        match = re.search(r"\{[\s\S]*\}", payload)
        if not match:
            raise ValueError(f"LLM structured output is not valid JSON: {payload[:120]}")
        try:
            data = json.loads(match.group(0))
        except json.JSONDecodeError as exc:
            raise ValueError(f"LLM structured output is not valid JSON: {exc.msg}") from exc
    return StructuredVerdict.model_validate(data)


async def run_sidecar(
    draft: str,
    snapshot_summary: str,
    *,
    llm: JsonLLM | None = None,
    model: str | None = None,
    deslop_skill_block: str = "",
) -> list[tuple[str, dict[str, Any]]]:
    """Execute the single structured call and return SSE-ready events."""
    client = llm or _build_litellm_client(model)
    started = time.monotonic()
    with trace_span("pipeline.semantic_gate_deslop", execution="sidecar"):
        raw = await client.complete_json(
            build_prompt(
                draft,
                snapshot_summary,
                deslop_skill_block=deslop_skill_block,
            )
        )
    elapsed_ms = (time.monotonic() - started) * 1000
    logger.info(
        "sidecar semantic call completed in %.0fms (draft_chars=%d, snapshot_chars=%d, model=%s)",
        elapsed_ms,
        len(draft),
        len(snapshot_summary),
        getattr(client, "model", "mock"),
    )
    verdict = parse_verdict(raw)
    events: list[tuple[str, dict[str, Any]]] = []
    if verdict.warnings or not verdict.gate_passed:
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
    """Bounded-cost structured reviewer.

    Root cause of the old TimeoutError: a 100s per-attempt timeout, 2 attempts
    plus sleep (~200s) wrapped in an outer 120s wait_for — the outer guard always
    fired first, so the sidecar was skipped.  We now use an independent fast
    model, low reasoning effort, small max_tokens, a short single-call timeout
    and a single bounded retry.
    """

    def __init__(self, model: str | None = None) -> None:
        settings = get_settings()
        self.model = model or settings.sidecar_llm_model or settings.default_llm_model
        self.api_key = settings.default_llm_api_key
        self.api_base = settings.default_llm_base_url
        self.timeout = settings.sidecar_timeout_seconds
        self.max_tokens = settings.sidecar_max_tokens
        self.reasoning_effort = settings.sidecar_reasoning_effort
        self.max_retries = max(0, settings.sidecar_max_retries)

    async def complete_json(self, messages: list[dict[str, str]]) -> str:
        import os

        os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")
        import litellm

        kwargs: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "temperature": 0.0,
            "max_tokens": self.max_tokens,
            "timeout": self.timeout,
            "response_format": {"type": "json_object"},
        }
        # Some reasoning models accept reasoning_effort; providers that don't
        # support it should ignore unknown params rather than fail the call.
        if self.reasoning_effort:
            kwargs["reasoning_effort"] = self.reasoning_effort
        if self.api_key:
            kwargs["api_key"] = self.api_key
        if self.api_base:
            kwargs["api_base"] = self.api_base
        last_exc: Exception | None = None
        for attempt in range(self.max_retries + 1):
            try:
                response = await litellm.acompletion(**kwargs)
                return response.choices[0].message.content or ""
            except Exception as exc:
                last_exc = exc
                logger.warning(
                    "sidecar LLM attempt %d/%d failed: %s: %s",
                    attempt + 1,
                    self.max_retries + 1,
                    type(exc).__name__,
                    exc,
                )
                if attempt < self.max_retries:
                    await asyncio.sleep(0.5)
        assert last_exc is not None
        raise last_exc


def _build_litellm_client(model: str | None = None) -> JsonLLM:
    return _LiteLLMStructuredClient(model)
