from typing import Any
from uuid import UUID

from fastapi import APIRouter

from app.core.deps import StoreDep, TenantDep, VersionDep
from app.core.errors import ConflictError, NotFoundError
from app.schemas.api import OpenLoopUpdate

router = APIRouter(prefix="/api/v1", tags=["open-loops"])


@router.patch("/open-loops/{loop_id}")
async def update_open_loop(
    loop_id: UUID,
    payload: OpenLoopUpdate,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> dict[str, Any]:
    values = payload.model_dump(exclude_unset=True, exclude_none=True)
    if not values:
        raise NotFoundError("no fields to update")
    ok = await store.update_versioned(
        "open_loops", str(loop_id), tenant.workspace_id, version, values
    )
    if not ok:
        raise ConflictError("open loop version conflict")
    return {"loop_id": str(loop_id), "version": version + 1}
