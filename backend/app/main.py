from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.router import router as v1_router
from app.core.errors import ApiError, api_error_handler
from app.middleware.optimistic_lock import OptimisticLockMiddleware
from app.middleware.tenant import TenantMiddleware
from app.modules.mcp.server import mcp_lifespan, mount_mcp

app = FastAPI(
    title="Novel Platform API",
    version="0.1.0",
    description="Phase A backend core engine — multi-tenant, optimistic-locked, workflow-backed.",
    lifespan=mcp_lifespan,
)

app.add_middleware(OptimisticLockMiddleware)
app.add_middleware(TenantMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ],
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=[
        "Authorization",
        "X-Workspace-ID",
        "X-User-ID",
        "If-Match",
        "Content-Type",
        "Accept",
        "Cache-Control",
        "Last-Event-ID",
    ],
    expose_headers=["ETag", "Content-Type", "Cache-Control"],
)
async def unhandled_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
    return JSONResponse(
        status_code=500,
        content={
            "error": {
                "code": "internal_error",
                "message": f"{type(exc).__name__}: {exc}",
            }
        },
    )


app.add_exception_handler(ApiError, api_error_handler)
app.add_exception_handler(Exception, unhandled_exception_handler)
app.include_router(v1_router)
mount_mcp(app)


@app.get("/health", tags=["ops"])
async def health() -> dict[str, str]:
    return {"status": "ok"}
