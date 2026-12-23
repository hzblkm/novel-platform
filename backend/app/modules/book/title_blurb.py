"""Lightweight commercial book title + blurb generator.

No new database tables required. Reads existing book/world_bible/planning_kit/chapters
context on demand (scoped by workspace_id) and returns:
- 10 commercial-oriented titles (covering 短钩子 / 反差 / 爽点)
- 3 blurb variants (番茄强情绪快节奏版 / 起点稳重格局版 / 通用钩子版)
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from app.core.config import get_settings
from app.core.errors import NotFoundError
from app.repositories.base import StateStore
from app.schemas.api import (
    BlurbVariant,
    TitleBlurbGenerateRequest,
    TitleBlurbGenerateResponse,
    TitleBlurbItem,
)

logger = logging.getLogger(__name__)

_BLURB_SPECS: tuple[tuple[str, str], ...] = (
    ("fanqie", "番茄强情绪快节奏版"),
    ("qidian", "起点稳重格局版"),
    ("general", "通用钩子版"),
)

_TITLE_STYLES: tuple[str, ...] = (
    "短钩子",
    "短钩子",
    "短钩子",
    "反差",
    "反差",
    "反差",
    "爽点",
    "爽点",
    "爽点",
    "爽点",
)


def _decode_json(raw: Any, default: Any) -> Any:
    if raw is None:
        return default
    if isinstance(raw, str):
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return default
    return raw


def _extract_json_block(text: str) -> Any | None:
    cleaned = text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]+?)\s*```", cleaned)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    s_idx = cleaned.find("{")
    e_idx = cleaned.rfind("}")
    if s_idx != -1 and e_idx > s_idx:
        try:
            return json.loads(cleaned[s_idx : e_idx + 1])
        except json.JSONDecodeError:
            return None
    return None


def _compact(text: str, limit: int = 200) -> str:
    collapsed = " ".join((text or "").split())
    if len(collapsed) <= limit:
        return collapsed
    return collapsed[:limit].rstrip("，。；、 ") + "…"


def _extract_chapter_digest(row: dict[str, Any]) -> str:
    beats = _decode_json(row.get("beats"), [])
    beat_parts: list[str] = []
    if isinstance(beats, list):
        for b in beats[:4]:
            if not isinstance(b, dict):
                continue
            b_title = str(b.get("title") or "").strip()
            b_summary = str(b.get("summary") or "").strip()
            piece = f"{b_title}：{b_summary}" if b_title and b_summary else (b_summary or b_title)
            if piece:
                beat_parts.append(piece)
    if beat_parts:
        return _compact("；".join(beat_parts), 220)
    return _compact(str(row.get("content") or ""), 220)


def _pick_core_phrase(text: str, fallback: str) -> str:
    cleaned = " ".join((text or "").split())
    if not cleaned:
        return fallback
    parts = [p.strip(" ，。；：！？、“”\"'《》【】()") for p in re.split(r"[。！？；\n]", cleaned)]
    for part in parts:
        if 4 <= len(part) <= 22:
            return part
    return cleaned[:18].rstrip("，。；、 ") or fallback


async def _load_book_context(
    store: StateStore, workspace_id: str, book_id: str
) -> tuple[dict[str, Any], dict[str, Any]]:
    book_row = await store.fetch_one(
        "SELECT id, title, description, genre FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": workspace_id},
    )
    if book_row is None:
        raise NotFoundError("book not found")

    ws_row = await store.fetch_one(
        "SELECT settings FROM workspaces WHERE id = :ws",
        {"ws": workspace_id},
    )
    ws_settings = _decode_json(ws_row["settings"] if ws_row else None, {})
    bible_map = ws_settings.get("world_bibles") if isinstance(ws_settings, dict) else {}
    bible = bible_map.get(book_id) if isinstance(bible_map, dict) and isinstance(bible_map.get(book_id), dict) else {}

    world_title = str(bible.get("title") or book_row.get("title") or "未命名作品").strip()
    world_genre = str(bible.get("genre") or book_row.get("genre") or "网文连载").strip()
    world_synopsis = str(bible.get("synopsis") or book_row.get("description") or "").strip()

    constraints_raw = bible.get("hardConstraints") or []
    constraints: list[str] = []
    if isinstance(constraints_raw, list):
        for c in constraints_raw[:5]:
            if isinstance(c, dict):
                t = str(c.get("title") or "").strip()
                r = str(c.get("rule") or "").strip()
                if t and r:
                    constraints.append(f"{t}：{r}")
                elif r or t:
                    constraints.append(r or t)

    world_setting = ""
    selling_points: list[str] = []
    try:
        kit_row = await store.fetch_one(
            "SELECT blueprint_data FROM planning_kits "
            "WHERE workspace_id = :ws AND book_id = :book LIMIT 1",
            {"ws": workspace_id, "book": book_id},
        )
        if kit_row is not None:
            bp = _decode_json(kit_row.get("blueprint_data"), {})
            if isinstance(bp, dict):
                world_setting = str(bp.get("world_setting") or "").strip()
                sp = bp.get("core_selling_points")
                if isinstance(sp, list):
                    selling_points = [str(x).strip() for x in sp[:4] if str(x).strip()]
                if not world_synopsis:
                    world_synopsis = str(bp.get("logline") or bp.get("golden_blurb") or "").strip()
    except Exception as exc:
        logger.debug("planning_kits lookup skipped for book %s: %s", book_id, exc)

    chapter_rows = await store.fetch_all(
        "SELECT num, title, content, beats FROM chapters "
        "WHERE workspace_id = :ws AND book_id = :book AND num <= 3 "
        "ORDER BY num ASC LIMIT 3",
        {"ws": workspace_id, "book": book_id},
    )
    chapter_digests: list[dict[str, Any]] = []
    for row in chapter_rows:
        digest = _extract_chapter_digest(dict(row))
        if digest or str(row.get("title") or "").strip():
            chapter_digests.append(
                {
                    "num": int(row["num"]),
                    "title": str(row.get("title") or f"第{row['num']}章"),
                    "summary": digest,
                }
            )

    context = {
        "book_title": world_title,
        "genre": world_genre,
        "synopsis": _compact(world_synopsis, 360),
        "world_setting": _compact(world_setting, 300),
        "hard_constraints": constraints,
        "selling_points": selling_points,
        "chapters": chapter_digests,
    }
    return ws_settings if isinstance(ws_settings, dict) else {}, context


def _build_mock_result(
    *,
    book_title: str,
    genre: str,
    premise: str,
    context: dict[str, Any],
) -> tuple[list[TitleBlurbItem], list[BlurbVariant]]:
    core_genre = (genre.split("·")[0].strip() if "·" in genre else genre).strip() or "长篇"
    chapter_hint = ""
    chapters = context.get("chapters") or []
    if chapters:
        chapter_hint = "；".join(
            f"第{c['num']}章《{c['title']}》{_compact(c.get('summary', ''), 48)}"
            for c in chapters[:3]
        )

    seed_text = premise.strip() or context.get("synopsis") or context.get("world_setting") or book_title
    hook_phrase = _pick_core_phrase(seed_text, f"{core_genre}风云再起")
    short_tag = hook_phrase[:10].rstrip("，。；、 ") or book_title[:8]

    titles = [
        TitleBlurbItem(title=f"开局{short_tag}，全城跪求我别动手", style="短钩子", hook="强开局冲突 + 即时反馈悬念"),
        TitleBlurbItem(title=f"别惹那个{core_genre}人，他连底牌都没翻", style="短钩子", hook="短句留白，强化主角神秘感"),
        TitleBlurbItem(title=f"这一局，我从第1章就看穿了终局", style="短钩子", hook="先知信息差钩子，直击追读欲"),
        TitleBlurbItem(title=f"你们当他是弃子，他却把规则全改了", style="反差", hook="底层身份与破局掌控力的强反差"),
        TitleBlurbItem(title=f"人人都说此路绝境，我偏在这里封神", style="反差", hook="绝境预期与逆势崛起的反差张力"),
        TitleBlurbItem(title=f"表面最守规矩的人，掀桌时最狠", style="反差", hook="人设表里不一，记忆点鲜明"),
        TitleBlurbItem(title=f"{book_title}：我有一本账，专收天下恶果", style="爽点", hook="借用书名核心意象，凸显清算爽感"),
        TitleBlurbItem(title=f"从零开始横推{core_genre}，我只讲因果不讲情面", style="爽点", hook="干净利落的升级与打脸预期"),
        TitleBlurbItem(title=f"退路断尽那天，我的金手指终于到账了", style="爽点", hook="绝处逢生 + 破局回报直给"),
        TitleBlurbItem(title=f"步步算计到绝巅：这一次换我执棋", style="爽点", hook="智斗翻盘与格局跃迁双重爽点"),
    ]

    constraint_line = ""
    if context.get("hard_constraints"):
        constraint_line = f"偏偏这个世界铁律森严——{context['hard_constraints'][0]}。"

    digest_tail = f"开篇三章已见锋芒：{chapter_hint}。" if chapter_hint else ""
    summary_body = _compact(seed_text, 160)

    fanqie_blurb = (
        f"【{core_genre}·强节奏·反杀爽文】\n"
        f"{summary_body}\n"
        f"所有人都以为他必死无疑，没人知道他早就看穿了局中死穴。{constraint_line}"
        f"第一波打脸来的比谁都快，欠他的连本带利讨回来，想踩他的统统反噬！\n"
        f"{digest_tail}不圣母、不拖沓，一路掀桌一路爽，点开第一章直接停不下来！"
    )
    qidian_blurb = (
        f"{summary_body}\n"
        f"{constraint_line}"
        f"在这盘横跨势力与人心的棋局里，主角既非天命宠儿，也无无代价的捷径，只能凭一手筹谋与隐忍，从微末处一点点撕开秩序的裂口。\n"
        f"{digest_tail}"
        f"且看他如何借势而起，在风云变幻的{genre}格局中，走出一条属于自己的大道。"
    )
    general_blurb = (
        f"如果重来一次，你会顺着规矩苟活，还是亲手掀翻棋盘？\n"
        f"{summary_body}\n"
        f"{constraint_line}{digest_tail}"
        f"悬念层层加码，反转紧扣人心——当所有人都以为胜券在握时，真正的底牌才刚刚翻开。"
    )

    blurbs = [
        BlurbVariant(key="fanqie", label="番茄强情绪快节奏版", content=fanqie_blurb),
        BlurbVariant(key="qidian", label="起点稳重格局版", content=qidian_blurb),
        BlurbVariant(key="general", label="通用钩子版", content=general_blurb),
    ]
    return titles, blurbs


def _normalize_output(
    parsed: Any,
    fallback_titles: list[TitleBlurbItem],
    fallback_blurbs: list[BlurbVariant],
) -> tuple[list[TitleBlurbItem], list[BlurbVariant]]:
    titles: list[TitleBlurbItem] = []
    if isinstance(parsed, dict) and isinstance(parsed.get("titles"), list):
        for idx, item in enumerate(parsed["titles"]):
            if not isinstance(item, dict):
                continue
            raw_title = str(item.get("title") or "").strip().strip("《》")
            if not raw_title:
                continue
            style = str(item.get("style") or _TITLE_STYLES[min(idx, len(_TITLE_STYLES) - 1)]).strip()
            if style not in ("短钩子", "反差", "爽点"):
                style = _TITLE_STYLES[min(idx, len(_TITLE_STYLES) - 1)]
            hook = str(item.get("hook") or "").strip()
            titles.append(TitleBlurbItem(title=raw_title, style=style, hook=hook))
            if len(titles) >= 10:
                break

    existing_titles = {t.title for t in titles}
    for fb in fallback_titles:
        if len(titles) >= 10:
            break
        if fb.title not in existing_titles:
            titles.append(fb)
            existing_titles.add(fb.title)
    titles = titles[:10]

    blurb_map: dict[str, str] = {}
    if isinstance(parsed, dict) and isinstance(parsed.get("blurbs"), list):
        for item in parsed["blurbs"]:
            if not isinstance(item, dict):
                continue
            key = str(item.get("key") or "").strip().lower()
            content = str(item.get("content") or "").strip()
            if key in ("fanqie", "qidian", "general") and content:
                blurb_map[key] = content

    fallback_map = {b.key: b.content for b in fallback_blurbs}
    blurbs = [
        BlurbVariant(key=key, label=label, content=blurb_map.get(key) or fallback_map[key])
        for key, label in _BLURB_SPECS
    ]
    return titles, blurbs


async def generate_title_and_blurb(
    store: StateStore,
    *,
    workspace_id: str,
    user_id: str,
    book_id: str,
    payload: TitleBlurbGenerateRequest,
) -> TitleBlurbGenerateResponse:
    ws_settings, context = await _load_book_context(store, workspace_id, book_id)

    premise = payload.premise.strip()
    effective_genre = payload.genre.strip() or context["genre"]
    use_ctx = bool(payload.use_book_context)

    if premise and use_ctx:
        source_mode = "mixed"
    elif premise and not use_ctx:
        source_mode = "custom"
    else:
        source_mode = "book_context"

    effective_context = context if use_ctx or not premise else {
        "book_title": context["book_title"],
        "genre": effective_genre,
        "synopsis": "",
        "world_setting": "",
        "hard_constraints": [],
        "selling_points": [],
        "chapters": [],
    }

    fallback_titles, fallback_blurbs = _build_mock_result(
        book_title=context["book_title"],
        genre=effective_genre,
        premise=premise,
        context=effective_context,
    )

    titles, blurbs = fallback_titles, fallback_blurbs

    if not get_settings().llm_mock_mode:
        from app.modules.llm_gateway.gateway import gateway

        byok_cfg = ws_settings.get("byok") if isinstance(ws_settings.get("byok"), dict) else {}
        api_key = await gateway.byok_key(store, workspace_id, user_id, "default")
        model = str(byok_cfg.get("model") or "").strip() or None
        api_base = str(byok_cfg.get("base_url") or "").strip() or None

        system_prompt = (
            "你是资深中文网文商业策划与书名简介操盘手（精通番茄、起点双平台投放转化）。\n"
            "请严格输出合法 JSON 对象，不要包含额外解释，结构如下：\n"
            "{\n"
            '  "titles": [\n'
            '    {"title": "书名（不含书名号）", "style": "短钩子|反差|爽点", "hook": "一句话说明抓手/转化点"}\n'
            "  ],\n"
            '  "blurbs": [\n'
            '    {"key": "fanqie", "label": "番茄强情绪快节奏版", "content": "120-260字，强冲突短句、情绪拉满、结尾强钩子"},\n'
            '    {"key": "qidian", "label": "起点稳重格局版", "content": "150-300字，世界观质感、主角弧光与格局期待感"},\n'
            '    {"key": "general", "label": "通用钩子版", "content": "100-220字，高概念提问+反差冲突+悬念收尾"}\n'
            "  ]\n"
            "}\n"
            "要求：\n"
            "1. titles 必须正好 10 个，风格分布覆盖 短钩子(3个)、反差(3个)、爽点(4个)，切忌老套空洞。\n"
            "2. blurbs 必须正好 3 版，key 分别为 fanqie、qidian、general。\n"
            "3. 严格贴合给出的核心梗概、卖点、世界观或前 3 章摘要，不得凭空编造与设定冲突的内容。"
        )

        prompt_parts: list[str] = [f"题材定位：{effective_genre}"]
        if payload.target_audience.strip():
            prompt_parts.append(f"目标受众/频道：{payload.target_audience.strip()}")
        if premise:
            prompt_parts.append(f"作者输入的核心梗概/卖点：\n{premise}")
        if use_ctx or not premise:
            prompt_parts.append(f"当前书名：{context['book_title']}")
            if context["synopsis"]:
                prompt_parts.append(f"世界观简介：{context['synopsis']}")
            if context["world_setting"]:
                prompt_parts.append(f"世界观设定：{context['world_setting']}")
            if context["hard_constraints"]:
                prompt_parts.append("硬约束：\n- " + "\n- ".join(context["hard_constraints"]))
            if context["selling_points"]:
                prompt_parts.append("核心卖点：\n- " + "\n- ".join(context["selling_points"]))
            if context["chapters"]:
                ch_lines = [
                    f"第{c['num']}章《{c['title']}》：{c['summary']}"
                    for c in context["chapters"]
                ]
                prompt_parts.append("前3章摘要：\n" + "\n".join(ch_lines))

        try:
            raw = await gateway.complete(
                [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": "\n\n".join(prompt_parts)},
                ],
                model=model,
                api_key=api_key,
                api_base=api_base,
                timeout=90.0,
                max_attempts=2,
                workspace_id=workspace_id,
                trace_name="books.title_blurb",
            )
            parsed = _extract_json_block(raw)
            if parsed is not None:
                titles, blurbs = _normalize_output(parsed, fallback_titles, fallback_blurbs)
            else:
                logger.warning("title_blurb LLM returned non-JSON for book %s; using fallback", book_id)
        except Exception as exc:
            logger.warning("title_blurb LLM call failed for book %s: %s", book_id, exc)

    return TitleBlurbGenerateResponse(
        book_id=book_id,
        source_mode=source_mode,
        context_used={
            "used_book_context": use_ctx or not premise,
            "has_premise": bool(premise),
            "genre": effective_genre,
            "chapters_count": len(effective_context.get("chapters") or []),
            "constraints_count": len(effective_context.get("hard_constraints") or []),
        },
        titles=titles,
        blurbs=blurbs,
    )
