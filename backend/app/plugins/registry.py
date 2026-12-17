"""Workspace-scoped plugin registry backed by `planning_plugins`."""

import json
from typing import Any

from app.core.errors import ConflictError, NotFoundError
from app.plugins.manifest import BUILTIN_PLUGIN_MANIFESTS, PluginManifest
from app.plugins.sandbox import validate_plugin_security
from app.repositories.base import StateStore


def _decode_json(val: Any) -> dict[str, Any]:
    if isinstance(val, dict):
        return dict(val)
    if isinstance(val, str) and val.strip():
        return json.loads(val)
    return {}


def _normalize_row(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(row["id"]),
        "workspace_id": str(row["workspace_id"]),
        "plugin_id": str(row["plugin_id"]),
        "name": str(row["name"]),
        "category": str(row["category"]),
        "plugin_version": str(row["plugin_version"]),
        "execution_type": str(row["execution_type"]),
        "manifest": _decode_json(row.get("manifest")),
        "endpoint_config": _decode_json(row.get("endpoint_config")),
        "is_enabled": bool(row["is_enabled"]),
        "version": int(row.get("version") or 1),
        "created_by": str(row["created_by"]),
        "created_at": row.get("created_at"),
        "updated_at": row.get("updated_at"),
    }


async def seed_builtin_plugins(
    store: StateStore,
    workspace_id: str,
    user_id: str,
) -> None:
    """Idempotently seed built-in Pre-Writing plugins for the workspace."""
    for manifest in BUILTIN_PLUGIN_MANIFESTS:
        validate_plugin_security(manifest)
        await store.execute(
            "INSERT INTO planning_plugins ("
            "workspace_id, plugin_id, name, category, plugin_version, execution_type, "
            "manifest, endpoint_config, is_enabled, created_by"
            ") VALUES ("
            ":ws, :plugin_id, :name, :category, :plugin_version, :execution_type, "
            "CAST(:manifest AS jsonb), CAST(:endpoint_config AS jsonb), true, :uid"
            ") ON CONFLICT (workspace_id, plugin_id) DO NOTHING",
            {
                "ws": workspace_id,
                "plugin_id": manifest.plugin_id,
                "name": manifest.name,
                "category": manifest.category,
                "plugin_version": manifest.version,
                "execution_type": manifest.execution_type,
                "manifest": json.dumps(manifest.model_dump(), ensure_ascii=False),
                "endpoint_config": json.dumps(manifest.endpoint_config, ensure_ascii=False),
                "uid": user_id,
            },
        )


async def list_plugins(
    store: StateStore,
    workspace_id: str,
    user_id: str,
    *,
    category: str | None = None,
    enabled_only: bool = False,
) -> list[dict[str, Any]]:
    """Auto-seed built-in plugins on first access and list workspace plugins."""
    await seed_builtin_plugins(store, workspace_id, user_id)

    clauses = ["workspace_id = :ws"]
    params: dict[str, Any] = {"ws": workspace_id}
    if category:
        clauses.append("category = :category")
        params["category"] = category
    if enabled_only:
        clauses.append("is_enabled = true")

    sql = (
        "SELECT * FROM planning_plugins "
        f"WHERE {' AND '.join(clauses)} "
        "ORDER BY created_at ASC, plugin_id ASC"
    )
    rows = await store.fetch_all(sql, params)
    return [_normalize_row(row) for row in rows]


async def get_plugin(
    store: StateStore,
    workspace_id: str,
    plugin_id: str,
) -> dict[str, Any] | None:
    row = await store.fetch_one(
        "SELECT * FROM planning_plugins WHERE workspace_id = :ws AND plugin_id = :pid",
        {"ws": workspace_id, "pid": plugin_id},
    )
    return _normalize_row(row) if row else None


async def register_plugin(
    store: StateStore,
    workspace_id: str,
    user_id: str,
    manifest: PluginManifest,
    *,
    is_enabled: bool = True,
) -> dict[str, Any]:
    """Register or upgrade a workspace plugin after strict manifest & sandbox validation."""
    validate_plugin_security(manifest)
    manifest_json = json.dumps(manifest.model_dump(), ensure_ascii=False)
    endpoint_json = json.dumps(manifest.endpoint_config, ensure_ascii=False)

    existing = await store.fetch_one(
        "SELECT id, version FROM planning_plugins WHERE workspace_id = :ws AND plugin_id = :pid",
        {"ws": workspace_id, "pid": manifest.plugin_id},
    )
    if existing is None:
        row = await store.fetch_one(
            "INSERT INTO planning_plugins ("
            "workspace_id, plugin_id, name, category, plugin_version, execution_type, "
            "manifest, endpoint_config, is_enabled, created_by"
            ") VALUES ("
            ":ws, :plugin_id, :name, :category, :plugin_version, :execution_type, "
            "CAST(:manifest AS jsonb), CAST(:endpoint_config AS jsonb), :enabled, :uid"
            ") RETURNING *",
            {
                "ws": workspace_id,
                "plugin_id": manifest.plugin_id,
                "name": manifest.name,
                "category": manifest.category,
                "plugin_version": manifest.version,
                "execution_type": manifest.execution_type,
                "manifest": manifest_json,
                "endpoint_config": endpoint_json,
                "enabled": is_enabled,
                "uid": user_id,
            },
        )
        assert row is not None
        return _normalize_row(row)

    expected = int(existing["version"])
    row = await store.fetch_one(
        "UPDATE planning_plugins SET "
        "name = :name, category = :category, plugin_version = :plugin_version, "
        "execution_type = :execution_type, manifest = CAST(:manifest AS jsonb), "
        "endpoint_config = CAST(:endpoint_config AS jsonb), is_enabled = :enabled, "
        "version = version + 1 "
        "WHERE workspace_id = :ws AND plugin_id = :plugin_id AND version = :expected "
        "RETURNING *",
        {
            "ws": workspace_id,
            "plugin_id": manifest.plugin_id,
            "name": manifest.name,
            "category": manifest.category,
            "plugin_version": manifest.version,
            "execution_type": manifest.execution_type,
            "manifest": manifest_json,
            "endpoint_config": endpoint_json,
            "enabled": is_enabled,
            "expected": expected,
        },
    )
    if row is None:
        raise ConflictError("plugin version conflict")
    return _normalize_row(row)


async def update_plugin(
    store: StateStore,
    workspace_id: str,
    user_id: str,
    plugin_id: str,
    *,
    is_enabled: bool | None = None,
    plugin_version: str | None = None,
    endpoint_config: dict[str, Any] | None = None,
    expected_version: int | None = None,
) -> dict[str, Any]:
    """Toggle workspace plugin enablement or lock its version with optimistic locking."""
    await seed_builtin_plugins(store, workspace_id, user_id)
    existing = await store.fetch_one(
        "SELECT * FROM planning_plugins WHERE workspace_id = :ws AND plugin_id = :pid",
        {"ws": workspace_id, "pid": plugin_id},
    )
    if existing is None:
        raise NotFoundError(f"plugin '{plugin_id}' not found")

    current_version = int(existing.get("version") or 1)
    expected = expected_version if expected_version is not None else current_version

    next_enabled = bool(existing["is_enabled"]) if is_enabled is None else bool(is_enabled)
    next_plugin_version = (
        plugin_version.strip()
        if plugin_version is not None and plugin_version.strip()
        else str(existing["plugin_version"])
    )
    current_manifest = _decode_json(existing.get("manifest"))
    next_endpoint = (
        dict(endpoint_config)
        if endpoint_config is not None
        else _decode_json(existing.get("endpoint_config"))
    )

    # Re-validate manifest security whenever version or endpoint_config changes.
    merged_manifest_dict = {
        **current_manifest,
        "plugin_id": str(existing["plugin_id"]),
        "name": str(existing["name"]),
        "category": str(existing["category"]),
        "version": next_plugin_version,
        "execution_type": str(existing["execution_type"]),
        "endpoint_config": next_endpoint,
    }
    validated = PluginManifest.model_validate(merged_manifest_dict)
    validate_plugin_security(validated)

    row = await store.fetch_one(
        "UPDATE planning_plugins SET "
        "is_enabled = :enabled, plugin_version = :plugin_version, "
        "manifest = CAST(:manifest AS jsonb), "
        "endpoint_config = CAST(:endpoint_config AS jsonb), "
        "version = version + 1 "
        "WHERE workspace_id = :ws AND plugin_id = :pid AND version = :expected "
        "RETURNING *",
        {
            "ws": workspace_id,
            "pid": plugin_id,
            "enabled": next_enabled,
            "plugin_version": next_plugin_version,
            "manifest": json.dumps(validated.model_dump(), ensure_ascii=False),
            "endpoint_config": json.dumps(next_endpoint, ensure_ascii=False),
            "expected": expected,
        },
    )
    if row is None:
        raise ConflictError("plugin version conflict")
    return _normalize_row(row)
