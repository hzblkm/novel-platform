"""Spark Card Wizard Skill (3x9 grids) & Socratic Ideation Stress-Test Skill."""

import hashlib
from typing import Any

from app.modules.prewriting.schemas import BookBlueprint, StylePreset

_WORLD_TEMPLATES: tuple[dict[str, Any], ...] = (
    {
        "title": "灵气潮汐与旧历禁区",
        "tagline": "现代都市表层之下折叠七重古代遗迹，每次潮汐吞没一座新区",
        "detail": "城防司与豪门世家垄断秘境配额，平民觉醒者只能靠高危清道任务换取晋升资源。",
        "tags": ["都市高武", "禁区探索"],
    },
    {
        "title": "香火神道与民俗诡市",
        "tagline": "纸扎、傩戏、算命皆可成道，子时百鬼开市以阳寿换秘宝",
        "detail": "表面是民国末年风貌的江城，实则由十二座古老祠堂与地下阴市共同维系秩序。",
        "tags": ["民俗悬疑", "中式诡异"],
    },
    {
        "title": "宗门债务与仙朝税赋",
        "tagline": "修仙界全面进入功德绩效时代，散修连呼吸灵气都要缴税",
        "detail": "九大仙门靠灵脉贷款控制下界小族，主角所在边陲宗门濒临破产拍卖。",
        "tags": ["凡人流", "宗门经营"],
    },
    {
        "title": "星舰废土与旧日财团",
        "tagline": "太阳系沦为义体与矿产殖民带，古武基因成为唯一能抗衡失控AI的火种",
        "detail": "轨道城垄断长生血清，地面垃圾场藏着失落纪元的星际文明密钥。",
        "tags": ["科幻末世", "星际高武"],
    },
    {
        "title": "灾变序列与规则怪谈城",
        "tagline": "全球同步降临七十二条城市怪谈规则，违背者当场沦为污染体",
        "detail": "特事局按序列分级管控收容物，普通市民每天都在生存规则边缘走钢丝。",
        "tags": ["规则怪谈", "克系惊悚"],
    },
    {
        "title": "皇朝末年与边军血律",
        "tagline": "大渊王朝气数将尽，北方铁骑压境而朝堂党争不休",
        "detail": "边陲戍卒以战功换武道秘籍与爵位，每一步晋升都伴随权谋暗算与生死赌局。",
        "tags": ["历史权谋", "铁血边军"],
    },
    {
        "title": "全民转职与深渊副本",
        "tagline": "十八岁转职日决定阶级命运，隐藏职业却被主流学院判定为废柴",
        "detail": "高危深渊每周刷新世界榜，唯有越级首通才能撬动帝国资源倾斜。",
        "tags": ["全民转职", "副本升级"],
    },
    {
        "title": "家族轮回与百年血契",
        "tagline": "王朝与仙门夹缝中的落魄家族，每一代家主都背负先祖未了血债",
        "detail": "靠代际布局、联姻情报与禁地采药，把百人小族一步步托举为万古世家。",
        "tags": ["家族群像", "长生苟道"],
    },
    {
        "title": "双界锚点与跨界商路",
        "tagline": "现实老旧当铺后门直通高武王朝，一袋精盐可换百年淬体宝药",
        "detail": "两界信息差带来暴利，但也引来现实隐秘组织与异界皇室的双重追查。",
        "tags": ["双穿门", "跨界倒爷"],
    },
)

_PROTAGONIST_TEMPLATES: tuple[dict[str, Any], ...] = (
    {
        "name": "陆沉",
        "title": "冷静算账的底层清道夫",
        "persona": "理性克制、极度惜命、睚眦必报，习惯用收益/风险比评估一切人情",
        "motivation": "在三十天债务清算前赎回妹妹的觉醒资格，并撕碎豪门垄断铁幕",
        "initial_crisis": "刚背上高利贷与黑锅，被主管推进死亡率九成的旧城区清污任务",
        "tags": ["杀伐果断", "智商在线"],
    },
    {
        "name": "沈砚",
        "title": "伪装废柴的宗门账房",
        "persona": "面上温吞怕事、暗地布局狠辣，擅长借刀杀人与信息差反杀",
        "motivation": "保住濒临解散的残破支脉，反向吞并觊觎祖产的内门长老",
        "initial_crisis": "大比前夕灵根测试垫底，被安排去镇守十年死七人的废矿井",
        "tags": ["苟道发育", "幕后黑手"],
    },
    {
        "name": "顾明夜",
        "title": "失忆档案局巡查官",
        "persona": "洁癖强迫症、微表情洞察大师，越危急越冷静幽默",
        "motivation": "找回被抹去的七天记忆，揭开自己为何出现在最高危收容名单首页",
        "initial_crisis": "醒来时手持沾血工牌，整个值班室的同事都忘了他是谁",
        "tags": ["悬疑推理", "反套路"],
    },
    {
        "name": "许长安",
        "title": "重生返乡的寒门小吏",
        "persona": "市井圆滑却有底线，懂官场潜规则，善于聚拢边缘能人",
        "motivation": "改写三年后全县屠城的惨剧，在乱世棋盘中自立一方秩序",
        "initial_crisis": "刚接手亏空三千两的县衙户房，三日后钦差即将核账问斩",
        "tags": ["草根逆袭", "权谋布局"],
    },
    {
        "name": "林昭",
        "title": "退婚现场反手签卖身契的医毒传人",
        "persona": "嘴毒心稳、绝不内耗，信奉先救命再收十倍诊金",
        "motivation": "查清师门灭门真相，凭一手绝世医毒与情报网立于不败",
        "initial_crisis": "被未婚夫家族当众羞辱断供，当夜又撞见重伤逃亡的禁军统领",
        "tags": ["爽文大女主", "强强联手"],
    },
    {
        "name": "周烬",
        "title": "专捡战利品的边军斥候",
        "persona": "野性警觉、重情守信，对敌从不讲武德",
        "motivation": "替战死同袍讨回被克扣的抚恤，用军功砸碎门阀世袭壁垒",
        "initial_crisis": "孤身潜入敌营哨所，退路被己方监军刻意截断",
        "tags": ["铁血军旅", "热血群像"],
    },
    {
        "name": "江迟",
        "title": "靠副业还债的天才阵法师",
        "persona": "表面咸鱼抠门、实则卷王，能把一切禁术改造成流水线工艺",
        "motivation": "还清师尊留下的天价违约金，建立自己的工业化修真财团",
        "initial_crisis": "债主带着执法队堵门查封工坊，距离交货只剩十二个时辰",
        "tags": ["技术流", "轻松搞笑"],
    },
    {
        "name": "谢无咎",
        "title": "替身归来的冷面剑修",
        "persona": "寡言凌厉、一剑破万法，不接受任何道德绑架",
        "motivation": "夺回被盗走的剑骨与师兄名分，在九州剑榜上亲手清算旧账",
        "initial_crisis": "修为跌落谷底被贬入剑冢守墓，仇家派出的死士已在门外",
        "tags": ["无敌剑道", "复仇打脸"],
    },
    {
        "name": "温知遥",
        "title": "能听见器物遗言的古董修复师",
        "persona": "温和通透但绝不圣母，擅长在旧物碎片里拼出惊天秘密",
        "motivation": "补齐残缺的镇城古卷，阻止百年一遇的都市异变吞噬故乡",
        "initial_crisis": "接手一尊染血青铜鼎，刚触碰就被卷入十年前的悬案回响",
        "tags": ["鉴宝异能", "都市异闻"],
    },
)

_GOLDEN_FINGER_TEMPLATES: tuple[dict[str, Any], ...] = (
    {
        "title": "因果词条提取面板",
        "mechanism": "击杀强敌或拆解秘籍后，可抽取对方 1 条可升级词条并熔炼合成高阶天赋",
        "cost_or_limit": "每次熔炼需消耗对应阶位寿元印记或高纯度资源，越级合成存在反噬冷却",
        "growth_path": "白色词条（微幅增幅）→ 紫色词条（规则特化）→ 金色神话词条（因果改写）",
    },
    {
        "title": "死亡三秒回档怀表",
        "mechanism": "致命瞬间自动回溯 3 分钟并保留敌人出招轨迹与心理弱点，形成绝对情报差",
        "cost_or_limit": "每日最多触发 2 次，连续回档会累积精神裂痕，必须消耗稀缺安神物修复",
        "growth_path": "三分钟短回档 → 区域沙盘推演 → 主动标记存档锚点",
    },
    {
        "title": "万物熟练度破限炉",
        "mechanism": "任何功法、技艺、体术都能可视化熟练度，满级后强制破限诞生隐藏质变",
        "cost_or_limit": "破限阶段消耗巨量气血与灵材，必须在高强度实战中才能触发临门突破",
        "growth_path": "基础武学大圆满 → 复合绝学融合 → 自创大道法理",
    },
    {
        "title": "跨界信息差黑市终端",
        "mechanism": "每日刷新一条高价值未来/异界情报，标明机缘坐标、截胡时机与潜在致命陷阱",
        "cost_or_limit": "情报只给线索不送实力，截胡必引原定气运之子或大势力敌视",
        "growth_path": "单日局部情报 → 势力动向预测 → 因果线主动改写委托",
    },
    {
        "title": "家族气运共鸣族谱",
        "mechanism": "族人每次突破、立功或结盟都会按比例反哺家主修为，并解锁血脉共鸣阵法",
        "cost_or_limit": "族人陨落会导致气运反噬跌境，逼迫主角必须重视培养与风险兜底",
        "growth_path": "十人私兵 → 郡望世家 → 跨界长生仙族",
    },
    {
        "title": "规则漏洞审计镜",
        "mechanism": "直接看穿阵法、契约、诡异怪谈与敌人功法的隐藏漏洞，以最小代价一击瓦解",
        "cost_or_limit": "解析高阶目标耗时且易引发对方警觉，过度窥探会引来规则反噬",
        "growth_path": "识别破绽 → 临时篡改局部规则 → 编写个人领域铁律",
    },
    {
        "title": "残缺典籍补全笔",
        "mechanism": "可将市面残篇、废丹方、残阵推演补全为上古无缺版本，甚至反向降维量产",
        "cost_or_limit": "推演越逆天所需材料越苛刻，且补全后的成品容易招致宗门专利追杀",
        "growth_path": "凡阶残篇补全 → 绝学改良量产 → 推演失落纪元禁忌传承",
    },
    {
        "title": "情绪值收割契约",
        "mechanism": "收集对手震惊、敬畏、懊悔等强烈情绪波动，兑换顿悟卡与一次性保命底牌",
        "cost_or_limit": "同一目标反复收割会急速衰减，迫使主角不断迈向更大舞台与更高阶对手",
        "growth_path": "单人打脸收割 → 宗门大比破圈 → 举世瞩目封神",
    },
    {
        "title": "双界时空仓库",
        "mechanism": "随身携带可升级的静滞空间，支持跨界搬运物资并在空间内加速灵植成熟",
        "cost_or_limit": "空间容积与跨界冷却受修为限制，活物不可进入且超重会锁死传送",
        "growth_path": "十立方储物 → 灵田工坊 → 随身洞天福地",
    },
)


def _infer_style_preset(genre: str, tags: list[str]) -> StylePreset:
    joined = f"{genre} {' '.join(tags)}"
    if any(k in joined for k in ("诡异", "怪谈", "悬疑", "克系", "推理", "暗黑", "末世")):
        return "dark_mystery"
    if any(k in joined for k in ("历史", "仙侠", "古典", "权谋", "江湖", "修真", "朝堂")):
        return "classical_elegance"
    return "fierce_action"


def run_socratic_checks(
    *,
    title: str,
    genre: str,
    protagonist: dict[str, Any],
    golden_finger: dict[str, Any],
    opening_hook: str,
    tags: list[str],
) -> list[dict[str, str]]:
    """Socratic Ideation Check Skill: play a tough commercial editor and expose risks."""
    gf_name = str(golden_finger.get("name") or golden_finger.get("title") or "核心金手指")
    gf_cost = str(golden_finger.get("cost_or_limit") or "代价边界尚需明确")
    protag_name = str(protagonist.get("name") or "主角")
    protag_crisis = str(protagonist.get("initial_situation") or protagonist.get("initial_crisis") or "初始困境")
    tag_preview = " / ".join(tags[:3]) if tags else genre

    return [
        {
            "question": f"《{title}》中「{gf_name}」在前 30 章如何避免数值通胀导致反派沦为纸片人？",
            "risk": f"若「{gf_cost}」仅停留在口头设定而未在实战中兑现代价，中期爽感会迅速衰减。",
            "recommendation": "第 1 卷至少安排 2 次因金手指限制触发的硬核翻车危机，逼迫主角用智谋补位。",
        },
        {
            "question": f"主角{protag_name}面对「{protag_crisis}」时，前三章是否有读者一眼代入的即时倒计时压迫？",
            "risk": "开篇若沉迷铺陈世界观设定而延迟冲突，极易在第 1-2 章流失 60% 以上追读。",
            "recommendation": f"将「{opening_hook[:42]}」前置至第 1 章前 800 字，确保章末落下明确利益钩子。",
        },
        {
            "question": f"在「{tag_preview}」赛道同质化竞争下，本书第 10 章留给读者的独家记忆点是什么？",
            "risk": "只堆砌热门标签却缺乏反差人设与独特情绪价值，容易在推荐位被读者划走。",
            "recommendation": "绑定 1 位性格鲜明的长期搭档/宿敌，用持续关系张力强化人物记忆锚点。",
        },
        {
            "question": "当第 1 卷新手村副本通关后，如何平滑过渡到更宏大的中后期地图而不显得换地图重开？",
            "risk": "卷末强行抛弃旧人脉与旧伏笔，会导致长篇连载中段弃书率飙升。",
            "recommendation": "在第 1 卷前 15 章就埋入指向高阶势力的 2 条核心伏笔（账单线索/幕后黑手），实现跨卷回收。",
        },
    ]


def draw_spark_grids(
    *,
    channel: str = "男频",
    genre: str = "都市高武",
    tags: list[str] | None = None,
    seed: int | None = None,
) -> dict[str, list[dict[str, Any]]]:
    """Generate three 9-card grids (world, protagonist, golden_finger) tailored to genre/tags."""
    clean_tags = [t.strip() for t in (tags or []) if t.strip()]
    digest = hashlib.sha256(f"{channel}|{genre}|{','.join(clean_tags)}|{seed or 0}".encode("utf-8")).hexdigest()
    offset = int(digest[:8], 16) % 9

    def _rotate(items: tuple[dict[str, Any], ...], shift: int) -> list[dict[str, Any]]:
        n = len(items)
        return [dict(items[(i + shift) % n]) for i in range(n)]

    world_cards: list[dict[str, Any]] = []
    for idx, tpl in enumerate(_rotate(_WORLD_TEMPLATES, offset)):
        merged_tags = list(dict.fromkeys([*clean_tags[:2], *tpl["tags"], genre]))
        world_cards.append(
            {
                "index": idx,
                "id": f"world_{idx + 1}",
                "title": tpl["title"],
                "tagline": tpl["tagline"],
                "detail": f"[{channel}·{genre}] {tpl['detail']}",
                "tags": merged_tags[:4],
            }
        )

    protagonist_cards: list[dict[str, Any]] = []
    for idx, tpl in enumerate(_rotate(_PROTAGONIST_TEMPLATES, (offset + 3) % 9)):
        merged_tags = list(dict.fromkeys([*tpl["tags"], *clean_tags[:2]]))
        protagonist_cards.append(
            {
                "index": idx,
                "id": f"protag_{idx + 1}",
                "name": tpl["name"],
                "title": tpl["title"],
                "persona": tpl["persona"],
                "motivation": tpl["motivation"],
                "initial_crisis": tpl["initial_crisis"],
                "tags": merged_tags[:4],
            }
        )

    golden_finger_cards: list[dict[str, Any]] = []
    for idx, tpl in enumerate(_rotate(_GOLDEN_FINGER_TEMPLATES, (offset + 6) % 9)):
        golden_finger_cards.append(
            {
                "index": idx,
                "id": f"gf_{idx + 1}",
                "title": tpl["title"],
                "mechanism": tpl["mechanism"],
                "cost_or_limit": tpl["cost_or_limit"],
                "growth_path": tpl["growth_path"],
            }
        )

    return {
        "world_cards": world_cards,
        "protagonist_cards": protagonist_cards,
        "golden_finger_cards": golden_finger_cards,
    }


def run_spark_card_blueprint(
    kit_id: str,
    *,
    payload: dict[str, Any],
    llm_mock_mode: bool = True,
) -> tuple[BookBlueprint, dict[str, Any], dict[str, Any], dict[str, list[dict[str, Any]]]]:
    """Run Spark Card Wizard Skill and return (blueprint, deconstruction_notes, extracted_style, grids)."""
    _ = llm_mock_mode
    channel = str(payload.get("channel") or "男频").strip()
    genre = str(payload.get("genre") or "都市高武").strip()
    raw_tags = payload.get("tags") or []
    tags = [str(t).strip() for t in raw_tags if str(t).strip()]
    seed = payload.get("seed")
    grids = payload.get("spark_grids")
    if not (
        isinstance(grids, dict)
        and len(grids.get("world_cards", [])) == 9
        and len(grids.get("protagonist_cards", [])) == 9
        and len(grids.get("golden_finger_cards", [])) == 9
    ):
        grids = draw_spark_grids(channel=channel, genre=genre, tags=tags, seed=seed)

    w_idx = max(0, min(8, int(payload.get("world_index", 0))))
    p_idx = max(0, min(8, int(payload.get("protagonist_index", 0))))
    g_idx = max(0, min(8, int(payload.get("golden_finger_index", 0))))

    world = grids["world_cards"][w_idx]
    protag = grids["protagonist_cards"][p_idx]
    gf = grids["golden_finger_cards"][g_idx]

    merged_tags = list(dict.fromkeys([genre, *tags, *world.get("tags", []), *protag.get("tags", [])]))[:6]
    custom_title = str(payload.get("title") or "").strip()
    title = custom_title or f"{world['title'][:4]}：从{gf['title'][:4]}开始打破规则"
    preset: StylePreset = payload.get("default_style_preset") or _infer_style_preset(genre, merged_tags)
    target_words = max(10000, int(payload.get("target_words") or 1200000))

    synopsis = (
        f"【{world['title']}】{world['tagline']}。\n"
        f"{protag['name']}（{protag['title']}）在{protag['initial_crisis']}之际，意外激活「{gf['title']}」——{gf['mechanism']}。\n"
        f"面对层层封锁与生死倒计时，他以「{protag['persona']}」破局反杀：既然旧秩序要我做耗材，那我就用这条底牌掀翻整张棋盘！"
    )
    opening_hook = (
        f"第1章直切危机：{protag['initial_crisis']}；"
        f"第2章激活「{gf['title']}」完成首次反杀并拿到关键筹码；"
        f"第3章借势入局「{world['title']}」核心利益网，甩出全书主线悬念。"
    )

    protagonist_obj = {
        "name": protag["name"],
        "persona_tags": list(protag.get("tags", [])),
        "core_motivation": protag["motivation"],
        "initial_situation": protag["initial_crisis"],
        "archetype": protag["title"],
    }
    golden_finger_obj = {
        "name": gf["title"],
        "mechanism": gf["mechanism"],
        "cost_or_limit": gf["cost_or_limit"],
        "growth_path": gf["growth_path"],
    }

    hard_constraints = [
        {
            "id": "hc_spark_gf_cost",
            "category": "power_system",
            "title": "金手指代价硬约束",
            "rule": f"{gf['title']}必须严格遵守限制：{gf['cost_or_limit']}，严禁无代价无限刷资源。",
            "strictness": "hard",
        },
        {
            "id": "hc_spark_protag_persona",
            "category": "character",
            "title": "主角人设底线",
            "rule": f"{protag['name']}始终保持「{protag['persona']}」决策逻辑，严禁降智圣母或无故送人头。",
            "strictness": "hard",
        },
        {
            "id": "hc_spark_opening_pacing",
            "category": "pacing",
            "title": "黄金三章留存纪律",
            "rule": "前 3 章必须完成危机抛出、金手指兑现与首轮反杀收益闭环，单章不得大段百科式灌水。",
            "strictness": "hard",
        },
    ]

    style_profile = {
        "avg_sentence_length": 19.5 if preset == "fierce_action" else 23.0,
        "verb_density": 0.24 if preset == "fierce_action" else 0.19,
        "dialogue_ratio": 0.34 if preset == "fierce_action" else 0.28,
        "narration_habit": "第三人称紧贴主角视角，短句推进冲突，善用感官特写与信息差反转",
        "tone_keywords": merged_tags[:4],
    }

    socratic_checks = run_socratic_checks(
        title=title,
        genre=genre,
        protagonist=protagonist_obj,
        golden_finger=golden_finger_obj,
        opening_hook=opening_hook,
        tags=merged_tags,
    )

    norm_markdown = "\n".join(
        [
            f"# 《{title}》灵感立项开篇与节奏规范",
            "",
            f"- 频道/题材：{channel} / {genre}",
            f"- 核心标签：{'、'.join(merged_tags)}",
            f"- 世界观母题：{world['title']} — {world['tagline']}",
            "",
            "## 一、黄金三章推进规范",
            f"- 开篇切入：{opening_hook}",
            f"- 主角动机：{protag['motivation']}",
            f"- 爽点兑现：围绕「{gf['title']}」制造信息差反杀，同时显性呈现代价「{gf['cost_or_limit']}」。",
            "",
            "## 二、文风与节奏约束",
            f"- 目标平均句长：约 {style_profile['avg_sentence_length']} 字/句",
            f"- 动词密度目标：{style_profile['verb_density']}",
            f"- 对话占比目标：{style_profile['dialogue_ratio']}",
            f"- 叙事习惯：{style_profile['narration_habit']}",
            "",
            "## 三、主编苏格拉底体检避坑清单",
            *[f"- {idx + 1}. {item['question']} -> 建议：{item['recommendation']}" for idx, item in enumerate(socratic_checks)],
        ]
    )

    blueprint = BookBlueprint(
        title=title,
        genre=genre,
        target_words=target_words,
        default_style_preset=preset,
        synopsis=synopsis,
        tags=merged_tags,
        protagonist=protagonist_obj,
        golden_finger=golden_finger_obj,
        opening_hook=opening_hook,
        hard_constraints=hard_constraints,
        style_profile=style_profile,
        deconstruction_norm_markdown=norm_markdown,
        socratic_checks=socratic_checks,
        source_mode="spark_card",
        kit_id=kit_id,
    )

    deconstruction_notes = {
        "channel": channel,
        "genre": genre,
        "selected_indices": {
            "world_index": w_idx,
            "protagonist_index": p_idx,
            "golden_finger_index": g_idx,
        },
        "spark_grids": grids,
        "norm_markdown": norm_markdown,
    }
    return blueprint, deconstruction_notes, style_profile, grids
