from fastapi import FastAPI

from app.api.v1.router import router as v1_router
from app.core.errors import ApiError, api_error_handler
from app.middleware.optimistic_lock import OptimisticLockMiddleware
from app.middleware.tenant import TenantMiddleware
from app.modules.mcp.server import mount_mcp

app = FastAPI(
    title="Novel Platform API",
    version="0.1.0",
    description="Phase A backend core engine — multi-tenant, optimistic-locked, workflow-backed.",
)

app.add_middleware(OptimisticLockMiddleware)
app.add_middleware(TenantMiddleware)
app.add_exception_handler(ApiError, api_error_handler)
app.include_router(v1_router)
mount_mcp(app)


@app.get("/health", tags=["ops"])
async def health() -> dict[str, str]:
    return {"status": "ok"}
