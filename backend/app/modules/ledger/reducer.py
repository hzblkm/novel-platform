"""CHANGES parser and deterministic reducer (clean-room design)."""

import json
import re
from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError

from app.core.errors import ApiError
from app.modules.ledger.models import (
    Change,
    ChangesDocument,
    CharacterAppearance,
    CharacterLocation,
    CharacterState,
    Conflict,
    DeadlineState,
    FactSnapshot,
    FactionState,
    Foreshadow,
    HardConstraint,
    ItemState,
    OathState,
    PlaceFeatures,
    PlaceState,
    PlotNode,
    SecretState,
    TimelineEvent,
    CHANGE_KINDS,
)

_CHANGES_MARKER = "---CHANGES---"
_FENCE_OPEN = re.compile(r"^\s*`{1,3}(?:json)?\s*", re.IGNORECASE)
_FENCE_CLOSE = re.compile(r"\s*`{1,3}\s*$")

# Real LLM output often uses `type` and free-form labels instead of the strict
# 12 `kind` values. Normalise those aliases before Pydantic validation.
_KIND_ALIASES = {
    "foreshadowing": "foreshadow_action",
    "foreshadow": "foreshadow_action",
    "伏笔": "foreshadow_action",
    "item": "item_transfer",
    "物品": "item_transfer",
    "inventory": "item_transfer",
    "character_state": "character_state_change",
    "character": "character_state_change",
    "角色状态": "character_state_change",
    "plot": "plot_node",
    "剧情节点": "plot_node",
    "timeline": "time_advance",
    "时间": "time_advance",
    "location_state": "location_state_change",
    "location": "location_state_change",
    "地点状态": "location_state_change",
    "faction": "faction_state_change",
    "势力状态": "faction_state_change",
    "conflict": "conflict_progress",
    "冲突进度": "conflict_progress",
    "secret": "secret_reveal",
    "秘密": "secret_reveal",
    "oath": "oath_constraint_change",
    "誓约": "oath_constraint_change",
    "deadline": "deadline_constraint_change",
    "截止": "deadline_constraint_change",
}

_VALID_ACTIONS = {"setup", "progress", "payoff", "abandon"}
_VALID_OATH_ACTIONS = {"create", "break", "fulfill", "update"}
_VALID_DEADLINE_ACTIONS = {"create", "update", "trigger", "expire"}


def _action_from_text(value: Any) -> str:
    text = str(value or "")
    if any(word in text for word in ("废弃", "作废", "abandon")):
        return "abandon"
    if "部分" in text:
        return "progress"
    if any(word in text for word in ("回收", "完成", "payoff", "resolve")):
        return "payoff"
    if any(word in text for word in ("埋设", "埋下", "setup", "新伏笔")):
        return "setup"
    return "progress"


def _as_str(value: Any, default: str = "") -> str:
    return str(value) if value is not None else default


def _normalise_change(item: Any, index: int) -> dict[str, Any]:
    if not isinstance(item, dict):
        raise ChangeParseError(f"CHANGES[{index}] is not an object")
    raw_kind = item.get("kind") or item.get("type") or ""
    kind = _KIND_ALIASES.get(str(raw_kind).strip().lower(), str(raw_kind).strip().lower())
    if kind not in CHANGE_KINDS:
        kind = "plot_node"
    key = _as_str(item.get("key") or item.get("id"))
    text = _as_str(item.get("change") or item.get("summary") or item.get("status"))

    if kind == "foreshadow_action":
        action = _as_str(item.get("action"))
        action = action if action in _VALID_ACTIONS else _action_from_text(text)
        return {
            "kind": kind,
            "foreshadow_id": key or f"F{index + 1}",
            "action": action,
            "tier": _as_str(item.get("tier")),
            "note": text,
        }
    if kind == "item_transfer":
        return {
            "kind": kind,
            "item_id": key or f"ITEM{index + 1}",
            "holder": _as_str(item.get("holder"), "主角"),
            "status": _as_str(item.get("status"), "active"),
        }
    if kind == "character_state_change":
        return {
            "kind": kind,
            "character_id": key or f"C{index + 1}",
            "realm": item.get("realm"),
            "psychological": text or None,
            "key_event": item.get("key_event"),
            "relations": item.get("relations") or {},
        }
    if kind == "conflict_progress":
        return {
            "kind": kind,
            "conflict_id": key or f"K{index + 1}",
            "status": _as_str(item.get("status"), "in_progress"),
            "progress_event": text,
        }
    if kind == "plot_node":
        return {
            "kind": kind,
            "node_id": key or f"N{index + 1}",
            "keywords": item.get("keywords") or [],
            "summary": text,
            "characters": item.get("characters") or [],
            "storyline": _as_str(item.get("storyline")),
        }
    if kind == "location_state_change":
        return {
            "kind": kind,
            "location_id": key or f"L{index + 1}",
            "status": _as_str(item.get("status"), "changed"),
            "trigger_event": text,
        }
    if kind == "faction_state_change":
        return {
            "kind": kind,
            "faction_id": key or f"FAC{index + 1}",
            "status": _as_str(item.get("status"), "changed"),
            "trigger_event": text,
        }
    if kind == "time_advance":
        try:
            chapter_num = int(item.get("chapter_num", 1))
        except (TypeError, ValueError):
            chapter_num = 1
        return {
            "kind": kind,
            "chapter_num": chapter_num,
            "period": _as_str(item.get("period")),
            "elapsed": _as_str(item.get("elapsed")),
            "event": text,
        }
    if kind == "character_move":
        return {
            "kind": kind,
            "character_id": key or f"C{index + 1}",
            "origin": _as_str(item.get("origin")),
            "destination": _as_str(item.get("destination"), text),
        }
    if kind == "secret_reveal":
        return {
            "kind": kind,
            "secret_id": key or f"S{index + 1}",
            "known_by": item.get("known_by") or [],
            "method": text,
        }
    if kind == "oath_constraint_change":
        action = _as_str(item.get("action"))
        action = action if action in _VALID_OATH_ACTIONS else "update"
        return {
            "kind": kind,
            "oath_id": key or f"O{index + 1}",
            "action": action,
            "conditions": text,
            "consequence": _as_str(item.get("consequence")),
            "parties": item.get("parties") or [],
        }
    # deadline_constraint_change
    action = _as_str(item.get("action"))
    action = action if action in _VALID_DEADLINE_ACTIONS else "update"
    return {
        "kind": kind,
        "deadline_id": key or f"D{index + 1}",
        "action": action,
        "trigger": text,
        "due_at": _as_str(item.get("due_at")),
    }


def normalise_changes(raw: Any) -> dict[str, Any]:
    """Convert LLM-style CHANGES into the strict contract shape."""
    if isinstance(raw, dict):
        items = raw.get("changes", [])
    elif isinstance(raw, list):
        items = raw
    else:
        raise ChangeParseError("CHANGES payload must be an object or array")
    if not isinstance(items, list):
        raise ChangeParseError("CHANGES.changes must be an array")
    return {"changes": [_normalise_change(item, i) for i, item in enumerate(items)]}


class ChangeParseError(ApiError):
    status_code = 422
    code = "invalid_changes"


def _extract_changes_json(payload: str) -> Any:
    cleaned = payload.strip()
    # Strip leading/trailing inline backticks or fenced code blocks (```json ... ```)
    for _ in range(3):
        prev = cleaned
        cleaned = _FENCE_OPEN.sub("", cleaned).strip()
        cleaned = _FENCE_CLOSE.sub("", cleaned).strip()
        if cleaned == prev:
            break
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError as first_exc:
        # Fallback: locate the first JSON array/object and decode strictly from there
        decoder = json.JSONDecoder()
        for idx, ch in enumerate(cleaned):
            if ch in "[{":
                try:
                    obj, _ = decoder.raw_decode(cleaned[idx:])
                    return obj
                except json.JSONDecodeError:
                    continue
        raise ChangeParseError(f"CHANGES is not valid JSON: {first_exc.msg}") from first_exc


def parse_changes(text: str) -> list[Change]:
    """Parse a chapter draft tail into validated CHANGES."""
    payload = text
    if _CHANGES_MARKER in text:
        payload = text.rsplit(_CHANGES_MARKER, 1)[1]
    raw = _extract_changes_json(payload)
    if isinstance(raw, list):
        raw = {"changes": raw}
    try:
        document = ChangesDocument.model_validate(raw)
        return document.changes
    except ValidationError:
        # Accept LLM-style aliases (`type`, free-form labels) and normalise them.
        pass
    try:
        document = ChangesDocument.model_validate(normalise_changes(raw))
    except ValidationError as exc:
        raise ChangeParseError(f"CHANGES schema validation failed: {exc.errors()}") from exc
    return document.changes


@dataclass(frozen=True)
class LoopAction:
    code: str
    title: str
    status: str
    chapter_num: int
    tier: str = ""


def derive_loop_actions(changes: list[Change], chapter_num: int) -> list[LoopAction]:
    actions: list[LoopAction] = []
    for change in changes:
        if change.kind != "foreshadow_action":
            continue
        status = {
            "setup": "open",
            "progress": "open",
            "payoff": "resolved",
            "abandon": "abandoned",
        }[change.action]
        actions.append(
            LoopAction(
                code=change.foreshadow_id,
                title=change.note or change.foreshadow_id,
                status=status,
                chapter_num=chapter_num,
                tier=change.tier,
            )
        )
    return actions


def apply_changes(
    prev: FactSnapshot, changes: list[Change], *, chapter_num: int = 1
) -> FactSnapshot:
    """Deterministically reduce CHANGES into the next 15-dimensional snapshot."""
    data = prev.model_dump(mode="json")

    for change in changes:
        kind = change.kind

        if kind == "character_state_change":
            state = data["character_states"].setdefault(
                change.character_id, CharacterState().model_dump()
            )
            if change.realm is not None:
                state["realm"] = change.realm
            if change.psychological is not None:
                state["psychological"] = change.psychological
            if change.key_event is not None:
                state["key_event"] = change.key_event
            state["abilities"] = sorted(
                set(state["abilities"]) | set(change.added_abilities) - set(change.lost_abilities)
            )
            for other_id, delta in change.relations.items():
                state["relations"][other_id] = state["relations"].get(other_id, 0) + delta

        elif kind == "conflict_progress":
            data["conflict_progress"][change.conflict_id] = Conflict(
                status=change.status, progress_event=change.progress_event
            ).model_dump()

        elif kind == "plot_node":
            data["plot_nodes"][change.node_id] = PlotNode(
                keywords=change.keywords,
                summary=change.summary,
                characters=change.characters,
                storyline=change.storyline,
            ).model_dump()

        elif kind == "foreshadow_action":
            entry = data["foreshadowing"].setdefault(
                change.foreshadow_id, Foreshadow().model_dump()
            )
            next_status = {
                "setup": "open",
                "progress": "open",
                "payoff": "resolved",
                "abandon": "abandoned",
            }[change.action]
            # Monotonic protection: never revert a resolved/abandoned foreshadow back to open.
            if entry.get("status") in {"resolved", "abandoned"} and next_status == "open":
                continue
            entry["status"] = next_status
            if change.tier:
                entry["tier"] = change.tier
            if change.note:
                entry["note"] = change.note
            if change.action == "setup" and entry.get("setup_chapter") is None:
                entry["setup_chapter"] = chapter_num
            if change.action in {"payoff", "abandon"}:
                entry["payoff_chapter"] = chapter_num

        elif kind == "location_state_change":
            data["location_states"][change.location_id] = PlaceState(
                status=change.status, trigger_event=change.trigger_event
            ).model_dump()
            data["location_features"].setdefault(
                change.location_id, PlaceFeatures().model_dump()
            )

        elif kind == "faction_state_change":
            data["faction_states"][change.faction_id] = FactionState(
                status=change.status, trigger_event=change.trigger_event
            ).model_dump()

        elif kind == "time_advance":
            data["timeline"].append(
                TimelineEvent(
                    chapter_num=change.chapter_num,
                    period=change.period,
                    elapsed=change.elapsed,
                    event=change.event,
                ).model_dump()
            )

        elif kind == "character_move":
            data["character_locations"][change.character_id] = CharacterLocation(
                current=change.destination,
                origin=change.origin,
                destination=change.destination,
            ).model_dump()

        elif kind == "item_transfer":
            data["item_states"][change.item_id] = ItemState(
                holder=change.holder, status=change.status
            ).model_dump()

        elif kind == "secret_reveal":
            data["secret_states"][change.secret_id] = SecretState(
                known_by=change.known_by,
                status="revealed" if change.known_by else "hidden",
                method=change.method,
            ).model_dump()

        elif kind == "oath_constraint_change":
            status = {
                "create": "active",
                "update": "active",
                "break": "broken",
                "fulfill": "fulfilled",
            }[change.action]
            entry = data["oath_constraints"].setdefault(
                change.oath_id, OathState().model_dump()
            )
            entry.update(
                status=status,
                conditions=change.conditions,
                consequence=change.consequence,
                parties=change.parties,
            )

        elif kind == "deadline_constraint_change":
            status = {
                "create": "active",
                "update": "active",
                "trigger": "triggered",
                "expire": "expired",
            }[change.action]
            data["deadline_constraints"][change.deadline_id] = DeadlineState(
                status=status,
                trigger=change.trigger,
                due_at=change.due_at,
                overdue=change.action == "expire",
            ).model_dump()

        else:  # pragma: no cover - discriminated union makes this unreachable
            raise ChangeParseError(f"unknown change kind: {kind}")

    # Ensure every dimension has a well-typed shape even when untouched.
    data.setdefault("character_appearances", {})
    data.setdefault("world_hard_constraints", [])
    for key, value in data["character_appearances"].items():
        data["character_appearances"][key] = CharacterAppearance.model_validate(value).model_dump()
    data["world_hard_constraints"] = [
        HardConstraint.model_validate(value).model_dump()
        for value in data["world_hard_constraints"]
    ]
    return FactSnapshot.model_validate(data)
