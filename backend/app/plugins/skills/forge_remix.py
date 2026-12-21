"""Forge Remix Skill: multi-book weighted fusion with element recipes, collision detection, and LLM support."""

import asyncio
import json
import logging
import re
from typing import Any

from app.core.config import get_settings
from app.core.errors import ApiError
from app.modules.prewriting.schemas import BookBlueprint, StylePreset
from app.plugins.skills.spark_card import run_socratic_checks

logger = logging.getLogger(__name__)

ELEMENT_KEYS: tuple[str, ...] = (
    "world",
    "protagonist",
    "golden_finger",
    "pacing",
    "style",
    "emotion",
)

ELEMENT_LABELS: dict[str, str] = {
    "world": "世界观",
    "protagonist": "主角人设",
    "golden_finger": "金手指机制",
    "pacing": "开篇节奏",
    "style": "文风指纹",
    "emotion": "情绪爽点",
}

_ELEMENT_ALIAS_TO_KEY: dict[str, str] = {
    "world": "world",
    "世界观": "world",
    "世界设定": "world",
    "protagonist": "protagonist",
    "主角": "protagonist",
    "主角人设": "protagonist",
    "人设": "protagonist",
    "golden_finger": "golden_finger",
    "金手指": "golden_finger",
    "金手指机制": "golden_finger",
    "外挂": "golden_finger",
    "pacing": "pacing",
    "开篇节奏": "pacing",
    "节奏": "pacing",
    "style": "style",
    "文风": "style",
    "文风指纹": "style",
    "emotion": "emotion",
    "情绪": "emotion",
    "情绪爽点": "emotion",
    "爽点": "emotion",
}

_FORGE_AVOID_TROPES: tuple[str, ...] = (
    "词条",
    "词条剥离",
    "因果词条",
    "审计面板",
    "违规审计",
)

_FORGE_LLM_SYSTEM_PROMPT = """你是一位精通中文网文商业立项与结构解构的主编。
请根据用户提供的「多书熔炉配方（对标作品、权重配比、各元素归属）」与「防撞车硬约束」，熔炼生成一部 100% 原创世界观/命名/人物且严格遵循元素配方的网文立项蓝图核心字段。

严格要求：
1. 必须忠实遵循「元素配方」：世界观取自指定世界观源的气质与张力，主角取自主角源的人设弧光，金手指取自金手指源的核心机制并做防撞车微创新改造，开篇钩子取自节奏/情绪源的钩子结构。
2. 严禁抄袭任何源作品的专有名词、宗门势力名、主角名或直接照搬剧情；严禁出现“词条”“词条剥离”“因果词条”“审计面板”“违规审计”等陈旧套路。
3. 金手指必须有清晰可量化的代价或限制（cost_or_limit），避免无脑数值通胀。

只输出合法 JSON 对象（不要输出额外说明文字），结构如下：
{
  "title": "14-20字高转化商业书名",
  "synopsis": "150-260字黄金简介（3-4段，含处境危机+金手指兑现+爽感预期）",
  "opening_hook": "前三章核心推进与强钩子设计",
  "protagonist": {
    "name": "原创中文主角名",
    "persona_tags": ["标签1", "标签2", "标签3"],
    "core_motivation": "核心驱动力",
    "initial_situation": "开篇即见的生死/利益倒计时处境"
  },
  "golden_finger": {
    "name": "原创金手指名称",
    "mechanism": "核心机制说明（含防撞车微创新）",
    "cost_or_limit": "可量化代价或限制条件",
    "growth_path": "初阶 → 中阶 → 高阶升级路线"
  }
}"""


def _normalize_elements(raw: Any) -> list[str]:
    if not raw:
        return []
    if isinstance(raw, str):
        parts = re.split(r"[,，、/+|\s]+", raw)
    elif isinstance(raw, list):
        parts = [str(x) for x in raw]
    else:
        return []
    result: list[str] = []
    for part in parts:
        tok = part.strip()
        if not tok:
            continue
        mapped = _ELEMENT_ALIAS_TO_KEY.get(tok) or _ELEMENT_ALIAS_TO_KEY.get(tok.lower())
        if mapped and mapped not in result:
            result.append(mapped)
    return result


def _kit_to_source_dict(kit: dict[str, Any], *, elements: list[str] | None = None, element_focus: str = "") -> dict[str, Any]:
    bp = kit.get("blueprint_data") or {}
    style = kit.get("extracted_style") or bp.get("style_profile") or {}
    notes = kit.get("deconstruction_notes") or {}
    title = (
        bp.get("title")
        or notes.get("benchmark_title")
        or f"档案-{str(kit.get('id', ''))[:8]}"
    )
    return {
        "kit_id": str(kit.get("id", "")),
        "source_type": "kit",
        "title": str(title),
        "genre": str(bp.get("genre") or notes.get("genre") or "玄幻"),
        "tags": [str(t).strip() for t in (bp.get("tags") or []) if str(t).strip()],
        "summary": str(bp.get("synopsis") or bp.get("opening_hook") or ""),
        "protagonist": dict(bp.get("protagonist") or {}),
        "golden_finger": dict(bp.get("golden_finger") or {}),
        "opening_hook": str(bp.get("opening_hook") or ""),
        "style_profile": dict(style) if isinstance(style, dict) else {},
        "tone_anchor_samples": [
            str(s).strip()
            for s in (notes.get("tone_anchor_samples") or [])
            if isinstance(s, str) and len(s.strip()) >= 20
        ][:2],
        "golden_3_chapters": [
            dict(item)
            for item in (notes.get("golden_3_chapters") or [])
            if isinstance(item, dict) and item.get("chapter_num") in (1, 2, 3)
        ],
        "elements": list(elements or []),
        "element_focus": element_focus,
    }


def _inline_to_source_dict(src: dict[str, Any], idx: int, *, elements: list[str] | None = None) -> dict[str, Any]:
    selling = str(src.get("selling_point") or src.get("summary") or "").strip()
    inferred_elems = list(elements) if elements is not None else _normalize_elements(src.get("elements"))
    return {
        "kit_id": str(src.get("kit_id") or f"inline_{idx + 1}"),
        "source_type": "inline",
        "title": str(src.get("title") or f"参考样本{idx + 1}").strip(),
        "genre": str(src.get("genre") or "都市高武").strip(),
        "tags": [str(t).strip() for t in (src.get("tags") or []) if str(t).strip()],
        "summary": selling,
        "protagonist": dict(src.get("protagonist") or {}),
        "golden_finger": dict(src.get("golden_finger") or {}),
        "opening_hook": str(src.get("opening_hook") or ""),
        "style_profile": dict(src.get("style_profile") or {}),
        "elements": inferred_elems,
        "element_focus": str(src.get("element_focus") or src.get("element") or "").strip(),
    }


def _normalize_sources(
    source_kits: list[dict[str, Any]],
    inline_sources: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []
    for kit in source_kits:
        normalized.append(_kit_to_source_dict(kit))
    for idx, src in enumerate(inline_sources):
        normalized.append(_inline_to_source_dict(src, idx))
    return normalized


def _normalize_slots(
    slots: list[dict[str, Any]],
    source_kits: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[float]]:
    kits_by_id = {str(k.get("id", "")): k for k in source_kits}
    sources: list[dict[str, Any]] = []
    raw_weights: list[float] = []

    for idx, slot in enumerate(slots):
        if not isinstance(slot, dict):
            continue
        slot_type = str(slot.get("type") or ("kit" if slot.get("kit_id") else "inline")).strip().lower()
        elements = _normalize_elements(slot.get("elements"))
        weight = slot.get("weight")
        if weight is not None:
            raw_weights.append(float(weight))

        if slot_type == "kit" and slot.get("kit_id"):
            kid = str(slot["kit_id"]).strip()
            kit = kits_by_id.get(kid)
            if kit is None:
                raise ApiError(f"source planning kit '{kid}' not loaded", status_code=404)
            src = _kit_to_source_dict(
                kit,
                elements=elements,
                element_focus=str(slot.get("element_focus") or "").strip(),
            )
            # Allow optional UI override notes on a kit slot without erasing kit fields
            if slot.get("summary") and not src["summary"]:
                src["summary"] = str(slot["summary"]).strip()
            if slot.get("tags"):
                src["tags"] = list(dict.fromkeys([*src["tags"], *[str(t).strip() for t in slot["tags"] if str(t).strip()]]))
            sources.append(src)
        else:
            sources.append(_inline_to_source_dict(slot, idx, elements=elements))

    weights = _validate_weights(raw_weights if len(raw_weights) == len(sources) else None, len(sources))
    return sources, weights


def _validate_weights(raw_weights: Any, count: int) -> list[float]:
    if count <= 0:
        raise ApiError("forge_remix requires 2 to 3 source archives (received 0)", status_code=400)
    if raw_weights is None or raw_weights == []:
        base = round(100.0 / count, 2)
        weights = [base] * count
        weights[-1] = round(100.0 - sum(weights[:-1]), 2)
        return weights

    if not isinstance(raw_weights, list) or len(raw_weights) != count:
        raise ApiError(
            f"forge_remix requires weights matching the {count} source archives",
            status_code=400,
        )

    weights = [float(w) for w in raw_weights]
    if any(w <= 0 for w in weights):
        raise ApiError("all forge_remix weights must be positive numbers", status_code=400)

    total = sum(weights)
    if abs(total - 100.0) > 0.05:
        raise ApiError(
            f"forge_remix weights must sum to 100 (got {round(total, 2)})",
            status_code=400,
        )
    return weights


def _pick_source_for_element(
    sources: list[dict[str, Any]],
    weights: list[float],
    element_key: str,
) -> tuple[dict[str, Any], float, bool]:
    """Return (source, weight, is_explicit) for an element; fall back to highest-weight source."""
    explicit = [
        (idx, src, weights[idx])
        for idx, src in enumerate(sources)
        if element_key in (src.get("elements") or [])
    ]
    if explicit:
        explicit.sort(key=lambda item: (-item[2], item[0]))
        _, chosen, w = explicit[0]
        return chosen, w, True

    ranked = sorted(
        [(idx, src, weights[idx]) for idx, src in enumerate(sources)],
        key=lambda item: (-item[2], item[0]),
    )
    _, fallback_src, fallback_w = ranked[0]
    return fallback_src, fallback_w, False


def _extract_tokens(text: str) -> set[str]:
    cleaned = re.sub(r"[^\u4e00-\u9fffA-Za-z0-9]+", " ", text.lower())
    tokens: set[str] = set()
    for part in cleaned.split():
        if len(part) >= 2:
            tokens.add(part)
            # Extract 2-char Chinese bigrams for short keyword overlap
            if len(part) > 2 and all("\u4e00" <= ch <= "\u9fff" for ch in part):
                for i in range(0, min(len(part) - 1, 10)):
                    tokens.add(part[i : i + 2])
    return tokens


def _compute_collision_report(sources: list[dict[str, Any]]) -> dict[str, Any]:
    pairs: list[dict[str, Any]] = []
    warnings: list[str] = []
    max_overlap = 0.0

    for i in range(len(sources)):
        for j in range(i + 1, len(sources)):
            a, b = sources[i], sources[j]
            tags_a = {t.strip().lower() for t in (a.get("tags") or []) if t.strip()}
            tags_b = {t.strip().lower() for t in (b.get("tags") or []) if t.strip()}
            if a.get("genre"):
                tags_a.add(str(a["genre"]).strip().lower())
            if b.get("genre"):
                tags_b.add(str(b["genre"]).strip().lower())

            union_tags = tags_a | tags_b
            shared_tags = sorted(tags_a & tags_b)
            tag_jaccard = round(len(shared_tags) / len(union_tags), 3) if union_tags else 0.0

            gf_a_text = " ".join(
                [
                    str((a.get("golden_finger") or {}).get("name") or ""),
                    str((a.get("golden_finger") or {}).get("mechanism") or ""),
                    str(a.get("summary") or ""),
                ]
            )
            gf_b_text = " ".join(
                [
                    str((b.get("golden_finger") or {}).get("name") or ""),
                    str((b.get("golden_finger") or {}).get("mechanism") or ""),
                    str(b.get("summary") or ""),
                ]
            )
            toks_a = _extract_tokens(gf_a_text)
            toks_b = _extract_tokens(gf_b_text)
            gf_union = toks_a | toks_b
            gf_overlap = round(len(toks_a & toks_b) / len(gf_union), 3) if gf_union else 0.0

            pair_score = round(max(tag_jaccard, gf_overlap), 3)
            max_overlap = max(max_overlap, pair_score)

            if pair_score >= 0.55:
                risk = "high"
                suggestion = f"《{a['title']}》与《{b['title']}》赛道/机制高度重合，建议替换为跨赛道对标或明确差异化金手指。"
                warnings.append(suggestion)
            elif pair_score >= 0.30:
                risk = "medium"
                suggestion = f"《{a['title']}》与《{b['title']}》存在中度元素重叠，建议在防撞车约束中强制区隔核心卖点。"
                warnings.append(suggestion)
            else:
                risk = "low"
                suggestion = "跨元素互补性良好，撞车风险低。"

            pairs.append(
                {
                    "source_a": a["title"],
                    "source_b": b["title"],
                    "tag_jaccard": tag_jaccard,
                    "shared_tags": shared_tags,
                    "gf_overlap": gf_overlap,
                    "risk_level": risk,
                    "suggestion": suggestion,
                }
            )

    overall_risk = "high" if max_overlap >= 0.55 else ("medium" if max_overlap >= 0.30 else "low")
    return {
        "overall_risk": overall_risk,
        "max_overlap_score": round(max_overlap, 3),
        "pairs": pairs,
        "warnings": warnings,
    }


def _contains_avoid_trope(text: str) -> bool:
    low = text.lower()
    return any(t in low for t in _FORGE_AVOID_TROPES)


async def _maybe_fuse_with_llm(
    *,
    recipe_summary: str,
    element_mapping: dict[str, dict[str, Any]],
    sources: list[dict[str, Any]],
    anti_collision_rules: list[str],
    genre: str,
    requested_title: str,
    fallback: dict[str, Any],
    llm_mock_mode: bool,
) -> dict[str, Any]:
    settings = get_settings()
    if llm_mock_mode or settings.llm_mock_mode or not settings.default_llm_api_key:
        return fallback

    source_briefs = "\n".join(
        f"- 《{s['title']}》（题材：{s['genre']}；标签：{','.join(s['tags'][:4]) or '无'}；摘要：{s['summary'][:120] or '无'}）"
        for s in sources
    )
    elem_briefs = "\n".join(
        f"- {ELEMENT_LABELS[k]}：来自《{v['source_title']}》（权重 {int(v['weight_percent'])}%）"
        for k, v in element_mapping.items()
    )
    user_prompt = (
        f"目标题材：{genre}\n"
        f"用户暂定书名：{requested_title or '（请自动起名）'}\n"
        f"熔炉总配方：{recipe_summary}\n"
        f"对标样本清单：\n{source_briefs}\n"
        f"元素归属配方：\n{elem_briefs}\n"
        f"防撞车硬约束：{'；'.join(anti_collision_rules)}\n"
        "请生成严格符合 JSON 结构的融合立项核心字段："
    )
    try:
        from app.modules.llm_gateway.gateway import gateway

        raw = await asyncio.wait_for(
            gateway.complete(
                [
                    {"role": "system", "content": _FORGE_LLM_SYSTEM_PROMPT},
                    {"role": "user", "content": user_prompt},
                ],
                timeout=20.0,
                trace_name="prewriting.forge_remix.fuse",
            ),
            timeout=24.0,
        )
        cleaned = raw.strip()
        if cleaned.startswith("```"):
            cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.IGNORECASE | re.DOTALL)
        parsed = json.loads(cleaned)
        if not isinstance(parsed, dict):
            return fallback

        merged = dict(fallback)
        cand_title = str(parsed.get("title") or "").strip()
        if cand_title and not _contains_avoid_trope(cand_title) and not requested_title:
            merged["title"] = cand_title

        cand_synopsis = str(parsed.get("synopsis") or "").strip()
        if cand_synopsis and not _contains_avoid_trope(cand_synopsis):
            merged["synopsis"] = cand_synopsis

        cand_hook = str(parsed.get("opening_hook") or "").strip()
        if cand_hook and not _contains_avoid_trope(cand_hook):
            merged["opening_hook"] = cand_hook

        if isinstance(parsed.get("protagonist"), dict):
            p = parsed["protagonist"]
            p_text = json.dumps(p, ensure_ascii=False)
            if not _contains_avoid_trope(p_text):
                fb_p = dict(fallback["protagonist"])
                merged["protagonist"] = {
                    "name": str(p.get("name") or fb_p["name"]).strip() or fb_p["name"],
                    "persona_tags": [str(t).strip() for t in (p.get("persona_tags") or fb_p["persona_tags"]) if str(t).strip()][:4] or fb_p["persona_tags"],
                    "core_motivation": str(p.get("core_motivation") or fb_p["core_motivation"]).strip() or fb_p["core_motivation"],
                    "initial_situation": str(p.get("initial_situation") or fb_p["initial_situation"]).strip() or fb_p["initial_situation"],
                }

        if isinstance(parsed.get("golden_finger"), dict):
            g = parsed["golden_finger"]
            g_text = json.dumps(g, ensure_ascii=False)
            if not _contains_avoid_trope(g_text):
                fb_g = dict(fallback["golden_finger"])
                merged["golden_finger"] = {
                    "name": str(g.get("name") or fb_g["name"]).strip() or fb_g["name"],
                    "mechanism": str(g.get("mechanism") or fb_g["mechanism"]).strip() or fb_g["mechanism"],
                    "cost_or_limit": str(g.get("cost_or_limit") or fb_g["cost_or_limit"]).strip() or fb_g["cost_or_limit"],
                    "growth_path": str(g.get("growth_path") or fb_g["growth_path"]).strip() or fb_g["growth_path"],
                }

        return merged
    except Exception as exc:
        logger.debug("forge_remix LLM fusion fallback to deterministic recipe: %s", exc)
        return fallback


async def run_forge_remix_blueprint(
    kit_id: str,
    *,
    payload: dict[str, Any],
    source_kits: list[dict[str, Any]] | None = None,
    llm_mock_mode: bool = True,
) -> tuple[BookBlueprint, dict[str, Any], dict[str, Any]]:
    """Fuse 2-3 benchmark archives with explicit element recipes, collision checks, and optional LLM."""
    raw_slots = payload.get("slots")
    if isinstance(raw_slots, list) and len(raw_slots) > 0:
        sources, weights = _normalize_slots(raw_slots, source_kits or [])
    else:
        inline_sources = payload.get("sources") or []
        sources = _normalize_sources(
            source_kits or [],
            inline_sources if isinstance(inline_sources, list) else [],
        )
        if len(sources) < 2 or len(sources) > 3:
            raise ApiError(
                f"forge_remix requires 2 to 3 source archives (received {len(sources)})",
                status_code=400,
            )
        weights = _validate_weights(payload.get("weights"), len(sources))
        element_assignments = payload.get("element_assignments") or []
        for idx, src in enumerate(sources):
            if idx < len(element_assignments) and str(element_assignments[idx]).strip():
                raw_assign = str(element_assignments[idx]).strip()
                src["element_focus"] = raw_assign
                parsed_elems = _normalize_elements(raw_assign)
                if parsed_elems:
                    src["elements"] = parsed_elems

    if len(sources) < 2 or len(sources) > 3:
        raise ApiError(
            f"forge_remix requires 2 to 3 source archives (received {len(sources)})",
            status_code=400,
        )

    default_elements = ["主角人设与动机弧光", "金手指机制与升级路线", "情绪节奏与反转密度"]
    anti_collision_rules = [
        str(r).strip() for r in (payload.get("anti_collision_rules") or []) if str(r).strip()
    ]
    if not anti_collision_rules:
        anti_collision_rules = [
            "全面替换世界观体系、势力命名与地标坐标，相似度红线控制在结构层而非文本层",
            "核心金手指增加独创代价机制，避免与原参考样本出现同质化升级路径",
            "首卷核心矛盾改为原创双线博弈，确保前 10 章关键转折与任一源作品无雷同",
        ]

    # Pick explicit or highest-weight fallback source per narrative element
    element_mapping: dict[str, dict[str, Any]] = {}
    chosen_by_elem: dict[str, dict[str, Any]] = {}
    for elem_key in ELEMENT_KEYS:
        chosen_src, chosen_w, is_explicit = _pick_source_for_element(sources, weights, elem_key)
        chosen_by_elem[elem_key] = chosen_src
        element_mapping[elem_key] = {
            "element": elem_key,
            "label": ELEMENT_LABELS[elem_key],
            "source_title": chosen_src["title"],
            "source_kit_id": chosen_src["kit_id"],
            "weight_percent": chosen_w,
            "is_fallback": not is_explicit,
        }

    # Style profile weighted ONLY across sources assigned "style"; fallback to all sources
    style_contributors = [
        (src, w) for src, w in zip(sources, weights) if "style" in (src.get("elements") or [])
    ]
    if not style_contributors:
        style_contributors = list(zip(sources, weights))
    style_weight_total = sum(w for _, w in style_contributors) or 100.0

    weighted_sentence_len = 0.0
    weighted_verb_density = 0.0
    weighted_dialogue_ratio = 0.0
    tone_keywords: list[str] = []
    for src, w in style_contributors:
        ratio = w / style_weight_total
        sp = src.get("style_profile") or {}
        weighted_sentence_len += float(sp.get("avg_sentence_length") or 20.0) * ratio
        weighted_verb_density += float(sp.get("verb_density") or 0.21) * ratio
        weighted_dialogue_ratio += float(sp.get("dialogue_ratio") or 0.30) * ratio
        tone_keywords.extend(sp.get("tone_keywords") or [])

    recipe_entries: list[dict[str, Any]] = []
    frontend_recipe: list[dict[str, Any]] = []
    merged_tags: list[str] = []
    for idx, (src, weight) in enumerate(zip(sources, weights)):
        elem_labels = [ELEMENT_LABELS[k] for k in (src.get("elements") or []) if k in ELEMENT_LABELS]
        focus = (
            " / ".join(elem_labels)
            if elem_labels
            else (src.get("element_focus") or default_elements[idx % len(default_elements)])
        )
        recipe_entries.append(
            {
                "source_title": src["title"],
                "source_kit_id": src["kit_id"],
                "weight_percent": weight,
                "element_focus": focus,
                "elements": list(src.get("elements") or []),
                "tags": src["tags"],
            }
        )
        frontend_recipe.append(
            {
                "title": src["title"],
                "weight": weight,
                "element_focus": focus,
                "elements": list(src.get("elements") or []),
                "source_kit_id": src["kit_id"],
            }
        )
        merged_tags.extend(src["tags"])

    merged_tags = list(dict.fromkeys([*merged_tags, "熔炉微创新"]))[:6]
    tone_keywords = list(dict.fromkeys([*tone_keywords, *merged_tags]))[:5]

    world_src = chosen_by_elem["world"]
    protag_src = chosen_by_elem["protagonist"]
    gf_src = chosen_by_elem["golden_finger"]
    pacing_src = chosen_by_elem["pacing"]
    emotion_src = chosen_by_elem["emotion"]

    # Highest-weight source pair for default title fallback
    ranked_sources = sorted(zip(sources, weights), key=lambda x: -x[1])
    top_a = ranked_sources[0][0]
    top_b = ranked_sources[1][0]

    genre = str(payload.get("genre") or world_src["genre"] or top_a["genre"] or "都市高武 · 微创新").strip()
    target_words = max(10000, int(payload.get("target_words") or 1500000))
    preset: StylePreset = payload.get("default_style_preset") or "fierce_action"

    recipe_summary = " + ".join(
        f"《{item['source_title']}》[{item['element_focus']}]({int(item['weight_percent'])}%)"
        for item in recipe_entries
    )
    requested_title = str(payload.get("title") or "").strip()
    default_title = requested_title or f"熔炉新纪：{top_a['title'][:4]}×{top_b['title'][:4]}破界录"

    protag_raw = protag_src.get("protagonist") or {}
    protagonist = {
        "name": str(payload.get("protagonist_name") or protag_raw.get("name") or "季渊"),
        "persona_tags": list(dict.fromkeys([*(protag_raw.get("persona_tags") or []), "冷静博弈", "反套路"]))[:4],
        "core_motivation": (
            protag_raw.get("core_motivation")
            or f"承接《{protag_src['title']}》的人物驱动弧光，在全新秩序中夺回主动权"
        ),
        "initial_situation": (
            protag_raw.get("initial_situation")
            or f"开局置身《{world_src['title']}》式高压困局，被迫依靠信息差与反直觉决策破局"
        ),
    }

    gf_raw = gf_src.get("golden_finger") or {}
    gf_name = str(payload.get("golden_finger_name") or gf_raw.get("name") or f"重构·{gf_src['title'][:4]}法则")
    gf_mech = (
        gf_raw.get("mechanism")
        or (f"重构自《{gf_src['title']}》的核心机制（{gf_src['summary'][:80]}），叠加高风险代价兑换规则" if gf_src.get("summary") else f"重构自《{gf_src['title']}》的爽点反馈结构，融合高风险代价兑换机制")
    )
    golden_finger = {
        "name": gf_name,
        "mechanism": gf_mech,
        "cost_or_limit": str(
            gf_raw.get("cost_or_limit")
            or "每次跨阶调用需绑定真实因果代价并接受防撞车规则约束，禁止无限滚雪球"
        ),
        "growth_path": str(gf_raw.get("growth_path") or "初级异变破局 → 规则协同 → 自创终局体系"),
    }

    opening_hook = (
        f"按元素配方落地前三章：第1章以《{world_src['title']}》世界观压迫与《{protag_src['title']}》式主角处境直切危机；"
        f"第2章依托《{pacing_src['title']}》开篇节奏亮出重构金手指「{golden_finger['name']}」完成反杀；"
        f"第3章借《{emotion_src['title']}》式情绪反转抛出全卷核心大局悬念。"
    )

    synopsis = (
        f"【多书熔炉元素配方】{recipe_summary}。\n"
        f"在融合自《{world_src['title']}》的全新高压舞台中，{protagonist['name']}身陷绝境时激活「{golden_finger['name']}」，以反差策略步步反杀。\n"
        f"保留《{pacing_src['title']}》与《{emotion_src['title']}》经验证的追读曲线，同时以硬核防撞车约束构建 100% 原创长篇骨架。"
    )

    collision_report = _compute_collision_report(sources)

    fused = await _maybe_fuse_with_llm(
        recipe_summary=recipe_summary,
        element_mapping=element_mapping,
        sources=sources,
        anti_collision_rules=anti_collision_rules,
        genre=genre,
        requested_title=requested_title,
        fallback={
            "title": default_title,
            "synopsis": synopsis,
            "opening_hook": opening_hook,
            "protagonist": protagonist,
            "golden_finger": golden_finger,
        },
        llm_mock_mode=llm_mock_mode,
    )
    title = fused["title"]
    synopsis = fused["synopsis"]
    opening_hook = fused["opening_hook"]
    protagonist = fused["protagonist"]
    golden_finger = fused["golden_finger"]

    style_source_names = "、".join(f"《{s['title']}》" for s, _ in style_contributors)
    style_profile = {
        "avg_sentence_length": round(weighted_sentence_len, 2),
        "verb_density": round(weighted_verb_density, 4),
        "dialogue_ratio": round(weighted_dialogue_ratio, 4),
        "narration_habit": f"熔炉加权风格（文风源：{style_source_names}），紧扣动作推进与情绪递进",
        "tone_keywords": tone_keywords,
    }

    hard_constraints = [
        {
            "id": "hc_remix_anti_collision",
            "category": "originality",
            "title": "熔炉防撞车硬约束",
            "rule": "；".join(anti_collision_rules),
            "strictness": "hard",
        },
        {
            "id": "hc_remix_weight_balance",
            "category": "structure",
            "title": "元素配方与权重平衡",
            "rule": f"主线推进严格维持融合配比：{recipe_summary}，避免单一元素失衡盖过微创新亮点。",
            "strictness": "hard",
        },
        {
            "id": "hc_remix_gf_cost",
            "category": "power_system",
            "title": "外挂代价与战力上限",
            "rule": golden_finger["cost_or_limit"],
            "strictness": "hard",
        },
    ]

    socratic_checks = run_socratic_checks(
        title=title,
        genre=genre,
        protagonist=protagonist,
        golden_finger=golden_finger,
        opening_hook=opening_hook,
        tags=merged_tags,
    )

    norm_markdown = "\n".join(
        [
            f"# 《{title}》熔炉融合开篇与防撞车规范",
            "",
            f"- 融合配比：{recipe_summary}",
            f"- 目标题材：{genre}",
            f"- 融合标签：{'、'.join(merged_tags)}",
            f"- 撞车风险评估：{collision_report['overall_risk']}（最高重合度 {int(collision_report['max_overlap_score'] * 100)}%）",
            "",
            "## 一、元素归属配方",
            *[
                f"- {info['label']}：来自《{info['source_title']}》（权重 {int(info['weight_percent'])}%{'，主对标兜底' if info['is_fallback'] else ''}）"
                for info in element_mapping.values()
            ],
            "",
            "## 二、加权文风指标",
            f"- 目标平均句长：`{style_profile['avg_sentence_length']}` 字/句",
            f"- 目标动词密度：`{style_profile['verb_density']}`",
            f"- 目标对话占比：`{style_profile['dialogue_ratio']}`",
            "",
            "## 三、防撞车策略清单",
            *[f"- {idx + 1}. {rule}" for idx, rule in enumerate(anti_collision_rules)],
            "",
            "## 四、开篇三章节奏指引",
            f"- {opening_hook}",
        ]
    )

    blueprint = BookBlueprint(
        title=title,
        genre=genre,
        target_words=target_words,
        default_style_preset=preset,
        synopsis=synopsis,
        tags=merged_tags,
        protagonist=protagonist,
        golden_finger=golden_finger,
        opening_hook=opening_hook,
        hard_constraints=hard_constraints,
        style_profile=style_profile,
        deconstruction_norm_markdown=norm_markdown,
        socratic_checks=socratic_checks,
        source_mode="forge_remix",
        kit_id=kit_id,
    )

    # Derive tone_anchor_samples & golden_3_chapters for downstream TrendStyleProfile prefill
    remixed_tone_samples: list[str] = []
    for src, _ in style_contributors:
        for sample in src.get("tone_anchor_samples") or []:
            cleaned_s = str(sample).strip()
            if len(cleaned_s) >= 20 and cleaned_s not in remixed_tone_samples:
                remixed_tone_samples.append(cleaned_s)
            if len(remixed_tone_samples) >= 2:
                break
        if len(remixed_tone_samples) >= 2:
            break
    if not remixed_tone_samples:
        for src in sources:
            for sample in src.get("tone_anchor_samples") or []:
                cleaned_s = str(sample).strip()
                if len(cleaned_s) >= 20 and cleaned_s not in remixed_tone_samples:
                    remixed_tone_samples.append(cleaned_s)
                if len(remixed_tone_samples) >= 2:
                    break
            if len(remixed_tone_samples) >= 2:
                break
    if not remixed_tone_samples:
        remixed_tone_samples = [
            f"在{genre}的压迫舞台上，{protagonist['name']}没有退路。"
            f"他盯着手里的「{golden_finger['name']}」，冷声压下场上躁动："
            f"“要算账，先拿出你的筹码。”话音未落，第一道危机已砸至身前。"
        ]

    pacing_golden = list(pacing_src.get("golden_3_chapters") or [])
    if len(pacing_golden) >= 2:
        remixed_golden_3 = pacing_golden[:3]
    else:
        remixed_golden_3 = [
            {
                "chapter_num": 1,
                "must_hit": f"融合《{world_src['title']}》高压设定，以「{protagonist['initial_situation']}」切入第1章危机",
                "hook_type": "即时危机倒计时+主角异常反应断章",
            },
            {
                "chapter_num": 2,
                "must_hit": f"沿《{pacing_src['title']}》节奏亮出「{golden_finger['name']}」核心机制并兑现首次反杀",
                "hook_type": "机制代价暴露+更高危敌对势力登场",
            },
            {
                "chapter_num": 3,
                "must_hit": f"承接《{emotion_src['title']}》情绪张力完成首轮清算，展开第一卷主线局势",
                "hook_type": "新阶段利益筹码与悬念反转",
            },
        ]

    deconstruction_notes = {
        "recipe": frontend_recipe,
        "remix_recipe": recipe_entries,
        "element_mapping": element_mapping,
        "collision_report": collision_report,
        "weights": weights,
        "anti_collision_rules": anti_collision_rules,
        "anti_collision_strategy": anti_collision_rules,
        "norm_markdown": norm_markdown,
        "tone_anchor_samples": remixed_tone_samples[:2],
        "golden_3_chapters": remixed_golden_3,
        "profile_draft_hints": {
            "premise_contract": {
                "subgenre": genre,
                "core_hook": opening_hook,
                "anti_trope_twist": "；".join(anti_collision_rules[:2]),
                "hard_taboos": [c["rule"] for c in hard_constraints],
            },
            "golden_3_chapters": remixed_golden_3,
            "tone_anchor_samples": remixed_tone_samples[:2],
        },
    }
    return blueprint, deconstruction_notes, style_profile
