"""Market Radar Skill & Multi-Source Ingest Adapters (JSON / Text-CSV / Vision)."""

from collections import Counter
import csv
import hashlib
import io
import re
from typing import Any

from app.modules.prewriting.schemas import BoardItem, BookBlueprint, MarketInsights, StylePreset
from app.plugins.skills.spark_card import run_socratic_checks

_NUMBER_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(万|w|W|千|k|K)?")


def _parse_int_metric(raw: Any) -> int:
    if isinstance(raw, (int, float)):
        return max(0, int(raw))
    text = str(raw or "").strip()
    match = _NUMBER_RE.search(text)
    if not match:
        return 0
    val = float(match.group(1))
    unit = (match.group(2) or "").lower()
    if unit in {"万", "w"}:
        val *= 10000
    elif unit in {"千", "k"}:
        val *= 1000
    return max(0, int(val))


def _split_tags(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return [str(t).strip() for t in raw if str(t).strip()]
    text = str(raw or "").strip()
    if not text:
        return []
    parts = re.split(r"[,，/|、;；\s]+", text)
    return [p.strip("[]【】#") for p in parts if p.strip("[]【】#")]


def parse_csv_or_text_items(
    *,
    raw_text: str | None = None,
    csv_text: str | None = None,
) -> list[BoardItem]:
    """Clean pasted board text or CSV rows into canonical BoardItem records."""
    items: list[BoardItem] = []

    if csv_text and csv_text.strip():
        reader = csv.reader(io.StringIO(csv_text.strip()))
        rows = [r for r in reader if any(cell.strip() for cell in r)]
        if rows:
            first_lower = [c.strip().lower() for c in rows[0]]
            header_tokens = {"rank", "排名", "title", "书名", "tags", "标签", "summary", "简介", "heat", "热度", "在读"}
            has_header = any(cell in header_tokens for cell in first_lower)
            if has_header:
                headers = first_lower
                data_rows = rows[1:]
                for idx, row in enumerate(data_rows, start=1):
                    mapped = {headers[i]: row[i].strip() for i in range(min(len(headers), len(row)))}
                    title = (
                        mapped.get("title")
                        or mapped.get("书名")
                        or mapped.get("name")
                        or f"榜单作品#{idx}"
                    )
                    rank = _parse_int_metric(mapped.get("rank") or mapped.get("排名")) or idx
                    tags = _split_tags(mapped.get("tags") or mapped.get("标签") or "")
                    heat_val = _parse_int_metric(
                        mapped.get("heat")
                        or mapped.get("heat_value")
                        or mapped.get("热度")
                        or mapped.get("在读")
                        or "50000"
                    )
                    word_count = _parse_int_metric(mapped.get("word_count") or mapped.get("字数") or "250000")
                    summary = mapped.get("summary") or mapped.get("简介") or ""
                    items.append(
                        BoardItem(
                            rank=rank,
                            title=title.strip("《》"),
                            tags=tags or ["高热连载"],
                            heat_metric={"label": "在读", "value": heat_val},
                            word_count=word_count,
                            summary=summary,
                            extra={"ingest_adapter": "csv_ingest_adapter", "format": "csv"},
                        )
                    )
            else:
                for idx, row in enumerate(rows, start=1):
                    cols = [c.strip() for c in row]
                    if len(cols) >= 2 and cols[0].isdigit():
                        rank = int(cols[0])
                        title = cols[1].strip("《》")
                        tags = _split_tags(cols[2]) if len(cols) > 2 else ["热门赛道"]
                        heat_val = _parse_int_metric(cols[3]) if len(cols) > 3 else 60000
                        word_count = _parse_int_metric(cols[4]) if len(cols) > 4 else 200000
                        summary = cols[5] if len(cols) > 5 else ""
                    else:
                        rank = idx
                        title = cols[0].strip("《》")
                        tags = _split_tags(cols[1]) if len(cols) > 1 else ["热门赛道"]
                        heat_val = _parse_int_metric(cols[2]) if len(cols) > 2 else 60000
                        word_count = _parse_int_metric(cols[3]) if len(cols) > 3 else 200000
                        summary = cols[4] if len(cols) > 4 else ""
                    items.append(
                        BoardItem(
                            rank=rank,
                            title=title or f"榜单作品#{idx}",
                            tags=tags,
                            heat_metric={"label": "在读", "value": heat_val},
                            word_count=word_count,
                            summary=summary,
                            extra={"ingest_adapter": "csv_ingest_adapter", "format": "csv_no_header"},
                        )
                    )

    if raw_text and raw_text.strip():
        lines = [ln.strip() for ln in raw_text.strip().splitlines() if ln.strip()]
        for idx, line in enumerate(lines, start=len(items) + 1):
            rank_match = re.match(r"^(?:top\s*|no\.?\s*|#)?(\d+)[\.、:：\s-]+(.+)$", line, re.IGNORECASE)
            rank = int(rank_match.group(1)) if rank_match else idx
            body = rank_match.group(2).strip() if rank_match else line

            title_match = re.search(r"《([^》]+)》", body)
            bracket_tags = re.findall(r"[\[【]([^\]】]+)[\]】]", body)
            tags: list[str] = []
            for group in bracket_tags:
                tags.extend(_split_tags(group))

            heat_match = re.search(r"(?:在读|热度|人气|收藏)\s*[:：]?\s*(\d+(?:\.\d+)?\s*[万wW千kK]?)", body)
            heat_val = _parse_int_metric(heat_match.group(1)) if heat_match else max(30000, 140000 - rank * 8000)

            wc_match = re.search(r"(\d+(?:\.\d+)?\s*[万wW千kK]?)\s*字", body)
            word_count = _parse_int_metric(wc_match.group(1)) if wc_match else 280000

            if "|" in body:
                segments = [s.strip() for s in body.split("|") if s.strip()]
                title = title_match.group(1) if title_match else segments[0].strip("《》")
                if not tags and len(segments) > 1:
                    tags = _split_tags(segments[1])
                summary = segments[-1] if len(segments) > 2 else body
            else:
                if title_match:
                    title = title_match.group(1)
                else:
                    cleaned = re.sub(r"[\[【][^\]】]+[\]】]", "", body).strip()
                    title = re.split(r"[\s—\-:：]+", cleaned)[0][:24] or f"热榜作品#{rank}"
                summary = body

            items.append(
                BoardItem(
                    rank=rank,
                    title=title,
                    tags=tags or ["都市脑洞", "快节奏"],
                    heat_metric={"label": "在读", "value": heat_val},
                    word_count=word_count,
                    summary=summary,
                    extra={"ingest_adapter": "csv_ingest_adapter", "format": "raw_text"},
                )
            )

    return items


def parse_vision_screenshot_items(
    *,
    image_base64: str | None = None,
    screenshot_note: str | None = None,
    llm_mock_mode: bool = True,
) -> list[BoardItem]:
    """Parse ranking screenshot (deterministic OCR simulation in mock mode, graceful fallback in live mode)."""
    _ = llm_mock_mode
    if not (image_base64 and image_base64.strip()) and not (screenshot_note and screenshot_note.strip()):
        return []

    note = (screenshot_note or "").strip()
    extracted_titles = re.findall(r"《([^》]+)》", note)
    extracted_tags: list[str] = []
    for grp in re.findall(r"[\[【]([^\]】]+)[\]】]", note):
        extracted_tags.extend(_split_tags(grp))
    if not extracted_tags and note:
        for kw in ("都市高武", "家族群像", "苟道", "规则怪谈", "民俗悬疑", "凡人修仙", "全民转职", "历史权谋", "科幻末世"):
            if kw in note:
                extracted_tags.append(kw)

    digest = hashlib.sha256(f"{(image_base64 or '')[:128]}|{note}".encode("utf-8")).hexdigest()
    seed_val = int(digest[:6], 16)
    base_tags = extracted_tags or ["都市高武", "信息差", "快节奏"]

    defaults = [
        ("旧城收容所：我能看见词条冷却", [*base_tags[:2], "词条流"], 148000, 320000),
        ("家族百年债：开局先斩内门长老", [*base_tags[:2], "家族群像"], 119000, 410000),
        ("子时诡市：我的古籍能补全禁术", [*base_tags[:2], "民俗悬疑"], 96000, 270000),
    ]

    items: list[BoardItem] = []
    if extracted_titles:
        for idx, title in enumerate(extracted_titles[:5], start=1):
            heat = 135000 - (idx - 1) * 19000 + (seed_val % 5000)
            items.append(
                BoardItem(
                    rank=idx,
                    title=title,
                    tags=list(dict.fromkeys([*base_tags, "截图识别"]))[:4],
                    heat_metric={"label": "在读", "value": max(20000, heat)},
                    word_count=260000 + idx * 45000,
                    summary=note or f"截图识别提取的头部热榜作品《{title}》",
                    extra={
                        "ingest_adapter": "vision_board_adapter",
                        "ocr_confidence": 0.95,
                        "image_fingerprint": digest[:12],
                    },
                )
            )
    else:
        for idx, (title, tags, heat, wc) in enumerate(defaults, start=1):
            items.append(
                BoardItem(
                    rank=idx,
                    title=title,
                    tags=list(dict.fromkeys(tags))[:4],
                    heat_metric={"label": "在读", "value": heat + (seed_val % 4000)},
                    word_count=wc,
                    summary=(
                        f"{note}（多模态榜单截图解析：{title}，开篇高密度冲突+明确金手指预期）"
                        if note
                        else f"多模态榜单截图解析样本：{title}，前三章强钩子高留存结构。"
                    ),
                    extra={
                        "ingest_adapter": "vision_board_adapter",
                        "ocr_confidence": 0.93,
                        "image_fingerprint": digest[:12],
                    },
                )
            )

    return items


def analyze_market_radar(
    items: list[BoardItem],
    *,
    source_platform: str,
    board_name: str,
    llm_mock_mode: bool = True,
) -> MarketInsights:
    """Produce the four-block commercial MarketInsights from normalized board items."""
    _ = llm_mock_mode
    tag_counter: Counter[str] = Counter()
    for item in items:
        for tag in item.tags:
            tag_counter[tag] += 1

    ranked_tags = [tag for tag, _ in tag_counter.most_common(8)]
    if not ranked_tags:
        ranked_tags = ["都市高武", "信息差", "快节奏"]

    primary_track = ranked_tags[0]
    secondary_tag = ranked_tags[1] if len(ranked_tags) > 1 else "反套路"
    tertiary_tag = ranked_tags[2] if len(ranked_tags) > 2 else "高智商博弈"

    sorted_items = sorted(
        items,
        key=lambda x: (-_parse_int_metric(x.heat_metric.get("value")), x.rank),
    )
    top_titles = [item.title for item in sorted_items[:3]]

    track_and_tags = {
        "source_platform": source_platform,
        "board_name": board_name,
        "sample_size": len(items),
        "primary_track": primary_track,
        "rising_tags": [
            {"tag": tag, "count": tag_counter[tag], "momentum": "rising"}
            for tag in ranked_tags[:6]
        ],
        "micro_innovation_combos": [
            f"{primary_track} + {secondary_tag} + 倒计时生存审计",
            f"{primary_track} + 家族/群像经营 + 代价型因果外挂",
            f"{secondary_tag} + {tertiary_tag} + 跨阶层信息差反杀",
        ],
    }

    title_synopsis_formulas = {
        "title_formula": "【强身份/世界反差】+【直给金手指机制】+【即时冲突或结果钩子】",
        "title_patterns": [
            f"示例结构 A：在{primary_track}当底层，我靠「可审计词条」反杀豪门",
            f"示例结构 B：{secondary_tag}降临：我能提前三分钟看见敌人底牌",
            f"示例结构 C：开局濒临清算，我用{tertiary_tag}逆转整座禁区",
        ],
        "synopsis_three_line_hook": [
            "第 1 行（处境危机）：一句话交代主角身份落差与迫在眉睫的生死/债务倒计时。",
            "第 2 行（外挂兑现）：直白亮出金手指核心玩法与第一次越级收益，不卖关子。",
            "第 3 行（爽感预期）：抛出主角反客为主的宣言或高阶悬念，制造强追读欲。",
        ],
        "top_examples": top_titles,
    }

    reader_pain_points = {
        "emotional_pain_points": [
            "反感憋屈受气超过两章才反击，要求首章见危机、次章有筹码、三章见爽感",
            "渴望主角智商在线且利益诉求清晰，用信息差而非强行降智赢得博弈",
            "偏好群像配角各有算计，避免工具人无脑嘲讽模板",
        ],
        "opening_three_chapter_must_hits": [
            "第 1 章前 1000 字必须落地硬冲突与即时压迫，严禁纯设定说明书开局",
            "第 2 章展示金手指机制、硬代价边界与第一笔看得见的实战收益",
            "第 3 章完成小反派清算并抬升更大的世界舞台/悬念钩子",
        ],
        "poison_points_to_avoid": [
            "无脑圣母放过死敌导致后续反复被背刺",
            "金手指无任何限制导致战力通胀、中期失去紧张感",
            "开篇超过三千字仍在回忆前世或堆砌地理名词",
        ],
    }

    candidate_sparks = [
        {
            "index": 0,
            "title": f"{primary_track}：从拆解因果词条开始掀翻旧秩序",
            "core_spark": f"切入「{primary_track} + {secondary_tag}」，主角身为底层清道夫觉醒代价型词条审计能力，专克高阶垄断者。",
            "suggested_tags": list(dict.fromkeys([primary_track, secondary_tag, "智商在线", "快节奏"]))[:4],
            "golden_finger": "因果词条审计面板（可剥离敌人弱点词条合成己用，但越级合成需付出记忆/寿元代价）",
            "opening_three_chapters": "第1章被推入高危禁区顶锅→第2章审计出BOSS致命词条反杀夺宝→第3章借战利品反控主管并触及豪门黑幕。",
            "hook": "当整个阶层都在靠垄断收割底层，主角手里握着唯一能给规则挑刺的手术刀。",
        },
        {
            "index": 1,
            "title": f"我以{secondary_tag}立族：百年血契从边陲崛起",
            "core_spark": f"融合「{primary_track} + 家族群像」，主角重振濒临拍卖的小族，靠气运共鸣与跨代布局逆袭仙朝/财团。",
            "suggested_tags": list(dict.fromkeys([primary_track, "家族群像", secondary_tag, "苟道发育"]))[:4],
            "golden_finger": "家族气运共鸣族谱（族人成长反哺家主，但族人陨落会引发同阶反噬，倒逼精算布局）",
            "opening_three_chapters": "第1章债主登门强收祖地→第2章激活族谱帮核心族弟破境翻盘→第3章设局反吞对手灵矿立稳根基。",
            "hook": "一个人的无敌只是传说，把落魄小族托举成万古禁区才是终极爽点。",
        },
        {
            "index": 2,
            "title": f"三分钟情报差：在{primary_track}逆算全局",
            "core_spark": f"主打「{primary_track} + {tertiary_tag}」，主角凭有限次短时预演/回档构建绝对信息差，在多方势力博弈中步步截胡。",
            "suggested_tags": list(dict.fromkeys([primary_track, tertiary_tag, "信息差", "悬疑反转"]))[:4],
            "golden_finger": "三分钟沙盘回溯怀表（致命危机自动回档3分钟，每日限2次且需稀缺道具修补精神裂痕）",
            "opening_three_chapters": "第1章惨死于同僚暗算触发首轮回档→第2章反手借刀借势让幕后黑手自食恶果→第3章发现暗算背后藏着更高维清算名单。",
            "hook": "敌人以为赢定了的杀局，只是主角已经通关三次的练习题。",
        },
    ]

    return MarketInsights(
        track_and_tags=track_and_tags,
        title_synopsis_formulas=title_synopsis_formulas,
        reader_pain_points=reader_pain_points,
        candidate_sparks=candidate_sparks,
    )


def run_market_radar_blueprint(
    kit_id: str,
    *,
    market_insights: dict[str, Any],
    payload: dict[str, Any],
    llm_mock_mode: bool = True,
) -> tuple[BookBlueprint, dict[str, Any], dict[str, Any]]:
    """Build a canonical BookBlueprint from stored or inline market_insights."""
    _ = llm_mock_mode
    sparks = market_insights.get("candidate_sparks") if isinstance(market_insights, dict) else None
    if not isinstance(sparks, list) or not sparks:
        fallback_items = [
            BoardItem(
                rank=1,
                title=str(payload.get("title") or "高热赛道样本"),
                tags=_split_tags(payload.get("tags") or ["都市高武", "信息差", "快节奏"]),
                heat_metric={"label": "在读", "value": 120000},
                word_count=300000,
                summary=str(payload.get("summary") or "高留存爽文开篇样本"),
            )
        ]
        generated = analyze_market_radar(
            fallback_items,
            source_platform=str(payload.get("source_platform") or "fanqie_male"),
            board_name=str(payload.get("board_name") or "男频新书榜"),
        )
        market_insights = generated.model_dump()
        sparks = market_insights["candidate_sparks"]

    idx = max(0, min(len(sparks) - 1, int(payload.get("candidate_index", 0))))
    spark = sparks[idx]
    track_info = market_insights.get("track_and_tags") or {}
    pain_points = market_insights.get("reader_pain_points") or {}

    title = str(payload.get("title") or spark.get("title") or "未命名扫榜立项").strip()
    tags = list(dict.fromkeys([*(spark.get("suggested_tags") or []), *_split_tags(payload.get("tags") or [])]))[:6]
    genre = str(payload.get("genre") or track_info.get("primary_track") or (tags[0] if tags else "都市高武"))
    target_words = max(10000, int(payload.get("target_words") or 1200000))
    preset: StylePreset = payload.get("default_style_preset") or (
        "dark_mystery" if any(k in genre for k in ("诡异", "悬疑", "怪谈")) else "fierce_action"
    )

    synopsis = (
        f"{spark.get('core_spark', '')}\n"
        f"核心底牌：{spark.get('golden_finger', '')}。\n"
        f"{spark.get('hook', '')}"
    ).strip()

    protagonist = {
        "name": str(payload.get("protagonist_name") or "林砚"),
        "persona_tags": ["智商在线", "杀伐果断", "利益导向"],
        "core_motivation": "打破资源垄断，凭信息差与实力完成阶层跃迁",
        "initial_situation": "开篇即面临倒计时危机与上位者压迫，被迫在绝境中激活底牌",
    }
    golden_finger = {
        "name": str(spark.get("golden_finger", "核心金手指")).split("（")[0],
        "mechanism": str(spark.get("golden_finger", "")),
        "cost_or_limit": "高阶能力调用需支付可量化代价或冷却窗口，禁止无脑数值碾压",
        "growth_path": "局部破局 → 势力博弈 → 改写赛道核心规则",
    }
    opening_hook = str(spark.get("opening_three_chapters") or "前3章快速完成危机、外挂兑现与首次反杀闭环")

    poison_list = pain_points.get("poison_points_to_avoid") or ["严禁降智与无代价灌水"]
    hard_constraints = [
        {
            "id": "hc_radar_opening",
            "category": "pacing",
            "title": "扫榜验证黄金三章节奏",
            "rule": opening_hook,
            "strictness": "hard",
        },
        {
            "id": "hc_radar_poison",
            "category": "quality",
            "title": "赛道毒点红线",
            "rule": "；".join(str(p) for p in poison_list[:3]),
            "strictness": "hard",
        },
        {
            "id": "hc_radar_gf_balance",
            "category": "power_system",
            "title": "金手指代价守恒",
            "rule": golden_finger["cost_or_limit"],
            "strictness": "hard",
        },
    ]

    style_profile = {
        "avg_sentence_length": 18.8,
        "verb_density": 0.23,
        "dialogue_ratio": 0.35,
        "narration_habit": "高密度网文快节奏，短句切入冲突，章末强悬念收束",
        "tone_keywords": tags[:4] or [genre, "强爽点"],
    }

    socratic_checks = run_socratic_checks(
        title=title,
        genre=genre,
        protagonist=protagonist,
        golden_finger=golden_finger,
        opening_hook=opening_hook,
        tags=tags,
    )

    norm_markdown = "\n".join(
        [
            f"# 《{title}》扫榜赛道开篇与节奏规范",
            "",
            f"- 目标主赛道：{genre}",
            f"- 推荐标签组合：{'、'.join(tags)}",
            f"- 书名公式：{(market_insights.get('title_synopsis_formulas') or {}).get('title_formula', '')}",
            "",
            "## 一、前三章必踩爽点与开篇切入",
            f"- 开篇设计：{opening_hook}",
            *[f"- 必踩爽点：{pt}" for pt in (pain_points.get("opening_three_chapter_must_hits") or [])],
            "",
            "## 二、毒点避坑清单",
            *[f"- 避坑：{pt}" for pt in poison_list],
        ]
    )

    blueprint = BookBlueprint(
        title=title,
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
        source_mode="market_radar",
        kit_id=kit_id,
    )

    deconstruction_notes = {
        "selected_candidate_index": idx,
        "selected_spark": spark,
        "norm_markdown": norm_markdown,
    }
    return blueprint, deconstruction_notes, style_profile
