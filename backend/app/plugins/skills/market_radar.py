"""Market Radar Skill & Multi-Source Ingest Adapters (JSON / Text-CSV / Vision)."""

import asyncio
from collections import Counter
import csv
import hashlib
import io
import json
import logging
import re
from typing import Any

from app.core.config import get_settings
from app.modules.prewriting.schemas import BoardItem, BookBlueprint, MarketInsights, StylePreset
from app.plugins.pua_guard import has_pua
from app.plugins.skills.spark_card import run_socratic_checks

logger = logging.getLogger(__name__)

_NUMBER_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(万|w|W|千|k|K)?")

DEFAULT_AVOID_TROPES: tuple[str, ...] = (
    "词条",
    "审计",
    "审计面板",
    "因果词条",
)

# Diverse Golden Finger mechanism pools (each bucket represents a distinct core mechanic).
_MECHANISM_POOLS: tuple[dict[str, Any], ...] = (
    {
        "dimension": "information_asymmetry",
        "label": "信息差推演",
        "variants": [
            {
                "title": "{track}：我的情报日志每天提前刷新明日杀局",
                "core_spark": "切入「{combo_label}」，主角作为边缘人物每天子时能看到 3 条二十四小时内的隐秘事件预告，靠精准截胡与借刀布局反杀上位者。",
                "tags": ["信息差", "高智商博弈"],
                "golden_finger": "【明日密卷情报页】（每日刷新三条真实危机与机遇预告，但每次改变既定节点都会消耗等量精神力并触发未知蝴蝶效应）",
                "opening": "第1章预告暴露同僚暗杀图谋→第2章反手设局让对方自投罗网并截胡密藏→第3章借情报链锁定幕后大势力破绽。",
                "hook": "当所有人还在盲人摸象般试错，主角手里已经翻到了明天上午的答案页。",
            },
            {
                "title": "{track}：我能看见万物隐藏的底牌与冷却窗口",
                "core_spark": "围绕「{combo_label}」，主角双目能穿透伪装识别敌方功法破绽、稀缺资源真实成色与势力高层暗中交易。",
                "tags": ["鉴真破局", "信息差"],
                "golden_finger": "【破妄观微瞳】（可直视目标真实底牌与致命弱点，每次强行透视高阶目标均会加重视觉负荷与目盲反噬）",
                "opening": "第1章识破上位者设下的假资源陷阱→第2章捡漏被低估的核心传承反杀追兵→第3章反将死局对手拖入公开清算。",
                "hook": "在这座全员演戏的棋盘上，唯一能看穿所有人底牌的人，就是规矩的改写者。",
            },
        ],
    },
    {
        "dimension": "resource_management",
        "label": "资源经营",
        "variants": [
            {
                "title": "我以{angle}立业：从零经营跨界供给工坊",
                "core_spark": "融合「{combo_label} + 资源经营」，主角盘活濒临破产的边缘据点，将低阶废料提纯重组为战略稀缺品并反向拿捏各方势力命脉。",
                "tags": ["资源经营", "势力养成"],
                "golden_finger": "【源质提纯与供给中枢】（可将残破物资按比例提纯升阶并形成势力供养闭环，但产能受限于据点版图与核心成员忠诚度）",
                "opening": "第1章债主上门查封据点→第2章提纯第一批急缺物资救活关键战力反杀恶霸→第3章垄断本地稀缺通道立稳根基。",
                "hook": "别人靠孤身拼命换机缘，他直接掌握整条供应链让对手连武器都买不起。",
            },
            {
                "title": "{track}：百年血契宗族与气运共鸣谱系",
                "core_spark": "深耕「{combo_label} + 群像经营」，主角接手衰败小族，靠跨代人才投资与资源精准分配实现全族战力滚雪球。",
                "tags": ["群像经营", "稳健发育"],
                "golden_finger": "【气运共鸣族谱】（族人突破或立功可按比例反哺家主本源，但核心成员陨落会触发同阶气运反噬，倒逼精算布局）",
                "opening": "第1章强敌逼迫让出祖脉矿区→第2章精准倾注资源助天才族弟破境翻盘→第3章设局反吞对手灵脉打响家族名号。",
                "hook": "一个人的无敌只是传说，把落魄班底托举成万古巨擘才是终极爽感。",
            },
        ],
    },
    {
        "dimension": "time_rewind",
        "label": "时间回溯",
        "variants": [
            {
                "title": "三分钟回档：在{track}的生死棋局无限试错",
                "core_spark": "主打「{combo_label} + 时间回溯」，主角每次陷入绝境可触发有限时长的短时回档，在刀尖上反复校验最优解法后一击必杀。",
                "tags": ["时间回溯", "悬疑反转"],
                "golden_finger": "【三分钟沙盘回溯怀表】（致命危机或主动激活可回溯至三分钟前，每日严格限次且需稀缺源质修补时间裂痕）",
                "opening": "第1章惨死于内鬼陷阱触发首轮回档→第2章精准反制陷阱并反抓内鬼上位→第3章发现幕后追杀名单指向更高层势力。",
                "hook": "敌人以为十拿九稳的必杀局，只是主角已经通关三次的练习题。",
            },
            {
                "title": "{track}：我把生死倒计时存进了未来回响",
                "core_spark": "聚焦「{combo_label} + 因果重演」，主角能在关键抉择前预演十分钟后的结局画面，用时间差避开绝路并截获最大红利。",
                "tags": ["时间预演", "极限反杀"],
                "golden_finger": "【未来十分钟回响锚】（允许预演短期行动的真实后果，每次改写死亡结局会按比例透支体力与冷却周期）",
                "opening": "第1章预演看见自己将在半刻钟后被灭口→第2章当场改换路线抢先伏击截杀者→第3章顺藤摸瓜敲开顶级秘辛大门。",
                "hook": "只要能在死神落下镰刀前多看十分钟，猎物和猎人的位置就会当场对调。",
            },
        ],
    },
    {
        "dimension": "rule_contract",
        "label": "规则契约",
        "variants": [
            {
                "title": "{track}：等价天平契约书，违约者生死自负",
                "core_spark": "切入「{combo_label} + 规则契约」，主角手持可签订强制因果契约的古老法典，借他人之手与规则漏洞反制凌驾律法之上的强敌。",
                "tags": ["规则契约", "智斗反套路"],
                "golden_finger": "【等价因果契约法典】（双方达成条件即可缔结不可违背的规则契约，违约方代价自动转为己方收益，但严禁强行单方逼签）",
                "opening": "第1章被权贵强逼签下不平等死契→第2章激活法典反利用对方文字漏洞完成合法反杀→第3章以契约网收编首批核心盟友。",
                "hook": "他们最擅长用规则收割底层，却忘了规则一旦立下，反噬起来同样六亲不认。",
            },
            {
                "title": "在{track}当法则公证人：每一条禁令都是我的筹码",
                "core_spark": "围绕「{combo_label} + 规则博弈」，主角能将环境中的既定戒律具现为可抵押、可置换的契约筹码，专克不讲规矩的暴徒。",
                "tags": ["法则博弈", "反套路"],
                "golden_finger": "【法则抵押印玺】（可短暂冻结或置换局部区域内的一条现行法则，每次调用须支付等量个人权限作为抵押）",
                "opening": "第1章在禁止动武的死地遭暗算→第2章抵押自身防御置换绝对禁制反杀刺客→第3章揭开区域法则背后的操控黑手。",
                "hook": "别人进绝地靠硬扛，他直接拿着当地的规矩跟幕后老板算总账。",
            },
        ],
    },
    {
        "dimension": "entity_modification",
        "label": "实体改造",
        "variants": [
            {
                "title": "{track}：我的万物重构炉能把残次品改成神兵",
                "core_spark": "结合「{combo_label} + 实体改造」，主角掌握跨界图纸推演与器官/器物重构技术，把众人嫌弃的废铁与残躯改造成超规战力。",
                "tags": ["实体改造", "技术流"],
                "golden_finger": "【万物图纸重构熔炉】（可拆解残缺器物或异化素材并重铸升级形态，每次跨阶改造必须匹配稀有催化核心）",
                "opening": "第1章领到全队最破旧报废的残次装备去送死→第2章当场重铸改造出超规杀器逆袭突围→第3章凭独家改装图纸震慑各大派系。",
                "hook": "在别人眼里是废铜烂铁的残骸，进了我这座熔炉就是改写战局的终极底牌。",
            },
            {
                "title": "古器赋灵师：在{track}为沉睡神物重塑真身",
                "core_spark": "聚焦「{combo_label} + 器物养成」，主角能唤醒并改造沉寂古物与机械残骸的隐藏特性，让每一件造物随战局持续进化。",
                "tags": ["造物进化", "硬核实操"],
                "golden_finger": "【百倍赋灵改造台】（可将普通造物或古器注入新生态属性并同步反哺操控者，改造失败会引发结构反震）",
                "opening": "第1章被迫接手无人敢碰的诅咒遗物→第2章剥离杂质完成首次赋灵改造反杀仇家→第3章借进化造物闯入高阶试炼场。",
                "hook": "没有废物的器物和躯壳，只有还没找对改造图纸的平庸工匠。",
            },
        ],
    },
    {
        "dimension": "spatial_anchor",
        "label": "空间锚点",
        "variants": [
            {
                "title": "{track}：我有一座连接两界禁区的折叠避难所",
                "core_spark": "主打「{combo_label} + 空间锚点」，主角拥有可在危险现实与失落秘境间自由锚定的随身空间基地，实现跨界搬运与绝境脱身。",
                "tags": ["空间锚点", "双界穿梭"],
                "golden_finger": "【双界折跃星门钥匙】（可绑定最多三个物理坐标并维持安全庇护空间，每次跨界传送受空间乱流冷却与负荷限制）",
                "opening": "第1章在绝地追杀中意外开启折叠空间门→第2章利用双界温差与物资差反杀追兵→第3章建立隐秘前哨站辐射主世界势力。",
                "hook": "当敌人封锁了所有地面退路，他推开自己随身携带的那扇门走了进去。",
            },
        ],
    },
    {
        "dimension": "cost_transfer",
        "label": "代价转移",
        "variants": [
            {
                "title": "{track}：禁术代价我来借，反噬账单敌人还",
                "core_spark": "切入「{combo_label} + 代价转移」，主角能驾驭高危禁术与超负荷爆发，并将原本必死的副作用与厄运精准转嫁给锁定目标。",
                "tags": ["代价转移", "狠人反杀"],
                "golden_finger": "【厄运替身折转匣】（可提前缓存敌意目标的因果印记，将自身禁术反噬按比例转移过去，超额承载则会爆匣伤己）",
                "opening": "第1章被迫吞下必死毒誓或残缺禁法→第2章反向把爆发反噬转嫁给幕后算计者→第3章借禁术威压横扫同阶试炼。",
                "hook": "所有禁术之所以被称为禁术，只是因为以前的施法者找不到替死鬼。",
            },
        ],
    },
    {
        "dimension": "skill_mastery",
        "label": "技艺破限",
        "variants": [
            {
                "title": "极道推演：在{track}把基础技艺肝到改天换地",
                "core_spark": "聚焦「{combo_label} + 技艺破限」，主角摒弃花哨外物，凭实操积累突破常人无法跨越的技艺上限，将最基础的招式/工艺推演至规则级。",
                "tags": ["技艺破限", "凡人逆袭"],
                "golden_finger": "【百艺破限推演卷】（任何基础技艺练至圆满后可突破境界锁链衍生超凡特质，但每次破限需经历真实生死实战淬炼）",
                "opening": "第1章被嘲笑只会最粗浅的底层技艺→第2章实战中基础技连续破限一招轰碎高阶防御→第3章受邀进入顶级核心圈引发震动。",
                "hook": "天下武功唯快不破，而我把最不起眼的基本功推演到了规则之外。",
            },
        ],
    },
)

_MARKET_RADAR_LLM_SYSTEM_PROMPT = (
    "你是资深中文长篇商业网文主编与赛道策划专家。请根据给定榜单真实样本、主赛道及可选的微创新组合，"
    "输出恰好 3 组差异化备选爆款脑洞 JSON。\n"
    "硬性要求：\n"
    "1. 3 组脑洞必须分别采用完全不同的金手指机制维度（必须从以下维度中任选 3 个不同维度："
    "信息差推演 / 资源经营 / 时间回溯 / 规则契约 / 实体改造 / 空间锚点 / 代价转移 / 技艺破限）；\n"
    "2. 严禁使用「词条」「可审计词条」「因果词条」「审计」「审计面板」等陈旧套路及任何被排除的旧方案或避雷词；\n"
    "3. 严格输出 JSON 对象，格式为 {\"candidate_sparks\": [{title, core_spark, suggested_tags, golden_finger, opening_three_chapters, hook, mechanism_dimension, mechanism_label}]}。"
)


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


def _parse_focus_combo(
    focus_combo: str | None,
    primary_track: str,
    secondary_tag: str,
    tertiary_tag: str,
) -> tuple[str, str, str, list[str]]:
    """Extract track, secondary angle, tertiary angle, and tags from an optional focus_combo."""
    cleaned = (focus_combo or "").strip()
    if not cleaned:
        return primary_track, secondary_tag, tertiary_tag, []

    # Strip prefix labels like "微创新组合 1：" if passed from UI
    cleaned = re.sub(r"^微创新组合\s*\d*\s*[:：]\s*", "", cleaned).strip()
    parts = [p.strip() for p in re.split(r"[+＋/×·,，|]+", cleaned) if p.strip()]
    if not parts:
        return primary_track, secondary_tag, tertiary_tag, []

    eff_track = parts[0]
    eff_secondary = parts[1] if len(parts) > 1 else secondary_tag
    eff_tertiary = parts[2] if len(parts) > 2 else tertiary_tag
    return eff_track, eff_secondary, eff_tertiary, parts


def _contains_forbidden_trope(text: str, avoid_tropes: tuple[str, ...]) -> bool:
    lowered = text.lower()
    for trope in avoid_tropes:
        kw = trope.strip().lower()
        if kw and kw in lowered:
            return True
    return False


def _spark_full_text(spark: dict[str, Any]) -> str:
    return " ".join(
        [
            str(spark.get("title") or ""),
            str(spark.get("core_spark") or ""),
            str(spark.get("golden_finger") or ""),
            str(spark.get("opening_three_chapters") or ""),
            str(spark.get("hook") or ""),
            " ".join(str(t) for t in (spark.get("suggested_tags") or [])),
        ]
    )


def generate_candidate_sparks(
    primary_track: str,
    secondary_tag: str,
    tertiary_tag: str,
    *,
    ranked_tags: list[str] | None = None,
    focus_combo: str | None = None,
    exclude_titles: list[str] | None = None,
    avoid_tropes: list[str] | None = None,
    batch_seed: int = 0,
) -> list[dict[str, Any]]:
    """Generate 3 candidate sparks covering distinct Golden Finger mechanism dimensions."""
    merged_avoid: list[str] = list(DEFAULT_AVOID_TROPES)
    for raw_t in avoid_tropes or []:
        t = str(raw_t).strip()
        if t and t not in merged_avoid:
            merged_avoid.append(t)

    # Peek focus_combo parts first so user-chosen combo tags are never stripped by avoid_tropes
    raw_focus_clean = re.sub(r"^微创新组合\s*\d*\s*[:：]\s*", "", (focus_combo or "").strip()).strip()
    raw_focus_parts = [p.strip() for p in re.split(r"[+＋/×·,，|]+", raw_focus_clean) if p.strip()]
    combo_lower = {p.lower() for p in raw_focus_parts}
    effective_avoid = tuple(t for t in merged_avoid if t.lower() not in combo_lower)

    # Sanitize track/angle tags derived from scraped ranking inputs against avoid_tropes
    # so an input book tagged "词条流" does not taint all generated candidates.
    safe_ranked = [
        t for t in (ranked_tags or []) if t and not _contains_forbidden_trope(t, effective_avoid)
    ]
    safe_primary = (
        primary_track
        if primary_track and not _contains_forbidden_trope(primary_track, effective_avoid)
        else (safe_ranked[0] if safe_ranked else "都市高武")
    )
    safe_secondary = (
        secondary_tag
        if secondary_tag and not _contains_forbidden_trope(secondary_tag, effective_avoid)
        else (safe_ranked[1] if len(safe_ranked) > 1 and safe_ranked[1] != safe_primary else "高智商博弈")
    )
    safe_tertiary = (
        tertiary_tag
        if tertiary_tag and not _contains_forbidden_trope(tertiary_tag, effective_avoid)
        else (safe_ranked[2] if len(safe_ranked) > 2 and safe_ranked[2] not in {safe_primary, safe_secondary} else "快节奏")
    )

    eff_track, eff_angle, eff_third, combo_parts = _parse_focus_combo(
        focus_combo, safe_primary, safe_secondary, safe_tertiary
    )
    combo_label = (
        " + ".join(combo_parts)
        if combo_parts
        else f"{eff_track} + {eff_angle}"
    )

    excluded_norm = {
        str(t).strip().strip("《》").lower()
        for t in (exclude_titles or [])
        if str(t).strip()
    }

    pool_count = len(_MECHANISM_POOLS)
    start_offset = (batch_seed * 3) % pool_count
    ordered_pools = [
        _MECHANISM_POOLS[(start_offset + i) % pool_count]
        for i in range(pool_count)
    ]

    extra_tags = safe_ranked
    selected: list[dict[str, Any]] = []
    used_dimensions: set[str] = set()

    for pool_idx, pool in enumerate(ordered_pools):
        if len(selected) >= 3:
            break
        dim = str(pool["dimension"])
        if dim in used_dimensions:
            continue
        variants = pool["variants"]
        for v_offset in range(len(variants)):
            variant = variants[(batch_seed + v_offset + pool_idx) % len(variants)]
            rendered_title = variant["title"].format(
                track=eff_track,
                angle=eff_angle,
                third=eff_third,
                combo_label=combo_label,
            )
            if combo_parts and len(combo_parts) >= 2 and combo_parts[1] not in rendered_title:
                rendered_title = f"{rendered_title}（{combo_parts[1]}篇）"

            if rendered_title.strip().strip("《》").lower() in excluded_norm:
                continue

            rendered_tags = list(
                dict.fromkeys(
                    [
                        *combo_parts,
                        eff_track,
                        eff_angle,
                        *variant["tags"],
                        *extra_tags,
                    ]
                )
            )
            rendered_tags = [
                t for t in rendered_tags if not _contains_forbidden_trope(t, effective_avoid)
            ][:4]
            if not rendered_tags:
                rendered_tags = [eff_track, str(pool["label"])]

            candidate = {
                "index": len(selected),
                "mechanism_dimension": dim,
                "mechanism_label": str(pool["label"]),
                "title": rendered_title,
                "core_spark": variant["core_spark"].format(
                    track=eff_track,
                    angle=eff_angle,
                    third=eff_third,
                    combo_label=combo_label,
                ),
                "suggested_tags": rendered_tags,
                "golden_finger": variant["golden_finger"],
                "opening_three_chapters": variant["opening"].format(
                    track=eff_track,
                    angle=eff_angle,
                    third=eff_third,
                    combo_label=combo_label,
                ),
                "hook": variant["hook"],
            }
            if _contains_forbidden_trope(_spark_full_text(candidate), effective_avoid):
                continue

            used_dimensions.add(dim)
            selected.append(candidate)
            break

    # Safety fallback if caller excluded almost every title across batches
    fallback_round = 1
    while len(selected) < 3 and fallback_round <= 5:
        for pool in ordered_pools:
            if len(selected) >= 3:
                break
            dim = str(pool["dimension"])
            if dim in used_dimensions:
                continue
            variant = pool["variants"][0]
            rendered_title = (
                variant["title"].format(
                    track=eff_track,
                    angle=eff_angle,
                    third=eff_third,
                    combo_label=combo_label,
                )
                + f" · 变体{batch_seed + fallback_round}"
            )
            if rendered_title.strip().strip("《》").lower() in excluded_norm:
                continue
            candidate = {
                "index": len(selected),
                "mechanism_dimension": dim,
                "mechanism_label": str(pool["label"]),
                "title": rendered_title,
                "core_spark": variant["core_spark"].format(
                    track=eff_track,
                    angle=eff_angle,
                    third=eff_third,
                    combo_label=combo_label,
                ),
                "suggested_tags": list(
                    dict.fromkeys([*combo_parts, eff_track, str(pool["label"])])
                )[:4],
                "golden_finger": variant["golden_finger"],
                "opening_three_chapters": variant["opening"],
                "hook": variant["hook"],
            }
            if not _contains_forbidden_trope(_spark_full_text(candidate), effective_avoid):
                used_dimensions.add(dim)
                selected.append(candidate)
        fallback_round += 1

    return selected[:3]


async def maybe_generate_sparks_with_llm(
    primary_track: str,
    secondary_tag: str,
    tertiary_tag: str,
    *,
    ranked_tags: list[str] | None = None,
    top_titles: list[str] | None = None,
    focus_combo: str | None = None,
    exclude_titles: list[str] | None = None,
    avoid_tropes: list[str] | None = None,
    batch_seed: int = 0,
    llm_mock_mode: bool = True,
) -> list[dict[str, Any]]:
    """Use LLM divergence when configured in LIVE mode, validating distinct dimensions and fallback."""
    deterministic = generate_candidate_sparks(
        primary_track,
        secondary_tag,
        tertiary_tag,
        ranked_tags=ranked_tags,
        focus_combo=focus_combo,
        exclude_titles=exclude_titles,
        avoid_tropes=avoid_tropes,
        batch_seed=batch_seed,
    )
    settings = get_settings()
    if llm_mock_mode or settings.llm_mock_mode or not settings.default_llm_api_key:
        return deterministic

    merged_avoid = list(dict.fromkeys([*DEFAULT_AVOID_TROPES, *(avoid_tropes or [])]))
    excluded_norm = {
        str(t).strip().strip("《》").lower()
        for t in (exclude_titles or [])
        if str(t).strip()
    }
    user_prompt = (
        f"主赛道：{primary_track}\n"
        f"高频标签：{', '.join(ranked_tags or [primary_track, secondary_tag, tertiary_tag])}\n"
        f"榜单头部参考：{', '.join(top_titles or []) or '暂无'}\n"
        f"指定贴合微创新组合：{focus_combo or f'{primary_track} + {secondary_tag}'}\n"
        f"严禁重复以下旧书名：{', '.join(exclude_titles or []) or '无'}\n"
        f"严格避雷词：{', '.join(merged_avoid)}\n"
        f"发散批次号：{batch_seed}\n"
        "请生成 3 组不同金手指机制维度的备选脑洞 JSON："
    )
    try:
        from app.modules.llm_gateway.gateway import gateway

        raw = await asyncio.wait_for(
            gateway.complete(
                [
                    {"role": "system", "content": _MARKET_RADAR_LLM_SYSTEM_PROMPT},
                    {"role": "user", "content": user_prompt},
                ],
                timeout=15.0,
                trace_name="prewriting.market_radar.sparks",
            ),
            timeout=18.0,
        )
        cleaned_raw = raw.strip()
        if cleaned_raw.startswith("```"):
            cleaned_raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned_raw, flags=re.IGNORECASE | re.DOTALL)
        parsed = json.loads(cleaned_raw)
        items = parsed.get("candidate_sparks") if isinstance(parsed, dict) else parsed
        if not isinstance(items, list):
            return deterministic

        validated: list[dict[str, Any]] = []
        seen_dims: set[str] = set()
        for item in items:
            if not isinstance(item, dict):
                continue
            title = str(item.get("title") or "").strip()
            dim = str(item.get("mechanism_dimension") or f"custom_{len(validated)}").strip()
            if not title or title.strip("《》").lower() in excluded_norm or dim in seen_dims:
                continue
            spark = {
                "index": len(validated),
                "mechanism_dimension": dim,
                "mechanism_label": str(item.get("mechanism_label") or dim),
                "title": title,
                "core_spark": str(item.get("core_spark") or "").strip() or deterministic[len(validated) % 3]["core_spark"],
                "suggested_tags": [str(t).strip() for t in (item.get("suggested_tags") or []) if str(t).strip()][:4] or [primary_track, secondary_tag],
                "golden_finger": str(item.get("golden_finger") or "").strip() or deterministic[len(validated) % 3]["golden_finger"],
                "opening_three_chapters": str(item.get("opening_three_chapters") or "").strip() or deterministic[len(validated) % 3]["opening_three_chapters"],
                "hook": str(item.get("hook") or "").strip() or deterministic[len(validated) % 3]["hook"],
            }
            if _contains_forbidden_trope(_spark_full_text(spark), tuple(merged_avoid)):
                continue
            seen_dims.add(dim)
            validated.append(spark)
            if len(validated) == 3:
                break

        if len(validated) == 3:
            return validated
    except Exception as exc:
        logger.debug("market_radar LLM divergence fallback to deterministic pool: %s", exc)

    return deterministic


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
        ("旧城收容所：我能提前预知灾变倒计时", [*base_tags[:2], "信息差"], 148000, 320000),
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
    pua_report: dict[str, Any] | None = None,
) -> MarketInsights:
    """Produce the four-block commercial MarketInsights from normalized board items."""
    _ = llm_mock_mode
    tag_counter: Counter[str] = Counter()
    for item in items:
        item_tags = list(item.tags)
        extra_cat = str((item.extra or {}).get("category") or "").strip() if isinstance(item.extra, dict) else ""
        if extra_cat and extra_cat not in item_tags:
            item_tags.append(extra_cat)
        for tag in item_tags:
            cleaned_tag = str(tag or "").strip()
            if not cleaned_tag or has_pua(cleaned_tag):
                continue
            tag_counter[cleaned_tag] += 1

    ranked_tags = [tag for tag, _ in tag_counter.most_common(8)]
    if not ranked_tags and pua_report:
        cat_stats = pua_report.get("category_stats") or []
        ranked_tags = [
            str(entry.get("category") or "").strip()
            for entry in cat_stats
            if str(entry.get("category") or "").strip() and not has_pua(str(entry.get("category") or ""))
        ][:8]
    if not ranked_tags:
        ranked_tags = ["都市高武", "信息差", "快节奏"]

    clean_ranked = [
        tag for tag in ranked_tags if not _contains_forbidden_trope(tag, DEFAULT_AVOID_TROPES)
    ]
    if not clean_ranked:
        clean_ranked = ["都市高武", "信息差", "快节奏"]

    primary_track = clean_ranked[0]
    secondary_tag = clean_ranked[1] if len(clean_ranked) > 1 else "反套路"
    tertiary_tag = clean_ranked[2] if len(clean_ranked) > 2 else "高智商博弈"

    sorted_items = sorted(
        items,
        key=lambda x: (-_parse_int_metric(x.heat_metric.get("value")), x.rank),
    )
    top_titles: list[str] = []
    for item in sorted_items:
        if item.title and not has_pua(item.title):
            top_titles.append(item.title)
        elif isinstance(item.extra, dict):
            last_ch = str(item.extra.get("last_chapter") or "").strip()
            cat_label = str(item.extra.get("category") or primary_track).strip()
            if last_ch and not has_pua(last_ch) and not has_pua(cat_label):
                top_titles.append(f"[{cat_label}] {last_ch}")
        if len(top_titles) >= 3:
            break
    if not top_titles:
        top_titles = [f"[{primary_track}] 数值热榜头部样本（明文标题已脱敏隔离）"]

    track_and_tags: dict[str, Any] = {
        "source_platform": source_platform,
        "board_name": board_name,
        "sample_size": len(items),
        "primary_track": primary_track,
        "rising_tags": [
            {"tag": tag, "count": tag_counter[tag] or 1, "momentum": "rising"}
            for tag in clean_ranked[:6]
        ],
        "micro_innovation_combos": [
            f"{primary_track} + {secondary_tag} + 信息差反杀",
            f"{primary_track} + {tertiary_tag} + 资源经营闭环",
            f"{secondary_tag} + {tertiary_tag} + 代价型规则契约",
        ],
    }
    if pua_report:
        track_and_tags["category_stats"] = pua_report.get("category_stats") or []
        track_and_tags["plaintext_last_chapters"] = pua_report.get("plaintext_last_chapters") or []
        track_and_tags["pua_report"] = {
            "has_pua": bool(pua_report.get("has_pua")),
            "total_items": int(pua_report.get("total_items") or len(items)),
            "contaminated_items": int(pua_report.get("contaminated_items") or 0),
            "clean_items": int(pua_report.get("clean_items") or 0),
            "contaminated_ratio": float(pua_report.get("contaminated_ratio") or 0.0),
            "warnings": list(pua_report.get("warnings") or []),
        }

    title_synopsis_formulas = {
        "title_formula": "【强身份/世界反差】+【直给金手指机制】+【即时冲突或结果钩子】",
        "title_patterns": [
            f"示例结构 A：在{primary_track}当底层，我靠「{secondary_tag}情报差」反杀豪门",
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

    candidate_sparks = generate_candidate_sparks(
        primary_track,
        secondary_tag,
        tertiary_tag,
        ranked_tags=ranked_tags,
        batch_seed=0,
    )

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
    user_tags = _split_tags(payload.get("tags") or [])
    focus_combo = str(payload.get("focus_combo") or "").strip()
    combo_tags = [
        p.strip()
        for p in re.split(r"[+＋/×·,，|]+", re.sub(r"^微创新组合\s*\d*\s*[:：]\s*", "", focus_combo))
        if p.strip()
    ]
    tags = list(dict.fromkeys([*user_tags, *combo_tags, *(spark.get("suggested_tags") or [])]))[:6]
    genre = str(payload.get("genre") or track_info.get("primary_track") or (tags[0] if tags else "都市高武"))
    target_words = max(10000, int(payload.get("target_words") or 1200000))
    preset: StylePreset = payload.get("default_style_preset") or (
        "dark_mystery" if any(k in genre for k in ("诡异", "悬疑", "怪谈")) else "fierce_action"
    )

    gf_override = str(payload.get("golden_finger") or "").strip()
    hook_override = str(payload.get("opening_hook") or "").strip()
    logline_override = str(payload.get("logline") or "").strip()
    extra_constraints = [
        str(c).strip()
        for c in (payload.get("extra_constraints") or [])
        if str(c).strip()
    ]

    effective_logline = logline_override or str(spark.get("core_spark", "")).strip()
    effective_gf_text = gf_override or str(spark.get("golden_finger", "")).strip() or "核心金手指"
    opening_hook = (
        hook_override
        or str(spark.get("opening_three_chapters") or "").strip()
        or "前3章快速完成危机、外挂兑现与首次反杀闭环"
    )
    combo_prefix = f"【微创新组合：{focus_combo}】\n" if focus_combo else ""
    trailing_hook = hook_override or str(spark.get("hook", "")).strip()
    synopsis = (
        f"{combo_prefix}{effective_logline}\n"
        f"核心底牌：{effective_gf_text}。\n"
        f"{trailing_hook}"
    ).strip()

    protagonist = {
        "name": str(payload.get("protagonist_name") or "林砚"),
        "persona_tags": ["智商在线", "杀伐果断", "利益导向"],
        "core_motivation": "打破资源垄断，凭信息差与实力完成阶层跃迁",
        "initial_situation": "开篇即面临倒计时危机与上位者压迫，被迫在绝境中激活底牌",
    }
    gf_name = re.split(r"[：:（(]", effective_gf_text, maxsplit=1)[0].strip() or "核心金手指"
    golden_finger = {
        "name": gf_name[:32],
        "mechanism": effective_gf_text,
        "cost_or_limit": "高阶能力调用需支付可量化代价或冷却窗口，禁止无脑数值碾压",
        "growth_path": "局部破局 → 势力博弈 → 改写赛道核心规则",
    }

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
    for c_idx, rule_text in enumerate(extra_constraints):
        hard_constraints.append(
            {
                "id": f"hc_radar_custom_{c_idx + 1}",
                "category": "quality",
                "title": f"读者痛点定制约束 #{c_idx + 1}",
                "rule": rule_text,
                "strictness": "hard",
            }
        )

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
            *(
                [f"- 绑定微创新组合：{focus_combo}"]
                if focus_combo
                else []
            ),
            f"- 书名公式：{(market_insights.get('title_synopsis_formulas') or {}).get('title_formula', '')}",
            "",
            "## 一、前三章必踩爽点与开篇切入",
            f"- 开篇设计：{opening_hook}",
            *[f"- 必踩爽点：{pt}" for pt in (pain_points.get("opening_three_chapter_must_hits") or [])],
            "",
            "## 二、毒点避坑与定制痛点约束",
            *[f"- 避坑：{pt}" for pt in poison_list],
            *[f"- 定制痛点红线：{pt}" for pt in extra_constraints],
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
        "focus_combo": focus_combo or None,
        "extra_constraints": extra_constraints,
        "norm_markdown": norm_markdown,
    }
    return blueprint, deconstruction_notes, style_profile
