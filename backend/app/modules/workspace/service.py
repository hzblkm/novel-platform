import uuid
from typing import Any

from app.core.errors import NotFoundError
from app.repositories.base import StateStore


async def create_workspace(store: StateStore, *, name: str, slug: str, owner_id: str, created_by: str) -> dict[str, Any]:
    row = await store.fetch_one(
        "INSERT INTO workspaces (name, slug, owner_id, created_by) "
        "VALUES (:name, :slug, :owner, :created_by) RETURNING *",
        {"name": name, "slug": slug, "owner": owner_id, "created_by": created_by},
    )
    assert row is not None
    return dict(row)


async def get_workspace(store: StateStore, workspace_id: str) -> dict[str, Any]:
    row = await store.fetch_one("SELECT * FROM workspaces WHERE id = :id", {"id": workspace_id})
    if row is None:
        raise NotFoundError("workspace not found")
    return dict(row)


async def ensure_dev_workspace(store: StateStore, workspace_id: str) -> None:
    """Idempotent bootstrap for the local single-developer mode."""
    await store.execute(
        "INSERT INTO workspaces (id, name, slug, owner_id, created_by) "
        "VALUES (:id, 'dev', 'dev', :uid, :uid) ON CONFLICT (id) DO NOTHING",
        {"id": workspace_id, "uid": str(uuid.UUID(int=1))},
    )
