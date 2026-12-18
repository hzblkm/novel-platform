"""Canonical 15-dimensional FactSnapshot normalization & diff utility.

Prevents false-positive LEDGER_INVARIANT_VIOLATION errors during style rewrites
caused purely by list ordering changes or insignificant whitespace variance.
"""

from __future__ import annotations

import json
from typing import Any

from app.modules.ledger.models import FactSnapshot


def normalize_value(val: Any) -> Any:
    """Recursively normalize strings, dicts, and lists into a canonical comparable form."""
    if isinstance(val, str):
        return " ".join(val.split())
    if isinstance(val, dict):
        normalized_dict: dict[str, Any] = {}
        for key in sorted(val.keys(), key=lambda k: str(k)):
            norm_child = normalize_value(val[key])
            if norm_child in (None, "", [], {}):
                continue
            normalized_dict[str(key)] = norm_child
        return normalized_dict
    if isinstance(val, (list, tuple)):
        normalized_items = [normalize_value(item) for item in val]
        filtered = [item for item in normalized_items if item not in (None, "", [], {})]
        filtered.sort(key=lambda item: json.dumps(item, ensure_ascii=False, sort_keys=True))
        return filtered
    return val


def diff_fact_snapshots(before: FactSnapshot, after: FactSnapshot) -> list[dict[str, Any]]:
    """Return structured differences across all 15 dimensions (``[]`` when invariant holds)."""
    before_dump = before.model_dump(mode="json")
    after_dump = after.model_dump(mode="json")
    diffs: list[dict[str, Any]] = []

    for dim in FactSnapshot.model_fields:
        b_norm = normalize_value(before_dump.get(dim))
        a_norm = normalize_value(after_dump.get(dim))
        if b_norm == a_norm:
            continue

        if isinstance(b_norm, dict) and isinstance(a_norm, dict):
            all_keys = sorted(set(b_norm.keys()) | set(a_norm.keys()))
            for key in all_keys:
                b_entry = b_norm.get(key)
                a_entry = a_norm.get(key)
                if b_entry != a_entry:
                    diffs.append(
                        {
                            "dimension": dim,
                            "key": key,
                            "before": b_entry,
                            "after": a_entry,
                        }
                    )
        else:
            diffs.append(
                {
                    "dimension": dim,
                    "key": "*",
                    "before": b_norm,
                    "after": a_norm,
                }
            )

    return diffs
