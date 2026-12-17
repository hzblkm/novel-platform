from fastapi import APIRouter

from app.api.v1 import books, chapters, evals, open_loops, settings, workflows
from app.modules.outline.router import router as outline_router

router = APIRouter()
router.include_router(books.router)
router.include_router(chapters.router)
router.include_router(workflows.router)
router.include_router(open_loops.router)
router.include_router(settings.router)
router.include_router(evals.router)
router.include_router(outline_router)
