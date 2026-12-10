"""Langfuse / OpenTelemetry tracking placeholders.

No-op when keys are absent; kept behind a single facade so the pipeline can
emit spans without hard-coding a vendor.
"""

from contextlib import contextmanager
from typing import Any, Iterator

from app.core.config import get_settings


@contextmanager
def trace_span(name: str, **attributes: Any) -> Iterator[dict[str, Any]]:
    settings = get_settings()
    enabled = bool(settings.langfuse_public_key and settings.langfuse_secret_key)
    span: dict[str, Any] = {"name": name, "attributes": attributes, "traced": enabled}
    try:
        yield span
    finally:
        span["finished"] = True
