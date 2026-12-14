"""Optimistic lock context: expected version from If-Match on every mutation."""

import re

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request

_VERSION = re.compile(r"^W?/?\"?(\d+)\"?$")


class OptimisticLockMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        expected = None
        if request.method in {"PATCH", "PUT", "DELETE", "POST"}:
            raw = request.headers.get("if-match")
            if raw is not None:
                match = _VERSION.match(raw.strip())
                expected = int(match.group(1)) if match else None
        request.state.expected_version = expected
        return await call_next(request)
