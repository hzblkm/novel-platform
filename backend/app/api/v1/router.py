from fastapi import APIRouter

from app.api.v1 import chapters, open_loops, workflows

router = APIRouter()
router.include_router(chapters.router)
router.include_router(workflows.router)
router.include_router(open_loops.router)
