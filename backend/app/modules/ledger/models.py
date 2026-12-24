"""Strict Pydantic models for the 15-dimensional fact snapshot and the 12 CHANGES.

Field semantics follow publicly documented design ideas only (clean-room).
No source code from reference repositories is used.
"""

import json
from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, model_validator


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
    locked: bool = False
    locked_at: str | None = None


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


_IGNORED_PLACEHOLDER_VALUES = {
    "",
    "待记录",
    "待补充",
    "待确认",
    "待建立",
    "待建立关系网",
    "暂无",
}
_LEGACY_LIST_DEFAULT_VALUES = {
    "状态完好",
    "暂无已亡核心角色",
    "遵循世界观圣经硬约束",
    "遵循世界观圣经核心硬约束",
}


def _safe_json_loads(raw: Any) -> Any:
    if isinstance(raw, str):
        stripped = raw.strip()
        if stripped.startswith("{") or stripped.startswith("["):
            try:
                return json.loads(stripped)
            except ValueError:
                return raw
    return raw


def _coerce_str_list(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return [str(x).strip() for x in raw if str(x).strip()]
    if isinstance(raw, str) and raw.strip():
        return [raw.strip()]
    return []


def _coerce_relations(raw: Any) -> dict[str, int]:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, int] = {}
    for k, v in raw.items():
        try:
            out[str(k)] = int(v)
        except (TypeError, ValueError):
            continue
    return out


def _sanitize_character_state(data: dict[str, Any], existing: dict[str, Any] | None = None) -> dict[str, Any]:
    merged = {
        "realm": "",
        "abilities": [],
        "psychological": "",
        "relations": {},
        "key_event": "",
    }
    if isinstance(existing, dict):
        merged.update(
            {
                "realm": str(existing.get("realm") or ""),
                "abilities": _coerce_str_list(existing.get("abilities")),
                "psychological": str(existing.get("psychological") or ""),
                "relations": _coerce_relations(existing.get("relations")),
                "key_event": str(existing.get("key_event") or ""),
            }
        )
    if "realm" in data and data["realm"] is not None:
        merged["realm"] = str(data["realm"])
    if "abilities" in data and data["abilities"] is not None:
        merged["abilities"] = _coerce_str_list(data["abilities"])
    if "psychological" in data and data["psychological"] is not None:
        merged["psychological"] = str(data["psychological"])
    if "relations" in data and data["relations"] is not None:
        merged["relations"] = {**merged["relations"], **_coerce_relations(data["relations"])}
    if "key_event" in data and data["key_event"] is not None:
        merged["key_event"] = str(data["key_event"])
    return merged


def _unwrap_nested_timeline_event(data: Any, default_chapter: int = 1) -> dict[str, Any]:
    """Recursively unwrap accidentally nested JSON timeline strings (anti-recursion bug)."""
    cur: Any = data
    period = ""
    elapsed = ""
    event_text = ""
    ch_num = default_chapter

    for _ in range(6):
        if isinstance(cur, str):
            parsed = _safe_json_loads(cur)
            if isinstance(parsed, dict):
                cur = parsed
                continue
            # Also support human-readable '第X章 · period｜elapsed｜event' or 'period｜elapsed｜event'
            cleaned = cur.strip()
            if "｜" in cleaned or "|" in cleaned:
                parts = [p.strip() for p in cleaned.replace("|", "｜").split("｜") if p.strip()]
                if parts:
                    first = parts[0]
                    if first.startswith("第") and "章" in first and "·" in first:
                        first = first.split("·", 1)[1].strip()
                    if len(parts) >= 3:
                        period = period or first
                        elapsed = elapsed or parts[1].removeprefix("历经").strip()
                        event_text = parts[2]
                    elif len(parts) == 2:
                        period = period or first
                        event_text = parts[1]
                    else:
                        event_text = first
            else:
                event_text = cleaned
            break

        if isinstance(cur, dict):
            raw_ch = cur.get("chapter_num")
            if raw_ch is not None:
                try:
                    ch_num = int(raw_ch)
                except (TypeError, ValueError):
                    pass
            cur_period = str(cur.get("period") or "").strip()
            cur_elapsed = str(cur.get("elapsed") or "").strip()
            if cur_period and not period:
                period = cur_period
            if cur_elapsed and not elapsed:
                elapsed = cur_elapsed
            raw_ev = cur.get("event")
            if isinstance(raw_ev, str):
                inner = _safe_json_loads(raw_ev)
                if isinstance(inner, dict):
                    cur = inner
                    continue
                event_text = raw_ev.strip()
            elif isinstance(raw_ev, dict):
                cur = raw_ev
                continue
            else:
                event_text = str(raw_ev or "").strip()
            break
        break

    return {
        "chapter_num": ch_num,
        "period": period,
        "elapsed": elapsed,
        "event": event_text,
    }


def _sanitize_timeline_event(data: dict[str, Any], default_chapter: int = 1) -> dict[str, Any]:
    return _unwrap_nested_timeline_event(data, default_chapter=default_chapter)


def _resolve_protagonist_key(chars: dict[str, dict[str, Any]]) -> str:
    if "主角" in chars:
        return "主角"
    if not chars:
        return "主角"
    for name, cdata in chars.items():
        if not isinstance(cdata, dict):
            continue
        blob = f"{cdata.get('realm', '')} {cdata.get('key_event', '')} {cdata.get('psychological', '')}"
        if any(tok in blob for tok in ("重生", "主角", "面板", "金手指", "系统")):
            return name
    for name, cdata in chars.items():
        if isinstance(cdata, dict) and str(cdata.get("psychological") or "").strip() != "昏迷":
            return name
    return next(iter(chars.keys()))


def _parse_character_entries(text: str) -> dict[str, dict[str, Any]]:
    """Parse legacy serialized '张彪: {...}；陈默: {...}' string back into character_states."""
    result: dict[str, dict[str, Any]] = {}
    for segment in text.replace(";", "；").split("；"):
        seg = segment.strip()
        if not seg or (":" not in seg and "：" not in seg):
            continue
        sep = ":" if ":" in seg else "："
        name, payload = seg.split(sep, 1)
        name = name.strip()
        if not name:
            continue
        parsed = _safe_json_loads(payload.strip())
        if isinstance(parsed, dict):
            result[name] = _sanitize_character_state(parsed)
        else:
            result[name] = _sanitize_character_state({"key_event": str(payload).strip()})
    return result


def normalize_snapshot_facts(
    raw: Any,
    *,
    existing: dict[str, Any] | None = None,
    chapter_num: int = 1,
) -> dict[str, Any]:
    """Normalize dict or legacy frontend list [{key, value}] into a FactSnapshot-shaped dict.

    When `existing` is provided, performs a safe partial merge so untouched structured
    dimensions (such as 01 timeline / 04 character_states) are never wiped.
    """
    base: dict[str, Any] = {}
    if isinstance(existing, dict):
        known_fields = set(FactSnapshot.model_fields.keys())
        for k, v in existing.items():
            if k in known_fields:
                base[k] = json.loads(json.dumps(v, ensure_ascii=False))

    known_fields = set(FactSnapshot.model_fields.keys())
    is_legacy_list = False
    items: list[dict[str, Any]] = []

    if isinstance(raw, dict):
        # Merge any canonical FactSnapshot fields first (partial dict merge, never wiping sibling keys)
        for k, v in raw.items():
            if k not in known_fields:
                continue
            if isinstance(v, dict) and isinstance(base.get(k), dict):
                merged_dim = dict(base[k])
                for entry_key, entry_val in v.items():
                    if (
                        k == "character_states"
                        and isinstance(entry_val, dict)
                        and isinstance(merged_dim.get(entry_key), dict)
                    ):
                        merged_dim[entry_key] = _sanitize_character_state(
                            entry_val, existing=merged_dim[entry_key]
                        )
                    elif isinstance(entry_val, dict) and isinstance(merged_dim.get(entry_key), dict):
                        sub = dict(merged_dim[entry_key])
                        sub.update(entry_val)
                        merged_dim[entry_key] = sub
                    else:
                        merged_dim[entry_key] = entry_val
                base[k] = merged_dim
            elif k == "timeline" and isinstance(v, list):
                events = list(base.get("timeline") or [])
                for ev in v:
                    if isinstance(ev, dict):
                        clean_ev = _sanitize_timeline_event(ev, default_chapter=chapter_num)
                        events = [
                            e
                            for e in events
                            if not (
                                isinstance(e, dict)
                                and e.get("chapter_num") == clean_ev["chapter_num"]
                            )
                        ]
                        events.append(clean_ev)
                base["timeline"] = events
            elif k == "world_hard_constraints" and isinstance(v, list):
                rules = list(base.get("world_hard_constraints") or [])
                seen = {str(r.get("rule") or "") for r in rules if isinstance(r, dict)}
                for r in v:
                    if isinstance(r, dict) and str(r.get("rule") or "").strip():
                        clean_r: dict[str, Any] = {
                            "rule": str(r["rule"]).strip(),
                            "scope": str(r.get("scope") or ""),
                            "locked": bool(r.get("locked", False)),
                            "locked_at": str(r["locked_at"]) if r.get("locked_at") else None,
                        }
                        if clean_r["rule"] not in seen:
                            rules.append(clean_r)
                            seen.add(clean_r["rule"])
                base["world_hard_constraints"] = rules
            else:
                base[k] = v

        # Also support UI-dimension keys in the same or separate partial dict patch
        items = [
            {"key": k, "value": v}
            for k, v in raw.items()
            if k not in known_fields
        ]
        if not items:
            return base
    elif isinstance(raw, list):
        is_legacy_list = True
        items = [it for it in raw if isinstance(it, dict) and it.get("key")]
    else:
        return base

    # Process present_characters first so protagonist resolution sees all characters
    ordered_items = sorted(
        items,
        key=lambda it: 0 if str(it.get("key") or "").strip() == "present_characters" else 1,
    )

    for item in ordered_items:
        key = str(item.get("key") or "").strip()
        val_raw = item.get("value")
        val_str = "" if val_raw is None else str(val_raw).strip()
        if val_str in _IGNORED_PLACEHOLDER_VALUES:
            continue
        if is_legacy_list and val_str in _LEGACY_LIST_DEFAULT_VALUES:
            continue

        if key == "timeline_anchor":
            clean_ev = _unwrap_nested_timeline_event(val_str, default_chapter=chapter_num)
            events = [
                _sanitize_timeline_event(e, default_chapter=chapter_num)
                for e in (base.get("timeline") or [])
                if isinstance(e, dict)
            ]
            # Merge with existing event of the same chapter_num so partial text edits keep period/elapsed
            existing_match = next(
                (e for e in events if e.get("chapter_num") == clean_ev["chapter_num"]),
                None,
            )
            if existing_match is not None:
                merged_ev = {
                    "chapter_num": clean_ev["chapter_num"],
                    "period": clean_ev["period"] or existing_match.get("period", ""),
                    "elapsed": clean_ev["elapsed"] or existing_match.get("elapsed", ""),
                    "event": clean_ev["event"] or existing_match.get("event", ""),
                }
            else:
                merged_ev = clean_ev
            events = [e for e in events if e.get("chapter_num") != merged_ev["chapter_num"]]
            events.append(merged_ev)
            events.sort(key=lambda e: int(e.get("chapter_num") or 0))
            base["timeline"] = events
        elif key == "present_characters":
            parsed_chars = _parse_character_entries(val_str)
            if parsed_chars:
                chars = dict(base.get("character_states") or {})
                for cname, cdata in parsed_chars.items():
                    chars[cname] = _sanitize_character_state(cdata, existing=chars.get(cname))
                base["character_states"] = chars
            else:
                locs = dict(base.get("character_locations") or {})
                prev_loc = locs.get("在场角色") if isinstance(locs.get("在场角色"), dict) else {}
                locs["在场角色"] = {
                    "current": val_str,
                    "origin": str(prev_loc.get("origin") or ""),
                    "destination": str(prev_loc.get("destination") or ""),
                }
                base["character_locations"] = locs
        elif key == "current_location":
            locs = dict(base.get("location_states") or {})
            prev_place = locs.get("当前地点") if isinstance(locs.get("当前地点"), dict) else {}
            locs["当前地点"] = {
                "status": val_str,
                "trigger_event": str(prev_place.get("trigger_event") or ""),
            }
            base["location_states"] = locs
        elif key == "scene_atmosphere":
            feats = dict(base.get("location_features") or {})
            prev_feat = feats.get("环境氛围") if isinstance(feats.get("环境氛围"), dict) else {}
            feats["环境氛围"] = {
                "description": val_str,
                "environment": _coerce_str_list(prev_feat.get("environment")),
            }
            base["location_features"] = feats
        elif key == "previous_chapter_cliffhanger":
            nodes = dict(base.get("plot_nodes") or {})
            prev_node = (
                nodes.get("chapter_end_state")
                if isinstance(nodes.get("chapter_end_state"), dict)
                else {}
            )
            nodes["chapter_end_state"] = {
                "keywords": _coerce_str_list(prev_node.get("keywords")),
                "summary": val_str,
                "characters": _coerce_str_list(prev_node.get("characters")),
                "storyline": str(prev_node.get("storyline") or ""),
            }
            base["plot_nodes"] = nodes
        elif key == "protagonist_power_tier":
            chars = dict(base.get("character_states") or {})
            prot_key = _resolve_protagonist_key(chars)
            chars[prot_key] = _sanitize_character_state(
                {"realm": val_str}, existing=chars.get(prot_key)
            )
            base["character_states"] = chars
        elif key == "protagonist_health_status":
            chars = dict(base.get("character_states") or {})
            prot_key = _resolve_protagonist_key(chars)
            prev_prot = chars.get(prot_key)
            if is_legacy_list and isinstance(prev_prot, dict) and str(prev_prot.get("psychological") or "").strip():
                continue
            chars[prot_key] = _sanitize_character_state(
                {"psychological": val_str}, existing=prev_prot
            )
            base["character_states"] = chars
        elif key == "inventory_items":
            chars = dict(base.get("character_states") or {})
            prot_key = _resolve_protagonist_key(chars)
            items_map = dict(base.get("item_states") or {})
            items_map["核心持有物"] = {"holder": prot_key, "status": val_str}
            base["item_states"] = items_map
        elif key == "resources_assets":
            chars = dict(base.get("character_states") or {})
            prot_key = _resolve_protagonist_key(chars)
            items_map = dict(base.get("item_states") or {})
            items_map["经济与消耗品"] = {"holder": prot_key, "status": val_str}
            base["item_states"] = items_map
        elif key == "character_relationships":
            conflicts = dict(base.get("conflict_progress") or {})
            conflicts["关键人际关系"] = {"status": "open", "progress_event": val_str}
            base["conflict_progress"] = conflicts
        elif key == "faction_standing":
            factions = dict(base.get("faction_states") or {})
            prev_fac = factions.get("阵营与声望") if isinstance(factions.get("阵营与声望"), dict) else {}
            factions["阵营与声望"] = {
                "status": val_str,
                "trigger_event": str(prev_fac.get("trigger_event") or ""),
            }
            base["faction_states"] = factions
        elif key == "character_mortality":
            conflicts = dict(base.get("conflict_progress") or {})
            conflicts["角色生死红线"] = {"status": "active", "progress_event": val_str}
            base["conflict_progress"] = conflicts
        elif key == "active_oaths":
            oaths = dict(base.get("oath_constraints") or {})
            prev_oath = oaths.get("active") if isinstance(oaths.get("active"), dict) else {}
            oaths["active"] = {
                "status": "active",
                "conditions": val_str,
                "consequence": str(prev_oath.get("consequence") or ""),
                "parties": _coerce_str_list(prev_oath.get("parties")),
            }
            base["oath_constraints"] = oaths
        elif key == "world_rules_active":
            rules = list(base.get("world_hard_constraints") or [])
            if not any(isinstance(r, dict) and r.get("rule") == val_str for r in rules):
                rules.append({"rule": val_str, "scope": "ui"})
            base["world_hard_constraints"] = rules
        elif key == "information_asymmetry":
            secrets = dict(base.get("secret_states") or {})
            prev_sec = secrets.get("main_secret") if isinstance(secrets.get("main_secret"), dict) else {}
            secrets["main_secret"] = {
                "known_by": _coerce_str_list(prev_sec.get("known_by")),
                "status": "revealed" if prev_sec.get("status") == "revealed" else "hidden",
                "method": val_str,
            }
            base["secret_states"] = secrets
    return base


_UI_DIMENSION_KEYS = frozenset(
    {
        "timeline_anchor",
        "current_location",
        "scene_atmosphere",
        "present_characters",
        "previous_chapter_cliffhanger",
        "protagonist_power_tier",
        "protagonist_health_status",
        "inventory_items",
        "resources_assets",
        "character_relationships",
        "faction_standing",
        "character_mortality",
        "active_oaths",
        "world_rules_active",
        "information_asymmetry",
    }
)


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

    @model_validator(mode="before")
    @classmethod
    def _coerce_legacy_list(cls, value: Any) -> Any:
        if isinstance(value, list):
            return normalize_snapshot_facts(value)
        if isinstance(value, dict) and value and set(value.keys()).issubset(_UI_DIMENSION_KEYS):
            return normalize_snapshot_facts(value)
        return value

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
