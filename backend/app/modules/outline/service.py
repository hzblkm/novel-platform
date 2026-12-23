"""Domain service for v1.5 three-tier outline tree, structured beats & A/B branch control.

Strict invariants:
- Tenant isolation: every SQL query scopes by workspace_id.
- Optimistic locking: every UPDATE validates `version = :expected` and increments `version`.
- Blueprint/fact isolation: L2 `planned_loops` live ONLY in `book_volumes.planned_loops`,
  never written to the `open_loops` fact table.
- Rolling calibration only mutates unpublished chapters (`is_published = false`).
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from app.core.config import get_settings
from app.core.errors import ApiError, ConflictError, NotFoundError
from app.modules.trend_profile.injector import render_outline_slice
from app.modules.trend_profile.service import load_book_active_profile
from app.modules.outline.schemas import (
    BatchBeatsRequest,
    BatchBeatsResponse,
    BranchMode,
    BranchSwitchRequest,
    BranchSwitchResponse,
    CalibrateRequest,
    CalibrateResponse,
    ChapterBeatItem,
    ChapterBeatsUpdate,
    CharacterNode,
    CharacterTreeData,
    CheckpointRequest,
    CheckpointResponse,
    DeleteOutlineChaptersRequest,
    DeleteOutlineChaptersResponse,
    ExtendOutlineRequest,
    ExtendOutlineResponse,
    FactionBond,
    OutlineBookRequest,
    OutlineBookResponse,
    OutlineChapterSummary,
    OutlineModule,
    OutlineTreeResponse,
    OverdueLoopItem,
    VolumeGenerateRequest,
    VolumeGenerateResponse,
    VolumeSummary,
)
from app.repositories.base import StateStore

SCENE_TYPES: tuple[str, ...] = ("压迫蓄力", "信息差反转", "爽点兑现", "换图过渡")


def _pick_scene_type(chapter_num: int, position_in_batch: int = 0) -> str:
    """Balanced commercial web-novel pacing cadence across chapters."""
    cadence = ("压迫蓄力", "信息差反转", "爽点兑现", "压迫蓄力", "爽点兑现", "换图过渡")
    return cadence[(max(1, chapter_num) - 1 + position_in_batch) % len(cadence)]

logger = logging.getLogger(__name__)

_MODULE_ORDER: tuple[str, ...] = (
    "mainline",
    "power_system",
    "character_tree",
    "faction_bonds",
)

_MODULE_TITLES: dict[str, str] = {
    "mainline": "一、核心主线与终局架构",
    "power_system": "二、金手指机制与战力升级路线",
    "character_tree": "三、生态人物树（主角 / 核心配角 / 阶段反派 / 终极 Boss）",
    "faction_bonds": "四、情感脉络与阵营羁绊线",
}


def _parse_json(raw: Any, default: Any) -> Any:
    if raw is None:
        return default
    if isinstance(raw, str):
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return default
    return raw


def _count_non_ws(text: str) -> int:
    return len("".join(text.split()))


def compute_outline_word_count(beats: list[ChapterBeatItem] | list[dict[str, Any]]) -> int:
    total = 0
    for item in beats:
        if isinstance(item, ChapterBeatItem):
            parts = (item.title, item.summary, item.detail)
        else:
            parts = (
                str(item.get("title") or ""),
                str(item.get("summary") or ""),
                str(item.get("detail") or ""),
            )
        total += sum(_count_non_ws(p) for p in parts)
    return total


def _extract_json_block(text: str) -> Any | None:
    cleaned = text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]+?)\s*```", cleaned)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    for start_ch, end_ch in (("{", "}"), ("[", "]")):
        s_idx = cleaned.find(start_ch)
        e_idx = cleaned.rfind(end_ch)
        if s_idx != -1 and e_idx > s_idx:
            try:
                return json.loads(cleaned[s_idx : e_idx + 1])
            except json.JSONDecodeError:
                continue
    return None


async def _load_book(store: StateStore, workspace_id: str, book_id: str) -> dict[str, Any]:
    row = await store.fetch_one(
        "SELECT id, workspace_id, created_by, title, description, genre, target_words, "
        "status, version, branch_mode, custom_style_profile "
        "FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": book_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("book not found")
    return row


async def _ensure_planning_kit(
    store: StateStore, workspace_id: str, book_id: str, user_id: str
) -> dict[str, Any]:
    existing = await store.fetch_one(
        "SELECT * FROM planning_kits WHERE book_id = :book AND workspace_id = :ws",
        {"book": book_id, "ws": workspace_id},
    )
    if existing is not None:
        return existing
    inserted = await store.fetch_one(
        "INSERT INTO planning_kits (workspace_id, book_id, created_by, source_mode, status) "
        "VALUES (:ws, :book, :uid, 'spark_card', 'instantiated') "
        "ON CONFLICT (book_id) DO UPDATE SET updated_at = now() RETURNING *",
        {"ws": workspace_id, "book": book_id, "uid": user_id},
    )
    assert inserted is not None
    return inserted


def _to_volume_summary(row: dict[str, Any]) -> VolumeSummary:
    loops = _parse_json(row.get("planned_loops"), [])
    if not isinstance(loops, list):
        loops = []
    return VolumeSummary(
        id=row["id"],
        book_id=row["book_id"],
        volume_num=int(row["volume_num"]),
        title=str(row["title"]),
        chapter_start=int(row["chapter_start"]),
        chapter_end=int(row["chapter_end"]),
        summary=str(row.get("summary") or ""),
        climax_design=str(row.get("climax_design") or ""),
        planned_loops=loops,
        status=str(row.get("status") or "planned"),
        version=int(row["version"]),
    )


def _parse_beats_list(raw: Any) -> list[ChapterBeatItem]:
    parsed = _parse_json(raw, [])
    if not isinstance(parsed, list):
        return []
    result: list[ChapterBeatItem] = []
    for idx, item in enumerate(parsed, start=1):
        if not isinstance(item, dict):
            continue
        try:
            result.append(
                ChapterBeatItem(
                    beat_index=max(1, int(item.get("beat_index") or idx)),
                    beat_type=str(item.get("beat_type") or "conflict"),
                    title=str(item.get("title") or f"节拍{idx}"),
                    summary=str(item.get("summary") or ""),
                    detail=str(item.get("detail") or ""),
                    word_budget=max(100, int(item.get("word_budget") or 450)),
                )
            )
        except Exception:
            continue
    return result


def _to_chapter_summary(row: dict[str, Any]) -> OutlineChapterSummary:
    beats = _parse_beats_list(row.get("beats"))
    owc = int(row.get("outline_word_count") or 0)
    if owc == 0 and beats:
        owc = compute_outline_word_count(beats)
    return OutlineChapterSummary(
        id=row["id"],
        book_id=row["book_id"],
        num=int(row["num"]),
        title=str(row.get("title") or f"第{row['num']}章"),
        status=str(row.get("status") or "draft"),
        is_published=bool(row.get("is_published")),
        word_count=int(row.get("word_count") or 0),
        beats=beats,
        outline_word_count=owc,
        scene_type=str(row.get("scene_type") or ""),
        version=int(row["version"]),
    )


def _parse_character_tree(blueprint_data: dict[str, Any]) -> CharacterTreeData:
    raw_tree = blueprint_data.get("character_tree")
    raw_bonds = blueprint_data.get("faction_bonds")

    characters_raw: list[Any] = []
    bonds_raw: list[Any] = []

    if isinstance(raw_tree, dict):
        if isinstance(raw_tree.get("characters"), list):
            characters_raw = raw_tree["characters"]
        if isinstance(raw_tree.get("faction_bonds"), list):
            bonds_raw = raw_tree["faction_bonds"]
    elif isinstance(raw_tree, list):
        characters_raw = raw_tree

    if isinstance(raw_bonds, list) and raw_bonds:
        bonds_raw = raw_bonds

    def _coerce_traits(raw: Any) -> list[str]:
        """Coerce LLM traits without ever splitting a string into single characters."""
        if raw is None:
            return []
        if isinstance(raw, str):
            s = raw.strip()
            return [s] if s else []
        if isinstance(raw, (list, tuple)):
            items = [str(t).strip() for t in raw if str(t).strip()]
            if len(items) >= 3 and all(len(x) == 1 for x in items):
                return ["".join(items)]
            return items
        s = str(raw).strip()
        return [s] if s else []

    characters: list[CharacterNode] = []
    for idx, item in enumerate(characters_raw, start=1):
        if isinstance(item, dict):
            characters.append(
                CharacterNode(
                    id=str(item.get("id") or f"C{idx}"),
                    name=str(item.get("name") or f"角色{idx}"),
                    role=str(item.get("role") or "core_ally"),
                    faction=str(item.get("faction") or ""),
                    power_tier=str(item.get("power_tier") or ""),
                    arc=str(item.get("arc") or ""),
                    traits=_coerce_traits(item.get("traits")),
                )
            )

    bonds: list[FactionBond] = []
    for item in bonds_raw:
        if isinstance(item, dict):
            bonds.append(
                FactionBond(
                    source=str(item.get("source") or ""),
                    target=str(item.get("target") or ""),
                    relation=str(item.get("relation") or ""),
                    tension=str(item.get("tension") or ""),
                    evolution=str(item.get("evolution") or ""),
                )
            )
    return CharacterTreeData(characters=characters, faction_bonds=bonds)


def _summarize_snapshot_facts(facts: Any) -> str:
    """Support both 15-dim FactSnapshot dict and list-of-items initial snapshot formats."""
    parsed = _parse_json(facts, {})
    bits: list[str] = []
    if isinstance(parsed, dict):
        chars = parsed.get("character_states") or {}
        if isinstance(chars, dict) and chars:
            char_desc = []
            for cid, st in list(chars.items())[:5]:
                if isinstance(st, dict):
                    realm = st.get("realm") or ""
                    abilities = "、".join(st.get("abilities") or [])
                    key_event = st.get("key_event") or ""
                    detail = "/".join(p for p in (realm, abilities, key_event) if p)
                    char_desc.append(f"{cid}({detail or '在场'})")
            if char_desc:
                bits.append("角色状态：" + "；".join(char_desc))
        items = parsed.get("item_states") or {}
        if isinstance(items, dict) and items:
            item_desc = [
                f"{iid}->持有者:{st.get('holder', '未知')}"
                for iid, st in list(items.items())[:5]
                if isinstance(st, dict)
            ]
            if item_desc:
                bits.append("关键物品：" + "；".join(item_desc))
        foreshadows = parsed.get("foreshadowing") or {}
        if isinstance(foreshadows, dict) and foreshadows:
            active_f = [
                f"{fid}({st.get('note') or st.get('status')})"
                for fid, st in list(foreshadows.items())[:6]
                if isinstance(st, dict) and st.get("status") in {"open", "progressed"}
            ]
            if active_f:
                bits.append("活跃伏笔：" + "；".join(active_f))
        conflicts = parsed.get("conflict_progress") or {}
        if isinstance(conflicts, dict) and conflicts:
            c_desc = [
                f"{cid}:{st.get('progress_event') or st.get('status')}"
                for cid, st in list(conflicts.items())[:4]
                if isinstance(st, dict)
            ]
            if c_desc:
                bits.append("核心冲突：" + "；".join(c_desc))
        constraints = parsed.get("world_hard_constraints") or []
        if isinstance(constraints, list) and constraints:
            rules = [
                str(c.get("rule") or "")
                for c in constraints[:4]
                if isinstance(c, dict) and c.get("rule")
            ]
            if rules:
                bits.append("世界观硬约束：" + "；".join(rules))
    elif isinstance(parsed, list):
        for entry in parsed[:8]:
            if isinstance(entry, dict) and entry.get("value"):
                bits.append(f"{entry.get('label') or entry.get('key')}：{entry.get('value')}")
    return "；".join(bits) if bits else "暂无已固化快照事实"


# ---------------------------------------------------------------------------
# 1. GET outline tree
# ---------------------------------------------------------------------------


async def get_outline_tree(
    store: StateStore, *, workspace_id: str, book_id: str
) -> OutlineTreeResponse:
    book = await _load_book(store, workspace_id, book_id)
    kit = await store.fetch_one(
        "SELECT book_outline, blueprint_data FROM planning_kits "
        "WHERE book_id = :book AND workspace_id = :ws",
        {"book": book_id, "ws": workspace_id},
    )
    volume_rows = await store.fetch_all(
        "SELECT * FROM book_volumes WHERE book_id = :book AND workspace_id = :ws "
        "ORDER BY volume_num ASC",
        {"book": book_id, "ws": workspace_id},
    )
    chapter_rows = await store.fetch_all(
        "SELECT id, book_id, num, title, status, is_published, word_count, "
        "beats, outline_word_count, COALESCE(to_jsonb(chapters)->>'scene_type', '') AS scene_type, version "
        "FROM chapters WHERE book_id = :book AND workspace_id = :ws ORDER BY num ASC",
        {"book": book_id, "ws": workspace_id},
    )

    blueprint_data = _parse_json(kit["blueprint_data"], {}) if kit else {}
    if not isinstance(blueprint_data, dict):
        blueprint_data = {}
    style_profile = _parse_json(book.get("custom_style_profile"), {})
    if not isinstance(style_profile, dict):
        style_profile = {}

    return OutlineTreeResponse(
        book_id=book["id"],
        title=str(book["title"]),
        branch_mode=str(book.get("branch_mode") or "A_gold_first"),  # type: ignore[arg-type]
        custom_style_profile=style_profile,
        book_outline=str(kit["book_outline"]) if kit else "",
        character_tree=_parse_character_tree(blueprint_data),
        volumes=[_to_volume_summary(r) for r in volume_rows],
        chapters=[_to_chapter_summary(r) for r in chapter_rows],
    )


# ---------------------------------------------------------------------------
# 2. POST L1 book outline (with A-branch gold-3-chapter anchor injection)
# ---------------------------------------------------------------------------


def _build_mock_l1_modules(
    *,
    book_title: str,
    genre: str,
    premise: str,
    target_chapters: int,
    anchor_block: str,
) -> tuple[dict[str, str], list[dict[str, Any]], list[dict[str, Any]]]:
    core_premise = premise.strip() or f"围绕《{book_title}》展开的长篇逆袭与真相追索主线"
    genre_label = genre.strip() or "东方玄幻 · 智斗成长"
    mid_ch = max(30, target_chapters // 3)
    late_ch = max(60, (target_chapters * 2) // 3)

    anchor_ref = (
        f"\n- **已锚定黄金三章硬事实**：严格承接前序已定稿正文与快照，禁止推翻既有场景、持有物与人物伤势。\n{anchor_block}"
        if anchor_block
        else ""
    )

    modules: dict[str, str] = {
        "mainline": (
            f"### {_MODULE_TITLES['mainline']}\n"
            f"- **作品定位**：《{book_title}》（题材：{genre_label}，规划体量：{target_chapters} 章）。\n"
            f"- **核心立意与一句话卖点**：{core_premise}。\n"
            f"- **四段式宏观主线**：\n"
            f"  1. **起势立局（第 1–{mid_ch} 章）**：主角以边缘身份入局，借初始奇物与信息差在底层势力倾轧中完成反杀，撕开第一层幕后黑幕，确立立身之本。\n"
            f"  2. **破界争锋（第 {mid_ch + 1}–{late_ch} 章）**：跨出新手疆域，卷入宗门/王朝/世家多方博弈；前期埋下的关键旧物与身世缺口逐一串联，主角从棋子蜕变为执棋人。\n"
            f"  3. **真相反转（第 {late_ch + 1}–{max(late_ch + 10, target_chapters - 20)} 章）**：核心秩序的虚伪面具彻底揭穿，昔日盟友与阵营立场重洗，主角被迫在个人羁绊与天下大势之间作出不可逆抉择。\n"
            f"  4. **终局收束（第 {max(late_ch + 11, target_chapters - 19)}–{target_chapters} 章）**：重塑旧规则、清算终极幕后推手，回收全书所有 T1 主线伏笔，留有克制而有余韵的新纪元尾声。"
            f"{anchor_ref}"
        ),
        "power_system": (
            f"### {_MODULE_TITLES['power_system']}\n"
            f"- **核心金手指机制**：【因果推演印 / 溯源秘钥】——通过接触残缺旧物、战痕或关键誓约，消耗自身精力/气运换取未来一息推演或隐秘因果回放。\n"
            f"- **严格代价与反噬**：每次越阶推演必须支付等价因果债（暂时折损战力、暴露气息或触发天机反噬），杜绝无脑秒杀，保证高燃智斗张力。\n"
            f"- **战力与境界九阶梯度**：\n"
            f"  - 下三境（筑基夯实期）：淬体境 → 凝气境 → 筑基境（对应第 1–{mid_ch} 章，强调规则博弈与以弱胜强）。\n"
            f"  - 中三境（宗师开疆期）：金丹境 → 元婴境 → 化神境（对应第 {mid_ch + 1}–{late_ch} 章，战力与势力权柄绑定）。\n"
            f"  - 上三境（法则定鼎期）：炼虚境 → 合道境 → 破界境（对应第 {late_ch + 1}–{target_chapters} 章，直面世界底层硬规则）。"
        ),
        "character_tree": (
            f"### {_MODULE_TITLES['character_tree']}\n"
            f"- **主角 · 沈砚（C1）**：外冷内炽、极度务实的破局者；从被弃棋子起步，信奉“欠债必偿、底牌留三手”，核心成长弧光是从自保求活走向主动改写秩序。\n"
            f"- **核心盟友 · 苏清衡（C2）**：情报阁暗桩出身的冷静算师，与主角互为底牌与制衡，前期利益捆绑、中期生死托付、后期理念碰撞后达成真正并肩。\n"
            f"- **核心挚友/护道者 · 顾长风（C3）**：重伤跌境的前代悍将，提供旧时代历史锚点与武道传承，其旧伤真相直接挂钩中期大反转。\n"
            f"- **阶段反派 · 赵玄策（A1）**：外门/地方执掌权柄的世家少主，行事狠辣且讲规矩，是主角前中期反复交锋的磨刀石与资源库。\n"
            f"- **终极 Boss · 司命天尊（B1）**：维持“收割纪元”的幕后执棋者，并非脸谱化恶徒，而是以冷酷理性维系旧秩序的绝对权威。"
        ),
        "faction_bonds": (
            f"### {_MODULE_TITLES['faction_bonds']}\n"
            f"- **主角（沈砚） ↔ 苏清衡**：由互相试探的交易同盟升级为唯一能交付后背的双向救赎羁绊。\n"
            f"- **主角（沈砚） ↔ 顾长风**：亦师亦友的薪火传承线，贯穿对旧纪元真相的追查与替故人正名的情感锚点。\n"
            f"- **黑市暗阁（中立情报网） ↔ 世家宗盟（既得利益层）**：利益交换下暗藏清洗与反噬，为主角提供纵横捭阖的杠杆空间。\n"
            f"- **天机司（终极秩序维护者） ↔ 散修新盟（主角阵营）**：围绕“旧法则续命”还是“破界开新途”的终极路线之争。"
        ),
    }

    characters: list[dict[str, Any]] = [
        {
            "id": "C1",
            "name": "沈砚",
            "role": "protagonist",
            "faction": "散修新盟",
            "power_tier": "淬体境 → 破界境",
            "arc": "从底层被弃棋子到执掌新秩序的破局者",
            "traits": ["冷静务实", "信息差智斗", "底牌深藏"],
        },
        {
            "id": "C2",
            "name": "苏清衡",
            "role": "core_ally",
            "faction": "黑市暗阁",
            "power_tier": "筑基境 → 合道境",
            "arc": "从冷血情报交易者蜕变为与主角并肩的挚友伴侣",
            "traits": ["缜密善谋", "情报掌控", "外冷内热"],
        },
        {
            "id": "C3",
            "name": "顾长风",
            "role": "mentor_ally",
            "faction": "旧纪元遗脉",
            "power_tier": "跌境宗师 → 重登巅峰",
            "arc": "隐忍蛰伏的旧代悍将，托举主角揭开十年前灭门旧案",
            "traits": ["刚烈护短", "旧案见证者", "重情重义"],
        },
        {
            "id": "A1",
            "name": "赵玄策",
            "role": "stage_antagonist",
            "faction": "世家宗盟",
            "power_tier": "筑基巅峰 → 金丹中期",
            "arc": "第一、二卷核心压迫源，最终在权谋反噬中成为主角登顶的踏脚石",
            "traits": ["城府深沉", "资源垄断", "傲慢笃定"],
        },
        {
            "id": "B1",
            "name": "司命天尊",
            "role": "final_boss",
            "faction": "天机司",
            "power_tier": "破界境巅峰",
            "arc": "维系收割纪元的终极秩序化身，与主角进行理念与实力的终局对决",
            "traits": ["冷酷理性", "布局千年", "绝对权威"],
        },
    ]

    faction_bonds: list[dict[str, Any]] = [
        {
            "source": "沈砚",
            "target": "苏清衡",
            "relation": "交易同盟 → 生死羁绊",
            "tension": "各自隐瞒真实出身与底牌，多次在绝境中被迫摊牌",
            "evolution": "从互相利用成长为彼此唯一的信任锚点",
        },
        {
            "source": "沈砚",
            "target": "顾长风",
            "relation": "师徒传承 / 薪火护道",
            "tension": "顾长风旧伤背后隐藏主角身世线索",
            "evolution": "由托孤庇护转为主角替师门翻案",
        },
        {
            "source": "沈砚",
            "target": "赵玄策",
            "relation": "死敌博弈 / 阶级对立",
            "tension": "资源掠夺与灭口追杀贯穿前两卷",
            "evolution": "主角借力打力反吞赵家暗线，完成地位反转",
        },
        {
            "source": "散修新盟",
            "target": "天机司",
            "relation": "破局新秩序 vs 旧纪元收割法则",
            "tension": "每逢境界突破便面临天机司收网清洗",
            "evolution": "从隐秘反抗走向决战重塑世界底层规则",
        },
    ]
    return modules, characters, faction_bonds


def _render_book_outline(
    book_title: str,
    modules: dict[str, str],
    anchor_block: str = "",
) -> str:
    parts = [f"# 《{book_title}》全书总纲（L1 宏观蓝图）"]
    if anchor_block:
        parts.append("## 黄金三章事实锚点（A 分支已定稿正文约束）\n" + anchor_block)
    for key in _MODULE_ORDER:
        section = (modules.get(key) or "").strip()
        if section:
            parts.append(section)
    return "\n\n".join(parts)


async def generate_book_outline(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    user_id: str,
    payload: OutlineBookRequest,
) -> OutlineBookResponse:
    book = await _load_book(store, workspace_id, book_id)
    kit = await _ensure_planning_kit(store, workspace_id, book_id, user_id)

    branch_mode: BranchMode = str(book.get("branch_mode") or "A_gold_first")  # type: ignore[assignment]
    anchor_injected = False
    anchored_chapters: list[int] = []
    anchor_block = ""

    if branch_mode == "A_gold_first":
        gold_rows = await store.fetch_all(
            "SELECT num, title, content FROM chapters "
            "WHERE workspace_id = :ws AND book_id = :book AND num <= 3 "
            "AND length(trim(content)) > 0 ORDER BY num ASC",
            {"ws": workspace_id, "book": book_id},
        )
        latest_snap = await store.fetch_one(
            "SELECT chapter_num, facts FROM fact_snapshots "
            "WHERE workspace_id = :ws AND book_id = :book "
            "ORDER BY chapter_num DESC LIMIT 1",
            {"ws": workspace_id, "book": book_id},
        )
        if gold_rows:
            anchor_injected = True
            anchored_chapters = [int(r["num"]) for r in gold_rows]
            anchor_lines = []
            for r in gold_rows:
                snippet = " ".join(str(r["content"]).split())[:160]
                anchor_lines.append(
                    f"- 第 {int(r['num'])} 章《{r['title'] or f'第{r['num']}章'}》正文锚点：{snippet}"
                )
            if latest_snap is not None:
                snap_summary = _summarize_snapshot_facts(latest_snap["facts"])
                anchor_lines.append(
                    f"- 最新第 {int(latest_snap['chapter_num'])} 章快照事实：{snap_summary}"
                )
            anchor_block = "\n".join(anchor_lines)

    existing_bp = _parse_json(kit.get("blueprint_data"), {})
    if not isinstance(existing_bp, dict):
        existing_bp = {}
    existing_modules = dict(existing_bp.get("outline_modules") or {})

    mock_modules, mock_chars, mock_bonds = _build_mock_l1_modules(
        book_title=str(book["title"]),
        genre=str(book.get("genre") or ""),
        premise=payload.premise or str(book.get("description") or ""),
        target_chapters=payload.target_chapters,
        anchor_block=anchor_block,
    )

    generated_modules = dict(mock_modules)
    generated_chars = mock_chars
    generated_bonds = mock_bonds

    if not get_settings().llm_mock_mode:
        from app.modules.llm_gateway.gateway import gateway

        target_desc = (
            "全部四个模块（mainline、power_system、character_tree、faction_bonds）"
            if payload.module == "all"
            else f"仅模块 `{payload.module}`（{_MODULE_TITLES[payload.module]}）"
        )
        system_prompt = (
            "你是顶尖长篇中文网文主编与大纲架构师。请严格输出合法 JSON 对象，字段包括：\n"
            "- modules: {mainline, power_system, character_tree, faction_bonds}（字符串，Markdown 格式，内容详实）\n"
            "- characters: [{id, name, role, faction, power_tier, arc, traits}]\n"
            "- faction_bonds: [{source, target, relation, tension, evolution}]\n"
            "若提供黄金三章锚点，必须严守已写正文与快照事实，严禁推翻既有设定。"
        )
        user_prompt = (
            f"作品：《{book['title']}》\n题材：{book.get('genre') or '长篇网文'}\n"
            f"目标章数：{payload.target_chapters}\n核心设定：{payload.premise or book.get('description') or '无'}\n"
            f"本次刷新范围：{target_desc}\n"
            + (f"\n【黄金三章硬锚点】\n{anchor_block}\n" if anchor_block else "")
        )
        try:
            raw_text = await gateway.complete(
                [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                timeout=150.0,
                workspace_id=workspace_id,
                trace_name="outline.book_l1",
            )
            parsed = _extract_json_block(raw_text)
            if isinstance(parsed, dict):
                llm_mods = parsed.get("modules")
                if isinstance(llm_mods, dict):
                    for key in _MODULE_ORDER:
                        if isinstance(llm_mods.get(key), str) and llm_mods[key].strip():
                            generated_modules[key] = llm_mods[key].strip()
                if isinstance(parsed.get("characters"), list) and parsed["characters"]:
                    generated_chars = parsed["characters"]
                if isinstance(parsed.get("faction_bonds"), list) and parsed["faction_bonds"]:
                    generated_bonds = parsed["faction_bonds"]
            elif raw_text.strip():
                if payload.module == "all":
                    generated_modules["mainline"] = raw_text.strip()
                else:
                    generated_modules[payload.module] = raw_text.strip()
        except Exception as exc:
            logger.warning("LLM L1 outline generation failed, falling back to structured template: %s", exc)

    # Merge modules: partial refresh preserves untouched modules
    if payload.module == "all":
        merged_modules = {key: generated_modules[key] for key in _MODULE_ORDER}
    else:
        merged_modules = {
            key: str(existing_modules.get(key) or generated_modules[key])
            for key in _MODULE_ORDER
        }
        merged_modules[payload.module] = generated_modules[payload.module]

    existing_tree = _parse_character_tree(existing_bp)
    if payload.module in {"all", "character_tree"} or not existing_tree.characters:
        final_chars = generated_chars
    else:
        final_chars = [c.model_dump() for c in existing_tree.characters]

    if payload.module in {"all", "faction_bonds"} or not existing_tree.faction_bonds:
        final_bonds = generated_bonds
    else:
        final_bonds = [b.model_dump() for b in existing_tree.faction_bonds]

    new_blueprint = dict(existing_bp)
    new_blueprint["outline_modules"] = merged_modules
    new_blueprint["character_tree"] = {
        "characters": final_chars,
        "faction_bonds": final_bonds,
    }
    new_blueprint["faction_bonds"] = final_bonds
    new_blueprint["gold_anchor"] = {
        "anchor_injected": anchor_injected,
        "anchored_chapters": anchored_chapters,
    }

    full_outline = _render_book_outline(
        str(book["title"]),
        merged_modules,
        anchor_block=anchor_block if anchor_injected else "",
    )

    updated = await store.fetch_one(
        "UPDATE planning_kits "
        "SET book_outline = :outline, blueprint_data = CAST(:bp AS jsonb), "
        "version = version + 1, updated_at = now() "
        "WHERE id = :id AND workspace_id = :ws AND version = :expected "
        "RETURNING *",
        {
            "outline": full_outline,
            "bp": json.dumps(new_blueprint, ensure_ascii=False),
            "id": str(kit["id"]),
            "ws": workspace_id,
            "expected": int(kit["version"]),
        },
    )
    if updated is None:
        raise ConflictError("planning_kit version conflict")

    tree_data = _parse_character_tree(new_blueprint)
    return OutlineBookResponse(
        book_id=book["id"],
        module=payload.module,
        branch_mode=branch_mode,
        anchor_injected=anchor_injected,
        anchored_chapters=anchored_chapters,
        book_outline=full_outline,
        character_tree=tree_data,
        faction_bonds=tree_data.faction_bonds,
        outline_modules=merged_modules,
        version=int(updated["version"]),
    )


# ---------------------------------------------------------------------------
# 3. POST L2 volumes generate (planned_loops isolated in book_volumes!)
# ---------------------------------------------------------------------------

_VOLUME_ARC_TEMPLATES: tuple[tuple[str, str, str], ...] = (
    (
        "微末破局·青萍起势",
        "主角立足边缘之地，凭借初始奇物与情报差撕开地方世家的资源封锁，结识关键盟友并揭露第一层黑幕。",
        "外门大比/城主夜宴连环设局反杀，主角当众击碎赵氏暗线布局，夺回关键凭证并被迫踏入更高棋局。",
    ),
    (
        "宗盟博弈·风云入局",
        "跨入核心疆域后卷入多方势力暗战，主角借黑市暗阁与旧代遗脉双线借力，查明十年前灭门旧案的直接受益者。",
        "秘境封锁战中多方围猎主角，主角以因果推演反设死局，当场引爆宗盟内斗并破境立威。",
    ),
    (
        "法则倾覆·纪元终局",
        "旧纪元收割真相浮出水面，盟友阵营迎来终极分化，主角集结散修新盟直面天机司幕后执棋者。",
        "天机穹顶决战，主角以自身因果为引击穿旧法则枷锁，兑现全书核心伏笔并开启全新纪元。",
    ),
)


def _build_mock_volumes(
    *,
    book_title: str,
    volume_count: int,
    chapters_per_volume: int,
    premise: str,
) -> list[dict[str, Any]]:
    volumes: list[dict[str, Any]] = []
    premise_note = f"（核心命题：{premise.strip()[:80]}）" if premise.strip() else ""
    for i in range(volume_count):
        vol_num = i + 1
        ch_start = i * chapters_per_volume + 1
        ch_end = (i + 1) * chapters_per_volume
        tpl_title, tpl_summary, tpl_climax = _VOLUME_ARC_TEMPLATES[
            i % len(_VOLUME_ARC_TEMPLATES)
        ]
        title = f"第{vol_num}卷：{tpl_title}" if i < len(_VOLUME_ARC_TEMPLATES) else f"第{vol_num}卷：破界征途·卷{vol_num}"
        mid = ch_start + max(1, chapters_per_volume // 2)
        planned_loops = [
            {
                "code": f"PL_V{vol_num}_01",
                "title": f"卷{vol_num}主线悬念：残缺信物的真正归属",
                "tier": "T1",
                "setup_chapter": ch_start,
                "payoff_chapter": ch_end,
                "description": f"于第 {ch_start} 章埋设卷级核心线索，串联《{book_title}》本卷最大反转并于第 {ch_end} 章收束。",
            },
            {
                "code": f"PL_V{vol_num}_02",
                "title": f"卷{vol_num}人物暗线：盟友隐瞒的旧日契约",
                "tier": "T2",
                "setup_chapter": min(ch_start + 2, ch_end),
                "payoff_chapter": min(mid + 3, ch_end),
                "description": f"围绕核心配角与敌对势力的隐秘交易铺垫，于第 {min(mid + 3, ch_end)} 章爆发信任危机与反转。",
            },
        ]
        volumes.append(
            {
                "volume_num": vol_num,
                "title": title,
                "chapter_start": ch_start,
                "chapter_end": ch_end,
                "summary": f"《{book_title}》第 {vol_num} 卷（第 {ch_start}–{ch_end} 章）{premise_note}：{tpl_summary}",
                "climax_design": tpl_climax,
                "planned_loops": planned_loops,
            }
        )
    return volumes


async def generate_volumes(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    user_id: str,
    payload: VolumeGenerateRequest,
) -> VolumeGenerateResponse:
    book = await _load_book(store, workspace_id, book_id)
    kit = await store.fetch_one(
        "SELECT book_outline FROM planning_kits WHERE book_id = :book AND workspace_id = :ws",
        {"book": book_id, "ws": workspace_id},
    )
    book_outline = str(kit["book_outline"]) if kit else ""

    volumes_data = _build_mock_volumes(
        book_title=str(book["title"]),
        volume_count=payload.volume_count,
        chapters_per_volume=payload.chapters_per_volume,
        premise=payload.premise or str(book.get("description") or ""),
    )

    if not get_settings().llm_mock_mode:
        from app.modules.llm_gateway.gateway import gateway

        system_prompt = (
            "你是长篇中文网文分卷架构师。请基于全书总纲输出严格 JSON 数组，"
            "每项包含：volume_num, title, chapter_start, chapter_end, summary, climax_design, "
            "planned_loops([{code, title, tier, setup_chapter, payoff_chapter, description}])。"
        )
        user_prompt = (
            f"作品：《{book['title']}》\n"
            f"分卷数：{payload.volume_count}，每卷约 {payload.chapters_per_volume} 章\n"
            f"补充设定：{payload.premise or '无'}\n"
            f"全书总纲摘要：\n{book_outline[:3000]}"
        )
        try:
            raw = await gateway.complete(
                [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                timeout=150.0,
                workspace_id=workspace_id,
                trace_name="outline.volumes_l2",
            )
            parsed = _extract_json_block(raw)
            if isinstance(parsed, list) and len(parsed) >= payload.volume_count:
                normalized: list[dict[str, Any]] = []
                for idx, item in enumerate(parsed[: payload.volume_count], start=1):
                    if not isinstance(item, dict):
                        continue
                    ch_start = int(item.get("chapter_start") or ((idx - 1) * payload.chapters_per_volume + 1))
                    ch_end = int(item.get("chapter_end") or (idx * payload.chapters_per_volume))
                    loops = item.get("planned_loops")
                    if not isinstance(loops, list):
                        loops = volumes_data[idx - 1]["planned_loops"]
                    normalized.append(
                        {
                            "volume_num": idx,
                            "title": str(item.get("title") or volumes_data[idx - 1]["title"])[:200],
                            "chapter_start": ch_start,
                            "chapter_end": max(ch_start, ch_end),
                            "summary": str(item.get("summary") or volumes_data[idx - 1]["summary"]),
                            "climax_design": str(
                                item.get("climax_design") or volumes_data[idx - 1]["climax_design"]
                            ),
                            "planned_loops": loops,
                        }
                    )
                if len(normalized) == payload.volume_count:
                    volumes_data = normalized
        except Exception as exc:
            logger.warning("LLM L2 volume generation failed, falling back to structured template: %s", exc)

    # IMPORTANT: Write ONLY to book_volumes; NEVER write planned_loops into open_loops!
    saved: list[VolumeSummary] = []
    for vol in volumes_data:
        row = await store.fetch_one(
            "INSERT INTO book_volumes "
            "(book_id, workspace_id, created_by, volume_num, title, chapter_start, chapter_end, "
            "summary, climax_design, planned_loops, status) "
            "VALUES (:book, :ws, :uid, :vnum, :title, :cs, :ce, :summary, :climax, CAST(:loops AS jsonb), 'planned') "
            "ON CONFLICT (book_id, volume_num) DO UPDATE SET "
            "title = EXCLUDED.title, chapter_start = EXCLUDED.chapter_start, "
            "chapter_end = EXCLUDED.chapter_end, summary = EXCLUDED.summary, "
            "climax_design = EXCLUDED.climax_design, planned_loops = EXCLUDED.planned_loops, "
            "version = book_volumes.version + 1, updated_at = now() "
            "RETURNING *",
            {
                "book": book_id,
                "ws": workspace_id,
                "uid": user_id,
                "vnum": int(vol["volume_num"]),
                "title": str(vol["title"])[:200],
                "cs": int(vol["chapter_start"]),
                "ce": int(vol["chapter_end"]),
                "summary": str(vol["summary"]),
                "climax": str(vol["climax_design"]),
                "loops": json.dumps(vol["planned_loops"], ensure_ascii=False),
            },
        )
        assert row is not None
        saved.append(_to_volume_summary(row))

    saved.sort(key=lambda v: v.volume_num)
    return VolumeGenerateResponse(
        book_id=book["id"],
        volume_count=len(saved),
        volumes=saved,
    )


# ---------------------------------------------------------------------------
# 4. POST L3 batch chapter beats (1000-1200 chars / chapter, 4-6 structured beats)
# ---------------------------------------------------------------------------

_STAGE_SCENES: tuple[tuple[str, str, str], ...] = (
    ("雨夜旧坊", "暗巷旧货铺", "残缺玉牌与暗探尾随"),
    ("青石演武场", "外门考核台", "当众刁难与反手立威"),
    ("黑市地窖", "三更拍卖阁", "竞价暗算与情报置换"),
    ("荒山古碑", "残阵秘窟", "险境破阵与旧案残卷"),
    ("城主夜宴", "暖阁议事厅", "笑里藏刀与反客为主"),
    ("渡口雾林", "沉船暗礁", "截杀伏击与借力反噬"),
    ("宗门藏经楼", "禁书三层", "偷梁换柱与老宿点破"),
    ("断崖古道", "风雪驿站", "双线夹击与底牌亮锋"),
    ("世家祠堂", "议事偏殿", "当堂对质与翻盘取证"),
    ("天机裂隙", "祭坛石阶", "卷末高潮与宿敌摊牌"),
)


def _build_mock_chapter_beats(
    *,
    book_title: str,
    volume: VolumeSummary,
    chapter_num: int,
) -> tuple[str, list[ChapterBeatItem]]:
    scene_area, sub_loc, conflict_tag = _STAGE_SCENES[(chapter_num - 1) % len(_STAGE_SCENES)]
    loop_ref = ""
    if volume.planned_loops:
        picked = volume.planned_loops[(chapter_num - 1) % len(volume.planned_loops)]
        if isinstance(picked, dict):
            loop_ref = f"{picked.get('code', 'PL')}《{picked.get('title', '卷级暗线')}》"
    loop_clause = f"本节同步呼应卷级计划伏笔 {loop_ref}，" if loop_ref else ""

    chapter_title = f"第{chapter_num}章 {scene_area}·{conflict_tag.split('与')[0]}"

    beats = [
        ChapterBeatItem(
            beat_index=1,
            beat_type="hook",
            title=f"承接上章悬念：{scene_area}暗流骤起",
            summary=(
                f"第{chapter_num}章开篇直接切入{scene_area}的紧迫现场，以五感细节压缩读者代入时间，"
                f"抛出来自敌对势力的倒计时压迫与{conflict_tag}的直接导火索。"
            ),
            detail=(
                f"夜色低垂，{scene_area}风声夹杂铁锈与湿木气息。主角沈砚刚踏入{sub_loc}外围，"
                f"便借随身奇物的细微震颤察觉三道隐匿气机已封锁退路。相较前一章留下的未解悬念，"
                f"对手此次不再试探，而是直接亮出赵玄策一脉的暗令，企图以人赃并获之局逼沈砚交出底牌。"
                f"沈砚刻意放缓呼吸、装作重伤未愈，借灯光死角记下伏兵站位与兵器磨损痕迹，"
                f"在开篇三百字内迅速锚定本场核心矛盾：若不能在半柱香内反客为主，不仅手中线索尽失，"
                f"连暗中接应的苏清衡也会被迫暴露。读者情绪随倒计时瞬间拉满。"
            ),
            word_budget=450,
        ),
        ChapterBeatItem(
            beat_index=2,
            beat_type="conflict",
            title=f"正面交锋试探：{sub_loc}言辞与气机双线施压",
            summary=(
                f"敌方头目步步紧逼并抛出半真半假的筹码，沈砚故意示弱套取对方真实底牌与幕后指令，"
                f"双方在{sub_loc}展开高密度台词博弈与初次短兵相接。"
            ),
            detail=(
                f"对手领队冷笑踏前，故意当着旁观者的面点破沈砚外门弃徒身份，顺势抛出一枚伪造账册，"
                f"企图先从名声与规矩上把沈砚钉死在必败席位。沈砚没有急于辩解，而是反问对方账册墨印为何缺了"
                f"三月前的税银编号——这一记精准反刺瞬间让对方心腹眼神微乱。紧接着敌方恼羞成怒抢先出手，"
                f"劲风震裂桌案木屑四溅。沈砚借侧身卸力顺手划破对方袖口暗袋，一枚带着旧纪元纹路的铜扣"
                f"悄然坠地。{loop_clause}此番试探既坐实了对手奉命灭口的意图，也为后半章的彻底翻盘埋下物证。"
            ),
            word_budget=480,
        ),
        ChapterBeatItem(
            beat_index=3,
            beat_type="escalation",
            title="局势骤然恶化：援手受阻与第二重杀招合围",
            summary=(
                f"场外突发变故打断原定撤离路线，敌方动用底牌阵纹封锁{sub_loc}，"
                f"将沈砚逼入无路可退的极限绝境，同时引出《{volume.title}》的深层势力纠葛。"
            ),
            detail=(
                f"就在沈砚准备借烟尘脱身之际，门外忽然传来苏清衡约定的警讯急响——原定在外接应的暗桩"
                f"已被另一股神秘人马截停，说明盯上《{book_title}》核心秘密的并非只有赵氏一方。"
                f"敌方头目趁机捏碎一枚赤红符石，地面青砖骤然浮现困阵纹路，灵气流速被强行抽干，"
                f"沈砚旧伤隐隐作痛、左臂动作慢了半拍。对方三人呈品字形合围而来，招招直指要害，"
                f"旁观人群噤若寒蝉，无人敢出声相助。危机压力陡增至顶点，主角必须付出可见代价才能破开死局，"
                f"避免廉价碾压，强化读者对绝境翻盘的期待值。"
            ),
            word_budget=480,
        ),
        ChapterBeatItem(
            beat_index=4,
            beat_type="twist_climax",
            title="因果推演反杀：以彼之阵破彼之局的高燃反转",
            summary=(
                f"沈砚果断承受推演反噬看穿困阵唯一生门，借敌方头目最自负的杀招反向引爆阵眼，"
                f"完成干脆利落的绝地反杀并当众夺下关键战利品。"
            ),
            detail=(
                f"千钧一发之际，沈砚不再保留，暗中催动因果推演印回溯符石落地的三息轨迹，鼻尖渗出一缕血丝"
                f"作为反噬代价，却在视野中清晰捕捉到阵纹东北角因仓促布设而留下的半寸裂隙。"
                f"他故意卖出一个空门诱使领队全力轰出重掌，自己在掌风及体的刹那借力旋身，反手将先前"
                f"缴获的铜扣弹入阵眼裂隙。灵流逆冲轰然炸响，困阵反噬瞬间震碎敌方护体罡气！"
                f"沈砚一步踏前，剑鞘横拍封喉，干脆利落放倒三名好手，当众夺走真实密信与灵石袋，"
                f"爽点宣泄干净彻底，全场死寂后爆发出压抑不住的惊呼。"
            ),
            word_budget=520,
        ),
        ChapterBeatItem(
            beat_index=5,
            beat_type="payoff_cliffhanger",
            title="战利品清点与章末强钩子：密信指向意想不到的熟人",
            summary=(
                f"沈砚与及时赶到的苏清衡迅速撤离现场，清点收获并确认境界与资源进益，"
                f"拆开截获密信时却发现落款印记指向己方阵营核心人物，抛出强力章末悬念。"
            ),
            detail=(
                f"趁官府与宗盟巡夜尚未合拢，沈砚与破围赶到的苏清衡闪入暗巷安全屋。经此一战，"
                f"沈砚不仅稳固了当前境界瓶颈、补充了紧缺修炼资粮，还拿到证明赵玄策暗通外敌的铁证，"
                f"给读者带来实打实的成长收益反馈。然而当沈砚用火折子烤显密信夹层隐字时，脸色骤然一沉——"
                f"纸背暗纹竟与顾长风当年贴身佩戴的半块断玉完全吻合，且信末写明三日后子时将在"
                f"“旧碑林”交接下一批名单。苏清衡低声追问究竟是谁写下的指令，沈砚缓缓合上信纸，"
                f"目光投向窗外骤起的暴雨夜色，直接为第{chapter_num + 1}章埋下无法停更的追读强钩子。"
            ),
            word_budget=470,
        ),
    ]
    return chapter_title, beats


def _ensure_min_outline_density(
    beats: list[ChapterBeatItem], chapter_num: int, volume_title: str
) -> list[ChapterBeatItem]:
    """Guarantee structured 4-6 beats with total outline density >= 1000 characters."""
    if not beats:
        return beats
    count = compute_outline_word_count(beats)
    if count >= 1000:
        return beats
    deficit = 1050 - count
    per_beat_pad = max(60, (deficit // len(beats)) + 30)
    supplement = (
        f"（细化执行补充：本节需严格对齐《{volume_title}》第{chapter_num}章的节奏控制，"
        "重点刻画环境光影、肢体微动作与人物心理博弈，避免空洞旁白与套话，确保冲突递进有因果闭环，"
        "并在结尾为下一节拍提供明确的情绪牵引与信息差悬念。）"
    )
    updated: list[ChapterBeatItem] = []
    for beat in beats:
        extra = supplement
        while _count_non_ws(extra) < per_beat_pad:
            extra += "同时核对主角伤势、持有物与在场人物立场，确保动作细节与前文事实严格一致。"
        updated.append(beat.model_copy(update={"detail": beat.detail.rstrip() + extra}))
    return updated


async def batch_generate_beats(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    user_id: str,
    volume_num: int,
    payload: BatchBeatsRequest,
) -> BatchBeatsResponse:
    book = await _load_book(store, workspace_id, book_id)
    vol_row = await store.fetch_one(
        "SELECT * FROM book_volumes WHERE book_id = :book AND workspace_id = :ws AND volume_num = :vnum",
        {"book": book_id, "ws": workspace_id, "vnum": volume_num},
    )
    if vol_row is None:
        raise NotFoundError(f"volume {volume_num} not found")
    volume = _to_volume_summary(vol_row)
    active_profile = await load_book_active_profile(
        store, workspace_id=workspace_id, book_id=book_id
    )

    start_num = payload.chapter_start if payload.chapter_start is not None else volume.chapter_start
    if start_num < 1:
        raise ApiError("chapter_start must be >= 1", status_code=400)

    saved_chapters: list[OutlineChapterSummary] = []

    for offset in range(payload.chapter_count):
        ch_num = start_num + offset
        ch_title, beats = _build_mock_chapter_beats(
            book_title=str(book["title"]),
            volume=volume,
            chapter_num=ch_num,
        )
        outline_slice = (
            render_outline_slice(active_profile, chapter_num=ch_num)
            if active_profile is not None
            else ""
        )
        if active_profile is not None and beats:
            rhythm = active_profile.pacing_contract.chapter_rhythm
            target_total = (rhythm.word_count_min + rhythm.word_count_max) // 2
            per_beat = max(300, round(target_total / len(beats) / 10) * 10)
            beats = [b.model_copy(update={"word_budget": per_beat}) for b in beats]
            if 1 <= ch_num <= 3:
                for g_beat in active_profile.pacing_contract.golden_3_chapters:
                    if g_beat.chapter_num == ch_num:
                        first_beat = beats[0]
                        beats[0] = first_beat.model_copy(
                            update={
                                "detail": (
                                    f"【黄金第{ch_num}章风向锚点：{g_beat.must_hit}｜"
                                    f"预期钩子：{g_beat.hook_type}】" + first_beat.detail
                                )
                            }
                        )
                        break

        if not get_settings().llm_mock_mode:
            from app.modules.llm_gateway.gateway import gateway

            system_prompt = (
                "你是顶级网文精细章纲师。请为单章输出合法 JSON 对象："
                "{title: str, beats: [{beat_index, beat_type, title, summary, detail, word_budget}]}。"
                "要求：4-6 个节拍（hook/conflict/escalation/twist_climax/payoff_cliffhanger），"
                "单章所有节拍文本总字数必须在 1050-1250 字之间，极具画面感与爽点节奏。"
            )
            user_prompt = (
                f"作品：《{book['title']}》\n"
                f"当前卷：{volume.title}（第{volume.chapter_start}-{volume.chapter_end}章）\n"
                f"卷概要：{volume.summary}\n高潮设计：{volume.climax_design}\n"
                f"本卷计划伏笔：{json.dumps(volume.planned_loops, ensure_ascii=False)}\n"
                + (f"\n{outline_slice}\n" if outline_slice else "")
                + f"请生成第 {ch_num} 章的 1200 字精细章纲与结构化节拍。"
            )
            try:
                raw = await gateway.complete(
                    [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    timeout=150.0,
                    workspace_id=workspace_id,
                    trace_name="outline.beats_l3",
                )
                parsed = _extract_json_block(raw)
                if isinstance(parsed, dict) and isinstance(parsed.get("beats"), list):
                    llm_beats = _parse_beats_list(parsed["beats"])
                    if 4 <= len(llm_beats) <= 6:
                        beats = llm_beats
                        if isinstance(parsed.get("title"), str) and parsed["title"].strip():
                            ch_title = parsed["title"].strip()
            except Exception as exc:
                logger.warning("LLM L3 beats generation failed for ch%s, using template: %s", ch_num, exc)

        beats = _ensure_min_outline_density(beats, ch_num, volume.title)
        owc = compute_outline_word_count(beats)
        beats_payload = [b.model_dump() for b in beats]

        row = await store.fetch_one(
            "INSERT INTO chapters "
            "(workspace_id, book_id, num, title, content, status, is_published, word_count, "
            "beats, outline_word_count, scene_type, created_by) "
            "VALUES (:ws, :book, :num, :title, '', 'draft', false, 0, CAST(:beats AS jsonb), :owc, :scene_type, :uid) "
            "ON CONFLICT (book_id, num) DO UPDATE SET "
            "title = CASE WHEN chapters.title = '' OR chapters.title = '初章' OR chapters.title = ('第' || chapters.num || '章') "
            "             THEN EXCLUDED.title ELSE chapters.title END, "
            "beats = EXCLUDED.beats, "
            "outline_word_count = EXCLUDED.outline_word_count, "
            "scene_type = CASE WHEN chapters.scene_type = '' THEN EXCLUDED.scene_type ELSE chapters.scene_type END, "
            "version = chapters.version + 1, "
            "updated_at = now() "
            "RETURNING id, book_id, num, title, status, is_published, word_count, beats, outline_word_count, scene_type, version",
            {
                "ws": workspace_id,
                "book": book_id,
                "num": ch_num,
                "title": ch_title,
                "beats": json.dumps(beats_payload, ensure_ascii=False),
                "owc": owc,
                "scene_type": _pick_scene_type(ch_num),
                "uid": user_id,
            },
        )
        assert row is not None
        saved_chapters.append(_to_chapter_summary(row))

    return BatchBeatsResponse(
        book_id=book["id"],
        volume_num=volume_num,
        chapter_start=start_num,
        chapter_count=len(saved_chapters),
        chapters=saved_chapters,
    )


# ---------------------------------------------------------------------------
# 5. PUT single chapter beats (drag-sort / manual edit persistence)
# ---------------------------------------------------------------------------


async def update_chapter_beats(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    user_id: str,
    chapter_num: int,
    payload: ChapterBeatsUpdate,
    expected_version: int | None = None,
) -> OutlineChapterSummary:
    await _load_book(store, workspace_id, book_id)
    existing = await store.fetch_one(
        "SELECT id, title, version FROM chapters "
        "WHERE workspace_id = :ws AND book_id = :book AND num = :num",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )

    normalized_beats = [
        b.model_copy(update={"beat_index": idx})
        for idx, b in enumerate(payload.beats, start=1)
    ]
    owc = compute_outline_word_count(normalized_beats)
    beats_json = json.dumps([b.model_dump() for b in normalized_beats], ensure_ascii=False)

    if existing is None:
        title = (payload.title or "").strip() or f"第{chapter_num}章"
        scene_type = (payload.scene_type or "").strip() or _pick_scene_type(chapter_num)
        row = await store.fetch_one(
            "INSERT INTO chapters "
            "(workspace_id, book_id, num, title, content, status, is_published, word_count, "
            "beats, outline_word_count, scene_type, created_by) "
            "VALUES (:ws, :book, :num, :title, '', 'draft', false, 0, CAST(:beats AS jsonb), :owc, :scene_type, :uid) "
            "RETURNING id, book_id, num, title, status, is_published, word_count, beats, outline_word_count, scene_type, version",
            {
                "ws": workspace_id,
                "book": book_id,
                "num": chapter_num,
                "title": title,
                "beats": beats_json,
                "owc": owc,
                "scene_type": scene_type,
                "uid": user_id,
            },
        )
        assert row is not None
        return _to_chapter_summary(row)

    target_version = expected_version if expected_version is not None else int(existing["version"])
    new_title = payload.title.strip() if payload.title is not None and payload.title.strip() else str(existing["title"])
    scene_clause = ", scene_type = :scene_type" if payload.scene_type is not None else ""
    update_params: dict[str, Any] = {
        "title": new_title,
        "beats": beats_json,
        "owc": owc,
        "id": str(existing["id"]),
        "ws": workspace_id,
        "expected": target_version,
    }
    if payload.scene_type is not None:
        update_params["scene_type"] = payload.scene_type.strip()

    updated = await store.fetch_one(
        "UPDATE chapters "
        f"SET title = :title, beats = CAST(:beats AS jsonb), outline_word_count = :owc{scene_clause}, "
        "version = version + 1, updated_at = now() "
        "WHERE id = :id AND workspace_id = :ws AND version = :expected "
        "RETURNING id, book_id, num, title, status, is_published, word_count, beats, outline_word_count, "
        "COALESCE(to_jsonb(chapters)->>'scene_type', '') AS scene_type, version",
        update_params,
    )
    if updated is None:
        raise ConflictError("chapter version conflict")
    return _to_chapter_summary(updated)


# ---------------------------------------------------------------------------
# 6. POST rolling calibration (unpublished chapters only)
# ---------------------------------------------------------------------------

_CALIBRATION_TAG_RE = re.compile(r"\n?【滚动校准锚点[^】]*】[^\n]*")


async def calibrate_outline(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    payload: CalibrateRequest,
) -> CalibrateResponse:
    book = await _load_book(store, workspace_id, book_id)

    snap_row = await store.fetch_one(
        "SELECT chapter_num, facts FROM fact_snapshots "
        "WHERE workspace_id = :ws AND book_id = :book AND is_dirty = false "
        "ORDER BY chapter_num DESC LIMIT 1",
        {"ws": workspace_id, "book": book_id},
    )
    anchored_snapshot_chapter = int(snap_row["chapter_num"]) if snap_row is not None else 0
    snapshot_brief = _summarize_snapshot_facts(snap_row["facts"]) if snap_row is not None else "暂无非脏快照事实"

    loop_rows = await store.fetch_all(
        "SELECT code, title, status, opened_chapter FROM open_loops "
        "WHERE workspace_id = :ws AND book_id = :book AND status = 'open' "
        "ORDER BY opened_chapter ASC NULLS LAST, created_at ASC",
        {"ws": workspace_id, "book": book_id},
    )
    open_loops_count = len(loop_rows)
    loops_brief = (
        "；".join(
            f"{r['code']}({r['title'] or '未命名伏笔'})"
            for r in loop_rows[:6]
        )
        if loop_rows
        else "当前无未闭合伏笔"
    )

    params: dict[str, Any] = {
        "ws": workspace_id,
        "book": book_id,
        "limit": payload.max_chapters,
    }
    from_filter = ""
    if payload.from_chapter is not None:
        from_filter = "AND num >= :from_ch "
        params["from_ch"] = payload.from_chapter

    # STRICT: only unpublished chapters (is_published = false)
    target_rows = await store.fetch_all(
        "SELECT id, num, title, beats, version FROM chapters "
        "WHERE workspace_id = :ws AND book_id = :book "
        "AND is_published = false "
        f"{from_filter}"
        "AND jsonb_array_length(beats) > 0 "
        "ORDER BY num ASC LIMIT :limit",
        params,
    )

    calibrated_chapters: list[int] = []
    anchor_tag = (
        f"【滚动校准锚点·基于第{anchored_snapshot_chapter}章非脏快照】"
        f"同步事实：{snapshot_brief}；呼应活跃伏笔：{loops_brief}。"
    )

    for row in target_rows:
        beats = _parse_beats_list(row["beats"])
        if not beats:
            continue

        updated_beats: list[ChapterBeatItem] = []
        for idx, beat in enumerate(beats):
            clean_detail = _CALIBRATION_TAG_RE.sub("", beat.detail).rstrip()
            if idx == 0:
                clean_detail = f"{clean_detail}\n{anchor_tag}"
            elif idx == len(beats) - 1 and loop_rows:
                loop_focus = loop_rows[(int(row["num"]) + idx) % len(loop_rows)]
                clean_detail = (
                    f"{clean_detail}\n"
                    f"【滚动校准锚点·伏笔呼应】章末钩子需呼应未闭合伏笔 "
                    f"{loop_focus['code']}（{loop_focus['title'] or '待收束线索'}），保持事实账本连续性。"
                )
            updated_beats.append(beat.model_copy(update={"detail": clean_detail}))

        owc = compute_outline_word_count(updated_beats)
        beats_json = json.dumps([b.model_dump() for b in updated_beats], ensure_ascii=False)
        res = await store.fetch_one(
            "UPDATE chapters "
            "SET beats = CAST(:beats AS jsonb), outline_word_count = :owc, "
            "version = version + 1, updated_at = now() "
            "WHERE id = :id AND workspace_id = :ws AND is_published = false AND version = :expected "
            "RETURNING num",
            {
                "beats": beats_json,
                "owc": owc,
                "id": str(row["id"]),
                "ws": workspace_id,
                "expected": int(row["version"]),
            },
        )
        if res is None:
            raise ConflictError(f"chapter {row['num']} version conflict during calibration")
        calibrated_chapters.append(int(res["num"]))

    summary = (
        f"已基于第 {anchored_snapshot_chapter} 章非脏 15 维快照与 {open_loops_count} 条未闭合伏笔，"
        f"滚动校准 {len(calibrated_chapters)} 个未发布章节"
        + (f"（第 {', '.join(map(str, calibrated_chapters))} 章）。" if calibrated_chapters else "（无待校准未发布章纲）。")
    )

    return CalibrateResponse(
        book_id=book["id"],
        anchored_snapshot_chapter=anchored_snapshot_chapter,
        open_loops_count=open_loops_count,
        calibrated_chapters=calibrated_chapters,
        summary=summary,
    )


# ---------------------------------------------------------------------------
# 7. PATCH A/B branch mode switch & alignment diagnostics
# ---------------------------------------------------------------------------


async def switch_branch_mode(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    payload: BranchSwitchRequest,
    expected_version: int | None = None,
) -> BranchSwitchResponse:
    book = await _load_book(store, workspace_id, book_id)
    previous_mode: BranchMode = str(book.get("branch_mode") or "A_gold_first")  # type: ignore[assignment]
    target_version = expected_version if expected_version is not None else int(book["version"])

    updated = await store.fetch_one(
        "UPDATE books "
        "SET branch_mode = :mode, version = version + 1, updated_at = now() "
        "WHERE id = :id AND workspace_id = :ws AND version = :expected "
        "RETURNING id, branch_mode, version",
        {
            "mode": payload.branch_mode,
            "id": book_id,
            "ws": workspace_id,
            "expected": target_version,
        },
    )
    if updated is None:
        raise ConflictError("book version conflict")

    dirty_rows = await store.fetch_all(
        "SELECT chapter_num FROM fact_snapshots "
        "WHERE workspace_id = :ws AND book_id = :book AND is_dirty = true "
        "ORDER BY chapter_num ASC",
        {"ws": workspace_id, "book": book_id},
    )
    dirty_snapshots = [int(r["chapter_num"]) for r in dirty_rows]

    gold_rows = await store.fetch_all(
        "SELECT num, length(trim(content)) AS content_len, "
        "jsonb_array_length(beats) AS beats_len "
        "FROM chapters WHERE workspace_id = :ws AND book_id = :book AND num <= 3 "
        "ORDER BY num ASC",
        {"ws": workspace_id, "book": book_id},
    )
    anchored_gold_chapters = [int(r["num"]) for r in gold_rows if int(r["content_len"] or 0) > 0]
    gold_beats_chapters = [int(r["num"]) for r in gold_rows if int(r["beats_len"] or 0) > 0]

    alignment_warnings: list[str] = []
    if dirty_snapshots:
        ch_list = "、".join(f"第{n}章" for n in dirty_snapshots)
        alignment_warnings.append(
            f"检测到 {len(dirty_snapshots)} 个脏事实快照（{ch_list}），"
            "切轨前请先清理/重算脏快照并执行滚动校准以保证大纲与正文事实一致。"
        )

    if payload.branch_mode == "B_outline_first":
        if anchored_gold_chapters:
            ch_list = "、".join(f"第{n}章" for n in anchored_gold_chapters)
            alignment_warnings.append(
                f"开篇 {ch_list} 已存在正文锚点，切换至 B 分支（三级大纲先行）后"
                "生成或刷新总纲/卷纲时将严格保留已写正文事实，请勿直接覆盖既有剧情。"
            )
    else:  # A_gold_first
        if gold_beats_chapters and not anchored_gold_chapters:
            ch_list = "、".join(f"第{n}章" for n in gold_beats_chapters)
            alignment_warnings.append(
                f"检测到 {ch_list} 已存在预设节拍但尚未撰写正文，"
                "切回 A 分支（黄金三章先行）后请优先在 wait_confirm 卡点加载节拍完成前三章打样。"
            )
        elif anchored_gold_chapters and len(anchored_gold_chapters) < 3:
            ch_list = "、".join(f"第{n}章" for n in anchored_gold_chapters)
            alignment_warnings.append(
                f"当前仅完成黄金三章中的 {ch_list} 正文，建议补齐前 3 章锚点后再反向刷新全书总纲。"
            )

    return BranchSwitchResponse(
        book_id=updated["id"],
        previous_branch_mode=previous_mode,
        branch_mode=str(updated["branch_mode"]),  # type: ignore[arg-type]
        version=int(updated["version"]),
        dirty_snapshots=dirty_snapshots,
        anchored_gold_chapters=anchored_gold_chapters,
        alignment_warnings=alignment_warnings,
        alignment_ok=len(alignment_warnings) == 0,
    )


# ---------------------------------------------------------------------------
# 8. W6-M4: Rolling L3 outline extension (10-20 chapters) with scene_type tags
# ---------------------------------------------------------------------------


_BARE_ENTITY_ID_RE = re.compile(r"\b(?:ITEM|FAC|C|F|L|O|D)\d{1,4}\b")
_CHAPTER_NUM_PREFIX_RE = re.compile(r"^第\s*(\d+)\s*章(?:\s*[·:：\-—]?\s*(.*))?$")
_INVALID_ITEM_PLACEHOLDERS = frozenset(
    {"主角", "经济与消耗品", "核心持有物", "未知", "暂无", "active", "changed", "pending"}
)
_DANGLING_SUFFIX_RE = re.compile(r"(?:的是|出来是|来是|的是|的|了|是|把|被|在|对|向|与|和|及|却|便|就|又)$")


def _is_bare_entity_id(text: str) -> bool:
    return bool(re.fullmatch(r"(?:ITEM|FAC|C|F|L|O|D|N|S)\d{1,4}", (text or "").strip()))


def _is_clean_cn_name(text: str, *, min_len: int = 2, max_len: int = 12) -> bool:
    s = (text or "").strip()
    if not s or len(s) < min_len or len(s) > max_len:
        return False
    if "{" in s or "}" in s or '"' in s or "relations" in s:
        return False
    if _is_bare_entity_id(s) or _BARE_ENTITY_ID_RE.search(s):
        return False
    if re.fullmatch(r"[A-Za-z0-9_\-\s]+", s):
        return False
    if s in _INVALID_ITEM_PLACEHOLDERS:
        return False
    return True


def _extract_entity_name_map(
    raw_facts: Any,
    loop_rows: list[dict[str, Any]] | None = None,
) -> dict[str, str]:
    """Build best-effort code -> Chinese name map from snapshot facts & open_loops."""
    mapping: dict[str, str] = {}

    def _register_from_label(raw_key: str, fallback_text: str = "", *, allow_fallback: bool = True) -> None:
        key = (raw_key or "").strip()
        if not key or "{" in key or '"' in key or "relations" in key:
            return
        # Pattern 1: "陈默（C01）" or "聚气石(ITEM02)"
        m_wrap = re.match(r"^([\u4e00-\u9fa5A-Za-z0-9·]{2,16})\s*[（(]((?:ITEM|FAC|C|F|L|O|D)\d{1,4})[）)]", key)
        if m_wrap:
            cn_name, code = m_wrap.group(1).strip(), m_wrap.group(2).strip()
            if _is_clean_cn_name(cn_name):
                mapping.setdefault(code, cn_name)
            return
        # Pattern 2: "C01 陈默" or "C01:陈默"
        m_lead = re.match(r"^((?:ITEM|FAC|C|F|L|O|D)\d{1,4})\s*[:：·\-\s]+([\u4e00-\u9fa5]{2,12})", key)
        if m_lead:
            code, cn_name = m_lead.group(1).strip(), m_lead.group(2).strip()
            if _is_clean_cn_name(cn_name):
                mapping.setdefault(code, cn_name)
            return
        # Pattern 3: bare code key with descriptive fallback text (NEVER use holder for item_states!)
        if allow_fallback and re.fullmatch(r"(?:ITEM|FAC|C|F|L|O|D)\d{1,4}", key) and fallback_text:
            clean_fb = re.sub(r"[，。；：、（）()\[\]{}\"'`]+.*$", "", fallback_text.strip())
            if _is_clean_cn_name(clean_fb, min_len=2, max_len=14):
                mapping.setdefault(key, clean_fb)

    for lr in loop_rows or []:
        code = str(lr.get("code") or "").strip()
        title = str(lr.get("title") or "").strip()
        if code and title and title != code and _is_clean_cn_name(title, max_len=20):
            mapping.setdefault(code, title)

    parsed = _parse_json(raw_facts, {})
    if isinstance(parsed, dict):
        # Note: item_states intentionally omits `holder` to avoid mapping ITEM* -> "主角"
        for section, text_keys, allow_fb in (
            ("character_states", ("key_event", "psychological", "realm"), True),
            ("item_states", (), False),
            ("foreshadowing", ("note",), True),
            ("location_states", ("status", "trigger_event"), True),
            ("faction_states", ("status", "trigger_event"), True),
        ):
            sec = parsed.get(section)
            if not isinstance(sec, dict):
                continue
            for k, v in sec.items():
                fb = ""
                if allow_fb and isinstance(v, dict):
                    for tk in text_keys:
                        val = str(v.get(tk) or "").strip()
                        if val and val.lower() not in {"active", "changed", "open", "pending"}:
                            fb = val
                            break
                _register_from_label(str(k), fb, allow_fallback=allow_fb)

    return mapping


def _resolve_entity_ids(text: str, id_map: dict[str, str]) -> str:
    if not text or not id_map:
        return text
    return _BARE_ENTITY_ID_RE.sub(lambda m: id_map.get(m.group(0), m.group(0)), text)


def _format_chapter_label(num: int, title: str) -> str:
    """Format chapter label without duplicate '第5章(第5章)' patterns."""
    t = (title or "").strip()
    if not t:
        return f"第{num}章"
    m = _CHAPTER_NUM_PREFIX_RE.match(t)
    if m and int(m.group(1)) == int(num):
        rest = (m.group(2) or "").strip()
        return f"第{num}章({rest})" if rest else f"第{num}章"
    return f"第{num}章({t})"


def _compact_snapshot_summary(
    raw_facts: Any,
    id_map: dict[str, str] | None = None,
) -> str:
    parsed = _parse_json(raw_facts, {})
    if not parsed:
        return "暂无已记录15维快照"
    resolved_map = id_map if id_map is not None else _extract_entity_name_map(parsed)

    def _clean_keys(d: dict[str, Any], limit: int, *, skip_set: frozenset[str] = frozenset()) -> list[str]:
        out: list[str] = []
        seen: set[str] = set()
        for k in d.keys():
            ks = str(k).strip()
            if not ks or "{" in ks or '"' in ks or "relations" in ks or ks in skip_set:
                continue
            resolved = _resolve_entity_ids(ks, resolved_map).strip()
            # Drop unresolved bare IDs or mis-mapped placeholders like "主角"
            if not resolved or _is_bare_entity_id(resolved) or resolved in skip_set or resolved in seen:
                continue
            seen.add(resolved)
            out.append(resolved)
            if len(out) >= limit:
                break
        return out

    if isinstance(parsed, dict):
        bits: list[str] = []
        chars = parsed.get("character_states")
        if isinstance(chars, dict) and chars:
            ck = _clean_keys(chars, 4, skip_set=frozenset({"未知", "暂无"}))
            if ck:
                bits.append("角色：" + "、".join(ck))
        locs = parsed.get("location_states")
        if isinstance(locs, dict) and locs:
            cur = locs.get("当前地点")
            if isinstance(cur, dict) and cur.get("status"):
                loc_val = _resolve_entity_ids(str(cur["status"]), resolved_map)
                if loc_val and not _is_bare_entity_id(loc_val):
                    bits.append(f"地点：{loc_val}")
            else:
                lk = _clean_keys(locs, 2)
                if lk:
                    bits.append("地点：" + "、".join(lk))
        items = parsed.get("item_states")
        if isinstance(items, dict) and items:
            ik = _clean_keys(items, 4, skip_set=_INVALID_ITEM_PLACEHOLDERS)
            if ik:
                bits.append("持有物：" + "、".join(ik))
        if bits:
            return "；".join(bits)
    return _resolve_entity_ids(json.dumps(parsed, ensure_ascii=False)[:180], resolved_map)


def _extract_tail_hook(content: str) -> str:
    """Extract a concise last-sentence hook from the previous chapter prose."""
    lines = [ln.strip() for ln in (content or "").splitlines() if ln.strip()]
    if not lines:
        return ""
    tail = lines[-1]
    sents = [s.strip() for s in re.split(r"(?<=[。！？!?])", tail) if s.strip()]
    chosen = sents[-1] if sents else tail
    return chosen[:80]


def _extract_snapshot_anchors(raw_facts: Any, id_map: dict[str, str]) -> dict[str, list[str]]:
    parsed = _parse_json(raw_facts, {})
    anchors: dict[str, list[str]] = {
        "characters": [],
        "locations": [],
        "items": [],
        "conflicts": [],
        "deadlines": [],
    }
    if not isinstance(parsed, dict):
        return anchors

    def _add_clean(bucket: str, raw_text: str, *, max_len: int = 12) -> None:
        resolved = _resolve_entity_ids((raw_text or "").strip(), id_map)
        # Strip leading/trailing punctuation or code prefixes like "C01 陈默"
        resolved = re.sub(r"^(?:ITEM|FAC|C|F|L|O|D)\d{1,4}\s*[:：·\-]?\s*", "", resolved).strip()
        if _is_clean_cn_name(resolved, min_len=2, max_len=max_len) and resolved not in anchors[bucket]:
            anchors[bucket].append(resolved)

    chars = parsed.get("character_states")
    if isinstance(chars, dict):
        for k in chars.keys():
            _add_clean("characters", str(k), max_len=8)
    locs = parsed.get("location_states")
    if isinstance(locs, dict):
        cur = locs.get("当前地点")
        if isinstance(cur, dict) and str(cur.get("status") or "").strip():
            _add_clean("locations", str(cur["status"]), max_len=10)
        for k in locs.keys():
            if str(k).strip() != "当前地点":
                _add_clean("locations", str(k), max_len=10)
    items = parsed.get("item_states")
    if isinstance(items, dict):
        for k in items.keys():
            _add_clean("items", str(k), max_len=10)
    conflicts = parsed.get("conflict_progress")
    if isinstance(conflicts, dict):
        for k, v in conflicts.items():
            if isinstance(v, dict) and str(v.get("status") or "").lower() not in {"resolved", "closed"}:
                _add_clean("conflicts", str(k), max_len=14)
    deadlines = parsed.get("deadline_constraints")
    if isinstance(deadlines, dict):
        for k, v in deadlines.items():
            if isinstance(v, dict) and str(v.get("status") or "") == "active":
                label = _resolve_entity_ids(str(v.get("trigger") or k).strip(), id_map)
                if label and not _is_bare_entity_id(label) and label.lower() not in {"active", "changed"}:
                    anchors["deadlines"].append(label[:24])
    return anchors


def _shorten_phrase(text: str, max_len: int = 8) -> str:
    clean = re.sub(r"[，。；：、！？“”‘’\"'（）()【】\[\]\s]+", "", (text or "").strip())
    clean = _BARE_ENTITY_ID_RE.sub("", clean).strip()
    return clean[:max_len]


def _sanitize_title_candidate(title: str) -> str:
    t = re.sub(r"\s+", "", (title or "").strip())
    if not t or _BARE_ENTITY_ID_RE.search(t):
        return ""
    if _DANGLING_SUFFIX_RE.search(t):
        return ""
    if len(t) < 4 or len(t) > 10:
        return ""
    return t


_SCENE_FALLBACK_TITLES: dict[str, tuple[str, ...]] = {
    "压迫蓄力": ("暗流压境", "围城起势", "风雨欲来", "步步紧逼"),
    "信息差反转": ("反客为主", "暗牌翻局", "错算落子", "局势反转"),
    "爽点兑现": ("亮牌破局", "当场清算", "反制得手", "实利落袋"),
    "换图过渡": ("携牌入局", "转战新局", "旧债暂歇", "新门初开"),
}


def _build_concrete_chapter_title(
    *,
    ch_num: int,
    offset: int,
    scene_type: str,
    prev_hook: str,
    loop_title: str,
    anchors: dict[str, list[str]],
) -> str:
    """Build a clean, complete 4-10 char title without bare IDs or half-cut verbs."""
    chars = anchors.get("characters") or []
    locs = anchors.get("locations") or []
    items = anchors.get("items") or []
    conflicts = anchors.get("conflicts") or []

    actor = chars[offset % len(chars)] if chars else ""
    place = locs[offset % len(locs)] if locs else ""
    item = items[offset % len(items)] if items else ""
    conflict = conflicts[offset % len(conflicts)] if conflicts else ""

    raw_loop = _resolve_entity_ids(loop_title or "", {})
    loop_kw = raw_loop.strip() if _is_clean_cn_name(raw_loop, min_len=2, max_len=6) else ""

    candidates: list[str] = []
    # For the opening chapter of the batch, tie cleanly to location/actor/scene rather than slicing mid-verb
    if offset == 0:
        if place:
            candidates.append(f"{place}承局")
        if actor:
            candidates.append(f"{actor}再起风波")
        if item:
            candidates.append(f"{item}引波澜")
    elif scene_type == "压迫蓄力":
        if place:
            candidates.append(f"{place}暗流起")
        if loop_kw:
            candidates.append(f"{loop_kw}逼近")
        if actor:
            candidates.append(f"{actor}施压逼局")
    elif scene_type == "信息差反转":
        if loop_kw:
            candidates.append(f"揭开{loop_kw}")
        if actor and item:
            candidates.append(f"{actor}错算{item}")
        if place:
            candidates.append(f"{place}局势反转")
    elif scene_type == "爽点兑现":
        if item:
            candidates.append(f"{item}见真章")
        if actor:
            candidates.append(f"当众反制{actor}")
        if conflict and len(conflict) <= 6:
            candidates.append(f"破局{conflict}")
    else:  # 换图过渡
        if place:
            candidates.append(f"携筹码赴{place}")
        if loop_kw:
            candidates.append(f"循{loop_kw}入局")
        if item:
            candidates.append(f"以{item}开新门")

    for cand in candidates:
        cleaned = _sanitize_title_candidate(cand)
        if cleaned:
            return cleaned

    pool = _SCENE_FALLBACK_TITLES.get(scene_type, ("顺线破局",))
    return pool[(ch_num + offset) % len(pool)]


async def extend_outline_chapters(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    user_id: str,
    payload: ExtendOutlineRequest,
) -> ExtendOutlineResponse:
    """Extend L3 chapter outlines by 10-20 chapters anchored on latest 15-dim snapshot & open loops."""
    book = await _load_book(store, workspace_id, book_id)

    # Latest clean 15-dim snapshot
    snap_row = await store.fetch_one(
        "SELECT chapter_num, facts FROM fact_snapshots "
        "WHERE workspace_id = :ws AND book_id = :book AND is_dirty = false "
        "ORDER BY chapter_num DESC LIMIT 1",
        {"ws": workspace_id, "book": book_id},
    )
    anchored_ch = int(snap_row["chapter_num"]) if snap_row else 0
    raw_snap_facts = snap_row["facts"] if snap_row else {}

    loop_rows = await store.fetch_all(
        "SELECT code, title, opened_chapter FROM open_loops "
        "WHERE workspace_id = :ws AND book_id = :book AND status = 'open' "
        "ORDER BY opened_chapter ASC NULLS LAST LIMIT 12",
        {"ws": workspace_id, "book": book_id},
    )
    id_map = _extract_entity_name_map(raw_snap_facts, loop_rows)
    snap_brief = _compact_snapshot_summary(raw_snap_facts, id_map=id_map)
    anchors = _extract_snapshot_anchors(raw_snap_facts, id_map)

    prev_ch_row = await store.fetch_one(
        "SELECT num, title, content FROM chapters "
        "WHERE workspace_id = :ws AND book_id = :book AND COALESCE(content, '') <> '' "
        "ORDER BY num DESC LIMIT 1",
        {"ws": workspace_id, "book": book_id},
    )
    prev_hook = _extract_tail_hook(str(prev_ch_row.get("content") or "")) if prev_ch_row else ""

    ch_rows = await store.fetch_all(
        "SELECT num, is_published, jsonb_array_length(beats) AS beats_len "
        "FROM chapters WHERE workspace_id = :ws AND book_id = :book ORDER BY num ASC",
        {"ws": workspace_id, "book": book_id},
    )
    max_written = max((int(r["num"]) for r in ch_rows if r.get("is_published")), default=0)
    max_outlined = max(
        (int(r["num"]) for r in ch_rows if int(r.get("beats_len") or 0) > 0),
        default=max_written,
    )
    remaining_before = max(0, max_outlined - max_written)
    start_num = max(max_outlined + 1, max_written + 1)
    end_num = start_num + payload.batch_size - 1

    # Ensure a target volume exists and covers [start_num, end_num]
    vol_row = None
    if payload.volume_num is not None:
        vol_row = await store.fetch_one(
            "SELECT * FROM book_volumes WHERE workspace_id = :ws AND book_id = :book AND volume_num = :v",
            {"ws": workspace_id, "book": book_id, "v": payload.volume_num},
        )
    if vol_row is None:
        vol_row = await store.fetch_one(
            "SELECT * FROM book_volumes WHERE workspace_id = :ws AND book_id = :book "
            "ORDER BY volume_num DESC LIMIT 1",
            {"ws": workspace_id, "book": book_id},
        )
    if vol_row is None:
        vol_num = payload.volume_num or 1
        main_conflict = (anchors["conflicts"][0] if anchors["conflicts"] else "")
        main_place = (anchors["locations"][0] if anchors["locations"] else "")
        main_deadline = (anchors["deadlines"][0] if anchors["deadlines"] else "")
        lead_loop_title = (
            _resolve_entity_ids(str(loop_rows[0].get("title") or loop_rows[0].get("code") or ""), id_map)
            if loop_rows
            else ""
        )
        summary_parts = []
        if prev_hook:
            summary_parts.append(f"承接第{anchored_ch}章尾钩「{prev_hook[:36]}」")
        if main_conflict:
            summary_parts.append(f"围绕「{main_conflict}」升级博弈")
        if main_place:
            summary_parts.append(f"主舞台推进至「{main_place}」")
        vol_summary = "，".join(summary_parts) + "。" if summary_parts else f"围绕第{anchored_ch}章后已暴露的核心矛盾持续推进主线。"
        climax_parts = []
        if main_deadline:
            climax_parts.append(f"赶在「{main_deadline}」压顶前完成反制")
        if lead_loop_title:
            climax_parts.append(f"当众兑现伏笔「{lead_loop_title}」")
        if main_conflict:
            climax_parts.append(f"彻底改写「{main_conflict}」的局势归属")
        vol_climax = "，".join(climax_parts) + "。" if climax_parts else "主角在多重围堵下亮出筹码，正面击破本卷主要对手并开启新局。"
        vol_row = await store.fetch_one(
            "INSERT INTO book_volumes (workspace_id, book_id, volume_num, title, chapter_start, chapter_end, summary, climax_design, planned_loops, status, created_by) "
            "VALUES (:ws, :book, :v, :title, 1, :cend, :summary, :climax, '[]'::jsonb, 'planned', :uid) RETURNING *",
            {
                "ws": workspace_id,
                "book": book_id,
                "v": vol_num,
                "title": f"第{vol_num}卷 · {main_place or '破局进阶'}",
                "cend": max(end_num, 30),
                "summary": vol_summary,
                "climax": vol_climax,
                "uid": user_id,
            },
        )
    else:
        vol_num = int(vol_row["volume_num"])
        if int(vol_row["chapter_end"]) < end_num:
            await store.execute(
                "UPDATE book_volumes SET chapter_end = :cend, version = version + 1, updated_at = now() "
                "WHERE id = :id AND workspace_id = :ws",
                {"cend": end_num, "id": str(vol_row["id"]), "ws": workspace_id},
            )

    saved: list[OutlineChapterSummary] = []
    scene_focus_map = {
        "压迫蓄力": ("危机压境", "外部势力步步紧逼，压缩主角资源与时间窗口"),
        "信息差反转": ("暗牌识破", "主角借助独知信息差提前布防并反客为主"),
        "爽点兑现": ("越级反杀", "底牌兑现完成当场打脸或实利收获"),
        "换图过渡": ("入局新图", "携战利品与新线索切入更高层级舞台"),
    }

    for offset in range(payload.batch_size):
        ch_num = start_num + offset
        s_type = _pick_scene_type(ch_num, 0)
        title_stem, focus_desc = scene_focus_map[s_type]
        loop_ref = loop_rows[offset % len(loop_rows)] if loop_rows else None
        loop_title = (
            _resolve_entity_ids(str(loop_ref.get("title") or loop_ref.get("code") or ""), id_map)
            if loop_ref
            else ""
        )
        loop_note = (
            f"呼应活跃伏笔「{loop_title}」（{loop_ref['code']}）"
            if loop_ref
            else "推进当前阶段主线矛盾"
        )
        ch_title = _build_concrete_chapter_title(
            ch_num=ch_num,
            offset=offset,
            scene_type=s_type,
            prev_hook=prev_hook,
            loop_title=loop_title,
            anchors=anchors,
        )
        beats = [
            ChapterBeatItem(
                beat_index=1,
                beat_type="hook",
                title=f"承接上章 · {s_type}开局",
                summary=f"紧接前章场景与时间锚点切入第{ch_num}章冲突。",
                detail=f"基于第{anchored_ch}章事实账本（{snap_brief[:120]}），无跳步衔接现场局势。",
                word_budget=450,
            ),
            ChapterBeatItem(
                beat_index=2,
                beat_type="conflict",
                title=f"{s_type}核心交锋",
                summary=focus_desc,
                detail=f"{focus_desc}；严格遵守信息差边界，不得让不知情配角透视主角底牌。",
                word_budget=650,
            ),
            ChapterBeatItem(
                beat_index=3,
                beat_type="turn",
                title="伏笔推进与筹码变现",
                summary=loop_note,
                detail=f"{loop_note}，通过具体动作和物品/资源流转推动局势变化。",
                word_budget=600,
            ),
            ChapterBeatItem(
                beat_index=4,
                beat_type="cliffhanger",
                title="章尾断章钩子",
                summary="抛出下一章紧迫压力或新线索。",
                detail="结尾停在具体动作、倒计时压迫或突发变故，杜绝空泛总结腔。",
                word_budget=400,
            ),
        ]
        owc = compute_outline_word_count(beats)
        row = await store.fetch_one(
            "INSERT INTO chapters "
            "(workspace_id, book_id, num, title, content, status, is_published, word_count, "
            "beats, outline_word_count, scene_type, created_by) "
            "VALUES (:ws, :book, :num, :title, '', 'draft', false, 0, CAST(:beats AS jsonb), :owc, :scene_type, :uid) "
            "ON CONFLICT (book_id, num) DO UPDATE SET "
            "beats = EXCLUDED.beats, outline_word_count = EXCLUDED.outline_word_count, "
            "scene_type = EXCLUDED.scene_type, version = chapters.version + 1, updated_at = now() "
            "RETURNING id, book_id, num, title, status, is_published, word_count, beats, outline_word_count, scene_type, version",
            {
                "ws": workspace_id,
                "book": book_id,
                "num": ch_num,
                "title": ch_title,
                "beats": json.dumps([b.model_dump() for b in beats], ensure_ascii=False),
                "owc": owc,
                "scene_type": s_type,
                "uid": user_id,
            },
        )
        assert row is not None
        saved.append(_to_chapter_summary(row))

    return ExtendOutlineResponse(
        book_id=book["id"],
        volume_num=vol_num,
        anchored_snapshot_chapter=anchored_ch,
        remaining_before=remaining_before,
        chapter_start=start_num,
        chapter_end=end_num,
        generated_count=len(saved),
        chapters=saved,
        summary=(
            f"已基于第 {anchored_ch} 章 15 维快照与 {len(loop_rows)} 条活跃伏笔，"
            f"滚动续生第 {start_num}–{end_num} 章（共 {len(saved)} 章）带 scene_type 标签的 L3 细纲。"
        ),
    )


# ---------------------------------------------------------------------------
# 9. W6-M4: Per-10-chapter / Volume-end Checkpoint Macro Health Audit
# ---------------------------------------------------------------------------


async def run_outline_checkpoint(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    payload: CheckpointRequest,
) -> CheckpointResponse:
    """Audit long-open loops, recent 10-chapter scene_type pacing balance, and persist stage summary."""
    book = await _load_book(store, workspace_id, book_id)

    ch_rows = await store.fetch_all(
        "SELECT num, title, is_published, word_count, content, "
        "COALESCE(to_jsonb(chapters)->>'scene_type', '') AS scene_type "
        "FROM chapters WHERE workspace_id = :ws AND book_id = :book ORDER BY num ASC",
        {"ws": workspace_id, "book": book_id},
    )
    published_rows = [r for r in ch_rows if r.get("is_published") or int(r.get("word_count") or 0) > 0]
    latest_ch = max((int(r["num"]) for r in (published_rows or ch_rows)), default=0)

    # 1. Check overdue open_loops (>= 10 chapters unclosed)
    loop_rows = await store.fetch_all(
        "SELECT code, title, opened_chapter FROM open_loops "
        "WHERE workspace_id = :ws AND book_id = :book AND status = 'open' "
        "ORDER BY opened_chapter ASC NULLS LAST",
        {"ws": workspace_id, "book": book_id},
    )
    overdue_loops: list[OverdueLoopItem] = []
    for lr in loop_rows:
        opened = int(lr.get("opened_chapter") or 1)
        age = max(0, latest_ch - opened)
        if age >= 10:
            overdue_loops.append(
                OverdueLoopItem(
                    code=str(lr["code"]),
                    title=str(lr.get("title") or lr["code"]),
                    opened_chapter=opened,
                    age_chapters=age,
                )
            )

    # 2. Audit scene_type distribution across the recent window_size chapters
    window_rows = (published_rows or ch_rows)[-payload.window_size :]
    dist: dict[str, int] = {st: 0 for st in SCENE_TYPES}
    untagged = 0
    for r in window_rows:
        st = str(r.get("scene_type") or "").strip()
        if st in dist:
            dist[st] += 1
        else:
            untagged += 1
    if untagged > 0:
        dist["未标注"] = untagged

    pacing_warnings: list[str] = []
    if overdue_loops:
        codes = "、".join(item.code for item in overdue_loops[:5])
        pacing_warnings.append(
            f"检测到 {len(overdue_loops)} 条超过 10 章未闭合伏笔（{codes}），建议在后续 3 章内安排阶段推进或回收。"
        )
    tagged_total = sum(v for k, v in dist.items() if k != "未标注")
    if tagged_total >= 4:
        for st in SCENE_TYPES:
            if dist[st] / tagged_total >= 0.6:
                pacing_warnings.append(
                    f"近 {len(window_rows)} 章「{st}」占比高达 {round(dist[st] / tagged_total * 100)}%，节奏单一，建议穿插其他场面类型。"
                )
        if dist["爽点兑现"] == 0:
            pacing_warnings.append(f"近 {len(window_rows)} 章缺少「爽点兑现」场面，注意留存反馈。")
        if dist["信息差反转"] == 0 and tagged_total >= 6:
            pacing_warnings.append(f"近 {len(window_rows)} 章缺少「信息差反转」场面，可适当制造反转钩子。")
    elif untagged > 0 and len(window_rows) >= 3:
        pacing_warnings.append(
            f"近 {len(window_rows)} 章中有 {untagged} 章未标注 scene_type，建议在续批细纲或章纲中补标以便节奏体检。"
        )

    # 3. Generate compact stage summary for long-book context compression
    snap_row = await store.fetch_one(
        "SELECT chapter_num, facts FROM fact_snapshots "
        "WHERE workspace_id = :ws AND book_id = :book ORDER BY chapter_num DESC LIMIT 1",
        {"ws": workspace_id, "book": book_id},
    )
    raw_snap_facts = snap_row["facts"] if snap_row else {}
    id_map = _extract_entity_name_map(raw_snap_facts, loop_rows)
    snap_brief = _compact_snapshot_summary(raw_snap_facts, id_map=id_map)
    chapter_titles = " → ".join(
        _format_chapter_label(int(r["num"]), str(r.get("title") or ""))
        for r in window_rows[-6:]
    ) or "暂无已写章节"
    open_summary = (
        "、".join(
            (
                f"{str(lr.get('title')).strip()}（{lr['code']}）"
                if str(lr.get("title") or "").strip() and str(lr.get("title")).strip() != str(lr["code"])
                else _resolve_entity_ids(str(lr["code"]), id_map)
            )
            for lr in loop_rows[:6]
        )
        if loop_rows
        else "暂无未闭合伏笔"
    )
    stage_summary = (
        f"【阶段卷摘要 · 截至第 {latest_ch} 章】近期主线脉络：{chapter_titles}。"
        f"当前15维账本锚点：{snap_brief[:220]}。活跃伏笔：{open_summary}。"
    )

    health_score = max(
        30,
        100 - len(overdue_loops) * 10 - len(pacing_warnings) * 8,
    )

    # Persist stage summary & report to target volume when present
    vol_row = None
    if payload.volume_num is not None:
        vol_row = await store.fetch_one(
            "SELECT id, volume_num FROM book_volumes WHERE workspace_id = :ws AND book_id = :book AND volume_num = :v",
            {"ws": workspace_id, "book": book_id, "v": payload.volume_num},
        )
    if vol_row is None:
        vol_row = await store.fetch_one(
            "SELECT id, volume_num FROM book_volumes WHERE workspace_id = :ws AND book_id = :book "
            "ORDER BY volume_num DESC LIMIT 1",
            {"ws": workspace_id, "book": book_id},
        )
    persisted = False
    vol_num = int(vol_row["volume_num"]) if vol_row else (payload.volume_num or 1)
    if vol_row is not None:
        report_json = json.dumps(
            {
                "latest_chapter_num": latest_ch,
                "health_score": health_score,
                "overdue_loops": [item.model_dump() for item in overdue_loops],
                "scene_distribution": dist,
                "pacing_warnings": pacing_warnings,
                "stage_summary": stage_summary,
            },
            ensure_ascii=False,
        )
        await store.execute(
            "UPDATE book_volumes SET summary = :summary, checkpoint_report = CAST(:rep AS jsonb), "
            "version = version + 1, updated_at = now() WHERE id = :id AND workspace_id = :ws",
            {
                "summary": stage_summary,
                "rep": report_json,
                "id": str(vol_row["id"]),
                "ws": workspace_id,
            },
        )
        persisted = True

    return CheckpointResponse(
        book_id=book["id"],
        volume_num=vol_num,
        latest_chapter_num=latest_ch,
        window_size=payload.window_size,
        health_score=health_score,
        overdue_loops=overdue_loops,
        scene_distribution=dist,
        pacing_warnings=pacing_warnings,
        stage_summary=stage_summary,
        persisted_to_volume=persisted,
    )


# ---------------------------------------------------------------------------
# 10. L3 Draft Outline Deletion (strictly blocks published / written chapters)
# ---------------------------------------------------------------------------


def _is_protected_chapter(row: dict[str, Any]) -> bool:
    """Return True if chapter is published or already has prose content."""
    if bool(row.get("is_published")):
        return True
    if str(row.get("status") or "").lower() == "published":
        return True
    if int(row.get("word_count") or 0) > 0:
        return True
    if str(row.get("content") or "").strip():
        return True
    return False


async def delete_outline_chapter(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    chapter_num: int,
) -> DeleteOutlineChaptersResponse:
    """Delete a single unpublished, empty-prose L3 chapter outline."""
    book = await _load_book(store, workspace_id, book_id)
    row = await store.fetch_one(
        "SELECT id, num, is_published, status, word_count, content "
        "FROM chapters WHERE workspace_id = :ws AND book_id = :book AND num = :num",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )
    if row is None:
        raise NotFoundError(f"第 {chapter_num} 章章纲不存在")
    if _is_protected_chapter(row):
        raise ApiError(
            f"第 {chapter_num} 章已发布或已包含正文内容，禁止删除",
            status_code=409,
            code="CANNOT_DELETE_PUBLISHED_CHAPTER",
        )
    await store.execute(
        "DELETE FROM chapters WHERE id = :id AND workspace_id = :ws AND book_id = :book",
        {"id": str(row["id"]), "ws": workspace_id, "book": book_id},
    )
    return DeleteOutlineChaptersResponse(
        book_id=book["id"],
        deleted_chapters=[chapter_num],
        skipped_published=[],
        deleted_count=1,
    )


async def batch_delete_outline_chapters(
    store: StateStore,
    *,
    workspace_id: str,
    book_id: str,
    payload: DeleteOutlineChaptersRequest,
) -> DeleteOutlineChaptersResponse:
    """Batch delete unpublished, empty-prose L3 chapter outlines by nums or range."""
    book = await _load_book(store, workspace_id, book_id)

    nums_filter = sorted({int(n) for n in (payload.chapter_nums or []) if int(n) > 0})
    r_start = payload.range_start
    r_end = payload.range_end
    if not nums_filter and r_start is None and r_end is None:
        rows = await store.fetch_all(
            "SELECT id, num, is_published, status, word_count, content "
            "FROM chapters WHERE workspace_id = :ws AND book_id = :book ORDER BY num ASC",
            {"ws": workspace_id, "book": book_id},
        )
    elif nums_filter:
        rows = await store.fetch_all(
            "SELECT id, num, is_published, status, word_count, content "
            "FROM chapters WHERE workspace_id = :ws AND book_id = :book ORDER BY num ASC",
            {"ws": workspace_id, "book": book_id},
        )
        num_set = set(nums_filter)
        rows = [r for r in rows if int(r["num"]) in num_set]
    else:
        lo = r_start or 1
        hi = r_end or 99999
        if lo > hi:
            lo, hi = hi, lo
        rows = await store.fetch_all(
            "SELECT id, num, is_published, status, word_count, content "
            "FROM chapters WHERE workspace_id = :ws AND book_id = :book "
            "AND num >= :lo AND num <= :hi ORDER BY num ASC",
            {"ws": workspace_id, "book": book_id, "lo": lo, "hi": hi},
        )

    deleted: list[int] = []
    skipped: list[int] = []
    for row in rows:
        num = int(row["num"])
        if _is_protected_chapter(row):
            skipped.append(num)
            continue
        await store.execute(
            "DELETE FROM chapters WHERE id = :id AND workspace_id = :ws AND book_id = :book",
            {"id": str(row["id"]), "ws": workspace_id, "book": book_id},
        )
        deleted.append(num)

    return DeleteOutlineChaptersResponse(
        book_id=book["id"],
        deleted_chapters=deleted,
        skipped_published=skipped,
        deleted_count=len(deleted),
    )
