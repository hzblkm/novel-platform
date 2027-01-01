from fastapi import APIRouter

from app.api.v1 import books, chapters, evals, open_loops, pending, settings, story_bible, workflows
from app.modules.ledger.archive_router import router as archive_router
from app.modules.outline.router import router as outline_router
from app.modules.prewriting.guided_router import router as guided_router
from app.modules.prewriting.router import router as prewriting_router
from app.modules.skills.router import router as skills_router
from app.modules.templates.router import router as templates_router
from app.modules.trend_profile.router import router as trend_profile_router
from app.plugins.publisher.router import router as publisher_router
from app.plugins.rank_radar.router import router as rank_radar_router

router = APIRouter()
router.include_router(books.router)
router.include_router(chapters.router)
router.include_router(workflows.router)
router.include_router(open_loops.router)
router.include_router(story_bible.router)
router.include_router(archive_router)
router.include_router(pending.router)
router.include_router(settings.router)
router.include_router(evals.router)
router.include_router(outline_router)
router.include_router(prewriting_router)
router.include_router(guided_router)
router.include_router(skills_router)
router.include_router(templates_router)
router.include_router(trend_profile_router)
router.include_router(rank_radar_router)
router.include_router(publisher_router)
