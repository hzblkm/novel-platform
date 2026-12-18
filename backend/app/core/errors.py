from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse


class ApiError(Exception):
    status_code = 400
    code = "bad_request"

    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        code: str | None = None,
        details: dict[str, Any] | None = None,
    ):
        super().__init__(message)
        self.message = message
        if status_code is not None:
            self.status_code = status_code
        if code is not None:
            self.code = code
        self.details = details


class NotFoundError(ApiError):
    status_code = 404
    code = "not_found"


class ConflictError(ApiError):
    status_code = 409
    code = "version_conflict"


class ForbiddenError(ApiError):
    status_code = 403
    code = "forbidden"


class UnauthorizedError(ApiError):
    status_code = 401
    code = "unauthorized"


async def api_error_handler(_: Request, exc: ApiError) -> JSONResponse:
    error_body: dict[str, Any] = {"code": exc.code, "message": exc.message}
    if getattr(exc, "details", None) is not None:
        error_body["details"] = exc.details
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": error_body},
    )
