"""Forge Remix Skill: multi-book weighted fusion with anti-collision guardrails."""

from typing import Any

from app.core.errors import ApiError
from app.modules.prewriting.schemas import BookBlueprint, StylePreset
from app.plugins.skills.spark_card import run_socratic_checks


def _normalize_sources(
    source_kits: list[dict[str, Any]],
    inline_sources: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []

    for kit in source_kits:
        bp = kit.get("blueprint_data") or {}
        style = kit.get("extracted_style") or bp.get("style_profile") or {}
        notes = kit.get("deconstruction_notes") or {}
        title = (
            bp.get("title")
            or notes.get("benchmark_title")
            or f"档案-{str(kit.get('id', ''))[:8]}"
        )
        normalized.append(
            {
                "kit_id": str(kit.get("id", "")),
                "title": str(title),
                "genre": str(bp.get("genre") or "玄幻"),
                "tags": list(bp.get("tags") or []),
                "summary": str(bp.get("synopsis") or ""),
                "protagonist": bp.get("protagonist") or {},
                "golden_finger": bp.get("golden_finger") or {},
                "style_profile": style,
                "element_focus": "",
            }
        )

    for idx, src in enumerate(inline_sources):
        normalized.append(
            {
                "kit_id": str(src.get("kit_id") or f"inline_{idx + 1}"),
                "title": str(src.get("title") or f"参考样本{idx + 1}").strip(),
                "genre": str(src.get("genre") or "都市高武").strip(),
                "tags": [str(t).strip() for t in (src.get("tags") or []) if str(t).strip()],
                "summary": str(src.get("summary") or "").strip(),
                "protagonist": src.get("protagonist") or {},
                "golden_finger": src.get("golden_finger") or {},
                "style_profile": src.get("style_profile") or {},
                "element_focus": str(src.get("element_focus") or src.get("element") or "").strip(),
            }
        )

    return normalized


def _validate_weights(raw_weights: Any, count: int) -> list[float]:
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


def run_forge_remix_blueprint(
    kit_id: str,
    *,
    payload: dict[str, Any],
    source_kits: list[dict[str, Any]] | None = None,
    llm_mock_mode: bool = True,
) -> tuple[BookBlueprint, dict[str, Any], dict[str, Any]]:
    """Fuse 2-3 deconstructed archives with explicit weights and anti-collision strategy."""
    _ = llm_mock_mode
    inline_sources = payload.get("sources") or []
    sources = _normalize_sources(source_kits or [], inline_sources if isinstance(inline_sources, list) else [])

    if len(sources) < 2 or len(sources) > 3:
        raise ApiError(
            f"forge_remix requires 2 to 3 source archives (received {len(sources)})",
            status_code=400,
        )

    weights = _validate_weights(payload.get("weights"), len(sources))
    element_assignments = payload.get("element_assignments") or []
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

    recipe_entries: list[dict[str, Any]] = []
    merged_tags: list[str] = []
    weighted_sentence_len = 0.0
    weighted_verb_density = 0.0
    weighted_dialogue_ratio = 0.0
    tone_keywords: list[str] = []

    for idx, (src, weight) in enumerate(zip(sources, weights)):
        ratio = weight / 100.0
        focus = (
            str(element_assignments[idx]).strip()
            if idx < len(element_assignments) and str(element_assignments[idx]).strip()
            else (src.get("element_focus") or default_elements[idx % len(default_elements)])
        )
        recipe_entries.append(
            {
                "source_title": src["title"],
                "source_kit_id": src["kit_id"],
                "weight_percent": weight,
                "element_focus": focus,
                "tags": src["tags"],
            }
        )
        merged_tags.extend(src["tags"])

        sp = src.get("style_profile") or {}
        weighted_sentence_len += float(sp.get("avg_sentence_length") or 20.0) * ratio
        weighted_verb_density += float(sp.get("verb_density") or 0.21) * ratio
        weighted_dialogue_ratio += float(sp.get("dialogue_ratio") or 0.30) * ratio
        tone_keywords.extend(sp.get("tone_keywords") or [])

    merged_tags = list(dict.fromkeys([*merged_tags, "熔炉微创新"]))[:6]
    tone_keywords = list(dict.fromkeys([*tone_keywords, *merged_tags]))[:5]

    primary_src = sources[0]
    secondary_src = sources[1]
    tertiary_src = sources[2] if len(sources) > 2 else sources[1]

    genre = str(payload.get("genre") or primary_src["genre"] or "都市高武 · 微创新").strip()
    target_words = max(10000, int(payload.get("target_words") or 1500000))
    preset: StylePreset = payload.get("default_style_preset") or "fierce_action"

    recipe_summary = " + ".join(
        f"《{item['source_title']}》{item['element_focus']}({int(item['weight_percent'])}%)"
        for item in recipe_entries
    )
    title = str(payload.get("title") or "").strip() or f"熔炉新纪：{primary_src['title'][:4]}×{secondary_src['title'][:4]}破界录"

    protagonist = {
        "name": str(payload.get("protagonist_name") or "季渊"),
        "persona_tags": list(dict.fromkeys([*(primary_src.get("protagonist", {}).get("persona_tags") or []), "冷静博弈", "反套路"]))[:4],
        "core_motivation": (
            primary_src.get("protagonist", {}).get("core_motivation")
            or f"融合《{primary_src['title']}》的强压迫逆袭弧光，在全新秩序中夺回主动权"
        ),
        "initial_situation": (
            primary_src.get("protagonist", {}).get("initial_situation")
            or "开局背负双重合围危机，只能靠信息差与反直觉决策破局"
        ),
    }

    golden_finger = {
        "name": str(payload.get("golden_finger_name") or "双轨熔炼法则"),
        "mechanism": (
            secondary_src.get("golden_finger", {}).get("mechanism")
            or f"重构自《{secondary_src['title']}》的爽点反馈结构，融合高风险代价兑换机制"
        ),
        "cost_or_limit": "每次跨阶融合需绑定真实因果代价并接受防撞车规则约束，禁止无限滚雪球",
        "growth_path": "初级异变融合 → 规则协同 → 自创终局体系",
    }

    opening_hook = (
        f"按熔炉配比「{recipe_summary}」设计前三章：第1章承接主源人设压迫，"
        f"第2章亮出重构后的「{golden_finger['name']}」实现反杀，第3章用《{tertiary_src['title']}》同级情绪节奏抛出大局悬念。"
    )

    synopsis = (
        f"【多书熔炉微创新立项】配比：{recipe_summary}。\n"
        f"{protagonist['name']}身陷绝境时激活「{golden_finger['name']}」，在全新世界秩序里以反差策略层层破局。\n"
        f"保留多本爆款经验证的情绪曲线，同时用硬核防撞车约束构建独一无二的长篇骨架。"
    )

    style_profile = {
        "avg_sentence_length": round(weighted_sentence_len, 2),
        "verb_density": round(weighted_verb_density, 4),
        "dialogue_ratio": round(weighted_dialogue_ratio, 4),
        "narration_habit": f"熔炉加权风格：综合 {len(sources)} 本源样本节奏，紧扣动作推进与情绪递进",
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
            "title": "多元素权重平衡",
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
            "",
            "## 一、加权文风指标",
            f"- 目标平均句长：`{style_profile['avg_sentence_length']}` 字/句",
            f"- 目标动词密度：`{style_profile['verb_density']}`",
            f"- 目标对话占比：`{style_profile['dialogue_ratio']}`",
            "",
            "## 二、防撞车策略清单",
            *[f"- {idx + 1}. {rule}" for idx, rule in enumerate(anti_collision_rules)],
            "",
            "## 三、开篇三章节奏指引",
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

    deconstruction_notes = {
        "remix_recipe": recipe_entries,
        "weights": weights,
        "anti_collision_strategy": anti_collision_rules,
        "norm_markdown": norm_markdown,
    }
    return blueprint, deconstruction_notes, style_profile
