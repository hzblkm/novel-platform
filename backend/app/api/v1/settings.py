"""BYOK LLM settings & AES-256-GCM encrypted key management endpoints.

Plaintext API keys are encrypted immediately via AES-256-GCM before persisting
to `user_api_keys` and are NEVER returned by any API endpoint.
"""

from datetime import datetime, timezone
import json
from typing import Any

from fastapi import APIRouter

from app.core.config import get_settings
from app.core.deps import StoreDep, TenantDep
from app.core.security import encrypt_secret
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
