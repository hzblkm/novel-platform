"""CHANGES parser and deterministic reducer (clean-room design)."""

import json
import re
from dataclasses import dataclass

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
)

_CHANGES_MARKER = "---CHANGES---"
_FENCE = re.compile(r"^\s*```(?:json)?\s*|\s*```\s*$")


class ChangeParseError(ApiError):
    status_code = 422
    code = "invalid_changes"


def parse_changes(text: str) -> list[Change]:
    """Parse a chapter draft tail into validated CHANGES."""
    payload = text
    if _CHANGES_MARKER in text:
        payload = text.rsplit(_CHANGES_MARKER, 1)[1]
    payload = _FENCE.sub("", payload.strip())
    try:
        raw = json.loads(payload)
    except json.JSONDecodeError as exc:
        raise ChangeParseError(f"CHANGES is not valid JSON: {exc.msg}") from exc
    if isinstance(raw, list):
        raw = {"changes": raw}
    try:
        document = ChangesDocument.model_validate(raw)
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
            entry["status"] = {
                "setup": "open",
                "progress": "open",
                "payoff": "resolved",
                "abandon": "abandoned",
            }[change.action]
            if change.tier:
                entry["tier"] = change.tier
            if change.note:
                entry["note"] = change.note
            if change.action == "setup":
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
