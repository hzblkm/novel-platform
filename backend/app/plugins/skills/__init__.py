"""Built-in Pre-Writing skill plugins."""

from app.plugins.skills.forge_remix import run_forge_remix_blueprint
from app.plugins.skills.market_radar import (
    analyze_market_radar,
    generate_candidate_sparks,
    maybe_generate_sparks_with_llm,
    parse_csv_or_text_items,
    parse_vision_screenshot_items,
    run_market_radar_blueprint,
)
from app.plugins.skills.single_deconstruct import (
    extract_style_fingerprint,
    run_single_deconstruct_blueprint,
)
from app.plugins.skills.spark_card import (
    draw_spark_grids,
    maybe_draw_spark_grids_with_llm,
    resolve_spark_dimensions,
    run_socratic_checks,
    run_spark_card_blueprint,
)

__all__ = [
    "analyze_market_radar",
    "draw_spark_grids",
    "extract_style_fingerprint",
    "generate_candidate_sparks",
    "maybe_draw_spark_grids_with_llm",
    "maybe_generate_sparks_with_llm",
    "parse_csv_or_text_items",
    "parse_vision_screenshot_items",
    "resolve_spark_dimensions",
    "run_forge_remix_blueprint",
    "run_market_radar_blueprint",
    "run_single_deconstruct_blueprint",
    "run_socratic_checks",
    "run_spark_card_blueprint",
]
