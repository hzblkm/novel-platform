"""SQLAlchemy 2.0 async StateStore backed by PostgreSQL + asyncpg."""

import re
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

_IDENTIFIER = re.compile(r"^[a-z_][a-z0-9_]*$")
_ALLOWED_TABLES = {
    "workspaces",
    "workspace_members",
    "books",
    "chapters",
    "fact_snapshots",
    "open_loops",
    "lore_chunks",
    "workflows",
    "user_api_keys",
    "planning_kits",
    "book_volumes",
    "planning_plugins",
    "trend_style_profiles",
    "pending_confirmations",
    "writing_skills",
}


class SqlStateStore:
    def __init__(self, dsn: str) -> None:
        self.engine: AsyncEngine = create_async_engine(dsn, pool_pre_ping=True)

    async def close(self) -> None:
        await self.engine.dispose()

    async def fetch_one(self, sql: str, params: dict[str, Any] | None = None) -> dict[str, Any] | None:
        # begin() commits on exit; connect() would roll back INSERT ... RETURNING.
        async with self.engine.begin() as conn:
            result = await conn.execute(text(sql), params or {})
            row = result.mappings().first()
            return dict(row) if row else None

    async def fetch_all(self, sql: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        async with self.engine.begin() as conn:
            result = await conn.execute(text(sql), params or {})
            return [dict(row) for row in result.mappings().all()]

    async def execute(self, sql: str, params: dict[str, Any] | None = None) -> int:
        async with self.engine.begin() as conn:
            result = await conn.execute(text(sql), params or {})
            return result.rowcount

    async def update_versioned(
        self,
        table: str,
        row_id: str,
        workspace_id: str,
        expected_version: int,
        values: dict[str, Any],
    ) -> bool:
        if table not in _ALLOWED_TABLES:
            raise ValueError(f"unknown table: {table}")
        for column in values:
            if not _IDENTIFIER.match(column):
                raise ValueError(f"unsafe column name: {column}")
        assignments = ", ".join(f"{column} = :v_{column}" for column in values)
        params: dict[str, Any] = {f"v_{column}": value for column, value in values.items()}
        params.update({"row_id": row_id, "ws": workspace_id, "expected": expected_version})
        sql = (
            f"UPDATE {table} SET {assignments}, version = version + 1 "
            "WHERE id = :row_id AND workspace_id = :ws AND version = :expected"
        )
        return await self.execute(sql, params) == 1
