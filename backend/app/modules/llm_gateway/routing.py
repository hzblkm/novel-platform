"""P3 multi-model profiles & task-based LLM routing resolver (zero migration).

Stored inside `workspaces.settings` JSONB:
- `model_profiles`: list of up to 12 profile dicts (NEVER stores plaintext api_key;
  per-profile secrets are stored AES-256-GCM encrypted in `user_api_keys` under
  `provider = 'profile:<profile_id>'`).
- `task_routing`: mapping of task_type -> profile_id | None.

Strict resolution priority:
    override_profile_id > task_routing[task_type] > workspaces.settings.byok > env DEFAULT_LLM_*
Missing `base_url` / `api_key` on a matched profile falls back field-by-field to
`workspaces.settings.byok`, then to environment defaults.
"""

from __future__ import annotations

import json
import re
from typing import Any
from uuid import uuid4

from app.core.config import Settings, get_settings
from app.core.errors import ApiError
from app.core.security import decrypt_secret

TASK_TYPES: tuple[str, ...] = (
    "outline_plan",
    "draft_bulk",
    "polish_climax",
)
TASK_TYPE_LABELS: dict[str, str] = {
    "outline_plan": "大纲 / 卷纲 / 拆书",
    "draft_bulk": "日常初稿 / 旁路消痕",
    "polish_climax": "精修 / 批量去 AI 味",
}
MAX_MODEL_PROFILES = 12
_SLUG_RE = re.compile(r"[^a-zA-Z0-9_-]+")


def mask_api_key(raw_key: str) -> str:
    trimmed = (raw_key or "").strip()
    if len(trimmed) <= 4:
        return "sk-****"
    prefix = "sk-" if trimmed.startswith("sk-") else f"{trimmed[:2]}-"
    return f"{prefix}****{trimmed[-4:]}"


def is_masked_key(value: str | None) -> bool:
    s = (value or "").strip()
    return not s or "****" in s


def parse_ws_settings(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return dict(raw)
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return dict(parsed) if isinstance(parsed, dict) else {}
        except ValueError:
            return {}
    return {}


def normalize_profile_id(raw_id: str | None) -> str:
    cleaned = _SLUG_RE.sub("_", (raw_id or "").strip()).strip("_")[:48]
    return cleaned or f"p_{uuid4().hex[:8]}"


def get_raw_profiles(ws_settings: dict[str, Any]) -> list[dict[str, Any]]:
    raw = ws_settings.get("model_profiles")
    if not isinstance(raw, list):
        return []
    out: list[dict[str, Any]] = []
    for item in raw:
        if isinstance(item, dict) and str(item.get("id") or "").strip():
            # Defensively strip any accidental plaintext api_key field if ever present
            clean = {k: v for k, v in item.items() if k != "api_key"}
            out.append(clean)
    return out[:MAX_MODEL_PROFILES]


def get_raw_task_routing(ws_settings: dict[str, Any]) -> dict[str, str | None]:
    raw = ws_settings.get("task_routing")
    result: dict[str, str | None] = {t: None for t in TASK_TYPES}
    if isinstance(raw, dict):
        for t in TASK_TYPES:
            val = raw.get(t)
            clean = str(val).strip() if val is not None else ""
            result[t] = clean or None
    return result


def normalize_task_routing(
    raw_routing: dict[str, Any] | None,
    valid_profile_ids: set[str],
) -> dict[str, str | None]:
    result: dict[str, str | None] = {t: None for t in TASK_TYPES}
    if not isinstance(raw_routing, dict):
        return result
    for t in TASK_TYPES:
        val = raw_routing.get(t)
        if val is None or str(val).strip() == "":
            result[t] = None
            continue
        pid = str(val).strip()
        if pid not in valid_profile_ids:
            raise ApiError(
                f"任务路由 {t} 引用了不存在的模型档位：{pid}",
                status_code=400,
                code="INVALID_MODEL_PROFILE",
            )
        result[t] = pid
    return result


def sanitize_profiles_for_response(
    ws_settings: dict[str, Any],
    active_key_providers: set[str] | None = None,
) -> list[dict[str, Any]]:
    """Build API-safe profile list with NO plaintext api_key."""
    key_set = active_key_providers or set()
    profiles = get_raw_profiles(ws_settings)
    result: list[dict[str, Any]] = []
    for p in profiles:
        pid = str(p["id"])
        provider_key = f"profile:{pid}"
        has_own_key = provider_key in key_set
        base_url = str(p.get("base_url") or "").strip() or None
        masked = str(p.get("masked_key") or "").strip() or ("sk-****" if has_own_key else None)
        inherit_default = bool(
            p.get("inherit_default", (base_url is None and not has_own_key))
        )
        result.append(
            {
                "id": pid,
                "name": str(p.get("name") or pid),
                "model": str(p.get("model") or ""),
                "base_url": base_url,
                "inherit_default": inherit_default,
                "has_api_key": has_own_key,
                "masked_key": masked if has_own_key else None,
            }
        )
    return result


def resolve_llm_config(
    workspace_settings: dict[str, Any] | None,
    task_type: str = "draft_bulk",
    override_profile_id: str | None = None,
    *,
    env_settings: Settings | None = None,
    user_byok_key: str | None = None,
    profile_api_key: str | None = None,
) -> dict[str, Any]:
    """Pure deterministic resolver implementing P3 routing priority & field fallback.

    Priority:
      override_profile_id > task_routing[task_type] > settings.byok > env DEFAULT_LLM_*
    """
    cfg = env_settings or get_settings()
    ws = workspace_settings or {}
    byok = ws.get("byok") if isinstance(ws.get("byok"), dict) else {}
    profiles = get_raw_profiles(ws)
    profile_map = {str(p["id"]): p for p in profiles}
    routing = get_raw_task_routing(ws)

    clean_task = task_type if task_type in TASK_TYPES else "draft_bulk"
    clean_override = (override_profile_id or "").strip() or None

    chosen_profile: dict[str, Any] | None = None
    source = "env"

    if clean_override:
        if clean_override not in profile_map:
            raise ApiError(
                f"指定的模型档位不存在：{clean_override}",
                status_code=400,
                code="INVALID_MODEL_PROFILE",
            )
        chosen_profile = profile_map[clean_override]
        source = "override"
    else:
        routed_id = routing.get(clean_task)
        if routed_id and routed_id in profile_map:
            chosen_profile = profile_map[routed_id]
            source = "task_routing"

    byok_model = str(byok.get("model") or "").strip() or None
    byok_base = str(byok.get("base_url") or "").strip() or None
    env_model = cfg.default_llm_model
    env_base = (cfg.default_llm_base_url or "").strip() or None
    env_key = (cfg.default_llm_api_key or "").strip() or None

    if chosen_profile is not None:
        p_model = str(chosen_profile.get("model") or "").strip() or None
        p_base = str(chosen_profile.get("base_url") or "").strip() or None
        inherited_base = not bool(p_base)
        inherited_key = not bool(profile_api_key)
        resolved_model = p_model or byok_model or env_model
        resolved_base = p_base or byok_base or env_base
        resolved_key = profile_api_key or user_byok_key or env_key
        return {
            "model": resolved_model,
            "api_base": resolved_base,
            "api_key": resolved_key,
            "profile_id": str(chosen_profile["id"]),
            "profile_name": str(chosen_profile.get("name") or chosen_profile["id"]),
            "task_type": clean_task,
            "source": source,
            "inherited_base_url": inherited_base,
            "inherited_api_key": inherited_key,
        }

    # No profile matched -> fall back to default BYOK -> env DEFAULT_LLM_*
    if byok_model or byok_base or user_byok_key:
        source = "byok"
    return {
        "model": byok_model or env_model,
        "api_base": byok_base or env_base,
        "api_key": user_byok_key or env_key,
        "profile_id": None,
        "profile_name": "默认 BYOK" if source == "byok" else "环境变量默认",
        "task_type": clean_task,
        "source": source,
        "inherited_base_url": True,
        "inherited_api_key": True,
    }


def public_llm_meta(resolved: dict[str, Any]) -> dict[str, Any]:
    """Strip api_key before attaching resolved routing metadata to API responses / artifacts."""
    return {
        "model": resolved.get("model"),
        "profile_id": resolved.get("profile_id"),
        "profile_name": resolved.get("profile_name"),
        "task_type": resolved.get("task_type"),
        "source": resolved.get("source"),
    }


async def _load_decrypted_key(
    store: Any, workspace_id: str, user_id: str, provider: str
) -> str | None:
    if not user_id:
        return None
    try:
        from app.modules.llm_gateway.gateway import gateway

        return await gateway.byok_key(store, workspace_id, user_id, provider)
    except Exception:
        return None


async def resolve_workspace_llm_config(
    store: Any,
    *,
    workspace_id: str,
    user_id: str = "",
    task_type: str = "draft_bulk",
    override_profile_id: str | None = None,
) -> dict[str, Any]:
    """Load workspace settings + encrypted keys and resolve effective LLM config."""
    ws_row = await store.fetch_one(
        "SELECT settings FROM workspaces WHERE id = :ws",
        {"ws": workspace_id},
    )
    ws_settings = parse_ws_settings(ws_row.get("settings") if ws_row else None)

    profiles = get_raw_profiles(ws_settings)
    profile_ids = {str(p["id"]) for p in profiles}
    routing = get_raw_task_routing(ws_settings)

    clean_override = (override_profile_id or "").strip() or None
    if clean_override and clean_override not in profile_ids:
        raise ApiError(
            f"指定的模型档位不存在：{clean_override}",
            status_code=400,
            code="INVALID_MODEL_PROFILE",
        )

    target_pid = clean_override or routing.get(
        task_type if task_type in TASK_TYPES else "draft_bulk"
    )
    profile_key = None
    if target_pid and target_pid in profile_ids:
        profile_key = await _load_decrypted_key(
            store, workspace_id, user_id, f"profile:{target_pid}"
        )
    default_key = await _load_decrypted_key(store, workspace_id, user_id, "default")

    return resolve_llm_config(
        ws_settings,
        task_type,
        override_profile_id=clean_override,
        user_byok_key=default_key,
        profile_api_key=profile_key,
    )
