"""ADR-004 O(1) chapter context assembly with priority-based hard truncation."""

import math
from dataclasses import dataclass

from app.modules.ledger.models import FactSnapshot
from app.modules.rag.hybrid import HybridHit


@dataclass(frozen=True)
class ContextSection:
    name: str
    priority: int
    content: str


@dataclass(frozen=True)
class ContextBundle:
    sections: tuple[ContextSection, ...]
    total_tokens: int
    budget_tokens: int
    truncated: bool

    def render(self) -> str:
        return "\n\n".join(f"## {section.name}\n{section.content}" for section in self.sections)


def estimate_tokens(text: str) -> int:
    """Chinese characters cost roughly 1.5 tokens each in common tokenizers."""
    return max(1, math.ceil(len(text) / 1.5))


def allocate(sections: list[ContextSection], budget_tokens: int) -> ContextBundle:
    remaining = budget_tokens
    kept: list[ContextSection] = []
    truncated = False
    for section in sorted(sections, key=lambda item: item.priority):
        cost = estimate_tokens(section.content)
        if cost <= remaining:
            kept.append(section)
            remaining -= cost
            continue
        truncated = True
        if remaining <= 0:
            continue
        # Hard truncation: keep the first `remaining * 1.5` characters.
        head = section.content[: max(1, int(remaining * 1.5))]
        kept.append(ContextSection(section.name, section.priority, head))
        remaining = 0
    return ContextBundle(
        sections=tuple(kept),
        total_tokens=budget_tokens - remaining,
        budget_tokens=budget_tokens,
        truncated=truncated,
    )


def build_chapter_context(
    *,
    style_preset: str,
    chapter_outline: str,
    previous_snapshot: FactSnapshot | None,
    active_loops: list[dict],
    rag_hits: list[HybridHit],
    profile_slice: str | None = None,
    budget_tokens: int = 8000,
) -> ContextBundle:
    snapshot_text = (
        previous_snapshot.model_dump_json(exclude_none=True, ensure_ascii=False)
        if previous_snapshot is not None
        else "{}"
    )
    loops_text = "\n".join(
        f"- {item.get('code', item.get('id', '?'))}: {item.get('title', '')}" for item in active_loops
    )
    rag_text = "\n".join(
        f"[{hit.chapter_num or '?'}] {hit.content}" for hit in rag_hits
    )
    # Arbitration invariant (ledger > profile): snapshot & active loops have
    # strictly lower priority integer (= higher retention priority) than profile_slice.
    sections = [
        ContextSection("风格预设", 1, style_preset),
        ContextSection("本章细纲", 2, chapter_outline),
        ContextSection("上一章15维快照", 3, snapshot_text),
        ContextSection("常驻未闭合伏笔", 4, loops_text),
    ]
    if profile_slice and profile_slice.strip():
        sections.append(
            ContextSection("风向与文风策略切片（低于ledger事实）", 5, profile_slice.strip())
        )
    sections.append(ContextSection("RRF召回Top-K", 6, rag_text))
    return allocate(sections, budget_tokens)
