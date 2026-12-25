"""Priority-locked prompt injector for mounted writing_skills.

STRICT PRIORITY ORDER (enforced in both prompt boundary and documentation):
    World Bible & 15 维快照真值 > locked 核心卡 > 挂载的 writing_skill > 默认系统 Prompt

If any rule inside a mounted writing_skill conflicts with the book's World Bible,
15-dim FactSnapshot, or any locked entity/rule card, the ledger truth ALWAYS wins.
When no writing_skill is mounted on a slot, render_skill_slot_block returns "" so
unmounted books preserve 100% identical pipeline prompts and behavior.
"""

from __future__ import annotations

from typing import Any

from app.modules.skills.parser import MAX_SLOT_CHARS, SLOT_LABELS, truncate_for_slot

PRIORITY_LOCK_HEADER = (
    "【最高优先级锁（严禁违背）】\n"
    "World Bible & 15 维快照真值 > locked 核心卡 > 挂载的 writing_skill > 默认系统 Prompt。\n"
    "若下方 Skill 规则与当前书籍世界观、15 维事实快照或 locked 核心卡发生冲突，"
    "一律以账本真值为准，严禁覆写设定、人物生死、时间线或持有物状态。"
)


def render_skill_slot_block(
    skill: dict[str, Any] | None,
    *,
    slot: str,
    max_chars: int = MAX_SLOT_CHARS,
) -> str:
    """Render a priority-locked, token-bounded prompt block for one slot."""
    if not skill:
        return ""
    raw_content = str(skill.get("content") or "").strip()
    if not raw_content:
        return ""

    bounded, was_truncated = truncate_for_slot(raw_content, max_chars=max_chars)
    name = str(skill.get("name") or skill.get("id") or "未命名 Skill").strip()
    label = SLOT_LABELS.get(slot, slot)
    trunc_note = " · 已按 token 预算截断" if was_truncated else ""

    return (
        f"【挂载写手 Skill · {label}：{name}{trunc_note}】\n"
        f"{PRIORITY_LOCK_HEADER}\n"
        f"---\n"
        f"{bounded}\n"
        f"---"
    )
