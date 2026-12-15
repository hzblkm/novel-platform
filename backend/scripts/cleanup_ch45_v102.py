"""One-off cleanup for the chapter-45 snapshot (no version tag bump).

1. Drop the two empty ``location_features`` shells (``铁门内侧`` /
   ``铁门后窄道``) that the pre-guard reducer materialised.
2. Restore ``conflict_progress['主角×黑风峡内鬼线'].progress_event`` from the
   chapter-44 snapshot, replacing the literal enum ``in_progress``.

Does not touch ``chapters.content`` or any other dimension.
"""

import asyncio
import json
import sys

sys.path.insert(0, ".")
import asyncpg

from app.modules.ledger.models import FactSnapshot

BOOK = "00000000-0000-4000-8000-000000000001"
WS = "00000000-0000-4000-8000-000000000001"
EMPTY_LOCATION_KEYS = ("铁门内侧", "铁门后窄道")
CONFLICT_KEY = "主角×黑风峡内鬼线"
STATUS_WORDS = {"in_progress", "open", "resolved", "active"}


def _dump(value: object) -> dict:
    return value if isinstance(value, dict) else json.loads(value)


async def main() -> None:
    conn = await asyncpg.connect("postgresql://novel:novel_dev_pass@localhost:5432/novel_db")
    try:
        rows = await conn.fetch(
            "SELECT chapter_num, facts FROM fact_snapshots "
            "WHERE workspace_id=$1 AND book_id=$2 AND chapter_num IN (44, 45)",
            WS, BOOK,
        )
        by_ch = {
            r["chapter_num"]: FactSnapshot.model_validate(_dump(r["facts"]))
            for r in rows
        }
        ch44, ch45 = by_ch[44], by_ch[45]

        removed: list[str] = []
        for key in EMPTY_LOCATION_KEYS:
            entry = ch45.location_features.get(key)
            if entry is not None and not entry.description.strip() and not entry.environment:
                del ch45.location_features[key]
                removed.append(key)

        prev_text = ch44.conflict_progress[CONFLICT_KEY].progress_event.strip()
        cur = ch45.conflict_progress[CONFLICT_KEY]
        if not cur.progress_event.strip() or cur.progress_event.strip().lower() in STATUS_WORDS:
            cur.progress_event = prev_text

        await conn.execute(
            "UPDATE fact_snapshots SET facts=CAST($1 AS jsonb), version=version+1, "
            "updated_at=now() WHERE workspace_id=$2 AND book_id=$3 AND chapter_num=$4",
            ch45.model_dump_json(), WS, BOOK, 45,
        )
        print("removed_location_feature_keys=", removed)
        print("remaining_location_features=", sorted(ch45.location_features))
        print("conflict_progress=", ch45.conflict_progress[CONFLICT_KEY].progress_event)
        print("F3=", ch45.foreshadowing["F3"].status, "F4=", ch45.foreshadowing["F4"].status)
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(main())
