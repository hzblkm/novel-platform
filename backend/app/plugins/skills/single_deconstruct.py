"""Single Deconstruct Skill: dual-track benchmark analysis (norm Markdown + style fingerprint)."""

from collections import Counter
import re
from typing import Any

import jieba.posseg as pseg

from app.core.errors import ApiError
from app.modules.prewriting.schemas import BookBlueprint, StylePreset
from app.plugins.pua_guard import assert_no_pua_text
from app.plugins.skills.spark_card import run_socratic_checks

_SENTENCE_SPLIT_RE = re.compile(r"[。！？!?…\n]+")
_DIALOGUE_RE = re.compile(r"(?:“[^”]*”|「[^」]*」|\"[^\"]*\")")
_NON_SPACE_RE = re.compile(r"\S")


def extract_style_fingerprint(sample_text: str) -> dict[str, Any]:
    """Compute real quantitative prose style metrics from benchmark chapters."""
    cleaned = sample_text.strip()
    if not cleaned:
        raise ApiError("sample_text is required for single_deconstruct", status_code=400)
    assert_no_pua_text(cleaned, source="single_deconstruct")

    raw_sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(cleaned) if s.strip()]
    sentence_lengths = [len(_NON_SPACE_RE.findall(s)) for s in raw_sentences if _NON_SPACE_RE.findall(s)]
    total_chars = max(1, len(_NON_SPACE_RE.findall(cleaned)))
    sentence_count = max(1, len(sentence_lengths))
    avg_sentence_length = round(sum(sentence_lengths) / sentence_count, 2)

    dialogue_matches = _DIALOGUE_RE.findall(cleaned)
    dialogue_chars = sum(len(_NON_SPACE_RE.findall(m)) for m in dialogue_matches)
    dialogue_ratio = round(min(1.0, dialogue_chars / total_chars), 4)

    # POS-based verb density & keyword extraction using jieba.posseg.
    total_words = 0
    verb_count = 0
    keyword_counter: Counter[str] = Counter()
    for token in pseg.cut(cleaned):
        word = token.word.strip()
        if not word or not re.search(r"[\u4e00-\u9fffA-Za-z0-9]", word):
            continue
        total_words += 1
        if token.flag.startswith("v"):
            verb_count += 1
        if len(word) >= 2 and token.flag[:1] in {"n", "v", "a"}:
            keyword_counter[word] += 1

    verb_density = round(verb_count / max(1, total_words), 4)

    first_person = cleaned.count("我")
    third_person = cleaned.count("他") + cleaned.count("她")
    pov = "第一人称近距叙事" if first_person > third_person * 1.3 else "第三人称限知视角"

    if avg_sentence_length <= 18:
        pacing_desc = "短句高频切镜、强动作推进"
    elif avg_sentence_length <= 28:
        pacing_desc = "中短句均衡交替、冲突与信息并进"
    else:
        pacing_desc = "偏长句细描、氛围与心理铺垫厚重"

    dialogue_desc = (
        "高对话驱动、借台词交锋推进冲突"
        if dialogue_ratio >= 0.30
        else ("对话与旁白均衡切换" if dialogue_ratio >= 0.14 else "重心理旁白与环境描写")
    )
    narration_habit = f"{pov}；{pacing_desc}；{dialogue_desc}"

    tone_keywords = [w for w, _ in keyword_counter.most_common(6)]
    if not tone_keywords:
        tone_keywords = ["强冲突", "快节奏", "悬念推进"]

    return {
        "avg_sentence_length": avg_sentence_length,
        "verb_density": verb_density,
        "dialogue_ratio": dialogue_ratio,
        "narration_habit": narration_habit,
        "tone_keywords": tone_keywords,
        "sentence_count": sentence_count,
        "char_count": total_chars,
        "pov": pov,
    }


def _detect_chapter_segments(sample_text: str) -> list[dict[str, Any]]:
    chapters = re.split(r"(?=第[一二三四五六七八九十百千0-9]+章)", sample_text.strip())
    chapters = [c.strip() for c in chapters if c.strip()]
    if len(chapters) <= 1:
        paragraphs = [p.strip() for p in sample_text.strip().splitlines() if p.strip()]
        chunk_size = max(1, (len(paragraphs) + 2) // 3)
        chapters = [
            "\n".join(paragraphs[i : i + chunk_size])
            for i in range(0, len(paragraphs), chunk_size)
        ][:3]

    beats: list[dict[str, Any]] = []
    for idx, ch in enumerate(chapters[:5], start=1):
        first_line = ch.splitlines()[0][:36]
        last_line = ch.splitlines()[-1][-36:]
        beats.append(
            {
                "segment_index": idx,
                "char_count": len(_NON_SPACE_RE.findall(ch)),
                "opening_snippet": first_line,
                "ending_hook_snippet": last_line,
            }
        )
    return beats


def run_single_deconstruct_blueprint(
    kit_id: str,
    *,
    payload: dict[str, Any],
    llm_mock_mode: bool = True,
) -> tuple[BookBlueprint, dict[str, Any], dict[str, Any]]:
    """Deconstruct a benchmark novel's opening chapters into Asset A (norm MD) + Asset B (style profile) + Blueprint."""
    _ = llm_mock_mode
    sample_text = str(payload.get("sample_text") or "").strip()
    if not sample_text:
        raise ApiError("single_deconstruct requires non-empty 'sample_text'", status_code=400)
    assert_no_pua_text(sample_text, source="single_deconstruct")

    benchmark_title = str(payload.get("benchmark_title") or payload.get("reference_title") or "对标爆款样章").strip()
    genre = str(payload.get("genre") or "玄幻 · 都市高武").strip()
    raw_tags = payload.get("tags") or []
    tags = [str(t).strip() for t in raw_tags if str(t).strip()]
    target_words = max(10000, int(payload.get("target_words") or 1200000))

    style_profile = extract_style_fingerprint(sample_text)
    segments = _detect_chapter_segments(sample_text)

    if not tags:
        tags = list(dict.fromkeys([genre.split("·")[0].strip(), *style_profile["tone_keywords"][:3], "拆书仿写"]))[:5]

    preset: StylePreset = payload.get("default_style_preset") or (
        "fierce_action"
        if style_profile["avg_sentence_length"] <= 22 and style_profile["verb_density"] >= 0.16
        else ("dark_mystery" if any(k in genre for k in ("悬疑", "诡异", "怪谈")) else "classical_elegance")
    )

    new_title = str(payload.get("title") or "").strip() or f"破局录：仿《{benchmark_title}》节奏新篇"
    opening_hook = (
        f"借鉴《{benchmark_title}》前 {len(segments)} 段高密度切入法：首段即抛压迫事件，"
        f"控制平均句长在 {style_profile['avg_sentence_length']} 字左右、对话占比约 {round(style_profile['dialogue_ratio'] * 100, 1)}%，"
        "章末必须用反转或新利益钩子收尾。"
    )

    # Asset A: 《赛道开篇与节奏规范》 Markdown
    segment_lines = [
        f"- 节段 {seg['segment_index']}（约 {seg['char_count']} 字）：起手「{seg['opening_snippet']}」→ 章末钩子「{seg['ending_hook_snippet']}」"
        for seg in segments
    ]
    norm_markdown = "\n".join(
        [
            f"# 《{benchmark_title}》赛道开篇与节奏规范",
            "",
            f"- 对标样本：《{benchmark_title}》",
            f"- 适用题材：{genre}",
            f"- 核心标签：{'、'.join(tags)}",
            "",
            "## 一、文风与句式量化指纹（Asset B 复用基线）",
            f"- 平均句长：`{style_profile['avg_sentence_length']}` 字/句",
            f"- 动词密度：`{style_profile['verb_density']}`",
            f"- 对话占比：`{style_profile['dialogue_ratio']}`",
            f"- 叙事视角与习惯：{style_profile['narration_habit']}",
            f"- 高频风格词：{'、'.join(style_profile['tone_keywords'])}",
            "",
            "## 二、前几章开篇节拍与钩子拆解",
            *segment_lines,
            "",
            "## 三、防撞车微创新与正文执行纪律",
            "- 保留对标书的冲突密度与章末留存钩子，但必须彻底重构世界观、角色关系与金手指代价机制。",
            "- 单章正文须贴合上述句长与动词密度区间，严禁连续超过 400 字无对话无动作的设定说明。",
        ]
    )

    protagonist = {
        "name": str(payload.get("protagonist_name") or "陈默"),
        "persona_tags": ["冷静务实", "高执行力", "反客为主"],
        "core_motivation": f"承接《{benchmark_title}》同级别强压迫开局，在有限时间内扭转绝境并掌握话语权",
        "initial_situation": "开篇即身处险境与背叛漩涡，必须在首章拿到翻盘筹码",
    }
    golden_finger = {
        "name": str(payload.get("golden_finger_name") or "破界推演印记"),
        "mechanism": "在高压实战中解析对手破绽与规则漏洞，将一次次险胜转化为可累积的进阶底牌",
        "cost_or_limit": "每次推演须消耗对应稀缺媒介并承受体力透支，杜绝无代价碾压",
        "growth_path": "局部破绽洞察 → 秘技重构 → 规则级反制",
    }

    hard_constraints = [
        {
            "id": "hc_deconstruct_style_lock",
            "category": "style",
            "title": "拆书文风指纹对齐",
            "rule": (
                f"正文保持平均句长 {style_profile['avg_sentence_length']}±5 字、"
                f"动词密度≥{max(0.12, round(style_profile['verb_density'] * 0.85, 2))}，"
                f"叙事遵循：{style_profile['narration_habit']}。"
            ),
            "strictness": "hard",
        },
        {
            "id": "hc_deconstruct_anti_plagiarism",
            "category": "originality",
            "title": "拆书结构防撞车铁律",
            "rule": f"严禁照搬《{benchmark_title}》原有人物名、地名与具体桥段，仅复用节拍结构与情绪节奏。",
            "strictness": "hard",
        },
        {
            "id": "hc_deconstruct_hook",
            "category": "pacing",
            "title": "章末悬念强制收束",
            "rule": "每章最后 200 字必须落地新的冲突升级、底牌揭晓或利益悬念。",
            "strictness": "hard",
        },
    ]

    synopsis = (
        f"【对标《{benchmark_title}》节奏拆解立项】\n"
        f"{protagonist['name']}在绝境开局下凭借「{golden_finger['name']}」一步步撕开敌对势力封锁。\n"
        f"全书严格对齐平均句长 {style_profile['avg_sentence_length']} 字、动词密度 {style_profile['verb_density']} 的高能叙事节奏，拒绝灌水。"
    )

    socratic_checks = run_socratic_checks(
        title=new_title,
        genre=genre,
        protagonist=protagonist,
        golden_finger=golden_finger,
        opening_hook=opening_hook,
        tags=tags,
    )

    blueprint = BookBlueprint(
        title=new_title,
        genre=genre,
        target_words=target_words,
        default_style_preset=preset,
        synopsis=synopsis,
        tags=tags,
        protagonist=protagonist,
        golden_finger=golden_finger,
        opening_hook=opening_hook,
        hard_constraints=hard_constraints,
        style_profile=style_profile,
        deconstruction_norm_markdown=norm_markdown,
        socratic_checks=socratic_checks,
        source_mode="single_deconstruct",
        kit_id=kit_id,
    )

    deconstruction_notes = {
        "benchmark_title": benchmark_title,
        "norm_markdown": norm_markdown,
        "chapter_beats_pattern": segments,
        "hook_analysis": {
            "segment_count": len(segments),
            "dialogue_ratio": style_profile["dialogue_ratio"],
            "avg_sentence_length": style_profile["avg_sentence_length"],
        },
    }
    return blueprint, deconstruction_notes, style_profile
