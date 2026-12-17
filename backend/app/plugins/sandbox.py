"""Security sandbox and restricted execution context for Pre-Writing plugins.

Security iron rules:
1. Plugins MUST NEVER request or access plaintext BYOK secrets (`user_api_keys`,
   `raw_api_key`, `decrypt_secret`, etc.).
2. Plugins run exclusively in the Pre-Writing domain and MUST NEVER directly
   write or tamper with ledger tables (`fact_snapshots`, `open_loops`).
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
import inspect
from typing import Any, TypeVar
from urllib.parse import urlparse

from app.core.errors import ForbiddenError
from app.plugins.manifest import PluginManifest

T = TypeVar("T")

FORBIDDEN_SECRET_TOKENS: tuple[str, ...] = (
    "user_api_keys",
    "raw_api_key",
    "decrypt_secret",
    "encrypted_key",
    "byok_plaintext",
    "encryption_secret_key",
    "api_key_plaintext",
    "plaintext_key",
)

FORBIDDEN_LEDGER_TABLES: frozenset[str] = frozenset(
    {
        "fact_snapshots",
        "open_loops",
        "user_api_keys",
    }
)

FORBIDDEN_TABLE_TOKENS: tuple[str, ...] = (
    "fact_snapshots",
    "open_loops",
    "user_api_keys",
)

ALLOWED_PLUGIN_TABLES: frozenset[str] = frozenset(
    {
        "planning_kits",
        "planning_plugins",
    }
)


def _iter_strings(obj: Any, path: str = "") -> list[tuple[str, str]]:
    """Collect all keys and string leaf values recursively for security scanning."""
    found: list[tuple[str, str]] = []
    if isinstance(obj, str):
        found.append((path, obj))
    elif isinstance(obj, dict):
        for key, value in obj.items():
            key_str = str(key)
            next_path = f"{path}.{key_str}" if path else key_str
            found.append((next_path, key_str))
            found.extend(_iter_strings(value, next_path))
    elif isinstance(obj, (list, tuple, set)):
        for idx, item in enumerate(obj):
            found.extend(_iter_strings(item, f"{path}[{idx}]"))
    return found


def _contains_token(text: str, tokens: tuple[str, ...]) -> str | None:
    lowered = text.lower()
    for token in tokens:
        if token in lowered:
            return token
    return None


def validate_plugin_security(manifest: PluginManifest) -> None:
    """Validate a plugin manifest against prewriting sandbox security boundaries.

    Raises ForbiddenError (HTTP 403) if any forbidden secret access or ledger
    mutation is requested or referenced.
    """
    # 1. Inspect requested_scopes for secret access or ledger mutation.
    for scope in manifest.requested_scopes:
        secret_hit = _contains_token(scope, FORBIDDEN_SECRET_TOKENS)
        if secret_hit is not None:
            raise ForbiddenError(
                f"Plugin '{manifest.plugin_id}' violates security sandbox: "
                f"forbidden secret scope '{secret_hit}' in requested_scopes"
            )
        ledger_hit = _contains_token(scope, FORBIDDEN_TABLE_TOKENS)
        if ledger_hit is not None:
            raise ForbiddenError(
                f"Plugin '{manifest.plugin_id}' violates security sandbox: "
                f"forbidden ledger table access '{ledger_hit}' in requested_scopes"
            )

    # 2. Inspect allowed_tables for ledger/secret tables.
    for table in manifest.allowed_tables:
        normalized = table.strip().lower()
        if normalized in FORBIDDEN_LEDGER_TABLES:
            raise ForbiddenError(
                f"Plugin '{manifest.plugin_id}' violates security sandbox: "
                f"direct access to '{normalized}' is forbidden"
            )
        secret_hit = _contains_token(normalized, FORBIDDEN_SECRET_TOKENS)
        if secret_hit is not None:
            raise ForbiddenError(
                f"Plugin '{manifest.plugin_id}' violates security sandbox: "
                f"forbidden secret table '{secret_hit}' in allowed_tables"
            )
        ledger_hit = _contains_token(normalized, FORBIDDEN_TABLE_TOKENS)
        if ledger_hit is not None:
            raise ForbiddenError(
                f"Plugin '{manifest.plugin_id}' violates security sandbox: "
                f"direct ledger table access '{ledger_hit}' in allowed_tables"
            )

    # 3. Deep-scan endpoint_config and output_mapping.
    for field_name, payload in (
        ("endpoint_config", manifest.endpoint_config),
        ("output_mapping", manifest.output_mapping),
    ):
        for loc, text_val in _iter_strings(payload, field_name):
            secret_hit = _contains_token(text_val, FORBIDDEN_SECRET_TOKENS)
            if secret_hit is not None:
                raise ForbiddenError(
                    f"Plugin '{manifest.plugin_id}' violates security sandbox: "
                    f"forbidden secret reference '{secret_hit}' at {loc}"
                )
            ledger_hit = _contains_token(text_val, FORBIDDEN_TABLE_TOKENS)
            if ledger_hit is not None:
                raise ForbiddenError(
                    f"Plugin '{manifest.plugin_id}' violates security sandbox: "
                    f"direct ledger target '{ledger_hit}' at {loc} is forbidden"
                )

    # 4. Validate webhook URL scheme if present.
    if manifest.execution_type == "webhook":
        raw_url = manifest.endpoint_config.get("url")
        if raw_url is not None:
            parsed = urlparse(str(raw_url))
            if parsed.scheme not in {"http", "https"} or not parsed.netloc:
                raise ForbiddenError(
                    f"Plugin '{manifest.plugin_id}' webhook url must use http(s) with valid host"
                )


@dataclass(frozen=True)
class PluginExecutionContext:
    """Restricted runtime context injected into sandboxed plugin executions."""

    workspace_id: str
    user_id: str
    plugin_id: str
    allowed_tables: tuple[str, ...]
    capabilities: tuple[str, ...]
    llm_mock_mode: bool = True

    def assert_table_allowed(self, table: str) -> None:
        normalized = table.strip().lower()
        if normalized in FORBIDDEN_LEDGER_TABLES:
            raise ForbiddenError(
                f"Sandboxed plugin '{self.plugin_id}' cannot access forbidden table '{normalized}'"
            )
        if self.allowed_tables and normalized not in self.allowed_tables:
            raise ForbiddenError(
                f"Sandboxed plugin '{self.plugin_id}' is not permitted to access table '{normalized}'"
            )


async def execute_sandboxed(
    manifest: PluginManifest,
    *,
    workspace_id: str,
    user_id: str,
    llm_mock_mode: bool,
    runner: Callable[[PluginExecutionContext], T | Awaitable[T]],
) -> T:
    """Validate plugin manifest and execute the callable in a restricted context."""
    validate_plugin_security(manifest)
    ctx = PluginExecutionContext(
        workspace_id=workspace_id,
        user_id=user_id,
        plugin_id=manifest.plugin_id,
        allowed_tables=tuple(t.strip().lower() for t in manifest.allowed_tables),
        capabilities=tuple(manifest.required_capabilities),
        llm_mock_mode=llm_mock_mode,
    )
    result = runner(ctx)
    if inspect.isawaitable(result):
        return await result
    return result
