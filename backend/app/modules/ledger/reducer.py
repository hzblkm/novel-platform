"""CHANGES parser and deterministic reducer (clean-room design)."""

import json
import re
from dataclasses import dataclass
from typing import Any

# LLMs often append a human label to an entity code, e.g.
# "接应腔室（L16·新）" vs "接应腔室（L16）".  Normalise these to the canonical
# code so location_state_change and location_feature merge into one entry.
_CODE_IN_LABEL = re.compile(r"\b([A-Z]{1,3}\d{1,4})\b")
_ENTITY_PREFIXES = ("C", "F", "L", "N", "K", "S", "D", "ITEM", "FAC", "O")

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
    "location_feature": "location_feature",
    "地点特征": "location_feature",
    "place_feature": "location_feature",
    "地点": "location_feature",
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

# Status enum words that must never leak into free-text progression fields.
# LLMs sometimes emit {"kind":"conflict_progress","status":"in_progress"} with
# no narrative; storing that literal would clobber the previous chapter's text.
_STATUS_WORDS = frozenset(
    {
        "in_progress",
        "open",
        "resolved",
        "active",
        "pending",
        "closed",
        "completed",
        "changed",
        "hidden",
        "revealed",
        "abandoned",
        "done",
        "failed",
        "ongoing",
        "progress",
        "progressed",
    }
)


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
    if value is None:
        return default
    if isinstance(value, dict):
        before = str(value.get("before") or "").strip()
        after = str(value.get("after") or "").strip()
        if before and after:
            return f"{before} → {after}"
        if after or before:
            return after or before
        for k in ("summary", "description", "event", "status", "method", "text"):
            if value.get(k):
                return str(value[k]).strip()
    return str(value)


def _pick(item: dict[str, Any], *names: str, default: Any = None) -> Any:
    """Return the first present, non-empty value among ``names``.

    Real LLM CHANGES use many surface spellings for the same contract field
    (e.g. ``target``/``character`` for ``character_id``, ``after``/``note`` for
    ``psychological``).  Centralising alias resolution keeps the reducer
    strict on output while tolerant on input.
    """
    for name in names:
        value = item.get(name)
        if value is None or value == "" or value == [] or value == {}:
            continue
        return value
    return default


def _as_str_list(value: Any) -> list[str]:
    """Coerce a string / list / None into a clean list of non-empty strings."""
    if value is None:
        return []
    if isinstance(value, str):
        return [value.strip()] if value.strip() else []
    if isinstance(value, (list, tuple)):
        return [str(x).strip() for x in value if str(x).strip()]
    return [str(value)]


def _canonical_id(value: str, fallback: str) -> str:
    """Collapse '接应腔室（L16·新）' → 'L16' while preserving plain labels.

    Only extracts a code that is already embedded in the label; a bare
    descriptive name (no embedded code) is kept verbatim so no identity is lost.
    """
    if not value:
        return fallback
    match = _CODE_IN_LABEL.search(value)
    if match and match.group(1).startswith(_ENTITY_PREFIXES):
        return match.group(1)
    return value


def _normalise_change(item: Any, index: int) -> dict[str, Any]:
    if not isinstance(item, dict):
        raise ChangeParseError(f"CHANGES[{index}] is not an object")
    raw_kind = item.get("kind") or item.get("type") or ""
    kind = _KIND_ALIASES.get(str(raw_kind).strip().lower(), str(raw_kind).strip().lower())
    if kind not in CHANGE_KINDS:
        kind = "plot_node"
    # Identity aliases: LLMs use target/character/location/item/conflict/content
    # instead of the strict *_id contract fields.
    key = _as_str(_pick(item, "key", "id", "character_id", "target", "character",
                        "location_id", "location", "item_id", "item", "conflict_id",
                        "conflict", "secret_id", "foreshadow_id", "node_id", "oath_id",
                        "deadline_id", default=""))
    # Free-form payload aliases. ``after`` and ``content`` carry real semantics
    # for character_state_change / secret_reveal respectively.
    text = _as_str(_pick(item, "change", "summary", "status", "after", "content", "note",
                         "event", default=""))

    if kind == "foreshadow_action":
        action = _as_str(_pick(item, "action", default=""))
        action = action if action in _VALID_ACTIONS else _action_from_text(text)
        return {
            "kind": kind,
            "foreshadow_id": key or f"F{index + 1}",
            "action": action,
            "tier": _as_str(item.get("tier")),
            "note": text,
        }
    if kind == "item_transfer":
        # "from"/"to" are descriptive in LLM output; fold them into holder so
        # item_states still records a concrete holder instead of a placeholder.
        holder = _as_str(_pick(item, "holder", "to", default=""))
        return {
            "kind": kind,
            "item_id": key or f"ITEM{index + 1}",
            "holder": holder or "主角",
            "status": _as_str(item.get("status"), "active"),
        }
    if kind == "character_state_change":
        before = _as_str(_pick(item, "before", default=""))
        after = _as_str(_pick(item, "after", default=""))
        note = _as_str(_pick(item, "note", "change", "summary", default=""))
        # key_event: before → after arrow, so the transition itself is preserved.
        key_event = _as_str(item.get("key_event"))
        if not key_event and (before or after):
            key_event = f"{before} → {after}".strip(" →") if before and after else (after or before)
        psychological = _as_str(item.get("psychological"))
        if not psychological:
            psychological = note or after
        return {
            "kind": kind,
            "character_id": key or f"C{index + 1}",
            "realm": item.get("realm"),
            "added_abilities": _as_str_list(_pick(item, "added_abilities", "abilities", default=[])),
            "lost_abilities": _as_str_list(item.get("lost_abilities")),
            "psychological": psychological or None,
            "key_event": key_event or None,
            "relations": item.get("relations") or {},
        }
    if kind == "conflict_progress":
        # ``status`` is a state enum, never a progression narrative.  Prefer
        # explicit narrative keys and drop bare enum words so a status-only
        # CHANGES item cannot overwrite the previous chapter's progress_event.
        progress = _as_str(
            _pick(item, "progress_event", "change", "summary", "after", "note", "event", default="")
        )
        if not progress and text and text.strip().lower() not in _STATUS_WORDS:
            progress = text
        if progress.strip().lower() in _STATUS_WORDS:
            progress = ""
        return {
            "kind": kind,
            "conflict_id": key or f"K{index + 1}",
            "status": _as_str(item.get("status"), "in_progress"),
            "progress_event": progress,
        }
    if kind == "plot_node":
        return {
            "kind": kind,
            "node_id": key or f"N{index + 1}",
            "keywords": _as_str_list(item.get("keywords")),
            "summary": text,
            "characters": _as_str_list(item.get("characters")),
            "storyline": _as_str(item.get("storyline")),
        }
    if kind == "location_state_change":
        return {
            "kind": kind,
            "location_id": _canonical_id(key, f"L{index + 1}"),
            "status": _as_str(item.get("status"), "changed"),
            "trigger_event": text,
        }
    if kind == "location_feature":
        environment = _pick(item, "environment", default=[])
        if isinstance(environment, str):
            environment = [environment]
        return {
            "kind": kind,
            "location_id": _canonical_id(key, f"L{index + 1}"),
            "description": _as_str(_pick(item, "description", "detail", default="")),
            "environment": _as_str_list(environment),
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
            chapter_num = int(item.get("chapter_num", item.get("chapter", 1)))
        except (TypeError, ValueError):
            chapter_num = 1
        # from/to → elapsed/period when the strict fields are absent.
        period = _as_str(_pick(item, "period", "to", default=""))
        elapsed = _as_str(_pick(item, "elapsed", "from", default=""))
        return {
            "kind": kind,
            "chapter_num": chapter_num,
            "period": period,
            "elapsed": elapsed,
            "event": text,
        }
    if kind == "character_move":
        destination = _as_str(_pick(item, "destination", "current", default=""))
        return {
            "kind": kind,
            "character_id": key or f"C{index + 1}",
            "origin": _as_str(_pick(item, "origin", default="")),
            "destination": destination or text,
        }
    if kind == "secret_reveal":
        return {
            "kind": kind,
            "secret_id": key or f"S{index + 1}",
            "known_by": _as_str_list(_pick(item, "known_by", default=[])),
            "method": text,
        }
    if kind == "oath_constraint_change":
        action = _as_str(_pick(item, "action", default=""))
        action = action if action in _VALID_OATH_ACTIONS else "update"
        return {
            "kind": kind,
            "oath_id": key or f"O{index + 1}",
            "action": action,
            "conditions": text,
            "consequence": _as_str(item.get("consequence")),
            "parties": _as_str_list(item.get("parties")),
        }
    # deadline_constraint_change
    action = _as_str(_pick(item, "action", default=""))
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


_CN_NUM_MAP: dict[str, int] = {
    "零": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4,
    "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10,
}


def _parse_cn_or_arabic_number(token: str) -> float | None:
    s = token.strip()
    if not s:
        return None
    if re.fullmatch(r"\d+(?:\.\d+)?", s):
        return float(s)
    if s == "半":
        return 0.5
    if s in _CN_NUM_MAP:
        return float(_CN_NUM_MAP[s])
    if "十" in s:
        left, _, right = s.partition("十")
        tens = _CN_NUM_MAP.get(left, 1) if left else 1
        ones = _CN_NUM_MAP.get(right, 0) if right else 0
        return float(tens * 10 + ones)
    return None


def parse_duration_hours(text: str) -> float | None:
    """Parse Chinese/numeric duration like '71小时42分', '约三小时', '2天', '半小时', '71:41:59' into hours."""
    raw = (text or "").strip()
    if not raw:
        return None
    # HH:MM:SS or HH:MM countdown clock
    m_clock = re.search(r"(\d{1,3}):(\d{2})(?::(\d{2}))?", raw)
    if m_clock and not re.search(r"(?:清晨|上午|下午|晚上|点|时)\s*" + re.escape(m_clock.group(0)), raw):
        h = int(m_clock.group(1))
        mins = int(m_clock.group(2))
        secs = int(m_clock.group(3) or 0)
        if h >= 24 or "倒计时" in raw or "剩余" in raw:
            return round(h + mins / 60.0 + secs / 3600.0, 2)

    total_hours = 0.0
    matched_any = False

    for m in re.finditer(r"(\d+(?:\.\d+)?|[一二两三四五六七八九十半]+)\s*(?:个)?\s*(天|日|小时|时辰|分钟|分)", raw):
        val = _parse_cn_or_arabic_number(m.group(1))
        unit = m.group(2)
        if val is None:
            continue
        matched_any = True
        if unit in {"天", "日"}:
            total_hours += val * 24.0
        elif unit == "时辰":
            total_hours += val * 2.0
        elif unit == "小时":
            total_hours += val
        elif unit in {"分钟", "分"}:
            total_hours += val / 60.0

    if not matched_any:
        if "半小时" in raw or "半个小时" in raw:
            return 0.5
        if "半天" in raw:
            return 12.0
        if "一夜" in raw or "一晚" in raw:
            return 8.0
        return None
    return round(total_hours, 2)


def format_remaining_hours(hours: float) -> str:
    if hours <= 0:
        return "已到期"
    total_mins = int(round(hours * 60))
    h, m = divmod(total_mins, 60)
    if h >= 48 and m == 0 and h % 24 == 0:
        return f"剩余 {h // 24} 天"
    if m == 0:
        return f"剩余 {h} 小时"
    return f"剩余 {h} 小时 {m} 分"


@dataclass(frozen=True)
class LockedViolation:
    entity_id: str
    dimension: str
    change_kind: str
    ledger_path: str
    truth: Any
    proposed: dict[str, Any]
    message: str


_DIMENSION_CODE_MAP: dict[str, str] = {
    "timeline": "dim:01",
    "location_states": "dim:02",
    "location_features": "dim:03",
    "character_locations": "dim:04",
    "plot_nodes": "dim:05",
    "character_states": "dim:06",
    "item_states": "dim:08",
    "conflict_progress": "dim:10",
    "faction_states": "dim:11",
    "oath_constraints": "dim:13",
    "world_hard_constraints": "dim:14",
    "secret_states": "dim:15",
    "foreshadowing": "foreshadowing",
    "deadline_constraints": "deadline_constraints",
}


def _extract_locked_set(
    data: dict[str, Any], locked_keys: set[str] | dict[str, Any] | None
) -> set[str]:
    result: set[str] = set()
    if isinstance(locked_keys, dict):
        for k, v in locked_keys.items():
            if v is True or (isinstance(v, dict) and v.get("locked", False)):
                result.add(str(k).strip())
    elif locked_keys:
        for k in locked_keys:
            clean = str(k).strip()
            if clean:
                result.add(clean)
    # Also respect locked flags directly on world_hard_constraints items
    for hc in data.get("world_hard_constraints") or []:
        if isinstance(hc, dict) and hc.get("locked"):
            rule = str(hc.get("rule") or "").strip()
            if rule:
                result.add(f"rule:{rule}")
    return result


def _is_entity_locked(
    locked: set[str], dimension: str, entity_id: str | None = None
) -> bool:
    if not locked:
        return False
    dim_code = _DIMENSION_CODE_MAP.get(dimension, dimension)
    if dimension in locked or dim_code in locked:
        return True
    if entity_id:
        eid = str(entity_id).strip()
        if eid in locked or f"entity:{eid}" in locked or f"{dimension}:{eid}" in locked:
            return True
    return False


def reconcile_deadlines_with_timeline(
    data: dict[str, Any],
    *,
    elapsed_hours: float | None,
    explicitly_updated_ids: set[str],
    locked_keys: set[str] | None = None,
) -> None:
    """Deterministically advance active countdowns on time_advance and close resolved items."""
    deadlines = data.get("deadline_constraints")
    if not isinstance(deadlines, dict) or not deadlines:
        return
    locked = locked_keys or set()

    resolved_keys: set[str] = set()
    for cid, cval in (data.get("conflict_progress") or {}).items():
        if isinstance(cval, dict) and str(cval.get("status") or "").lower() in {"resolved", "closed", "completed", "abandoned"}:
            resolved_keys.add(str(cid))
    for fid, fval in (data.get("foreshadowing") or {}).items():
        if isinstance(fval, dict) and str(fval.get("status") or "").lower() in {"resolved", "abandoned"}:
            resolved_keys.add(str(fid))

    for did, entry in list(deadlines.items()):
        if not isinstance(entry, dict):
            continue
        if _is_entity_locked(locked, "deadline_constraints", did):
            continue
        if str(entry.get("status") or "active") != "active":
            continue
        # 1) Auto-close if an associated conflict or foreshadow has already resolved
        trigger_txt = str(entry.get("trigger") or "")
        due_txt = str(entry.get("due_at") or "")
        if any(rk and (rk in did or did in rk or rk in trigger_txt) for rk in resolved_keys):
            entry["status"] = "expired"
            entry["overdue"] = False
            entry["due_at"] = "已完结"
            continue

        # 2) Auto-decrement remaining countdown when elapsed_hours > 0 and LLM didn't manually update it
        if elapsed_hours and elapsed_hours > 0 and did not in explicitly_updated_ids:
            rem = parse_duration_hours(due_txt) or parse_duration_hours(trigger_txt)
            if rem is not None:
                next_rem = round(rem - elapsed_hours, 2)
                if next_rem <= 0:
                    entry["status"] = "expired"
                    entry["overdue"] = True
                    entry["due_at"] = "已到期"
                else:
                    entry["due_at"] = format_remaining_hours(next_rem)


_PRELOAD_PCT_RE = re.compile(r"(预载进度\s*)(\d+(?:\.\d+)?)\s*%")
_TIDE_COUNTDOWN_RE = re.compile(
    r"倒计时\s*(?:约\s*)?(\d{1,4}:\d{2}(?::\d{2})?|\d+(?:\.\d+)?\s*小时)"
)
_MONTH_DAY_RE = re.compile(r"(\d{1,2})月(\d{1,2})日")


def _enforce_monotonic_preload(prev_realm: str, next_realm: str) -> str:
    """Keep `预载进度 XX%` monotonically non-decreasing across chapter merges."""
    m_prev = _PRELOAD_PCT_RE.search(prev_realm or "")
    m_next = _PRELOAD_PCT_RE.search(next_realm or "")
    if not m_prev or not m_next:
        return next_realm
    prev_val = float(m_prev.group(2))
    next_val = float(m_next.group(2))
    if next_val >= prev_val:
        return next_realm
    fmt_val = str(int(prev_val)) if prev_val.is_integer() else f"{prev_val:g}"
    return (
        next_realm[: m_next.start()]
        + f"{m_next.group(1)}{fmt_val}%"
        + next_realm[m_next.end() :]
    )


def _extract_latest_month_day(text: str) -> tuple[int, int] | None:
    matches = _MONTH_DAY_RE.findall(text or "")
    if not matches:
        return None
    m, d = matches[-1]
    return int(m), int(d)


def reconcile_oaths_and_tide_countdown(
    data: dict[str, Any],
    *,
    body_text: str = "",
    locked_keys: set[str] | None = None,
) -> None:
    """Sync spirit-tide countdown in oath_constraints and prune expired past-date items."""
    oaths = data.get("oath_constraints")
    deadlines = data.get("deadline_constraints")
    locked = locked_keys or set()

    # Determine latest story date from timeline[-1] or body_text
    latest_date: tuple[int, int] | None = None
    tl_list = data.get("timeline") or []
    if tl_list:
        last_tl = tl_list[-1]
        tl_blob = f"{last_tl.get('period', '')} {last_tl.get('event', '')}"
        latest_date = _extract_latest_month_day(tl_blob)
    if latest_date is None and body_text:
        latest_date = _extract_latest_month_day(body_text)

    # Extract latest countdown token from body_text (or timeline[-1] event)
    latest_cd: str | None = None
    if body_text:
        m_cd = _TIDE_COUNTDOWN_RE.search(body_text)
        if m_cd:
            latest_cd = m_cd.group(1).strip()
    if latest_cd is None and tl_list:
        last_tl = tl_list[-1]
        m_cd = _TIDE_COUNTDOWN_RE.search(f"{last_tl.get('period', '')} {last_tl.get('event', '')}")
        if m_cd:
            latest_cd = m_cd.group(1).strip()

    if isinstance(oaths, dict):
        for oath_id, entry in oaths.items():
            if not isinstance(entry, dict):
                continue
            if _is_entity_locked(locked, "oath_constraints", oath_id):
                continue
            cond = str(entry.get("conditions") or "").strip()
            if not cond:
                continue
            # Split multi-clause oath text by Chinese semicolon
            clauses = [c.strip() for c in re.split(r"[；;]+", cond) if c.strip()]
            kept: list[str] = []
            for clause in clauses:
                # 1) Prune clauses tied to an earlier calendar date than latest_date
                if latest_date is not None and "灵气潮汐" not in clause:
                    c_date = _extract_latest_month_day(clause)
                    if c_date is not None and c_date < latest_date:
                        continue
                # 2) Sync spirit-tide countdown with latest value
                if "灵气潮汐" in clause and latest_cd:
                    if _TIDE_COUNTDOWN_RE.search(clause):
                        clause = _TIDE_COUNTDOWN_RE.sub(f"倒计时{latest_cd}", clause)
                    else:
                        clause = f"{clause}（倒计时{latest_cd}）"
                kept.append(clause)
            entry["conditions"] = "；".join(kept)

    if isinstance(deadlines, dict) and latest_date is not None:
        for dl_id, entry in deadlines.items():
            if not isinstance(entry, dict):
                continue
            if _is_entity_locked(locked, "deadline_constraints", dl_id):
                continue
            if str(entry.get("status") or "active") != "active":
                continue
            blob = f"{entry.get('trigger', '')} {entry.get('due_at', '')}"
            d_date = _extract_latest_month_day(blob)
            if d_date is not None and d_date < latest_date and "灵气潮汐" not in blob:
                entry["status"] = "expired"
                entry["overdue"] = False
                entry["due_at"] = "已过期"


def _target_for_change(change: Change) -> tuple[str, str]:
    kind = change.kind
    if kind == "character_state_change":
        return "character_states", change.character_id
    if kind == "character_move":
        return "character_locations", change.character_id
    if kind == "conflict_progress":
        return "conflict_progress", change.conflict_id
    if kind == "plot_node":
        return "plot_nodes", change.node_id
    if kind == "foreshadow_action":
        return "foreshadowing", change.foreshadow_id
    if kind == "location_state_change":
        return "location_states", change.location_id
    if kind == "location_feature":
        return "location_features", change.location_id
    if kind == "faction_state_change":
        return "faction_states", change.faction_id
    if kind == "time_advance":
        return "timeline", f"ch:{change.chapter_num}"
    if kind == "item_transfer":
        return "item_states", change.item_id
    if kind == "secret_reveal":
        return "secret_states", change.secret_id
    if kind == "oath_constraint_change":
        return "oath_constraints", change.oath_id
    return "deadline_constraints", change.deadline_id


def apply_changes_with_guards(
    prev: FactSnapshot,
    changes: list[Change],
    *,
    chapter_num: int = 1,
    locked_keys: set[str] | dict[str, Any] | None = None,
) -> tuple[FactSnapshot, list[LockedViolation]]:
    """Deterministically reduce CHANGES while never overwriting locked entities."""
    data = prev.model_dump(mode="json")
    locked = _extract_locked_set(data, locked_keys)
    violations: list[LockedViolation] = []
    elapsed_hours_total = 0.0
    explicitly_updated_deadlines: set[str] = set()

    for change in changes:
        kind = change.kind
        dim_name, target_id = _target_for_change(change)
        is_dim_locked = (
            _is_entity_locked(locked, "timeline", None)
            if kind == "time_advance"
            else _is_entity_locked(locked, dim_name, target_id)
        )
        if is_dim_locked:
            dim_val = data.get(dim_name)
            current_truth = dim_val.get(target_id) if isinstance(dim_val, dict) else dim_val
            ledger_path = (
                f"{_DIMENSION_CODE_MAP.get(dim_name, dim_name)}:{target_id}"
                if kind != "time_advance"
                else _DIMENSION_CODE_MAP["timeline"]
            )
            violations.append(
                LockedViolation(
                    entity_id=target_id,
                    dimension=dim_name,
                    change_kind=kind,
                    ledger_path=ledger_path,
                    truth=current_truth,
                    proposed=change.model_dump(mode="json"),
                    message=f"锁定实体保护：禁止自动覆盖已锁定的「{target_id}」（{dim_name} / {kind}）",
                )
            )
            continue

        if kind == "character_state_change":
            state = data["character_states"].setdefault(
                change.character_id, CharacterState().model_dump()
            )
            if change.realm is not None:
                state["realm"] = _enforce_monotonic_preload(
                    str(state.get("realm") or ""),
                    change.realm,
                )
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
            existing = data["conflict_progress"].get(change.conflict_id) or {}
            progress = (change.progress_event or "").strip()
            if not progress or progress.lower() in _STATUS_WORDS:
                # Preserve the previous chapter's narrative instead of
                # clobbering it with a bare status literal.
                progress = existing.get("progress_event", "")
            data["conflict_progress"][change.conflict_id] = Conflict(
                status=change.status, progress_event=progress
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

        elif kind == "location_feature":
            description = (change.description or "").strip()
            environment = [item for item in change.environment if item.strip()]
            if not description and not environment:
                # Never materialise an empty shell or touch existing values.
                continue
            features = data["location_features"].setdefault(
                change.location_id, PlaceFeatures().model_dump()
            )
            if description:
                features["description"] = description
            if environment:
                # Merge instead of overwrite so multiple mentions accumulate.
                features["environment"] = sorted(
                    set(features.get("environment", [])) | set(environment)
                )

        elif kind == "faction_state_change":
            data["faction_states"][change.faction_id] = FactionState(
                status=change.status, trigger_event=change.trigger_event
            ).model_dump()

        elif kind == "time_advance":
            max_existing_ch = max(
                (int(t.get("chapter_num") or 0) for t in data["timeline"] if isinstance(t, dict)),
                default=0,
            )
            incoming_ch = int(change.chapter_num or 0)
            # Never allow timeline anchor to regress to an earlier chapter number.
            if max_existing_ch > 0 and incoming_ch < max_existing_ch:
                continue
            data["timeline"].append(
                TimelineEvent(
                    chapter_num=change.chapter_num,
                    period=change.period,
                    elapsed=change.elapsed,
                    event=change.event,
                ).model_dump()
            )
            parsed_elapsed = parse_duration_hours(change.elapsed)
            if parsed_elapsed and parsed_elapsed > 0:
                elapsed_hours_total += parsed_elapsed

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
            explicitly_updated_deadlines.add(change.deadline_id)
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

    # Deterministic timeline -> deadline countdown synchronization & stale cleanup
    reconcile_deadlines_with_timeline(
        data,
        elapsed_hours=elapsed_hours_total if elapsed_hours_total > 0 else None,
        explicitly_updated_ids=explicitly_updated_deadlines,
        locked_keys=locked,
    )
    reconcile_oaths_and_tide_countdown(data, locked_keys=locked)

    # Ensure every dimension has a well-typed shape even when untouched.
    data.setdefault("character_appearances", {})
    data.setdefault("world_hard_constraints", [])
    for key, value in data["character_appearances"].items():
        data["character_appearances"][key] = CharacterAppearance.model_validate(value).model_dump()
    data["world_hard_constraints"] = [
        HardConstraint.model_validate(value).model_dump()
        for value in data["world_hard_constraints"]
    ]
    return FactSnapshot.model_validate(data), violations


def apply_changes(
    prev: FactSnapshot,
    changes: list[Change],
    *,
    chapter_num: int = 1,
    locked_keys: set[str] | dict[str, Any] | None = None,
) -> FactSnapshot:
    """Deterministically reduce CHANGES into the next 15-dimensional snapshot."""
    snapshot, _ = apply_changes_with_guards(
        prev, changes, chapter_num=chapter_num, locked_keys=locked_keys
    )
    return snapshot
