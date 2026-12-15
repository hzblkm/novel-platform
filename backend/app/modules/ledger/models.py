"""Strict Pydantic models for the 15-dimensional fact snapshot and the 12 CHANGES.

Field semantics follow publicly documented design ideas only (clean-room).
No source code from reference repositories is used.
"""

from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class CharacterState(StrictModel):
    realm: str = ""
    abilities: list[str] = Field(default_factory=list)
    psychological: str = ""
    relations: dict[str, int] = Field(default_factory=dict)
    key_event: str = ""


class CharacterLocation(StrictModel):
    current: str = ""
    origin: str = ""
    destination: str = ""


class CharacterAppearance(StrictModel):
    hair: str = ""
    eyes: str = ""
    features: list[str] = Field(default_factory=list)
    personality_tags: list[str] = Field(default_factory=list)


class Conflict(StrictModel):
    status: str = "open"
    progress_event: str = ""


class Foreshadow(StrictModel):
    status: Literal["open", "progressed", "resolved", "abandoned"] = "open"
    tier: str = ""
    setup_chapter: int | None = None
    payoff_chapter: int | None = None
    note: str = ""


class PlotNode(StrictModel):
    keywords: list[str] = Field(default_factory=list)
    summary: str = ""
    characters: list[str] = Field(default_factory=list)
    storyline: str = ""


class PlaceState(StrictModel):
    status: str = ""
    trigger_event: str = ""


class PlaceFeatures(StrictModel):
    description: str = ""
    environment: list[str] = Field(default_factory=list)


class FactionState(StrictModel):
    status: str = ""
    trigger_event: str = ""


class TimelineEvent(StrictModel):
    chapter_num: int
    period: str = ""
    elapsed: str = ""
    event: str = ""


class ItemState(StrictModel):
    holder: str = ""
    status: str = "active"


class HardConstraint(StrictModel):
    rule: str
    scope: str = ""


class SecretState(StrictModel):
    known_by: list[str] = Field(default_factory=list)
    status: Literal["hidden", "revealed"] = "hidden"
    method: str = ""


class OathState(StrictModel):
    status: str = "active"
    conditions: str = ""
    consequence: str = ""
    parties: list[str] = Field(default_factory=list)


class DeadlineState(StrictModel):
    status: str = "active"
    trigger: str = ""
    due_at: str = ""
    overdue: bool = False


class FactSnapshot(StrictModel):
    """The 15 dimensions, serialized into fact_snapshots.facts (JSONB)."""

    character_states: dict[str, CharacterState] = Field(default_factory=dict)
    character_locations: dict[str, CharacterLocation] = Field(default_factory=dict)
    character_appearances: dict[str, CharacterAppearance] = Field(default_factory=dict)
    conflict_progress: dict[str, Conflict] = Field(default_factory=dict)
    foreshadowing: dict[str, Foreshadow] = Field(default_factory=dict)
    plot_nodes: dict[str, PlotNode] = Field(default_factory=dict)
    location_states: dict[str, PlaceState] = Field(default_factory=dict)
    location_features: dict[str, PlaceFeatures] = Field(default_factory=dict)
    faction_states: dict[str, FactionState] = Field(default_factory=dict)
    timeline: list[TimelineEvent] = Field(default_factory=list)
    item_states: dict[str, ItemState] = Field(default_factory=dict)
    world_hard_constraints: list[HardConstraint] = Field(default_factory=list)
    secret_states: dict[str, SecretState] = Field(default_factory=dict)
    oath_constraints: dict[str, OathState] = Field(default_factory=dict)
    deadline_constraints: dict[str, DeadlineState] = Field(default_factory=dict)

    @property
    def dimension_names(self) -> tuple[str, ...]:
        return tuple(type(self).model_fields.keys())


class ChangeBase(StrictModel):
    kind: str


class CharacterStateChange(ChangeBase):
    kind: Literal["character_state_change"]
    character_id: str
    realm: str | None = None
    added_abilities: list[str] = Field(default_factory=list)
    lost_abilities: list[str] = Field(default_factory=list)
    psychological: str | None = None
    relations: dict[str, int] = Field(default_factory=dict)
    key_event: str | None = None


class ConflictProgressChange(ChangeBase):
    kind: Literal["conflict_progress"]
    conflict_id: str
    status: str
    progress_event: str = ""


class PlotNodeChange(ChangeBase):
    kind: Literal["plot_node"]
    node_id: str
    keywords: list[str] = Field(default_factory=list)
    summary: str = ""
    characters: list[str] = Field(default_factory=list)
    storyline: str = ""


class ForeshadowActionChange(ChangeBase):
    kind: Literal["foreshadow_action"]
    foreshadow_id: str
    action: Literal["setup", "progress", "payoff", "abandon"]
    tier: str = ""
    note: str = ""


class LocationStateChange(ChangeBase):
    kind: Literal["location_state_change"]
    location_id: str
    status: str
    trigger_event: str = ""


class FactionStateChange(ChangeBase):
    kind: Literal["faction_state_change"]
    faction_id: str
    status: str
    trigger_event: str = ""


class LocationFeatureChange(ChangeBase):
    """Populate the location_features dimension directly.

    LLMs frequently emit this instead of (or alongside) location_state_change;
    without it the 4th dimension would stay an empty shell after commit.
    """

    kind: Literal["location_feature"]
    location_id: str
    description: str = ""
    environment: list[str] = Field(default_factory=list)


class TimeAdvanceChange(ChangeBase):
    kind: Literal["time_advance"]
    chapter_num: int
    period: str = ""
    elapsed: str = ""
    event: str = ""


class CharacterMoveChange(ChangeBase):
    kind: Literal["character_move"]
    character_id: str
    origin: str = ""
    destination: str


class ItemTransferChange(ChangeBase):
    kind: Literal["item_transfer"]
    item_id: str
    holder: str
    status: str = "active"


class SecretRevealChange(ChangeBase):
    kind: Literal["secret_reveal"]
    secret_id: str
    known_by: list[str] = Field(default_factory=list)
    method: str = ""


class OathConstraintChange(ChangeBase):
    kind: Literal["oath_constraint_change"]
    oath_id: str
    action: Literal["create", "break", "fulfill", "update"]
    conditions: str = ""
    consequence: str = ""
    parties: list[str] = Field(default_factory=list)


class DeadlineConstraintChange(ChangeBase):
    kind: Literal["deadline_constraint_change"]
    deadline_id: str
    action: Literal["create", "update", "trigger", "expire"]
    trigger: str = ""
    due_at: str = ""


Change = Annotated[
    Union[
        CharacterStateChange,
        ConflictProgressChange,
        PlotNodeChange,
        ForeshadowActionChange,
        LocationStateChange,
        FactionStateChange,
        LocationFeatureChange,
        TimeAdvanceChange,
        CharacterMoveChange,
        ItemTransferChange,
        SecretRevealChange,
        OathConstraintChange,
        DeadlineConstraintChange,
    ],
    Field(discriminator="kind"),
]

CHANGE_KINDS: tuple[str, ...] = (
    "character_state_change",
    "conflict_progress",
    "plot_node",
    "foreshadow_action",
    "location_state_change",
    "faction_state_change",
    "location_feature",
    "time_advance",
    "character_move",
    "item_transfer",
    "secret_reveal",
    "oath_constraint_change",
    "deadline_constraint_change",
)


class ChangesDocument(StrictModel):
    changes: list[Change]

    model_config = ConfigDict(extra="forbid", strict=True)


def empty_snapshot() -> FactSnapshot:
    return FactSnapshot()
