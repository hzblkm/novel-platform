"""Trend & Style Profile contract domain module (decoupled from 15-dim ledger)."""

from app.modules.trend_profile.lexicons import (
    DEFAULT_BANNED_PHRASES_TOP,
    FULL_BANNED_LEXICONS,
    resolve_full_banned_phrases,
)
from app.modules.trend_profile.presets import get_preset, list_presets
from app.modules.trend_profile.router import router
from app.modules.trend_profile.schemas import (
    BindBookProfileRequest,
    BookProfileBindingResponse,
    ChangeScope,
    ChapterRhythm,
    FreezeProfileRequest,
    GoldenChapterBeat,
    PacingContract,
    PlatformTarget,
    PremiseContract,
    StyleLexicon,
    TrendProfileCreate,
    TrendProfilePatch,
    TrendProfilePatchResponse,
    TrendProfilePreset,
    TrendProfileRevisionSummary,
    TrendProfileSummary,
)
from app.modules.trend_profile.service import load_book_active_profile

__all__ = [
    "BindBookProfileRequest",
    "BookProfileBindingResponse",
    "ChangeScope",
    "ChapterRhythm",
    "DEFAULT_BANNED_PHRASES_TOP",
    "FULL_BANNED_LEXICONS",
    "FreezeProfileRequest",
    "GoldenChapterBeat",
    "PacingContract",
    "PlatformTarget",
    "PremiseContract",
    "StyleLexicon",
    "TrendProfileCreate",
    "TrendProfilePatch",
    "TrendProfilePatchResponse",
    "TrendProfilePreset",
    "TrendProfileRevisionSummary",
    "TrendProfileSummary",
    "get_preset",
    "list_presets",
    "load_book_active_profile",
    "resolve_full_banned_phrases",
    "router",
]
