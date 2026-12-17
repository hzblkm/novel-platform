"""Pre-Writing Hub plugin framework: manifest, sandbox, and workspace registry."""

from app.plugins.manifest import BUILTIN_MANIFEST_BY_ID, BUILTIN_PLUGIN_MANIFESTS, PluginManifest
from app.plugins.registry import get_plugin, list_plugins, register_plugin, seed_builtin_plugins, update_plugin
from app.plugins.sandbox import PluginExecutionContext, execute_sandboxed, validate_plugin_security

__all__ = [
    "BUILTIN_MANIFEST_BY_ID",
    "BUILTIN_PLUGIN_MANIFESTS",
    "PluginExecutionContext",
    "PluginManifest",
    "execute_sandboxed",
    "get_plugin",
    "list_plugins",
    "register_plugin",
    "seed_builtin_plugins",
    "update_plugin",
    "validate_plugin_security",
]
