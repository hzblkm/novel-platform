"""P2-8 quantitative discrete asset cards for single_deconstruct.

Zero-LLM deterministic extraction that aligns benchmark deconstruction outputs with
writing_skills (3 slots + StyleMetricsTarget) and book_templates evidence metadata.
Enforces dual-frequency sample scope labeling (opening_only <= 30 chapters vs long_arc > 30)
and de-names proper nouns before emitting reusable SKILL.md assets.
"""

from __future__ import annotations

from collections import Counter
import json
import re
from typing import Any

import jieba.posseg as pseg

CARD_CATEGORIES: tuple[str, ...] = (
    "style_fingerprint",
    "opening_formula",
    "suspense_hooks",
    "character_frames",
    "payoff_beats",
)

CARD_CATEGORY_LABELS: dict[str, str] = {
    "style_fingerprint": "文风指纹",
    "opening_formula": "开篇公式",
    "suspense_hooks": "悬念与断章钩子",
    "character_frames": "角色框架与关系张力",
    "payoff_beats": "嗨点/爽点节奏节拍",
}

TEMPLATE_SYNC_CATEGORIES = frozenset(
    {"opening_formula", "payoff_beats", "character_frames"}
)

OPENING_ONLY_MAX_CHAPTERS = 30
OPENING_ONLY_LABEL = "开书层样本（高置信开篇/文风，非长线结论）"
LONG_ARC_LABEL = "长线样本（覆盖跨卷节奏，可供长线架构参考）"

_BOOK_TITLE_RE = re.compile(r"《[^》]{1,40}》")
_DIALOGUE_QUOTE_RE = re.compile(r"(?:“[^”]*”|「[^」]*」|\"[^\"]*\")")
_SURNAME_PREFIXES = frozenset("赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳唐罗薛伍余米贝姚孟顾林陆萧叶苏楚")
_GENERIC_STOPWORDS = frozenset(
    {
        "主角",
        "对手",
        "反派",
        "众人",
        "强敌",
        "执事",
        "黑衣",
        "城主",
        "外门",
        "巡夜司",
        "系统",
        "面板",
        "印记",
        "词条",
        "底牌",
        "经脉",
        "寿元",
        "节奏",
        "悬念",
        "冲突",
        "章末",
        "清晨",
        "暗巷",
        "货栈",
        "章节",
        "测试",
        "开篇",
        "样本",
        "规则",
        "大比",
        "破绽",
    }
)
_RELATION_PATTERNS: list[tuple[str, tuple[str, ...], str]] = [
    (
        "压迫者与被压迫者博弈",
        ("逼迫", "威胁", "冷笑", "围攻", "压制", "欺凌", "跪", "清算"),
        "高位压迫方借规则/武力施压，主角表面隐忍或借信息差拆招，形成持续逆袭张力。",
    ),
    (
        "隐秘盟友与利益互换",
        ("合作", "交易", "旧账", "结盟", "盟友", "线索", "筹码", "条件"),
        "角色间以筹码和情报建立脆弱同盟，既有共同利益又保留相互试探的博弈感。",
    ),
    (
        "师承/传承与代价绑定",
        ("师", "传承", "秘技", "规矩", "教过", "前辈", "印记", "代价"),
        "上位传承者留下的规则或力量伴随隐性约束，推动主角在遵守与破局间做取舍。",
    ),
    (
        "暗线眼线与信息差对抗",
        ("眼线", "密令", "监视", "潜伏", "探子", "背叛", "内鬼", "秘密"),
        "敌我双方在明面秩序下安插暗手，冲突围绕“谁先识破底牌与身份伪装”层层推进。",
    ),
]
_HOOK_TYPE_RULES: list[tuple[str, tuple[str, ...], str]] = [
    (
        "突袭危机型断章",
        ("杀机", "围攻", "逼近", "刀", "剑", "血", "惊变", "死", "危机"),
        "章末停在致命威胁逼近或战局骤变的瞬间，逼迫读者立刻翻页确认脱困手段。",
    ),
    (
        "反转揭秘型断章",
        ("反转", "竟然", "竟是", "没想到", "真相", "底牌", "不可能", "震惊", "僵住"),
        "在局势看似落定之际抛出反常信息或底牌线索，用预期违背拉升追读欲。",
    ),
    (
        "悬念设问型断章",
        ("？", "?", "难道", "究竟", "为何", "谁", "……", "..."),
        "以未解疑问、神秘来信或半截对话收尾，留出明确的信息缺口供下章兑现。",
    ),
    (
        "突发异象型断章",
        ("忽然", "骤然", "亮起", "浮现", "炸响", "破开", "变了", "异象"),
        "用环境骤变或系统/力量异常响动制造视觉惊叹号，无缝衔接下一章冲突。",
    ),
]


def resolve_sample_scope(chapter_count: int) -> tuple[str, str]:
    """Classify sample scope with strict dual-frequency boundary."""
    count = max(1, int(chapter_count or 1))
    if count > OPENING_ONLY_MAX_CHAPTERS:
        return "long_arc", f"覆盖 {count} 章 · {LONG_ARC_LABEL}"
    return "opening_only", f"前 {count} 章 · {OPENING_ONLY_LABEL}"


def detect_proper_nouns(text: str, extra_names: list[str] | None = None) -> list[str]:
    """Detect person/place/org names for deterministic de-naming."""
    names: set[str] = set()
    for raw in extra_names or []:
        clean = str(raw or "").strip()
        if len(clean) >= 2:
            names.add(clean)

    sample = (text or "")[:12000]
    if sample:
        for tok in pseg.cut(sample):
            word = tok.word.strip()
            flag = tok.flag or ""
            if len(word) < 2 or len(word) > 4:
                continue
            if word in _GENERIC_STOPWORDS:
                continue
            if flag.startswith("nr") or flag == "nt":
                names.add(word)
            elif flag == "ns" and word.endswith(("府", "家", "城", "宗", "门", "帮", "派", "院", "司", "堂")):
                names.add(word)

    # Sort longest first to avoid partial replacements leaving stray suffixes
    return sorted(names, key=lambda s: (-len(s), s))


def scrub_proper_nouns(
    text: str,
    *,
    known_names: list[str] | None = None,
    placeholder: str = "某角色",
) -> str:
    """Replace benchmark book titles and detected character/faction proper nouns."""
    out = str(text or "")
    out = _BOOK_TITLE_RE.sub("《对标样本》", out)
    # Remove explicit named clan/org patterns like "赵家" when not generic
    out = re.sub(r"([\u4e00-\u9fff]{1,2})家(?=的|之间|子弟|长老|众人|眼线|高手)", "某家族", out)
    for name in detect_proper_nouns("", extra_names=known_names):
        if len(name) >= 2:
            out = out.replace(name, placeholder)
    # Scrub remaining obvious person names detected directly in this text
    inline_names = detect_proper_nouns(out)
    for name in inline_names:
        if name not in _GENERIC_STOPWORDS and len(name) >= 2:
            out = out.replace(name, placeholder)
    # Clean consecutive duplicate placeholders
    out = re.sub(rf"(?:{re.escape(placeholder)}){{2,}}", placeholder, out)
    return out.strip()


def _build_style_metrics_range(
    style_profile: dict[str, Any],
    emp_fp: dict[str, Any],
) -> dict[str, Any]:
    """Derive a compact StyleMetricsTarget-compatible dict from deconstruct metrics."""
    avg_dlg = float(emp_fp.get("avg_dialogue_ratio") or style_profile.get("dialogue_ratio") or 0.25)
    min_dlg = float(emp_fp.get("min_dialogue_ratio") or max(0.0, avg_dlg - 0.1))
    max_dlg = float(emp_fp.get("max_dialogue_ratio") or min(1.0, avg_dlg + 0.1))
    lo_d = round(max(0.05, min(min_dlg, avg_dlg - 0.08)), 2)
    hi_d = round(min(0.85, max(max_dlg, avg_dlg + 0.08, lo_d + 0.12)), 2)

    avg_sent = float(emp_fp.get("avg_sentence_length") or style_profile.get("avg_sentence_length") or 20.0)
    lo_s = round(max(8.0, avg_sent - 5.0), 1)
    hi_s = round(max(lo_s + 6.0, avg_sent + 6.0), 1)

    return {
        "dialogue_ratio_range": [lo_d, hi_d],
        "avg_sentence_len_range": [lo_s, hi_s],
        "paragraph_len_range": [24.0, 95.0],
        "max_em_dash_per_1k": 3.0,
        "banned_cliches": [],
    }


def _collect_hook_chapters(batch_chapters: list[dict[str, Any]]) -> dict[str, list[int]]:
    grouped: dict[str, list[int]] = {title: [] for title, _, _ in _HOOK_TYPE_RULES}
    for idx, ch in enumerate(batch_chapters, start=1):
        ch_num = int(ch.get("chapter_num") or idx)
        content = str(ch.get("content") or "").strip()
        if not content:
            continue
        lines = [ln.strip() for ln in content.splitlines() if ln.strip()]
        tail = lines[-1][-80:] if lines else content[-80:]
        for title, terms, _ in _HOOK_TYPE_RULES:
            if any(t in tail for t in terms):
                grouped[title].append(ch_num)
    return grouped


def extract_deconstruct_asset_cards(
    *,
    batch_chapters: list[dict[str, Any]],
    style_profile: dict[str, Any],
    empirical_metrics: dict[str, Any],
    benchmark_title: str = "",
) -> tuple[list[dict[str, Any]], dict[str, int], str, str]:
    """Build 5-category discrete quantitative asset cards aligned with Skills & Templates."""
    chapter_count = max(1, len(batch_chapters))
    sample_scope, sample_scope_label = resolve_sample_scope(chapter_count)

    combined_text = "\n".join(str(ch.get("content") or "") for ch in batch_chapters)
    known_names = detect_proper_nouns(
        combined_text,
        extra_names=[benchmark_title] if benchmark_title else None,
    )
    all_ch_nums = [int(ch.get("chapter_num") or idx) for idx, ch in enumerate(batch_chapters, start=1)]
    first_3 = all_ch_nums[:3]

    emp_fp = dict(empirical_metrics.get("dialogue_and_sentence_fingerprint") or {})
    g3 = dict(empirical_metrics.get("golden_three_landing") or {})
    climax = dict(empirical_metrics.get("climax_cycle") or {})
    cost = dict(empirical_metrics.get("golden_finger_cost_curve") or {})

    style_metrics = _build_style_metrics_range(style_profile, emp_fp)
    d_lo, d_hi = style_metrics["dialogue_ratio_range"]
    s_lo, s_hi = style_metrics["avg_sentence_len_range"]

    cards: list[dict[str, Any]] = []

    def _add_card(
        cat: str,
        seq: int,
        title: str,
        pattern: str,
        evidence_chapters: list[int],
        suggested_slot: str,
        metrics: dict[str, Any] | None = None,
    ) -> None:
        clean_title = scrub_proper_nouns(title, known_names=known_names, placeholder="某角色")
        clean_pattern = scrub_proper_nouns(pattern, known_names=known_names, placeholder="某角色")
        cards.append(
            {
                "id": f"card_{cat}_{seq:02d}",
                "category": cat,
                "title": clean_title,
                "pattern": clean_pattern,
                "evidence_chapters": sorted({int(x) for x in evidence_chapters if int(x) > 0})[:12],
                "confidence_scope": sample_scope,
                "suggested_slot": suggested_slot,
                "style_metrics": metrics,
            }
        )

    # 1. style_fingerprint (建议槽位 prose_dialogue, 附可映射 style_metrics)
    short_pct = round(float(emp_fp.get("short_sentence_ratio") or 0.0) * 100, 1)
    p90_len = float(emp_fp.get("p90_sentence_length") or style_profile.get("avg_sentence_length") or 0.0)
    verb_pct = round(float(style_profile.get("verb_density") or 0.0) * 100, 1)
    _add_card(
        "style_fingerprint",
        1,
        "句长与节奏区间指纹",
        (
            f"控制均句长在 {s_lo:g}–{s_hi:g} 字（短句≤15字占 {short_pct}%，P90={p90_len:g} 字），"
            f"对话比维持 {round(d_lo * 100)}–{round(d_hi * 100)}%。"
        ),
        all_ch_nums[:10],
        "prose_dialogue",
        metrics=style_metrics,
    )
    _add_card(
        "style_fingerprint",
        2,
        "叙事视角与动作驱动密度",
        (
            f"采用「{style_profile.get('narration_habit') or '第三人称限知视角'}」，"
            f"动词密度锚定在约 {verb_pct}%，避免连续大段无动作无台词的设定灌输。"
        ),
        all_ch_nums[:10],
        "prose_dialogue",
        metrics=style_metrics,
    )

    # 2. opening_formula (建议槽位 outline_rhythm)
    for idx, ch_info in enumerate(g3.get("chapters") or [], start=1):
        ch_num = int(ch_info.get("chapter_num") or idx)
        signals = list(ch_info.get("landing_signals") or [])
        signal_map = {
            "conflict_hook": "冲突起手",
            "golden_finger_hint": "机制/金手指初现",
            "reversal_hook": "反转预期",
            "dialogue_drive": "高对话切入",
            "end_hook": "章末强断章钩",
        }
        tags_text = " + ".join(signal_map.get(s, s) for s in signals) or "场景锚定 + 矛盾铺垫"
        hook_note = "章末已落地悬念钩子" if ch_info.get("has_end_hook") else "建议补强章末悬念或新利益钩"
        _add_card(
            "opening_formula",
            idx,
            f"黄金开篇第 {ch_num} 章落点公式",
            (
                f"第 {ch_num} 章参考篇幅约 {int(ch_info.get('char_count') or 0)} 字，"
                f"对话比 {round(float(ch_info.get('dialogue_ratio') or 0.0) * 100, 1)}%，"
                f"组合要素：{tags_text}；{hook_note}。"
            ),
            [ch_num],
            "outline_rhythm",
        )
    if not (g3.get("chapters") or []):
        _add_card(
            "opening_formula",
            1,
            "黄金首章压迫切入公式",
            "首段直接抛出现场危机或规则压迫，前 300 字亮出主角处境与破局动机，章末埋设追读钩子。",
            first_3 or [1],
            "outline_rhythm",
        )

    # 3. suspense_hooks (建议槽位 outline_rhythm)
    hook_groups = _collect_hook_chapters(batch_chapters)
    hook_seq = 0
    for title, _, desc in _HOOK_TYPE_RULES:
        matched = hook_groups.get(title) or []
        if matched:
            hook_seq += 1
            _add_card(
                "suspense_hooks",
                hook_seq,
                title,
                f"命中 {len(matched)} 章；{desc}",
                matched,
                "outline_rhythm",
            )
    if hook_seq == 0:
        _add_card(
            "suspense_hooks",
            1,
            "章末留存钩子通用约束",
            "每章末 200 字落地新危机、信息差反转或未决疑问，严禁在冲突平息处收章。",
            first_3 or [1],
            "outline_rhythm",
        )

    # 4. character_frames (去专有名词化，建议槽位 prose_dialogue)
    char_seq = 0
    for title, terms, desc in _RELATION_PATTERNS:
        matched_chs = [
            int(ch.get("chapter_num") or idx)
            for idx, ch in enumerate(batch_chapters, start=1)
            if any(t in str(ch.get("content") or "") for t in terms)
        ]
        if matched_chs:
            char_seq += 1
            _add_card(
                "character_frames",
                char_seq,
                title,
                f"在 {len(matched_chs)} 章出现同类张力结构（已去人名化）：{desc}",
                matched_chs,
                "prose_dialogue",
            )
    if char_seq == 0:
        _add_card(
            "character_frames",
            1,
            "主角与对手目标错位框架",
            "已去人名化模板：主角以生存/破局为底线目标，对手以秩序/利益维护为施压动机，通过信息差完成阶段性反制。",
            first_3 or [1],
            "prose_dialogue",
        )

    # 5. payoff_beats (建议槽位 outline_rhythm)
    minor_chs = list(climax.get("minor_climax_chapters") or [])
    major_chs = list(climax.get("major_climax_chapters") or [])
    avg_minor = climax.get("avg_minor_interval")
    avg_major = climax.get("avg_major_interval")
    payoff_seq = 1
    _add_card(
        "payoff_beats",
        payoff_seq,
        "小高潮/嗨点释放周期",
        (
            f"样本内识别小高潮 {len(minor_chs)} 处"
            + (f"（均隔 {avg_minor} 章）" if avg_minor is not None else "（需更多章节确认周期）")
            + "，建议每轮蓄压后及时兑现局部打脸、线索突破或阶段收益。"
        ),
        minor_chs or first_3 or [1],
        "outline_rhythm",
    )
    if major_chs:
        payoff_seq += 1
        _add_card(
            "payoff_beats",
            payoff_seq,
            "大高潮/爆发节点节拍",
            (
                f"样本内识别大高潮 {len(major_chs)} 处"
                + (f"（均隔 {avg_major} 章）" if avg_major is not None else "")
                + "，在高潮章集中放大短句切换、底牌亮出与旁观者震惊反馈。"
            ),
            major_chs,
            "outline_rhythm",
        )
    if int(cost.get("total_activation_hits") or 0) > 0 or int(cost.get("total_cost_hits") or 0) > 0:
        payoff_seq += 1
        cost_ratio_pct = round(float(cost.get("overall_cost_ratio") or 0.0) * 100, 1)
        trend_map = {
            "rising": "上升",
            "falling": "下降",
            "stable": "平稳",
            "insufficient_data": "样本不足",
        }
        trend_label = trend_map.get(str(cost.get("trend") or ""), "平稳")
        cost_chs = [
            int(p["chapter_num"])
            for p in (cost.get("points") or [])
            if int(p.get("cost_hits") or 0) > 0
        ]
        _add_card(
            "payoff_beats",
            payoff_seq,
            "金手指爽感与代价平衡节拍",
            (
                f"金手指触发 {int(cost.get('total_activation_hits') or 0)} 次 / "
                f"代价 {int(cost.get('total_cost_hits') or 0)} 次（代价占比 {cost_ratio_pct}%，趋势：{trend_label}）。"
                "爽点爆发须配套明确消耗或冷却限制，避免无代价战力通胀。"
            ),
            cost_chs or all_ch_nums[:6],
            "outline_rhythm",
        )

    counts: dict[str, int] = {cat: 0 for cat in CARD_CATEGORIES}
    for card in cards:
        cat = str(card["category"])
        if cat in counts:
            counts[cat] += 1

    return cards, counts, sample_scope, sample_scope_label


def pick_default_slot_for_cards(cards: list[dict[str, Any]]) -> str:
    """Choose default writing_skill slot from selected cards' suggested_slot majority."""
    counter: Counter[str] = Counter()
    for card in cards:
        slot = str(card.get("suggested_slot") or "").strip()
        if slot in ("outline_rhythm", "prose_dialogue", "deslop_polish"):
            counter[slot] += 1
    if not counter:
        return "outline_rhythm"
    return counter.most_common(1)[0][0]


def assemble_skill_md_from_cards(
    *,
    name: str,
    slot: str,
    description: str,
    cards: list[dict[str, Any]],
    sample_scope: str = "opening_only",
    sample_chapter_count: int | None = None,
    known_names: list[str] | None = None,
    style_metrics: dict[str, Any] | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    """Assemble a de-named standard SKILL.md (with YAML frontmatter) from selected cards."""
    scope = "long_arc" if sample_scope == "long_arc" else "opening_only"
    if sample_chapter_count and sample_chapter_count > OPENING_ONLY_MAX_CHAPTERS:
        scope = "long_arc"

    scope_notice = (
        LONG_ARC_LABEL if scope == "long_arc" else OPENING_ONLY_LABEL
    )
    clean_name = scrub_proper_nouns(name, known_names=known_names, placeholder="某角色") or "拆书沉淀 Skill"
    clean_desc = (
        scrub_proper_nouns(description, known_names=known_names, placeholder="某角色")
        or f"由定量拆书卡片沉淀（{len(cards)} 张 · {scope_notice}）"
    )

    fm_lines = [
        "---",
        f'name: "{clean_name.replace(chr(34), "")}"',
        f"slot: {slot}",
        f'description: "{clean_desc.replace(chr(34), "")}"',
        f"sample_scope: {scope}",
    ]
    if style_metrics:
        if style_metrics.get("dialogue_ratio_range"):
            fm_lines.append(
                f"dialogue_ratio_range: {json.dumps(style_metrics['dialogue_ratio_range'])}"
            )
        if style_metrics.get("avg_sentence_len_range"):
            fm_lines.append(
                f"avg_sentence_len_range: {json.dumps(style_metrics['avg_sentence_len_range'])}"
            )
        if style_metrics.get("paragraph_len_range"):
            fm_lines.append(
                f"paragraph_len_range: {json.dumps(style_metrics['paragraph_len_range'])}"
            )
        if style_metrics.get("max_em_dash_per_1k") is not None:
            fm_lines.append(f"max_em_dash_per_1k: {style_metrics['max_em_dash_per_1k']}")
        if style_metrics.get("banned_cliches"):
            fm_lines.append(
                f"banned_cliches: {json.dumps(style_metrics['banned_cliches'], ensure_ascii=False)}"
            )
    fm_lines.append("---")

    sanitized_cards: list[dict[str, Any]] = []
    grouped: dict[str, list[dict[str, Any]]] = {}
    for raw in cards:
        cat = str(raw.get("category") or "opening_formula")
        clean_card = {
            "id": str(raw.get("id") or ""),
            "category": cat,
            "title": scrub_proper_nouns(
                str(raw.get("title") or "规律卡"), known_names=known_names, placeholder="某角色"
            ),
            "pattern": scrub_proper_nouns(
                str(raw.get("pattern") or ""), known_names=known_names, placeholder="某角色"
            ),
            "evidence_chapters": [int(x) for x in (raw.get("evidence_chapters") or []) if int(x) > 0][:12],
            "confidence_scope": str(raw.get("confidence_scope") or scope),
            "suggested_slot": str(raw.get("suggested_slot") or slot),
        }
        sanitized_cards.append(clean_card)
        grouped.setdefault(cat, []).append(clean_card)

    body_lines: list[str] = [
        f"# {clean_name}",
        "",
        f"> **样本置信度边界**：{scope_notice}",
    ]
    if scope == "opening_only":
        body_lines.append(
            "> 仅可用于开篇切入、单章文风与断章节奏参考，**不得**作为全书长线主线或跨卷架构的唯一依据。"
        )
    body_lines.extend(
        [
            "> **优先级与防撞车**：世界观圣经与 15 维快照真值 > locked 核心卡 > 本 Skill > 默认系统 Prompt；已自动去人名化，严禁照搬原书专有名词与具体桥段。",
            "",
        ]
    )

    for cat in CARD_CATEGORIES:
        items = grouped.get(cat)
        if not items:
            continue
        body_lines.append(f"## {CARD_CATEGORY_LABELS.get(cat, cat)}（×{len(items)}）")
        for item in items:
            ev_chs = item["evidence_chapters"]
            ev_label = (
                f"（证据章：第 {'/'.join(str(n) for n in ev_chs)} 章）"
                if ev_chs
                else ""
            )
            body_lines.append(f"- **{item['title']}**：{item['pattern']}{ev_label}")
        body_lines.append("")

    # Any extra/custom category
    for cat, items in grouped.items():
        if cat in CARD_CATEGORIES:
            continue
        body_lines.append(f"## {cat}（×{len(items)}）")
        for item in items:
            body_lines.append(f"- **{item['title']}**：{item['pattern']}")
        body_lines.append("")

    return "\n".join(fm_lines + [""] + body_lines).strip() + "\n", sanitized_cards
