"""Eight idempotent empirical seed templates (3 classic evergreen + 5 Fanqie 2026-12-17 verified)."""

from __future__ import annotations

from datetime import datetime
import json
from typing import Any

SEED_TEMPLATES: tuple[dict[str, Any], ...] = (
    # ==================== 常青经典骨架（3 套） ====================
    {
        "id": "10000000-0000-4000-8000-000000000001",
        "name": "番茄快节奏 · 压迫-破局-立威三步模型",
        "platform_target": "fanqie",
        "subgenre": "快节奏强冲突通用骨架",
        "source_type": "classic_proven",
        "is_evergreen": True,
        "verified_at": "2026-12-17T00:00:00+00:00",
        "default_profile_preset": "fanqie_gaowu_v1",
        "evidence_meta": {
            "summary": "常青经典三拍开篇结构：300字内压迫入局、首章亮出破局机制、前三章完成首次越级立威兑现。",
            "source_platform": "fanqie",
            "board_name": "经典方法论沉淀",
            "sample_date": "2026-12-17",
            "sample_count": 0,
        },
        "structure_skeleton": {
            "core_promise": "开局即压迫，用机制优势与信息差在3章内连打两记响亮反击。",
            "golden_three_chapters": [
                {"chapter_num": 1, "title": "绝境压迫", "must_hit": "300字内落地身份反差与紧迫危机，章尾激活核心底牌引子", "hook": "倒计时生死危机"},
                {"chapter_num": 2, "title": "首次破局", "must_hit": "利用核心机制完成首轮反杀/套利，并明确标出代价或冷却限制", "hook": "上位敌手暗中加码"},
                {"chapter_num": 3, "title": "公开立威", "must_hit": "当众清算初期反派拿到实质资源筹码，撬开更高阶舞台", "hook": "新势力抛出高危赌局"},
            ],
            "climax_cycle_30": "每3章一次小闭环兑现，第10章小高潮翻盘，第20章阵营洗牌，第30章首卷终极立威。",
            "golden_finger_paradigm": "强可视化、低理解门槛的机制型优势，可立即转化为当场收益。",
            "golden_finger_limits": "每次越级调用必须付出资源、寿命、暴露风险或冷却窗口。",
            "antagonist_ladder": ["第一层（1-10章）：基层催债/考核小人", "第二层（11-20章）：行业或家族中层打压者", "第三层（21-30章）：掌控规则的幕后上位者"],
            "tags": ["快节奏", "强冲突", "压迫反杀", "常青骨架"],
        },
        "default_profile_overrides": {},
    },
    {
        "id": "10000000-0000-4000-8000-000000000002",
        "name": "起点长线 · 悬疑升级与远距离伏笔模型",
        "platform_target": "qidian",
        "subgenre": "长篇蓄势与逻辑自洽骨架",
        "source_type": "classic_proven",
        "is_evergreen": True,
        "verified_at": "2026-12-17T00:00:00+00:00",
        "default_profile_preset": "qidian_longform_v1",
        "evidence_meta": {
            "summary": "常青经典起点付费追读结构：重人物动机自洽、势力生态网与跨卷草蛇灰线伏笔回收。",
            "source_platform": "qidian",
            "board_name": "经典方法论沉淀",
            "sample_date": "2026-12-17",
            "sample_count": 0,
        },
        "structure_skeleton": {
            "core_promise": "以严密因果网和远距离伏笔驱动长期订阅追读，配角皆有独立立场逻辑。",
            "golden_three_chapters": [
                {"chapter_num": 1, "title": "旧局暗涌", "must_hit": "立足主角日常处境与执念底色，在细节里埋下世界规则异常线索", "hook": "远距离异常伏笔"},
                {"chapter_num": 2, "title": "派系试探", "must_hit": "借一桩具体事件展现势力利害与主角处事底线，立住关键羁绊", "hook": "利益暗流涌动"},
                {"chapter_num": 3, "title": "踏过门槛", "must_hit": "付出合理代价跨越第一道成长门槛，确立首卷十万字主线目标", "hook": "宏大格局揭开一角"},
            ],
            "climax_cycle_30": "每10章推进一层谜团拼图并回收1条旧线索，第30章完成首卷破局与世界观跃迁。",
            "golden_finger_paradigm": "偏推演、鉴真、信息差或慢热成长型底牌，与世界规则深度咬合。",
            "golden_finger_limits": "严守资源等价交换与因果反噬，严禁凭空机械降神。",
            "antagonist_ladder": ["第一层：同阶利益竞争对手（有合理立场）", "第二层：宗门/朝堂规则执行派系", "第三层：时代格局背后的棋手"],
            "tags": ["长线蓄势", "远距离伏笔", "群像逻辑", "常青骨架"],
        },
        "default_profile_overrides": {},
    },
    {
        "id": "10000000-0000-4000-8000-000000000003",
        "name": "无限流 / 规则副本求生循环模型",
        "platform_target": "fanqie",
        "subgenre": "无限流 · 规则副本循环",
        "source_type": "classic_proven",
        "is_evergreen": True,
        "verified_at": "2026-12-17T00:00:00+00:00",
        "default_profile_preset": "fanqie_gaowu_v1",
        "evidence_meta": {
            "summary": "常青副本循环模型：每副本遵循「入场规则→首杀立威→找漏洞→掀桌通关→现实兑现」五拍闭环。",
            "source_platform": "fanqie",
            "board_name": "经典方法论沉淀",
            "sample_date": "2026-12-17",
            "sample_count": 0,
        },
        "structure_skeleton": {
            "core_promise": "高密度规则博弈与漏洞反利用，每次通关都能把副本收益反哺现实破局。",
            "golden_three_chapters": [
                {"chapter_num": 1, "title": "守则降临", "must_hit": "抛出血字守则与第一名违规者惨死样本，主角察觉矛盾点", "hook": "两条规则互相冲突"},
                {"chapter_num": 2, "title": "卡bug求生", "must_hit": "主角利用逻辑漏洞反将诡异/守卫一军，获得隐藏道具", "hook": "隐藏倒计时提前开启"},
                {"chapter_num": 3, "title": "首关破晓", "must_hit": "拿到超越常人的通关评价，揭示更深层副本联盟暗网", "hook": "现实世界也出现异常规则"},
            ],
            "climax_cycle_30": "每8–10章完整跑通一个主题副本，前30章完成3个递进副本并打通主线幕后线索。",
            "golden_finger_paradigm": "规则勘误/隐藏提示/试错回溯类机制优势，突出智力爽感。",
            "golden_finger_limits": "提示存在模糊性或次数上限，误读依然会触发即死惩罚。",
            "antagonist_ladder": ["第一层：自私内讧的同场玩家", "第二层：按字面执行的副本主宰", "第三层：篡改规则的幕后管理员"],
            "tags": ["无限流", "规则副本", "智斗漏洞", "常青骨架"],
        },
        "default_profile_overrides": {},
    },
    # ==================== 2026-12-17 番茄 553 本实测热模（5 套） ====================
    {
        "id": "10000000-0000-4000-8000-000000000101",
        "name": "都市高武 · 概念/机制外挂流",
        "platform_target": "fanqie",
        "subgenre": "都市高武 · 概念/机制外挂",
        "source_type": "radar_verified",
        "is_evergreen": False,
        "verified_at": "2026-12-17T00:00:00+00:00",
        "default_profile_preset": "fanqie_gaowu_v1",
        "evidence_meta": {
            "summary": "2026-12-17 番茄男频新书榜实测（553本全量）：都市高武分类均读 18.02 万、榜一在读 81.1 万，居全榜第一梯队。",
            "source_platform": "fanqie",
            "board_name": "男频新书榜",
            "sample_date": "2026-12-17",
            "sample_count": 553,
            "avg_read": 180182,
            "top1_read": 810648,
            "rank_note": "都市高武分类均读第一 / 全榜榜一 81.1 万",
        },
        "structure_skeleton": {
            "core_promise": "底层武考生/基层巡检手握概念级规则外挂，越级秒杀伪天才，打穿高武资源垄断。",
            "golden_three_chapters": [
                {"chapter_num": 1, "title": "考核逼退", "must_hit": "气血检测被卡、债期/退学倒计时压顶，觉醒机制级外挂核心", "hook": "对手挑衅押注明日擂台"},
                {"chapter_num": 2, "title": "机制越级", "must_hit": "以极低修为借助概念漏洞打穿高一阶对手，全场震动", "hook": "武馆高层或世家介入调查"},
                {"chapter_num": 3, "title": "抢占名额", "must_hit": "兑现奖学金/特招资源筹码，亮出外挂反噬边界", "hook": "城外禁区或暗杀名单开启"},
            ],
            "climax_cycle_30": "每5章一次擂台/实战爽点闭环，第15章市级选拔打脸世家，第30章异族前线封神。",
            "golden_finger_paradigm": "规则判定、动作预读、因果抵消等概念级机制（避免老套词条/审计面板）。",
            "golden_finger_limits": "每次扭曲概念消耗体能/精神阈值，存在明确反制条件。",
            "antagonist_ladder": ["第一层：势利班主任与校霸关系户", "第二层：垄断药剂的武道世家旁支", "第三层：暗通异界的权贵幕后"],
            "tags": ["都市高武", "概念外挂", "越级反杀", "真实榜单"],
        },
        "default_profile_overrides": {},
    },
    {
        "id": "10000000-0000-4000-8000-000000000102",
        "name": "都市脑洞 · 弹幕/直播/错位互动流",
        "platform_target": "fanqie",
        "subgenre": "都市脑洞 · 弹幕直播错位",
        "source_type": "radar_verified",
        "is_evergreen": False,
        "verified_at": "2026-12-17T00:00:00+00:00",
        "default_profile_preset": "fanqie_gaowu_v1",
        "evidence_meta": {
            "summary": "2026-12-17 番茄男频新书榜实测（553本全量）：都市脑洞分类均读 16.65 万、榜一在读 53.9 万，位居前三。",
            "source_platform": "fanqie",
            "board_name": "男频新书榜",
            "sample_date": "2026-12-17",
            "sample_count": 553,
            "avg_read": 166464,
            "top1_read": 538961,
            "rank_note": "都市脑洞分类均读第三（16.65 万）",
        },
        "structure_skeleton": {
            "core_promise": "强社交围观效应 + 信息差错位喜剧，借全网弹幕/直播放大每一次反套路操作的情绪爽感。",
            "golden_three_chapters": [
                {"chapter_num": 1, "title": "镜头社死", "must_hit": "开局置身公开直播/恋综/真人秀强尴尬局面，突然看到隐藏弹幕或错位视角", "hook": "全网刷屏看衰主角下一秒操作"},
                {"chapter_num": 2, "title": "反向爆点", "must_hit": "顺势反套路接招，让恶意做局者当众翻车，热搜飙升", "hook": "幕后节目组紧急连线加戏"},
                {"chapter_num": 3, "title": "热度变现", "must_hit": "收割第一波人气/情绪值奖励，身份反转引起大佬关注", "hook": "更高规格联播/神秘嘉宾入场"},
            ],
            "climax_cycle_30": "每3章制造一个可截图传播的名场面梗点，第10章破圈全网热搜，第30章颠覆行业潜规则。",
            "golden_finger_paradigm": "未来弹幕、读心字幕、观众情绪可视化等强互动信息差机制。",
            "golden_finger_limits": "信息只给出碎片/反向误导，且必须置于公开注视场景才触发收益。",
            "antagonist_ladder": ["第一层：刻意剪辑拉踩的流量小生", "第二层：操控剧本的节目组与公关团队", "第三层：资本联手围剿的旧秩序巨头"],
            "tags": ["都市脑洞", "弹幕互动", "直播错位", "真实榜单"],
        },
        "default_profile_overrides": {},
    },
    {
        "id": "10000000-0000-4000-8000-000000000103",
        "name": "上交国家 / 基层秩序反套路流",
        "platform_target": "fanqie",
        "subgenre": "都市脑洞 · 上交国家与秩序合作",
        "source_type": "radar_verified",
        "is_evergreen": False,
        "verified_at": "2026-12-17T00:00:00+00:00",
        "default_profile_preset": "fanqie_gaowu_v1",
        "evidence_meta": {
            "summary": "2026-12-17 番茄男频新书榜实测（553本全量）：同类高概念反套路作品斩获总榜第 2 名（64.4 万）与第 15 名（31.0 万）。",
            "source_platform": "fanqie",
            "board_name": "男频新书榜",
            "sample_date": "2026-12-17",
            "sample_count": 553,
            "avg_read": 171853,
            "top1_read": 643691,
            "rank_note": "总榜第 2 名（64.4 万）/ 第 15 名（31.0 万）",
        },
        "structure_skeleton": {
            "core_promise": "拒绝单打独斗当黑户，主角果断带核心异常/黑科技对接官方秩序，降维碾压常规阴谋。",
            "golden_three_chapters": [
                {"chapter_num": 1, "title": "异常落袋", "must_hit": "小人物获得足以撼动全局的异界通道/超凡技术，瞬间意识到个人兜不住", "hook": "拨通特殊热线/走进值班窗口"},
                {"chapter_num": 2, "title": "现场验真", "must_hit": "用最小可验证物证震撼基层接警与专家组，从“嫌疑人”秒变绝密顾问", "hook": "专案组紧急封锁现场升级权限"},
                {"chapter_num": 3, "title": "背靠机器", "must_hit": "工业机器与专业团队全面接入，第一轮外部觊觎者撞上铁板", "hook": "更高层级的异界/全球危机预警"},
            ],
            "climax_cycle_30": "每5章完成一次技术/情报验真与国家级联动扩建，第30章实现跨维度反制。",
            "golden_finger_paradigm": "单兵无法消化但配合国家工业/科研体系能指数级放大的资源/通道型外挂。",
            "golden_finger_limits": "存在严密保密纪律与权限约束，信息不对称和外部渗透是核心张力。",
            "antagonist_ladder": ["第一层：误判主角企图的境外间谍/黑产", "第二层：傲慢轻视的旧专家与敌对机构", "第三层：异界文明先遣队或全球财阀"],
            "tags": ["上交国家", "秩序反套路", "工业碾压", "真实榜单"],
        },
        "default_profile_overrides": {},
    },
    {
        "id": "10000000-0000-4000-8000-000000000104",
        "name": "都市日常 · 高浓度情感拉扯流",
        "platform_target": "fanqie",
        "subgenre": "都市日常 · 情感拉扯与轻喜反差",
        "source_type": "radar_verified",
        "is_evergreen": False,
        "verified_at": "2026-12-17T00:00:00+00:00",
        "default_profile_preset": "fanqie_gaowu_v1",
        "evidence_meta": {
            "summary": "2026-12-17 番茄男频新书榜实测（553本全量）：都市日常分类均读 12.99 万，对话密度与人物张力驱动强留存。",
            "source_platform": "fanqie",
            "board_name": "男频新书榜",
            "sample_date": "2026-12-17",
            "sample_count": 553,
            "avg_read": 129900,
            "top1_read": 325000,
            "rank_note": "都市日常分类均读 12.99 万",
        },
        "structure_skeleton": {
            "core_promise": "高对话占比与微妙人际拉扯，用清醒克制的主角视角戳破矫情套路，糖点与爽点双线并行。",
            "golden_three_chapters": [
                {"chapter_num": 1, "title": "关系错位", "must_hit": "开局即重逢/退婚/合租/合作等强关系尴尬局，主角用反常冷静一句话破冰", "hook": "对方没料到主角真的转身就走"},
                {"chapter_num": 2, "title": "边界反击", "must_hit": "借具体生活/职场细节展现主角真实底气与克制魅力，扭转地位差", "hook": "另一位关键关系人意外介入"},
                {"chapter_num": 3, "title": "情绪钩子", "must_hit": "完成首轮关系洗牌，留下让人追读的微妙试探或未说完的真相", "hook": "下一场躲不开的共同局面"},
            ],
            "climax_cycle_30": "每3章推进一次情感温度或身份反差反转，第15章大型修罗场，第30章关系质变定锚。",
            "golden_finger_paradigm": "强洞察力/重生记忆/适度生活buff，绝不喧宾夺主抢走人物戏。",
            "golden_finger_limits": "情感与信任不能靠金手指强行控制，必须由真实选择与细节博弈赢回。",
            "antagonist_ladder": ["第一层：自我中心的旧关系方", "第二层：制造误会的社交圈搅局者", "第三层：现实阶层与家族利益阻力"],
            "tags": ["都市日常", "情感拉扯", "高对话占比", "真实榜单"],
        },
        "default_profile_overrides": {
            "pacing_contract": {
                "chapter_rhythm": {
                    "min_dialogue_ratio": 0.40,
                }
            }
        },
    },
    {
        "id": "10000000-0000-4000-8000-000000000105",
        "name": "科幻 / 悬疑 · 规则约束求生流",
        "platform_target": "fanqie",
        "subgenre": "科幻末世 · 规则约束求生",
        "source_type": "radar_verified",
        "is_evergreen": False,
        "verified_at": "2026-12-17T00:00:00+00:00",
        "default_profile_preset": "fanqie_gaowu_v1",
        "evidence_meta": {
            "summary": "2026-12-17 番茄男频新书榜实测（553本全量）：科幻末世分类均读 10.15 万、榜一在读 40.7 万。",
            "source_platform": "fanqie",
            "board_name": "男频新书榜",
            "sample_date": "2026-12-17",
            "sample_count": 553,
            "avg_read": 101500,
            "top1_read": 407000,
            "rank_note": "科幻末世均读 10.15 万 / 榜一 40.7 万",
        },
        "structure_skeleton": {
            "core_promise": "严苛资源/规则倒计时压迫下的冷静求生与基建升级，每一份物资和情报都算得清清楚楚。",
            "golden_three_chapters": [
                {"chapter_num": 1, "title": "灾变读秒", "must_hit": "灾变/异常规则倒计时启动，主角凭借先知或冷静观测抢先锁死关键物资", "hook": "第一夜规则异变正式降临"},
                {"chapter_num": 2, "title": "规则试错", "must_hit": "借外部冲突验证一条致命生存守则，完成安全屋/载具第一次关键加固", "hook": "幸存者信号里夹带诱饵陷阱"},
                {"chapter_num": 3, "title": "反客为主", "must_hit": "反制上门抢劫的掠夺者并接管关键能源节点，确立求生优势", "hook": "更大规模天灾或区域boss苏醒"},
            ],
            "climax_cycle_30": "每5章完成一次避难所/载具升级与外部危机防守，第30章区域霸主易位。",
            "golden_finger_paradigm": "灾难预警、有限次推演、基地核心升级模块等硬核求生辅助。",
            "golden_finger_limits": "物资与能耗严格守恒，每一次扩张都带来更高的暴露与防卫压力。",
            "antagonist_ladder": ["第一层：疯狂抢粮的邻近幸存者", "第二层：控制水源/能源的末世帮派", "第三层：异变天灾与异常规则源头"],
            "tags": ["科幻末世", "规则求生", "基建升级", "真实榜单"],
        },
        "default_profile_overrides": {},
    },
)


async def ensure_seed_templates(store: Any) -> int:
    """Idempotently insert the 8 empirical system seed templates (workspace_id IS NULL)."""
    inserted = 0
    for tpl in SEED_TEMPLATES:
        count = await store.execute(
            """
            INSERT INTO book_templates (
                id, workspace_id, created_by, version, name, platform_target,
                subgenre, source_type, evidence_meta, verified_at, is_evergreen,
                structure_skeleton, default_profile_preset, default_profile_overrides, status
            ) VALUES (
                :id, NULL, NULL, 1, :name, :platform_target,
                :subgenre, :source_type, CAST(:evidence_meta AS jsonb), CAST(:verified_at AS timestamptz),
                :is_evergreen, CAST(:structure_skeleton AS jsonb), :default_profile_preset,
                CAST(:default_profile_overrides AS jsonb), 'published'
            )
            ON CONFLICT (id) DO NOTHING
            """,
            {
                "id": tpl["id"],
                "name": tpl["name"],
                "platform_target": tpl["platform_target"],
                "subgenre": tpl["subgenre"],
                "source_type": tpl["source_type"],
                "evidence_meta": json.dumps(tpl["evidence_meta"], ensure_ascii=False),
                "verified_at": datetime.fromisoformat(tpl["verified_at"]),
                "is_evergreen": bool(tpl["is_evergreen"]),
                "structure_skeleton": json.dumps(tpl["structure_skeleton"], ensure_ascii=False),
                "default_profile_preset": tpl["default_profile_preset"],
                "default_profile_overrides": json.dumps(
                    tpl.get("default_profile_overrides") or {}, ensure_ascii=False
                ),
            },
        )
        inserted += int(count or 0)
    return inserted
