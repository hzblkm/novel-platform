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


def format_secret_boundaries(snapshot: FactSnapshot | None) -> str:
    """List-First split of secret_states into protagonist-only vs public/NPC-known info."""
    if snapshot is None or not snapshot.secret_states:
        return ""
    protagonist_names = {"主角"}
    for cname, cstate in snapshot.character_states.items():
        blob = f"{cstate.realm} {cstate.key_event} {cstate.psychological}"
        if any(tok in blob for tok in ("重生", "主角", "面板", "金手指", "系统")):
            protagonist_names.add(cname)

    mc_only: list[str] = []
    known_public: list[str] = []
    for sid, sec in snapshot.secret_states.items():
        known_clean = [k.strip() for k in (sec.known_by or []) if k.strip()]
        non_mc_knowers = [k for k in known_clean if k not in protagonist_names]
        desc = f"{sid}（{sec.method}）" if sec.method else sid
        if sec.status == "revealed" or non_mc_knowers:
            knowers_label = "、".join(known_clean) if known_clean else "已公开"
            known_public.append(f"- {desc}｜已知情者：{knowers_label}")
        else:
            mc_only.append(f"- {desc}")

    parts: list[str] = []
    if mc_only:
        parts.append(
            "【主角独知底牌（配角严禁提及、猜破或透视）】\n" + "\n".join(mc_only)
        )
    if known_public:
        parts.append(
            "【公开 / 配角已知信息（仅列明知情人可知）】\n" + "\n".join(known_public)
        )
    return "\n\n".join(parts)


def format_previous_tail_anchor(
    prev_tail: str | None,
    previous_snapshot: FactSnapshot | None,
) -> str:
    """Build hard continuity block: last ~500 chars of prev chapter + present/departed roster + location."""
    parts: list[str] = []
    if previous_snapshot is not None:
        loc_bits: list[str] = []
        if "当前地点" in previous_snapshot.location_states:
            loc_bits.append(previous_snapshot.location_states["当前地点"].status)
        else:
            for lname, lstate in list(previous_snapshot.location_states.items())[:3]:
                loc_bits.append(f"{lname}({lstate.status})" if lstate.status else lname)
        if loc_bits:
            parts.append("【章末当前地点】" + "；".join(loc_bits))

        present_list: list[str] = []
        departed_list: list[str] = []
        for cname, cstate in list(previous_snapshot.character_states.items())[:8]:
            status_note = cstate.psychological or cstate.key_event[:24]
            present_list.append(f"{cname}（{status_note}）" if status_note else cname)
        for cname, cloc in list(previous_snapshot.character_locations.items())[:8]:
            dest = cloc.destination or cloc.current
            if any(w in dest for w in ("逃", "离开", "外", "方向")) or (cloc.origin and dest and cloc.origin != dest):
                departed_list.append(f"{cname} → 已离场去向：{dest}")
            elif dest:
                present_list.append(f"{cname}（位于：{dest}）")
        if present_list:
            parts.append("【章末在场人物】" + "；".join(present_list))
        if departed_list:
            parts.append("【章末已离场人物（严禁无交代原地重现）】" + "；".join(departed_list))

    tail_clean = (prev_tail or "").strip()
    if tail_clean:
        parts.append("【上一章末尾原文（本章开篇必须无缝紧接此场景与时间线）】\n" + tail_clean[-520:])
    return "\n".join(parts)


def build_chapter_context(
    *,
    style_preset: str,
    chapter_outline: str,
    previous_snapshot: FactSnapshot | None,
    active_loops: list[dict],
    rag_hits: list[HybridHit],
    profile_slice: str | None = None,
    previous_tail: str | None = None,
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
    tail_anchor = format_previous_tail_anchor(previous_tail, previous_snapshot)
    secret_boundary = format_secret_boundaries(previous_snapshot)

    # Arbitration invariant (ledger > profile): snapshot, tail continuity, secret boundaries &
    # active loops have strictly lower priority integer (= higher retention priority) than profile_slice.
    sections = [
        ContextSection("风格预设", 1, style_preset),
        ContextSection("本章细纲", 2, chapter_outline),
    ]
    if tail_anchor:
        sections.append(ContextSection("上章尾段硬衔接（人物去向与场景锚点）", 2, tail_anchor))
    if secret_boundary:
        sections.append(ContextSection("信息差边界（List-First 严防透视穿帮）", 2, secret_boundary))
    sections.extend(
        [
            ContextSection("上一章15维快照", 3, snapshot_text),
            ContextSection("常驻未闭合伏笔", 4, loops_text),
        ]
    )
    if profile_slice and profile_slice.strip():
        sections.append(
            ContextSection("风向与文风策略切片（低于ledger事实）", 5, profile_slice.strip())
        )
    sections.append(ContextSection("RRF召回Top-K", 6, rag_text))
    return allocate(sections, budget_tokens)
