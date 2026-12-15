"""v1.0.2 one-off: re-reduce chapter 44 real CHANGES into its snapshot.

Uses the previous (chapter 43) snapshot as base so foreshadow history (F3
resolved, F4 open) is preserved. Does not touch chapters.content.
"""

import asyncio
import json
import sys

sys.path.insert(0, ".")
import asyncpg

from app.modules.ledger.models import FactSnapshot
from app.modules.ledger.reducer import apply_changes, parse_changes

BOOK = "00000000-0000-4000-8000-000000000001"
WS = "00000000-0000-4000-8000-000000000001"
WF = "deef6a04-14bc-406e-a8b9-af9421b42136"


async def main() -> None:
    conn = await asyncpg.connect("postgresql://novel:novel_dev_pass@localhost:5432/novel_db")
    try:
        row = await conn.fetchrow(
            "SELECT facts FROM fact_snapshots "
            "WHERE workspace_id=$1 AND book_id=$2 AND chapter_num=$3",
            WS, BOOK, 43,
        )
        raw = row["facts"]
        prev = FactSnapshot.model_validate(json.loads(raw) if isinstance(raw, str) else raw)
        draft = await conn.fetchval(
            "SELECT step_artifacts->'draft'->>0 FROM workflows WHERE id=$1", WF
        )
        if draft is None:
            draft = await conn.fetchval(
                "SELECT step_artifacts->>'draft' FROM workflows WHERE id=$1", WF
            )
        changes = parse_changes(draft)
        snap = apply_changes(prev, changes, chapter_num=44)
        await conn.execute(
            "UPDATE fact_snapshots SET facts=CAST($1 AS jsonb), version=version+1, "
            "updated_at=now() WHERE workspace_id=$2 AND book_id=$3 AND chapter_num=$4",
            snap.model_dump_json(), WS, BOOK, 44,
        )
        print("backfilled changes=", len(changes))
        print("F3=", snap.foreshadowing["F3"].status, "F4=", snap.foreshadowing["F4"].status)
        print("character_states=", len(snap.character_states))
        print("location_features=", [(k, len(v.description), len(v.environment)) for k, v in snap.location_features.items()])
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(main())
