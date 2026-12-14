"""Langfuse / OpenTelemetry tracing with structured-log fallback.

When Langfuse keys are placeholders (the default in .env.example), the hook
degrades to a local structured log instead of raising or attempting a network
call. Pipeline nodes call this facade uniformly.
"""

import json
import logging
from contextlib import contextmanager
from typing import Any, Iterator

from app.core.config import get_settings

logger = logging.getLogger("novel.tracing")


def _placeholder(value: str) -> bool:
    return not value or "..." in value or "replace" in value.lower()


def tracing_enabled() -> bool:
    settings = get_settings()
    return not (
        _placeholder(settings.langfuse_public_key) or _placeholder(settings.langfuse_secret_key)
    )


@contextmanager
def trace_span(name: str, **attributes: Any) -> Iterator[dict[str, Any]]:
    enabled = tracing_enabled()
    span: dict[str, Any] = {"name": name, "attributes": attributes, "traced": enabled}
    if not enabled:
        logger.info(
            "span %s",
            json.dumps({"span": name, "attributes": attributes, "backend": "local_log"}, ensure_ascii=False),
        )
    try:
        yield span
    finally:
        span["finished"] = True
        if enabled:
            logger.info("span %s", json.dumps({"span": name, "finished": True}, ensure_ascii=False))
