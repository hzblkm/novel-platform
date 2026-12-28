"""BYOK LLM settings & AES-256-GCM encrypted key management endpoints.

Plaintext API keys are encrypted immediately via AES-256-GCM before persisting
to `user_api_keys` and are NEVER returned by any API endpoint.
"""

from datetime import datetime, timezone
import json
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.deps import StoreDep, TenantDep
from app.core.errors import ApiError
from app.core.security import encrypt_secret
from app.modules.llm_gateway.routing import (
    MAX_MODEL_PROFILES,
    TASK_TYPES,
    get_raw_profiles,
    get_raw_task_routing,
    is_masked_key,
    mask_api_key,
    normalize_profile_id,
    normalize_task_routing,
    sanitize_profiles_for_response,
)
from app.schemas.api import ByokSettingsResponse, ByokSettingsUpdate

router = APIRouter(prefix="/api/v1", tags=["settings"])


def _mask_api_key(raw_key: str) -> str:
    trimmed = raw_key.strip()
    if len(trimmed) <= 4:
        return "sk-****"
    prefix = "sk-" if trimmed.startswith("sk-") else f"{trimmed[:2]}-"
    return f"{prefix}****{trimmed[-4:]}"


async def _load_ws_settings(store: Any, workspace_id: str) -> dict[str, Any]:
    row = await store.fetch_one(
        "SELECT settings FROM workspaces WHERE id = :ws",
        {"ws": workspace_id},
    )
    if row is None:
        return {}
    raw = row["settings"]
    if isinstance(raw, str):
        return json.loads(raw)
    return dict(raw or {})


async def _save_ws_settings(store: Any, workspace_id: str, settings: dict[str, Any]) -> None:
    await store.execute(
        "UPDATE workspaces SET settings = CAST(:settings AS jsonb), version = version + 1 "
        "WHERE id = :ws",
        {"ws": workspace_id, "settings": json.dumps(settings, ensure_ascii=False)},
    )


@router.get("/settings/byok", response_model=ByokSettingsResponse)
async def get_byok_settings(store: StoreDep, tenant: TenantDep) -> ByokSettingsResponse:
    ws_settings = await _load_ws_settings(store, tenant.workspace_id)
    byok = dict(ws_settings.get("byok") or {})

    key_row = await store.fetch_one(
        "SELECT id, updated_at FROM user_api_keys "
        "WHERE workspace_id = :ws AND user_id = :uid AND is_active = true "
        "ORDER BY updated_at DESC LIMIT 1",
        {"ws": tenant.workspace_id, "uid": tenant.user_id},
    )
    has_key = key_row is not None
    masked = byok.get("masked_key") if has_key else None
    if has_key and not masked:
        masked = "sk-****"

    cfg = get_settings()
    return ByokSettingsResponse(
        provider=str(byok.get("provider") or "openai"),
        model=str(byok.get("model") or cfg.default_llm_model),
        base_url=str(byok.get("base_url") or cfg.default_llm_base_url or ""),
        has_key=has_key,
        masked_key=masked,
        updated_at=str(byok.get("updated_at") or (key_row["updated_at"].isoformat() if key_row else "")) or None,
    )


@router.put("/settings/byok", response_model=ByokSettingsResponse)
async def save_byok_settings(
    payload: ByokSettingsUpdate, store: StoreDep, tenant: TenantDep
) -> ByokSettingsResponse:
    ws_settings = await _load_ws_settings(store, tenant.workspace_id)
    prev = dict(ws_settings.get("byok") or {})
    now_iso = datetime.now(timezone.utc).isoformat()

    raw_key = (payload.api_key or "").strip()
    masked_key = prev.get("masked_key")

    if raw_key:
        ciphertext, nonce = encrypt_secret(raw_key)
        masked_key = _mask_api_key(raw_key)
        await store.execute(
            "INSERT INTO user_api_keys (workspace_id, user_id, provider, key_name, encrypted_key, nonce, is_active, created_by) "
            "VALUES (:ws, :uid, 'default', 'default', :enc, :nonce, true, :uid) "
            "ON CONFLICT (workspace_id, user_id, provider, key_name) DO UPDATE SET "
            "encrypted_key = EXCLUDED.encrypted_key, nonce = EXCLUDED.nonce, is_active = true, "
            "version = user_api_keys.version + 1, updated_at = now()",
            {
                "ws": tenant.workspace_id,
                "uid": tenant.user_id,
                "enc": ciphertext,
                "nonce": nonce,
            },
        )

    key_row = await store.fetch_one(
        "SELECT id FROM user_api_keys "
        "WHERE workspace_id = :ws AND user_id = :uid AND is_active = true LIMIT 1",
        {"ws": tenant.workspace_id, "uid": tenant.user_id},
    )
    has_key = key_row is not None

    next_byok = {
        "provider": payload.provider,
        "model": payload.model,
        "base_url": payload.base_url.strip(),
        "masked_key": masked_key if has_key else None,
        "updated_at": now_iso if raw_key else prev.get("updated_at") or now_iso,
    }
    ws_settings["byok"] = next_byok
    await _save_ws_settings(store, tenant.workspace_id, ws_settings)

    return ByokSettingsResponse(
        provider=next_byok["provider"],
        model=next_byok["model"],
        base_url=next_byok["base_url"],
        has_key=has_key,
        masked_key=next_byok["masked_key"],
        updated_at=next_byok["updated_at"],
    )


@router.delete("/settings/byok/key", response_model=ByokSettingsResponse)
async def clear_byok_key(store: StoreDep, tenant: TenantDep) -> ByokSettingsResponse:
    await store.execute(
        "UPDATE user_api_keys SET is_active = false, version = version + 1 "
        "WHERE workspace_id = :ws AND user_id = :uid AND is_active = true",
        {"ws": tenant.workspace_id, "uid": tenant.user_id},
    )
    ws_settings = await _load_ws_settings(store, tenant.workspace_id)
    prev = dict(ws_settings.get("byok") or {})
    prev["masked_key"] = None
    prev["updated_at"] = None
    ws_settings["byok"] = prev
    await _save_ws_settings(store, tenant.workspace_id, ws_settings)

    cfg = get_settings()
    return ByokSettingsResponse(
        provider=str(prev.get("provider") or "openai"),
        model=str(prev.get("model") or cfg.default_llm_model),
        base_url=str(prev.get("base_url") or cfg.default_llm_base_url or ""),
        has_key=False,
        masked_key=None,
        updated_at=None,
    )


class ModelProfileInput(BaseModel):
    id: str | None = None
    name: str = Field(..., min_length=1, max_length=80)
    model: str = Field(..., min_length=1, max_length=160)
    base_url: str | None = None
    api_key: str | None = None
    inherit_default: bool = True


class ModelRoutingUpdateRequest(BaseModel):
    model_profiles: list[ModelProfileInput] = Field(default_factory=list)
    task_routing: dict[str, str | None] = Field(default_factory=dict)


async def _active_key_providers(store: Any, workspace_id: str, user_id: str) -> set[str]:
    rows = await store.fetch_all(
        "SELECT provider FROM user_api_keys "
        "WHERE workspace_id = :ws AND user_id = :uid AND is_active = true",
        {"ws": workspace_id, "uid": user_id},
    )
    return {str(r["provider"]) for r in rows if r.get("provider")}


@router.get("/settings/model-routing")
async def get_model_routing_settings(
    store: StoreDep, tenant: TenantDep
) -> dict[str, Any]:
    ws_settings = await _load_ws_settings(store, tenant.workspace_id)
    active_providers = await _active_key_providers(
        store, tenant.workspace_id, tenant.user_id
    )
    profiles = sanitize_profiles_for_response(ws_settings, active_providers)
    valid_ids = {p["id"] for p in profiles}
    raw_routing = get_raw_task_routing(ws_settings)
    safe_routing = {
        t: (raw_routing.get(t) if raw_routing.get(t) in valid_ids else None)
        for t in TASK_TYPES
    }
    return {
        "model_profiles": profiles,
        "task_routing": safe_routing,
        "max_profiles": MAX_MODEL_PROFILES,
    }


@router.put("/settings/model-routing")
async def save_model_routing_settings(
    payload: ModelRoutingUpdateRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> dict[str, Any]:
    if len(payload.model_profiles) > MAX_MODEL_PROFILES:
        raise ApiError(
            f"模型档位最多支持 {MAX_MODEL_PROFILES} 个",
            status_code=400,
            code="MODEL_PROFILE_LIMIT_EXCEEDED",
        )

    ws_settings = await _load_ws_settings(store, tenant.workspace_id)
    prev_map = {str(p["id"]): p for p in get_raw_profiles(ws_settings)}
    next_profiles: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for inp in payload.model_profiles:
        pid = normalize_profile_id(inp.id or inp.name)
        base_pid = pid
        suffix = 2
        while pid in seen_ids:
            pid = f"{base_pid}_{suffix}"
            suffix += 1
        seen_ids.add(pid)

        prev = prev_map.get(pid) or {}
        inherit = bool(inp.inherit_default)
        clean_base_url = None if inherit else ((inp.base_url or "").strip() or None)
        raw_key = (inp.api_key or "").strip()
        masked_key = prev.get("masked_key")

        if not inherit and raw_key and not is_masked_key(raw_key):
            ciphertext, nonce = encrypt_secret(raw_key)
            masked_key = mask_api_key(raw_key)
            await store.execute(
                "INSERT INTO user_api_keys (workspace_id, user_id, provider, key_name, encrypted_key, nonce, is_active, created_by) "
                "VALUES (:ws, :uid, :prov, 'default', :enc, :nonce, true, :uid) "
                "ON CONFLICT (workspace_id, user_id, provider, key_name) DO UPDATE SET "
                "encrypted_key = EXCLUDED.encrypted_key, nonce = EXCLUDED.nonce, is_active = true, "
                "version = user_api_keys.version + 1, updated_at = now()",
                {
                    "ws": tenant.workspace_id,
                    "uid": tenant.user_id,
                    "prov": f"profile:{pid}",
                    "enc": ciphertext,
                    "nonce": nonce,
                },
            )
        elif inherit:
            # Inheriting default BYOK -> deactivate standalone profile key if any
            await store.execute(
                "UPDATE user_api_keys SET is_active = false, version = version + 1 "
                "WHERE workspace_id = :ws AND user_id = :uid AND provider = :prov AND is_active = true",
                {
                    "ws": tenant.workspace_id,
                    "uid": tenant.user_id,
                    "prov": f"profile:{pid}",
                },
            )
            masked_key = None

        next_profiles.append(
            {
                "id": pid,
                "name": inp.name.strip()[:80],
                "model": inp.model.strip()[:160],
                "base_url": clean_base_url,
                "inherit_default": inherit,
                "masked_key": masked_key,
            }
        )

    # Deactivate keys for deleted profiles
    for old_id in set(prev_map.keys()) - seen_ids:
        await store.execute(
            "UPDATE user_api_keys SET is_active = false, version = version + 1 "
            "WHERE workspace_id = :ws AND user_id = :uid AND provider = :prov AND is_active = true",
            {
                "ws": tenant.workspace_id,
                "uid": tenant.user_id,
                "prov": f"profile:{old_id}",
            },
        )

    next_routing = normalize_task_routing(payload.task_routing, seen_ids)
    ws_settings["model_profiles"] = next_profiles
    ws_settings["task_routing"] = next_routing
    await _save_ws_settings(store, tenant.workspace_id, ws_settings)

    active_providers = await _active_key_providers(
        store, tenant.workspace_id, tenant.user_id
    )
    return {
        "model_profiles": sanitize_profiles_for_response(ws_settings, active_providers),
        "task_routing": next_routing,
        "max_profiles": MAX_MODEL_PROFILES,
    }
