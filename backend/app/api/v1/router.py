from fastapi import APIRouter

from app.api.v1 import books, chapters, evals, open_loops, settings, workflows

router = APIRouter()
router.include_router(books.router)
router.include_router(chapters.router)
router.include_router(workflows.router)
router.include_router(open_loops.router)
router.include_router(settings.router)
router.include_router(evals.router)
