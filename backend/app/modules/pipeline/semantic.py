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
                "你是严谨的长篇网文一致性与去AI味审校专家。请根据给定世界观快照、未闭合伏笔与本章草稿，"
                "严格核查是否存在以下冲突：1) 硬约束违背（已死角色非回忆复活、年龄/性别/身份/资产/物品归属/地理距离/时间线/物理规则矛盾、别名信息差泄密）；"
                "2) 远距离伏笔遗忘/违背禁忌/跳步吞线/线索错位/暗语反转；"
                "3) 状态连续性断裂（重伤失能却满状态发力、绝境未交代脱困直接瞬移、已毁装备完好使用、电量/氧气归零却正常使用）；"
                "4) 语义与人设/阵营/世界观代价规则崩坏。"
                "注意防误报：若快照明确记录伤势已痊愈、物品已赎回、阵营已结盟，或段落有清晰的回忆/倒叙边界，则不算冲突，应判定 gate_passed=true。"
                "仅输出合法 JSON，不要输出任何额外文字，必须包含字段："
                '{"gate_passed": bool, "warnings": [string], "deslop_diff": [{"before": string, "after": string, "reason": string}]}。'
                "请保持极其简明：若通过则 warnings 为 []；若不通过则 warnings 给 1-2 条核心冲突（每条不超过 40 字）；"
                "deslop_diff 仅在存在明显 AI 腔时给 1 条，否则返回 []。"
            ),
        },
        {"role": "user", "content": f"世界观快照与未闭合伏笔：\n{snapshot_summary}\n\n本章草稿：\n{draft}"},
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
) -> list[tuple[str, dict[str, Any]]]:
    """Execute the single structured call and return SSE-ready events."""
    client = llm or _build_litellm_client(model)
    with trace_span("pipeline.semantic_gate_deslop", execution="sidecar"):
        raw = await client.complete_json(build_prompt(draft, snapshot_summary))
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
    def __init__(self, model: str | None = None) -> None:
        settings = get_settings()
        self.model = model or settings.default_llm_model
        self.api_key = settings.default_llm_api_key
        self.api_base = settings.default_llm_base_url

    async def complete_json(self, messages: list[dict[str, str]]) -> str:
        import os

        os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")
        import litellm

        kwargs: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "temperature": 0.0,
            "timeout": 120.0,
            "response_format": {"type": "json_object"},
        }
        if self.api_key:
            kwargs["api_key"] = self.api_key
        if self.api_base:
            kwargs["api_base"] = self.api_base
        last_exc: Exception | None = None
        for attempt in range(3):
            try:
                response = await litellm.acompletion(**kwargs)
                return response.choices[0].message.content or ""
            except Exception as exc:
                last_exc = exc
                if attempt < 2:
                    await asyncio.sleep(1.5 * (attempt + 1))
        assert last_exc is not None
        raise last_exc


def _build_litellm_client(model: str | None = None) -> JsonLLM:
    return _LiteLLMStructuredClient(model)
