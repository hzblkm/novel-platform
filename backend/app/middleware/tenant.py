"""Multi-tenant context: every request is scoped to a workspace."""

import re
import uuid

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

from app.core.config import get_settings

_UUID = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")


class TenantMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        settings = get_settings()
        if request.method == "OPTIONS" or request.url.path.startswith(
            (
                "/docs",
                "/openapi.json",
                "/redoc",
                "/health",
                "/mcp",
                "/api/v1/evals/",
                "/api/v1/plugins/rank-radar/",
                "/api/v1/plugins/rank-snapshots/import",
                "/api/v1/plugins/publisher/payload/",
                "/api/v1/plugins/publisher/bind-url",
            )
        ):
            return await call_next(request)
        raw = request.headers.get(settings.workspace_header) or request.query_params.get("workspace_id")
        if not raw or not _UUID.match(raw):
            return JSONResponse(
                status_code=401,
                content={"error": {"code": "workspace_required", "message": "valid workspace header required"}},
            )
        request.state.workspace_id = str(uuid.UUID(raw))
        request.state.user_id = request.headers.get(settings.user_header, "00000000-0000-0000-0000-000000000001")
        return await call_next(request)
