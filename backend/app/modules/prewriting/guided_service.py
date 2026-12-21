"""Backend services for Plan Mode (5-question interview) and Guided Mode (3 groups × 9 steps).

Reuses `planning_kits.deconstruction_notes` to persist session state without adding extra tables.
"""

from __future__ import annotations

import json
from typing import Any
from uuid import uuid4

from app.core.errors import ApiError, NotFoundError
from app.modules.prewriting.guided_schemas import (
    GuidedInstantiateRequest,
    GuidedInstantiateResponse,
    GuidedSessionCreateRequest,
    GuidedSessionResponse,
    GuidedStepPatchRequest,
    GuidedStepState,
    PlanAnswerEntry,
    PlanModeAnswerRequest,
    PlanModeResponse,
    PlanModeSparksResponse,
    PlanModeStartRequest,
    PlanQuestion,
)
from app.modules.trend_profile import service as trend_service
from app.modules.trend_profile.schemas import TrendProfileCreate

PLAN_QUESTIONS: tuple[dict[str, Any], ...] = (
    {
        "step": 1,
        "key": "crisis_countdown",
        "title": "开局压迫源与倒计时",
        "prompt": "第 1 章 72 小时内，是什么具体危机把主角逼到绝路？",
        "options": [
            "债务/考核死期只剩 48 小时，逾期就要被清算除名",
            "亲人或同伴突然出事，必须当夜凑齐关键筹码或物证",
            "突遭上位者栽赃陷害，被押进高危处境等待处置",
        ],
    },
    {
        "step": 2,
        "key": "golden_finger_cost",
        "title": "金手指机制与硬代价",
        "prompt": "主角破局的核心机制优势是什么？每次调用必须付出什么硬代价或限制？",
        "options": [
            "能预读三秒后的致命失误；代价是每次消耗自身精神阈值与体能",
            "能看到隐藏规则漏洞与真伪标记；代价是每天仅限 3 次且会暴露异常",
            "能将废品/危机转化为稀缺资源；代价是必须亲自置身风险现场",
        ],
    },
    {
        "step": 3,
        "key": "golden_3_payoff",
        "title": "黄金三章首波反杀爽点",
        "prompt": "前 3 章内，读者能看到哪一个最解气的反杀或信息差兑现名场面？",
        "options": [
            "第 2 章利用对手自己定下的规矩当众翻盘，让其自食其果",
            "以最低成本抢先截胡关键机会，让傲慢上位者当场脸色铁青",
            "绝境下以弱胜强完成首杀立威，并拿到实打实的阶层入场券",
        ],
    },
    {
        "step": 4,
        "key": "bonds_and_villains",
        "title": "核心软肋羁绊与三层反派阶梯",
        "prompt": "主角最在乎的羁绊/软肋是什么？前 30 章依次要打穿哪三层反派？",
        "options": [
            "护短旧友/家人；反派阶梯：基层小人 → 行业中层 → 规则幕后操控者",
            "背负旧案真相；反派阶梯：执行打手 → 利益既得派系 → 掌局黑手",
            "守住最后底线；反派阶梯：同阶竞争者 → 垄断世家 → 异界/资本巨头",
        ],
    },
    {
        "step": 5,
        "key": "platform_pacing_tone",
        "title": "平台节奏与叙事调性",
        "prompt": "确认全书的整体追读节奏与文风基调：",
        "options": [
            "番茄强爽快节奏：短段高对话、每 3 章一兑现、章尾必留强钩子",
            "悬疑智斗冷峻风：信息差层层递进、伏笔紧凑、情绪克制有张力",
            "起点长线蓄势风：人物动机自洽、世界生态扎实、重跨卷伏笔回收",
        ],
    },
)

PLAN_SPARK_POOL: dict[int, list[str]] = {
    1: [
        "暴雨夜停电，房东与高利贷同时敲门，桌上只剩一张撕碎的契约。",
        "武馆气血复测被故意动手脚，三天后就要被取消特招资格。",
        "值班夜接到匿名求救电话，录音里竟是自己明天才会说出口的话。",
    ],
    2: [
        "能提前听到对手未说出口的谎言回响，代价是持续耳鸣并丧失短期睡眠。",
        "能复刻接触过的器物一次峰值威力，代价是复刻后原件立刻碎裂。",
        "可与异常规则签订临时豁免契约，但每违约一次就要偿还双倍代价。",
    ],
    3: [
        "当着全校直播镜头揭穿评审黑幕，反手把处分公告变成全网打脸名场面。",
        "将敌人引到其自以为安全的伏击圈里，借对方布置好的陷阱完成反杀。",
        "以三百块废料换回众人争抢的稀缺名额，顺便拿下幕后大佬的第一张名片。",
    ],
    4: [
        "软肋是重伤退役的师父；反派：黑心经纪人 → 垄断药企 → 幕后财团。",
        "软肋是失踪妹妹留下的旧表；反派：小混混头目 → 区域执事 → 旧城主。",
        "软肋是守了十年的老街坊；反派：拆迁打手 → 资本代理 → 顶层操盘手。",
    ],
    5: [
        "冷幽默反差爽：表面稳如老狗，实则步步算计，台词干脆带钩子。",
        "高压生存紧凑流：倒计时感拉满，每章都有具体资源/情报得失。",
        "群像厚重长线流：每个配角都有自己的算盘，反转讲究草蛇灰线。",
    ],
}

GUIDED_STEP_DEFS: tuple[dict[str, Any], ...] = (
    {"step_num": 1, "group_num": 1, "group_title": "组 1 · 定卖相与世界观", "title": "核心卖点与平台定位", "description": "明确一句话梗、目标平台与叙事调性。", "optional": False},
    {"step_num": 2, "group_num": 1, "group_title": "组 1 · 定卖相与世界观", "title": "世界观与硬规则", "description": "社会结构、力量/资源体系与三条不可违背的铁律。", "optional": False},
    {"step_num": 3, "group_num": 2, "group_title": "组 2 · 搭人物与冲突网", "title": "主角档案与金手指代价", "description": "主角身份反差、执念动机、核心外挂与硬限制。", "optional": False},
    {"step_num": 4, "group_num": 2, "group_title": "组 2 · 搭人物与冲突网", "title": "核心配角与三层反派阶梯", "description": "搭建关键助力角色与 1-10 / 11-20 / 21-30 章递进反派。", "optional": False},
    {"step_num": 5, "group_num": 2, "group_title": "组 2 · 搭人物与冲突网", "title": "人物关系与利益冲突网", "description": "梳理信息差、压迫链、潜在背叛线与羁绊弱点。", "optional": False},
    {"step_num": 6, "group_num": 2, "group_title": "组 2 · 搭人物与冲突网", "title": "核心人物成长弧光", "description": "主角与关键配角在中后期的心态与立场转变（可选跳过）。", "optional": True},
    {"step_num": 7, "group_num": 3, "group_title": "组 3 · 排大纲与锁契约", "title": "全书主线与分卷路线 (L1/L2)", "description": "规划全书总纲与前三卷起止章、高潮与计划伏笔。", "optional": False},
    {"step_num": 8, "group_num": 3, "group_title": "组 3 · 排大纲与锁契约", "title": "黄金三章与前 10 章节奏表 (L3)", "description": "输出前 10 章精细节拍与章末断章钩子。", "optional": False},
    {"step_num": 9, "group_num": 3, "group_title": "组 3 · 排大纲与锁契约", "title": "风向与文风契约确认", "description": "锁定 TrendStyleProfile 平台预设与禁忌词红线。", "optional": False},
)


def _parse_json(raw: Any, default: Any) -> Any:
    if isinstance(raw, str):
        try:
            return json.loads(raw)
        except ValueError:
            return default
    return default if raw is None else raw


def _build_plan_question(step: int) -> PlanQuestion:
    q = PLAN_QUESTIONS[step - 1]
    return PlanQuestion(**q)


def _synthesize_plan_blueprint(
    *,
    kit_id: str,
    idea: str,
    platform_target: str,
    title_hint: str | None,
    answers: list[PlanAnswerEntry],
) -> tuple[dict[str, Any], dict[str, Any]]:
    by_key = {a.key: a.answer for a in answers}
    title = (title_hint or "").strip() or (
        "".join(ch for ch in idea if ch not in "《》 ，。！？、；：")[:12] or "计划立项新作"
    )
    crisis = by_key.get("crisis_countdown", "开局 72 小时倒计时危机")
    gf = by_key.get("golden_finger_cost", "信息差机制外挂（伴随硬代价）")
    payoff = by_key.get("golden_3_payoff", "前 3 章内完成反杀立威兑现")
    bonds = by_key.get("bonds_and_villains", "三层递进反派阶梯")
    tone = by_key.get("platform_pacing_tone", "强爽快节奏")
    genre = "玄幻仙侠" if platform_target == "qidian" else "都市高武"
    preset_key = "qidian_longform_v1" if platform_target == "qidian" else "fanqie_gaowu_v1"

    blueprint: dict[str, Any] = {
        "title": title,
        "genre": genre,
        "target_words": 1200000 if platform_target == "qidian" else 1000000,
        "default_style_preset": "dark_mystery" if platform_target == "qidian" else "fierce_action",
        "synopsis": f"{idea}\n\n【开局危机】{crisis}\n【核心破局】{gf}",
        "golden_blurb": f"{idea}。面对「{crisis}」，主角凭「{gf}」在黄金三章打出「{payoff}」。",
        "logline": f"{idea} · {payoff}",
        "core_selling_points": [crisis, gf, payoff],
        "tags": [genre, "五问立项", "强爽快节奏" if platform_target == "fanqie" else "长线蓄势"],
        "protagonist": {
            "name": "待命名主角",
            "identity": "开局承压的破局者",
            "personality": "冷静果决、底线清晰",
            "golden_finger": gf,
            "core_motivation": bonds,
        },
        "golden_finger": {
            "name": "核心机制优势",
            "mechanism": gf,
            "cost_or_limit": "每次调用必须承受明确代价或冷却限制",
        },
        "world_setting": f"围绕「{idea}」构建高冲突舞台，叙事调性：{tone}。",
        "opening_hook": crisis,
        "opening_three_chapters": [
            {"chapter_num": 1, "title": "绝境入局", "conflict": crisis, "hook": "核心机制亮牌倒计时"},
            {"chapter_num": 2, "title": "首次反杀", "conflict": gf, "hook": "上位势力暗中加码"},
            {"chapter_num": 3, "title": "当众立威", "conflict": payoff, "hook": "三层反派第一层正式入局"},
        ],
        "hard_constraints": [
            {
                "id": f"hc_pm_gf_{uuid4().hex[:6]}",
                "category": "力量体系",
                "title": "金手指硬代价约束",
                "rule": gf,
                "strictness": "hard",
            },
            {
                "id": f"hc_pm_bd_{uuid4().hex[:6]}",
                "category": "角色红线",
                "title": "羁绊与反派阶梯",
                "rule": bonds,
                "strictness": "hard",
            },
        ],
        "style_profile": {
            "avg_sentence_length": 28 if platform_target == "qidian" else 18,
            "verb_density": 0.24,
            "dialogue_ratio": 0.24 if platform_target == "qidian" else 0.35,
            "narration_habit": tone,
            "tone_keywords": [genre, "信息差", "快节奏"],
        },
        "deconstruction_norm_markdown": (
            f"# {title} · 五问编辑审稿收敛方案\n\n"
            + "\n".join(f"- **Q{a.step} {a.question}**：{a.answer}" for a in answers)
        ),
        "socratic_checks": [],
        "source_mode": "plan_mode",
        "kit_id": kit_id,
    }
    profile_draft = {
        "platform_target": platform_target,
        "preset_key": preset_key,
        "name": f"{title} · {'起点长篇契约' if platform_target == 'qidian' else '番茄快节奏契约'}",
        "premise_contract": {
            "subgenre": genre,
            "core_hook": f"{idea} — {payoff}",
            "anti_trope_twist": gf,
            "hard_taboos": [f"不得违背金手指代价边界：{gf}", "前 3 章必须落地首波爽点兑现"],
        },
    }
    return blueprint, profile_draft


# ==================== Plan Mode Services ====================

async def start_plan_mode(
    store: Any,
    *,
    workspace_id: str,
    user_id: str,
    req: PlanModeStartRequest,
) -> PlanModeResponse:
    kit_id = str(uuid4())
    session = {
        "session_id": kit_id,
        "idea": req.idea.strip(),
        "platform_target": req.platform_target,
        "title_hint": (req.title_hint or "").strip(),
        "current_step": 1,
        "completed": False,
        "answers": [],
    }
    await store.execute(
        """
        INSERT INTO planning_kits (
            id, workspace_id, created_by, version, source_mode,
            deconstruction_notes, status
        ) VALUES (
            :id, :ws, :uid, 1, 'spark_card',
            CAST(:notes AS jsonb), 'draft'
        )
        """,
        {
            "id": kit_id,
            "ws": workspace_id,
            "uid": user_id,
            "notes": json.dumps({"plan_mode_session": session}, ensure_ascii=False),
        },
    )
    return PlanModeResponse(
        session_id=kit_id,
        kit_id=kit_id,
        platform_target=req.platform_target,
        idea=session["idea"],
        current_step=1,
        completed=False,
        answers=[],
        next_question=_build_plan_question(1),
    )


async def answer_plan_mode(
    store: Any,
    *,
    workspace_id: str,
    session_id: str,
    req: PlanModeAnswerRequest,
) -> PlanModeResponse:
    row = await store.fetch_one(
        "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
        {"id": session_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("plan mode session not found")

    notes = dict(_parse_json(row.get("deconstruction_notes"), {}))
    session = dict(notes.get("plan_mode_session") or {})
    if not session:
        raise ApiError("invalid plan mode session state", status_code=422)

    cur_step = int(session.get("current_step") or 1)
    q_def = PLAN_QUESTIONS[min(cur_step, 5) - 1]
    answers_raw: list[dict[str, Any]] = list(session.get("answers") or [])
    answers_raw = [a for a in answers_raw if int(a.get("step") or 0) != cur_step]
    answers_raw.append(
        {
            "step": cur_step,
            "key": q_def["key"],
            "question": q_def["title"],
            "answer": req.answer.strip(),
        }
    )
    answers_raw.sort(key=lambda a: int(a["step"]))
    answer_models = [PlanAnswerEntry(**a) for a in answers_raw]

    if cur_step >= 5:
        session["answers"] = answers_raw
        session["current_step"] = 5
        session["completed"] = True
        bp, prof_draft = _synthesize_plan_blueprint(
            kit_id=session_id,
            idea=str(session.get("idea") or ""),
            platform_target=str(session.get("platform_target") or "fanqie"),
            title_hint=session.get("title_hint"),
            answers=answer_models,
        )
        notes["plan_mode_session"] = session
        await store.execute(
            """
            UPDATE planning_kits
            SET deconstruction_notes = CAST(:notes AS jsonb),
                blueprint_data = CAST(:bp AS jsonb),
                extracted_style = CAST(:style AS jsonb),
                version = version + 1,
                updated_at = now()
            WHERE id = :id AND workspace_id = :ws
            """,
            {
                "id": session_id,
                "ws": workspace_id,
                "notes": json.dumps(notes, ensure_ascii=False),
                "bp": json.dumps(bp, ensure_ascii=False),
                "style": json.dumps(bp["style_profile"], ensure_ascii=False),
            },
        )
        return PlanModeResponse(
            session_id=session_id,
            kit_id=session_id,
            platform_target=session["platform_target"],
            idea=session["idea"],
            current_step=5,
            completed=True,
            answers=answer_models,
            next_question=None,
            blueprint=bp,
            trend_profile_draft=prof_draft,
        )

    next_step = cur_step + 1
    session["answers"] = answers_raw
    session["current_step"] = next_step
    session["completed"] = False
    notes["plan_mode_session"] = session
    await store.execute(
        """
        UPDATE planning_kits
        SET deconstruction_notes = CAST(:notes AS jsonb),
            version = version + 1,
            updated_at = now()
        WHERE id = :id AND workspace_id = :ws
        """,
        {
            "id": session_id,
            "ws": workspace_id,
            "notes": json.dumps(notes, ensure_ascii=False),
        },
    )
    return PlanModeResponse(
        session_id=session_id,
        kit_id=session_id,
        platform_target=session["platform_target"],
        idea=session["idea"],
        current_step=next_step,
        completed=False,
        answers=answer_models,
        next_question=_build_plan_question(next_step),
    )


async def draw_plan_mode_sparks(
    store: Any,
    *,
    workspace_id: str,
    session_id: str,
) -> PlanModeSparksResponse:
    row = await store.fetch_one(
        "SELECT deconstruction_notes FROM planning_kits WHERE id = :id AND workspace_id = :ws",
        {"id": session_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("plan mode session not found")
    notes = dict(_parse_json(row.get("deconstruction_notes"), {}))
    session = dict(notes.get("plan_mode_session") or {})
    step = int(session.get("current_step") or 1)
    sparks = list(PLAN_SPARK_POOL.get(step, PLAN_SPARK_POOL[1]))[:3]
    return PlanModeSparksResponse(session_id=session_id, step=step, sparks=sparks)


# ==================== Guided Mode Services (3 groups × 9 steps) ====================

def _generate_step_content(
    step_num: int,
    *,
    title: str,
    idea: str,
    platform_target: str,
    hint: str = "",
) -> dict[str, Any]:
    seed_title = title.strip() or (idea.strip()[:12] if idea.strip() else "未命名新作")
    base_idea = idea.strip() or f"围绕《{seed_title}》展开的高冲突长篇故事"
    extra = f"（补充方向：{hint.strip()}）" if hint.strip() else ""
    is_qidian = platform_target == "qidian"

    if step_num == 1:
        return {
            "logline": f"{base_idea}{extra}",
            "platform_target": platform_target,
            "subgenre": "东方仙侠 / 长线群像" if is_qidian else "都市高武 / 机制破局",
            "tone": "沉稳蓄势、动机自洽" if is_qidian else "凌厉爽快、短段高对话",
        }
    if step_num == 2:
        return {
            "world_overview": f"《{seed_title}》舞台建立在资源稀缺与秩序失衡的高压世界中{extra}。",
            "hard_rules": [
                "力量与资源严格等价交换，越级调用必有代价反噬",
                "已出场的势力边界与时间线严禁前后矛盾",
                "上位势力受规则约束，不会无逻辑降智送人头",
            ],
        }
    if step_num == 3:
        return {
            "name": "陈默",
            "identity": "开局承压的底层破局者",
            "motivation": "在 72 小时倒计时下扭转处境并掌握主动权",
            "golden_finger": f"概念级信息差/规则预读优势{extra}",
            "golden_finger_limit": "每次越级使用消耗精神阈值并有冷却窗口",
        }
    if step_num == 4:
        return {
            "allies": ["林知夏（情报搭档，清醒务实）", "周伯（守旧前辈，暗留底牌）"],
            "antagonist_ladder": [
                "第一层（1–10 章）：基层打压/催债小人",
                "第二层（11–20 章）：垄断资源的行业/世家中层",
                "第三层（21–30 章）：操控规则的幕后上位者",
            ],
        }
    if step_num == 5:
        return {
            "conflict_web": [
                "主角 ↔ 第一层反派：公开压迫与利益截胡",
                "主角 ↔ 情报搭档：互利试探与信息差绑定",
                "第二层 ↔ 第三层反派：表面同盟、暗藏背叛线",
            ],
            "leverage": "主角手握对方急需掩盖的致命旧账或关键凭证",
        }
    if step_num == 6:
        return {
            "protagonist_arc": "从被动自保的底层小人物，成长为重塑规则的执棋人",
            "ally_arc": "从冷眼交易的合作者，转变为愿意交付后背的同路人",
        }
    if step_num == 7:
        return {
            "l1_summary": f"《{seed_title}》全书主线：立足底层危机 → 揭开规则黑幕 → 掀翻旧秩序。",
            "volumes": [
                {
                    "volume_num": 1,
                    "title": "第一卷 · 破局立威",
                    "chapter_start": 1,
                    "chapter_end": 30,
                    "summary": "从 72 小时绝境翻盘，打穿第一层至第三层反派。",
                    "climax_design": "第 30 章公开擂台/宗门大比掀起底牌逆转。",
                    "planned_loops": [{"code": "PL-01", "title": "旧案神秘凭证出处", "target_chapter": 28}],
                },
                {
                    "volume_num": 2,
                    "title": "第二卷 · 棋局升级",
                    "chapter_start": 31,
                    "chapter_end": 80,
                    "summary": "踏入更高阶势力中心，旧盟友与幕后黑手交锋。",
                    "climax_design": "第 78 章势力洗牌与双重反转。",
                    "planned_loops": [{"code": "PL-02", "title": "金手指真正源头", "target_chapter": 75}],
                },
            ],
        }
    if step_num == 8:
        chapters = []
        for num in range(1, 11):
            chapters.append(
                {
                    "num": num,
                    "title": f"第{num}章 · {'绝境压迫' if num == 1 else ('机制反杀' if num == 2 else ('当众立威' if num == 3 else f'破局推进{num}'))}",
                    "summary": f"围绕《{seed_title}》推进第 {num} 章核心冲突与收益闭环{extra}。",
                    "hook": "章末抛出新的倒计时危机或反派升级动作",
                    "beats": [
                        {"beat_index": 1, "beat_type": "入场", "title": "场景锚定", "summary": "承接上章状态与压力", "detail": "落地环境、人物与即时目标", "word_budget": 500},
                        {"beat_index": 2, "beat_type": "冲突", "title": "正面施压", "summary": "反派或规则制造阻力", "detail": "以对话与动作推高张力", "word_budget": 600},
                        {"beat_index": 3, "beat_type": "反转", "title": "机制破局", "summary": "动用底牌反制并标注代价", "detail": "形成清晰情绪爽点兑现", "word_budget": 600},
                        {"beat_index": 4, "beat_type": "钩子", "title": "断章悬念", "summary": "抛出新变数", "detail": "留出强追读缺口", "word_budget": 400},
                    ],
                }
            )
        return {"chapters": chapters}
    return {
        "platform_target": platform_target,
        "preset_key": "qidian_longform_v1" if is_qidian else "fanqie_gaowu_v1",
        "note": "默认绑定对应平台 TrendStyleProfile（可在确认建书前微调）。",
    }


def _build_initial_steps() -> list[dict[str, Any]]:
    return [
        {**d, "status": "empty", "content": {}}
        for d in GUIDED_STEP_DEFS
    ]


def _session_to_response(row: dict[str, Any]) -> GuidedSessionResponse:
    notes = dict(_parse_json(row.get("deconstruction_notes"), {}))
    sess = dict(notes.get("guided_mode_session") or {})
    steps = [GuidedStepState(**s) for s in (sess.get("steps") or _build_initial_steps())]
    return GuidedSessionResponse(
        session_id=str(row["id"]),
        kit_id=str(row["id"]),
        title=str(sess.get("title") or ""),
        idea=str(sess.get("idea") or ""),
        platform_target=sess.get("platform_target") or "fanqie",
        steps=steps,
        version=int(row.get("version") or 1),
    )


async def create_guided_session(
    store: Any,
    *,
    workspace_id: str,
    user_id: str,
    req: GuidedSessionCreateRequest,
) -> GuidedSessionResponse:
    kit_id = str(uuid4())
    steps = _build_initial_steps()
    title = req.title.strip() or (req.idea.strip()[:12] if req.idea.strip() else "引导立项新作")
    sess = {
        "session_id": kit_id,
        "title": title,
        "idea": req.idea.strip(),
        "platform_target": req.platform_target,
        "template_id": req.template_id,
        "steps": steps,
    }
    row = await store.fetch_one(
        """
        INSERT INTO planning_kits (
            id, workspace_id, created_by, version, source_mode,
            deconstruction_notes, status
        ) VALUES (
            :id, :ws, :uid, 1, 'spark_card',
            CAST(:notes AS jsonb), 'draft'
        ) RETURNING *
        """,
        {
            "id": kit_id,
            "ws": workspace_id,
            "uid": user_id,
            "notes": json.dumps({"guided_mode_session": sess}, ensure_ascii=False),
        },
    )
    assert row is not None
    return _session_to_response(dict(row))


async def generate_guided_group(
    store: Any,
    *,
    workspace_id: str,
    session_id: str,
    group_num: int,
) -> GuidedSessionResponse:
    row = await store.fetch_one(
        "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
        {"id": session_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("guided session not found")
    notes = dict(_parse_json(row.get("deconstruction_notes"), {}))
    sess = dict(notes.get("guided_mode_session") or {})
    steps: list[dict[str, Any]] = list(sess.get("steps") or _build_initial_steps())
    for step in steps:
        if int(step["group_num"]) == group_num and step.get("status") != "skipped":
            step["content"] = _generate_step_content(
                int(step["step_num"]),
                title=str(sess.get("title") or ""),
                idea=str(sess.get("idea") or ""),
                platform_target=str(sess.get("platform_target") or "fanqie"),
            )
            step["status"] = "draft"
    sess["steps"] = steps
    notes["guided_mode_session"] = sess
    updated = await store.fetch_one(
        """
        UPDATE planning_kits
        SET deconstruction_notes = CAST(:notes AS jsonb), version = version + 1, updated_at = now()
        WHERE id = :id AND workspace_id = :ws
        RETURNING *
        """,
        {"id": session_id, "ws": workspace_id, "notes": json.dumps(notes, ensure_ascii=False)},
    )
    assert updated is not None
    return _session_to_response(dict(updated))


async def regenerate_guided_step(
    store: Any,
    *,
    workspace_id: str,
    session_id: str,
    step_num: int,
    hint: str = "",
) -> GuidedSessionResponse:
    if not 1 <= step_num <= 9:
        raise ApiError("step_num must be between 1 and 9", status_code=422)
    row = await store.fetch_one(
        "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
        {"id": session_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("guided session not found")
    notes = dict(_parse_json(row.get("deconstruction_notes"), {}))
    sess = dict(notes.get("guided_mode_session") or {})
    steps: list[dict[str, Any]] = list(sess.get("steps") or _build_initial_steps())
    for step in steps:
        if int(step["step_num"]) == step_num:
            step["content"] = _generate_step_content(
                step_num,
                title=str(sess.get("title") or ""),
                idea=str(sess.get("idea") or ""),
                platform_target=str(sess.get("platform_target") or "fanqie"),
                hint=hint,
            )
            step["status"] = "draft"
            break
    sess["steps"] = steps
    notes["guided_mode_session"] = sess
    updated = await store.fetch_one(
        """
        UPDATE planning_kits
        SET deconstruction_notes = CAST(:notes AS jsonb), version = version + 1, updated_at = now()
        WHERE id = :id AND workspace_id = :ws
        RETURNING *
        """,
        {"id": session_id, "ws": workspace_id, "notes": json.dumps(notes, ensure_ascii=False)},
    )
    assert updated is not None
    return _session_to_response(dict(updated))


async def patch_guided_step(
    store: Any,
    *,
    workspace_id: str,
    session_id: str,
    step_num: int,
    req: GuidedStepPatchRequest,
) -> GuidedSessionResponse:
    if not 1 <= step_num <= 9:
        raise ApiError("step_num must be between 1 and 9", status_code=422)
    row = await store.fetch_one(
        "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
        {"id": session_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("guided session not found")
    notes = dict(_parse_json(row.get("deconstruction_notes"), {}))
    sess = dict(notes.get("guided_mode_session") or {})
    steps: list[dict[str, Any]] = list(sess.get("steps") or _build_initial_steps())
    for step in steps:
        if int(step["step_num"]) == step_num:
            if req.skip is True:
                if not step.get("optional"):
                    raise ApiError(f"step {step_num} is required and cannot be skipped", status_code=422)
                step["status"] = "skipped"
            elif req.content is not None:
                step["content"] = req.content
                step["status"] = "edited"
            elif req.skip is False:
                step["status"] = "draft" if step.get("content") else "empty"
            break
    sess["steps"] = steps
    notes["guided_mode_session"] = sess
    updated = await store.fetch_one(
        """
        UPDATE planning_kits
        SET deconstruction_notes = CAST(:notes AS jsonb), version = version + 1, updated_at = now()
        WHERE id = :id AND workspace_id = :ws
        RETURNING *
        """,
        {"id": session_id, "ws": workspace_id, "notes": json.dumps(notes, ensure_ascii=False)},
    )
    assert updated is not None
    return _session_to_response(dict(updated))


async def instantiate_guided_session(
    store: Any,
    *,
    workspace_id: str,
    user_id: str,
    session_id: str,
    req: GuidedInstantiateRequest,
) -> GuidedInstantiateResponse:
    """Atomically write world_bible, L1 book_outline, L2 book_volumes (isolated planned_loops),
    L3 chapters/beats (empty content!), initial 15-dim ledger, and bind TrendStyleProfile.
    """
    row = await store.fetch_one(
        "SELECT * FROM planning_kits WHERE id = :id AND workspace_id = :ws",
        {"id": session_id, "ws": workspace_id},
    )
    if row is None:
        raise NotFoundError("guided session not found")

    notes = dict(_parse_json(row.get("deconstruction_notes"), {}))
    sess = dict(notes.get("guided_mode_session") or {})
    steps_by_num = {int(s["step_num"]): s for s in (sess.get("steps") or [])}

    def step_content(n: int) -> dict[str, Any]:
        s = steps_by_num.get(n) or {}
        if s.get("status") == "skipped":
            return {}
        return dict(s.get("content") or {})

    s1, s2, s3, s4, s5, s7, s8, s9 = (
        step_content(1),
        step_content(2),
        step_content(3),
        step_content(4),
        step_content(5),
        step_content(7),
        step_content(8),
        step_content(9),
    )

    platform_target = str(s9.get("platform_target") or sess.get("platform_target") or "fanqie")
    title = (req.title_override or "").strip() or str(sess.get("title") or "引导立项新作")
    genre = str(s1.get("subgenre") or ("东方仙侠" if platform_target == "qidian" else "都市高武"))
    logline = str(s1.get("logline") or sess.get("idea") or title)

    hard_constraints = [
        {
            "id": f"hc_gd_{idx + 1}",
            "category": "力量体系" if idx == 0 else "禁忌铁律",
            "title": f"核心规则 {idx + 1}",
            "rule": str(rule),
            "strictness": "hard",
        }
        for idx, rule in enumerate(s2.get("hard_rules") or ["力量与资源等价交换"])
        if str(rule).strip()
    ]

    # 1. Create book
    book_row = await store.fetch_one(
        """
        INSERT INTO books (
            workspace_id, title, description, author, genre, target_words,
            status, branch_mode, created_by
        ) VALUES (
            :ws, :title, :desc, :author, :genre, :target,
            'writing', :branch, :uid
        ) RETURNING *
        """,
        {
            "ws": workspace_id,
            "title": title,
            "desc": logline,
            "author": req.author.strip(),
            "genre": genre,
            "target": 1200000 if platform_target == "qidian" else 1000000,
            "branch": req.branch_mode,
            "uid": user_id,
        },
    )
    assert book_row is not None
    book_id = str(book_row["id"])
    book_version = int(book_row["version"])

    # 2. Save World Bible into workspaces.settings.world_bibles
    ws_row = await store.fetch_one("SELECT settings FROM workspaces WHERE id = :ws", {"ws": workspace_id})
    ws_settings = dict(_parse_json(ws_row["settings"] if ws_row else {}, {}))
    bibles = dict(ws_settings.get("world_bibles") or {})
    bibles[book_id] = {
        "title": title,
        "genre": genre,
        "defaultStylePreset": "dark_mystery" if platform_target == "qidian" else "fierce_action",
        "targetWords": int(book_row["target_words"]),
        "synopsis": logline,
        "hardConstraints": hard_constraints,
        "updatedAt": str(book_row["updated_at"]),
    }
    ws_settings["world_bibles"] = bibles
    await store.execute(
        "UPDATE workspaces SET settings = CAST(:settings AS jsonb), version = version + 1 WHERE id = :ws",
        {"ws": workspace_id, "settings": json.dumps(ws_settings, ensure_ascii=False)},
    )

    # 3. Create & persist L2 book_volumes (planned_loops strictly isolated from open_loops)
    volumes_data = list(s7.get("volumes") or [])
    volumes_created = 0
    for vol in volumes_data:
        if not isinstance(vol, dict):
            continue
        await store.execute(
            """
            INSERT INTO book_volumes (
                book_id, workspace_id, created_by, version, volume_num,
                title, chapter_start, chapter_end, summary, climax_design, planned_loops, status
            ) VALUES (
                :book, :ws, :uid, 1, :vnum,
                :title, :cstart, :cend, :summary, :climax, CAST(:loops AS jsonb), 'planned'
            ) ON CONFLICT (book_id, volume_num) DO NOTHING
            """,
            {
                "book": book_id,
                "ws": workspace_id,
                "uid": user_id,
                "vnum": int(vol.get("volume_num") or (volumes_created + 1)),
                "title": str(vol.get("title") or f"第{volumes_created + 1}卷"),
                "cstart": int(vol.get("chapter_start") or 1),
                "cend": int(vol.get("chapter_end") or 30),
                "summary": str(vol.get("summary") or ""),
                "climax": str(vol.get("climax_design") or ""),
                "loops": json.dumps(vol.get("planned_loops") or [], ensure_ascii=False),
            },
        )
        volumes_created += 1

    # 4. Seed L3 chapters/beats with EMPTY body content (prevents stale text pollution)
    chapters_data = list(s8.get("chapters") or [])
    chapters_seeded = 0
    for ch in chapters_data:
        if not isinstance(ch, dict):
            continue
        num = int(ch.get("num") or (chapters_seeded + 1))
        beats = list(ch.get("beats") or [])
        wc_budget = sum(int(b.get("word_budget") or 0) for b in beats if isinstance(b, dict))
        await store.execute(
            """
            INSERT INTO chapters (
                workspace_id, book_id, num, title, content, status, is_published,
                word_count, beats, outline_word_count, created_by
            ) VALUES (
                :ws, :book, :num, :title, '', :status, false,
                0, CAST(:beats AS jsonb), :owc, :uid
            ) ON CONFLICT (book_id, num) DO NOTHING
            """,
            {
                "ws": workspace_id,
                "book": book_id,
                "num": num,
                "title": str(ch.get("title") or f"第{num}章"),
                "status": "writing" if num == 1 else "draft",
                "beats": json.dumps(beats, ensure_ascii=False),
                "owc": wc_budget,
                "uid": user_id,
            },
        )
        chapters_seeded += 1

    # 5. Initial 15-dim ledger snapshot seeded with protagonist/allies/relationships
    prot_name = str(s3.get("name") or "主角")
    allies = "、".join(str(a) for a in (s4.get("allies") or [])) or "待补充"
    conflicts = "；".join(str(c) for c in (s5.get("conflict_web") or [])) or "待补充"
    rules_text = "；".join(f"{h['title']}：{h['rule']}" for h in hard_constraints)
    initial_facts = [
        {"key": "timeline_anchor", "label": "01 时间锚点", "value": "故事开篇 · 第1日", "group": "scene"},
        {"key": "current_location", "label": "02 当前地点", "value": "开篇初始场景", "group": "scene"},
        {"key": "scene_atmosphere", "label": "03 气候与氛围", "value": str(s1.get("tone") or "开篇压迫"), "group": "scene"},
        {"key": "present_characters", "label": "04 在场角色", "value": prot_name, "group": "scene"},
        {"key": "previous_chapter_cliffhanger", "label": "05 上章章末状态", "value": "首章开篇，无前序遗留", "group": "scene"},
        {"key": "protagonist_power_tier", "label": "06 主角境界实力", "value": "初始阶段", "group": "character"},
        {"key": "protagonist_health_status", "label": "07 伤势与体能", "value": "状态完好", "group": "character"},
        {"key": "inventory_items", "label": "08 核心持有物", "value": str(s3.get("golden_finger") or "待解锁"), "group": "character"},
        {"key": "resources_assets", "label": "09 经济与消耗品", "value": "基础资源", "group": "character"},
        {"key": "character_relationships", "label": "10 关键人际关系", "value": f"助力：{allies}；冲突网：{conflicts}", "group": "character"},
        {"key": "faction_standing", "label": "11 阵营与声望", "value": "初入局中", "group": "world"},
        {"key": "character_mortality", "label": "12 角色生死红线", "value": "暂无已亡核心角色", "group": "world"},
        {"key": "active_oaths", "label": "13 已生效誓言/禁忌", "value": str(s3.get("motivation") or "待立核心目标"), "group": "world"},
        {"key": "world_rules_active", "label": "14 世界观硬规则", "value": rules_text, "group": "world"},
        {"key": "information_asymmetry", "label": "15 信息差与秘密", "value": str(s5.get("leverage") or "开篇信息差待展开"), "group": "world"},
    ]
    await store.execute(
        """
        INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, created_by)
        VALUES (:ws, :book, 1, CAST(:facts AS jsonb), false, :uid)
        ON CONFLICT (book_id, chapter_num) DO NOTHING
        """,
        {"ws": workspace_id, "book": book_id, "facts": json.dumps(initial_facts, ensure_ascii=False), "uid": user_id},
    )

    # 6. Create & bind TrendStyleProfile
    preset_key = str(s9.get("preset_key") or ("qidian_longform_v1" if platform_target == "qidian" else "fanqie_gaowu_v1"))
    prof = await trend_service.create_profile(
        store,
        workspace_id=workspace_id,
        user_id=user_id,
        req=TrendProfileCreate(
            name=f"{title} · {'起点契约' if platform_target == 'qidian' else '番茄契约'}",
            preset_key=preset_key,
            source_kit_id=session_id,
            platform_target="qidian" if platform_target == "qidian" else "fanqie",
        ),
    )
    await store.execute(
        "UPDATE books SET trend_profile_id = :pid, trend_profile_version = :pver, version = version + 1 WHERE id = :id",
        {"pid": prof.profile_id, "pver": prof.version, "id": book_id},
    )

    # 7. Link planning_kits to new book + store L1 outline
    blueprint = {
        "title": title,
        "genre": genre,
        "target_words": int(book_row["target_words"]),
        "default_style_preset": "dark_mystery" if platform_target == "qidian" else "fierce_action",
        "synopsis": logline,
        "golden_blurb": logline,
        "logline": logline,
        "tags": [genre, "引导模式"],
        "hard_constraints": hard_constraints,
        "protagonist": {
            "name": prot_name,
            "identity": str(s3.get("identity") or ""),
            "golden_finger": str(s3.get("golden_finger") or ""),
            "core_motivation": str(s3.get("motivation") or ""),
        },
        "source_mode": "guided_mode",
        "kit_id": session_id,
    }
    l1_outline = str(s7.get("l1_summary") or logline)
    await store.execute(
        """
        UPDATE planning_kits
        SET book_id = :book, book_outline = :l1, blueprint_data = CAST(:bp AS jsonb),
            status = 'instantiated', version = version + 1, updated_at = now()
        WHERE id = :id AND workspace_id = :ws
        """,
        {
            "book": book_id,
            "l1": l1_outline,
            "bp": json.dumps(blueprint, ensure_ascii=False),
            "id": session_id,
            "ws": workspace_id,
        },
    )

    return GuidedInstantiateResponse(
        book_id=book_id,
        kit_id=session_id,
        title=title,
        branch_mode=req.branch_mode,
        volumes_created=volumes_created,
        chapters_seeded=chapters_seeded,
        trend_profile_id=prof.profile_id,
        trend_profile_version=prof.version,
        blueprint=blueprint,
    )
