"""Spark Card Wizard Skill (3x9 grids) & Socratic Ideation Stress-Test Skill."""

import asyncio
import hashlib
import json
import logging
import re
from typing import Any

from app.core.config import get_settings
from app.modules.prewriting.schemas import BookBlueprint, StylePreset

logger = logging.getLogger(__name__)

_SPARK_AVOID_TROPES: tuple[str, ...] = (
    "词条",
    "词条剥离",
    "因果词条",
    "审计面板",
    "违规审计",
)

_WORLD_TEMPLATES: tuple[dict[str, Any], ...] = (
    {
        "title": "灵气潮汐与旧历禁区",
        "tagline": "现代都市表层之下折叠七重古代遗迹，每次潮汐吞没一座新区",
        "detail": "城防司与豪门世家垄断秘境配额，平民觉醒者只能靠高危清道任务换取晋升资源。",
        "tags": ["都市高武", "禁区探索"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "title": "香火神道与民俗诡市",
        "tagline": "纸扎、傩戏、算命皆可成道，子时百鬼开市以阳寿换秘宝",
        "detail": "表面是民国末年风貌的江城，实则由十二座古老祠堂与地下阴市共同维系秩序。",
        "tags": ["民俗悬疑", "中式诡异"],
        "channels": ("男频", "女频", "全年龄/脑洞"),
    },
    {
        "title": "宗门债务与仙朝税赋",
        "tagline": "修仙界全面进入功德绩效时代，散修连呼吸灵气都要缴税",
        "detail": "九大仙门靠灵脉贷款控制下界小族，主角所在边陲宗门濒临破产拍卖。",
        "tags": ["凡人流", "宗门经营", "仙侠"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "title": "星舰废土与旧日财团",
        "tagline": "太阳系沦为义体与矿产殖民带，古武基因成为唯一能抗衡失控AI的火种",
        "detail": "轨道城垄断长生血清，地面垃圾场藏着失落纪元的星际文明密钥。",
        "tags": ["科幻末世", "星际高武"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "title": "灾变序列与规则怪谈城",
        "tagline": "全球同步降临七十二条城市怪谈规则，违背者当场沦为污染体",
        "detail": "特事局按序列分级管控收容物，普通市民每天都在生存规则边缘走钢丝。",
        "tags": ["规则怪谈", "悬疑反转", "克系惊悚"],
        "channels": ("男频", "女频", "全年龄/脑洞"),
    },
    {
        "title": "皇朝末年与边军血律",
        "tagline": "大渊王朝气数将尽，北方铁骑压境而朝堂党争不休",
        "detail": "边陲戍卒以战功换武道秘籍与爵位，每一步晋升都伴随权谋暗算与生死赌局。",
        "tags": ["历史权谋", "铁血边军", "杀伐果断"],
        "channels": ("男频", "女频"),
    },
    {
        "title": "全民转职与深渊副本",
        "tagline": "十八岁转职日决定阶级命运，隐藏职业却被主流学院判定为废柴",
        "detail": "高危深渊每周刷新世界榜，唯有越级首通才能撬动帝国资源倾斜。",
        "tags": ["全民转职", "副本升级"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "title": "家族轮回与百年血契",
        "tagline": "王朝与仙门夹缝中的落魄家族，每一代家主都背负先祖未了血债",
        "detail": "靠代际布局、联姻情报与禁地采药，把百人小族一步步托举为万古世家。",
        "tags": ["家族群像", "长生苟道", "权谋布局"],
        "channels": ("男频", "女频"),
    },
    {
        "title": "双界锚点与跨界商路",
        "tagline": "现实老旧当铺后门直通高武王朝，一袋精盐可换百年淬体宝药",
        "detail": "两界信息差带来暴利，但也引来现实隐秘组织与异界皇室的双重追查。",
        "tags": ["双穿门", "跨界倒爷", "信息差"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "title": "朱墙九重与暗阁密档",
        "tagline": "盛世皇城之下暗设三司密档，世家贵女与寒门密探共掌朝局暗棋",
        "detail": "一纸婚书牵动半朝兵权更迭，谁先掀开尘封二十年的东宫旧案便能反掌定鼎。",
        "tags": ["古风权谋", "宅斗宫斗", "强强联手"],
        "channels": ("女频", "男频"),
    },
    {
        "title": "灰雾古宗与守棺仪轨",
        "tagline": "修士寿尽必生道畸，唯有古老榫卯葬器与镇魂仪轨能平息尸变祸乱",
        "detail": "各大仙宗表面斩妖除魔，暗中却圈养活棺续命，底层匠人握有撬动全局的死穴。",
        "tags": ["民俗仙侠", "悬疑反转", "诡异修仙"],
        "channels": ("男频", "女频"),
    },
    {
        "title": "神明退休后的现代巷陌",
        "tagline": "香火枯竭的神话诸神隐入老街再就业，旧神权柄流落凡人典当行",
        "detail": "城隍庙改造为深夜茶馆，每一件质押的旧神遗物都牵扯一桩都市奇案。",
        "tags": ["都市奇幻", "轻松日常", "反差爽文"],
        "channels": ("女频", "全年龄/脑洞"),
    },
    {
        "title": "无限回廊与时空邮局",
        "tagline": "凌晨四点零四分开启的复古邮局，能把信件寄给十年前或平行世界的自己",
        "detail": "每次改写过去都会引发蝴蝶债务清算，收件人必须亲自进入异常时间线补洞。",
        "tags": ["时空循环", "悬疑烧脑", "规则博弈"],
        "channels": ("女频", "全年龄/脑洞"),
    },
    {
        "title": "万海浮岛与炼金舰队",
        "tagline": "大陆沉没后的无尽雾海之上，浮空城邦靠捕获巨兽结晶维持航行",
        "detail": "海图每日随潮汐重组，掌握真实航道与古代炼金图纸的船队便是海上霸主。",
        "tags": ["蒸汽奇幻", "冒险种田", "势力争霸"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "title": "药谷毒经与医道天下",
        "tagline": "疫病与蛊毒割据九州诸国，一剂千金方足以令边境大军停戈易帜",
        "detail": "世家门阀垄断上古药方，落魄医馆传人凭一手奇毒绝医与江湖暗网搅动风云。",
        "tags": ["医毒双绝", "女强", "江湖权谋"],
        "channels": ("女频", "男频"),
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
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "name": "沈砚",
        "title": "伪装废柴的守陵机关匠",
        "persona": "面上温吞怕事、暗地布局狠辣，擅长借助榫卯地形与信息差反杀",
        "motivation": "追查失踪亲人被活祭入棺的真相，并彻底掀翻幕后仙宗棋盘",
        "initial_crisis": "师父头七当夜，执法堂甩来一口渗血活棺，命他子时前封死否则全铺陪葬",
        "tags": ["苟道发育", "幕后黑手", "悬疑反转"],
        "channels": ("男频",),
    },
    {
        "name": "顾明夜",
        "title": "失忆档案局巡查官",
        "persona": "极度细节控、微表情洞察大师，越危急越冷静犀利",
        "motivation": "找回被抹去的七天记忆，揭开自己为何出现在最高危收容名单首页",
        "initial_crisis": "醒来时手持沾血工牌，整个值班室的同事都忘了他是谁",
        "tags": ["悬疑推理", "反套路"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "name": "许长安",
        "title": "重生返乡的寒门小吏",
        "persona": "市井圆滑却有底线，懂官场潜规则，善于聚拢边缘能人",
        "motivation": "改写三年后全县屠城的惨剧，在乱世棋盘中自立一方秩序",
        "initial_crisis": "刚接手亏空三千两的县衙户房，三日后钦差即将核账问斩",
        "tags": ["草根逆袭", "权谋布局"],
        "channels": ("男频",),
    },
    {
        "name": "林昭",
        "title": "退婚现场反手签合作契的医毒传人",
        "persona": "嘴毒心稳、绝不内耗，信奉先救命再收十倍筹码",
        "motivation": "查清师门灭门真相，凭一手绝世医毒与暗网情报立于不败",
        "initial_crisis": "被未婚夫家族当众退婚断供，当夜又撞见重伤逃亡的禁军统领",
        "tags": ["爽文大女主", "强强联手", "医毒双绝"],
        "channels": ("女频",),
    },
    {
        "name": "周烬",
        "title": "专捡战利品的边军斥候",
        "persona": "野性警觉、重情守信，对敌从不讲武德",
        "motivation": "替战死同袍讨回被克扣的抚恤，用军功砸碎门阀世袭壁垒",
        "initial_crisis": "孤身潜入敌营哨所，退路被己方监军刻意截断",
        "tags": ["铁血军旅", "杀伐果断", "热血群像"],
        "channels": ("男频",),
    },
    {
        "name": "江迟",
        "title": "靠副业还债的天才阵法师",
        "persona": "表面咸鱼抠门、实则极度务实，能把一切禁术改造成流水线工艺",
        "motivation": "还清师尊留下的天价违约金，建立自己的工业化修真财团",
        "initial_crisis": "债主带着执法队堵门查封工坊，距离交货只剩十二个时辰",
        "tags": ["技术流", "轻松搞笑", "种田"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "name": "谢无咎",
        "title": "替身归来的冷面剑修",
        "persona": "寡言凌厉、一剑破万法，不接受任何道德绑架",
        "motivation": "夺回被盗走的剑骨与身份，在九州剑榜上亲手清算旧账",
        "initial_crisis": "修为跌落谷底被贬入剑冢守墓，仇家派出的死士已在门外",
        "tags": ["无敌剑道", "复仇打脸", "杀伐果断"],
        "channels": ("男频",),
    },
    {
        "name": "温知遥",
        "title": "能听见器物遗言的古董修复师",
        "persona": "温和通透但绝不圣母，擅长在旧物碎片里拼出惊天秘密",
        "motivation": "补齐残缺的镇城古卷，阻止百年一遇的都市异变吞噬故乡",
        "initial_crisis": "接手一尊染血青铜鼎，刚触碰就被卷入十年前的悬案回响",
        "tags": ["鉴宝异能", "都市异闻", "悬疑反转"],
        "channels": ("女频", "全年龄/脑洞"),
    },
    {
        "name": "沈清晏",
        "title": "带着前世记忆重生的嫡女幕僚",
        "persona": "笑面藏锋、布局慎密，将世家利益与人心算计精确到毫厘",
        "motivation": "护住前世满门忠烈的家族血脉，把幕后皇叔拉下棋桌反客为主",
        "initial_crisis": "一睁眼回到大婚前夕假证被诬之夜，半个时辰后婆家宗老将当堂问罪",
        "tags": ["重生布局", "古风权谋", "信息差"],
        "channels": ("女频",),
    },
    {
        "name": "姜岁晚",
        "title": "被迫继承破产妖怪典当行的新店主",
        "persona": "财迷嘴甜、遇大事极其护短，最擅长在奇葩客户间左右逢源",
        "motivation": "还清前任店主欠下的九界契约债，把小当铺开成三界情报枢纽",
        "initial_crisis": "上任第一天就被上门讨债的九尾狐扣下房契，账户余额仅剩三块八",
        "tags": ["轻松治愈", "都市奇幻", "经营流"],
        "channels": ("女频", "全年龄/脑洞"),
    },
    {
        "name": "裴青野",
        "title": "假冒魔宗圣子的正道卧底",
        "persona": "表面狂傲嚣张、内心战战兢兢，硬凭脑补与反差逻辑演成真魔尊",
        "motivation": "活到宗门潜伏任务期满并全须全尾撤离，顺便解决内鬼长老",
        "initial_crisis": "刚上任就被魔宗七大长老围住请示灭门计划，拒绝即露馅",
        "tags": ["迪化", "反套路", "悬疑喜剧"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "name": "苏棠",
        "title": "跨界逃荒图鉴里的农学院研究生",
        "persona": "行动力爆表、实事求是，遇神杀神遇荒地先测土壤酸碱度",
        "motivation": "带着全村流民在乱世边疆建起自给自足的钢铁堡垒",
        "initial_crisis": "穿成饥荒年间被丢在破庙的孤女，包袱里只剩半袋发芽土豆",
        "tags": ["种田基建", "女强", "爽感稳"],
        "channels": ("女频", "全年龄/脑洞"),
    },
    {
        "name": "陈默",
        "title": "废丹房深耕十年的炼丹学徒",
        "persona": "低调隐忍、防人之心极重，不到十成把握绝不出手",
        "motivation": "暗中积攒破境底牌，直到足以一击震慑宗门老祖",
        "initial_crisis": "负责清理废丹炉时误吸一缕上古异火，巡逻执事正推门清查",
        "tags": ["苟道", "扮猪吃虎", "凡人流"],
        "channels": ("男频",),
    },
    {
        "name": "楚辞",
        "title": "能看见他人未来三天命运分叉的刑侦侧写师",
        "persona": "冷冽理智、共情却不被挟持，善于借微小细节撬动全局走向",
        "motivation": "侦破父母十年前的离奇失踪案，阻止高危连环局再度上演",
        "initial_crisis": "刚踏入档案室，就看见搭档头顶悬浮着两小时后遇害的红色剪影",
        "tags": ["悬疑推理", "信息差", "智斗"],
        "channels": ("女频", "男频", "全年龄/脑洞"),
    },
)

_GOLDEN_FINGER_TEMPLATES: tuple[dict[str, Any], ...] = (
    {
        "dimension": "time_rewind",
        "dimension_label": "时间回溯",
        "title": "死亡三息回档怀表",
        "mechanism": "致命瞬间自动回溯局部战局 30 秒，并锁定对手的出招惯性与心理盲区，形成绝对先手情报差。",
        "cost_or_limit": "每日最多触发 2 次，连续回档会累积精神裂痕，必须消耗稀缺安神物或稳固神魂方能缓解。",
        "growth_path": "局部短回档 → 区域沙盘预演 → 主动标记安全锚点",
        "tags": ["时间回溯", "高智商战斗", "防翻车"],
    },
    {
        "dimension": "mastery_limit_break",
        "dimension_label": "技艺破限",
        "title": "万物熟练度破限炉",
        "mechanism": "任何功法、武技、百艺都能清晰呈现修炼火候，圆满后强制触发破限蜕变，诞生绝无仅有的隐藏特质。",
        "cost_or_limit": "每次破限消耗巨量气血与珍稀材料，且必须在高烈度生死实战中才能点燃突破契机。",
        "growth_path": "基础技艺大圆满 → 复合绝学质变 → 自创高阶法理",
        "tags": ["技艺破限", "稳健发育", "爽感扎实"],
    },
    {
        "dimension": "information_asymmetry",
        "dimension_label": "信息差推演",
        "title": "跨界信息差情报卷",
        "mechanism": "每日刷新三条高价值未来/异域情报，精确标出机缘坐标、竞争者弱点与截胡时间窗口。",
        "cost_or_limit": "情报只给线索不送现成战力，每主动截胡一次都会惹来原主或背后大势力的强力反扑。",
        "growth_path": "单日局部线报 → 势力动向预测 → 宏观局势提前落子",
        "tags": ["信息差", "截胡机缘", "快节奏"],
    },
    {
        "dimension": "resource_management",
        "dimension_label": "资源经营",
        "title": "家族气运共鸣族谱",
        "mechanism": "家族成员每次破境、立功或经营壮大都会按比例反哺家主底蕴，并逐步解锁血脉协同大阵。",
        "cost_or_limit": "族人陨落会导致气运反噬跌境，迫使主角必须重视人才护佑、利益分配与后方风控。",
        "growth_path": "寒门小院 → 郡望世家 → 跨界长青大族",
        "tags": ["资源经营", "群像养成", "长线稳健"],
    },
    {
        "dimension": "rule_contract",
        "dimension_label": "规则契约",
        "title": "等价因果契约法典",
        "mechanism": "洞悉阵法、誓言与诡异场景里的隐蔽条款，引导敌方触发强制契约，一旦违约即自动收缴其核心权柄。",
        "cost_or_limit": "必须遵守等价交换与自愿入局原则，严禁强逼画押，且自身违反契约条款会遭到双倍惩罚。",
        "growth_path": "抓漏反制 → 临时改写局部条款 → 制定个人领域铁律",
        "tags": ["规则契约", "智斗反杀", "反套路"],
    },
    {
        "dimension": "scripture_deduction",
        "dimension_label": "残篇推演",
        "title": "残缺典籍推演玉简",
        "mechanism": "可将市面廉价残篇、废丹方、残破阵图推演补全为上古无缺真传，甚至优化成低损耗批量工艺。",
        "cost_or_limit": "推演越逆天所需试错耗材越苛刻，且补全成品流露出去极易招致大势力垄断追杀。",
        "growth_path": "凡阶残卷补全 → 绝学工艺量产 → 还原失落纪元古法",
        "tags": ["残篇推演", "技术流", "降维打击"],
    },
    {
        "dimension": "emotion_harvest",
        "dimension_label": "情绪变现",
        "title": "情绪共振星盘",
        "mechanism": "收集强敌与围观者的震惊、忌惮、折服等强烈情绪波澜，凝聚顿悟印记与一次性破境火种。",
        "cost_or_limit": "对同一对象反复刺激收益会急剧衰减，逼迫主角不断走上更大的舞台面对更强对手。",
        "growth_path": "小范围交锋共鸣 → 宗门大比破圈 → 名震九州封神",
        "tags": ["爽点密集", "打脸反转", "强反馈"],
    },
    {
        "dimension": "spatial_anchor",
        "dimension_label": "空间锚点",
        "title": "双界时空行囊",
        "mechanism": "随身携带可成长的静滞秘境，支持两界物资调拨，并在空间内以十倍灵韵温养灵植与古器。",
        "cost_or_limit": "容积与跨界冷却受主角自身境界限制，活物不可进入，超额负重会立即锁定传送门。",
        "growth_path": "十立方暗格 → 灵田百工坊 → 随身洞天福地",
        "tags": ["双穿倒爷", "基建囤货", "高安全感"],
    },
    {
        "dimension": "entity_modification",
        "dimension_label": "实体改造",
        "title": "镇魂墨斗 · 榫卯赋灵",
        "mechanism": "对破损凶棺、古兵或机关傀儡进行榫卯重构与镇魂封缄，使废器蜕变为附带奇诡特性的本命重宝。",
        "cost_or_limit": "每次重构须严格控制煞气刻痕上限，并消耗对应年份阴沉木或灵矿镇压反噬。",
        "growth_path": "古器修补镇邪 → 机关重宝拼装 → 自成移动堡垒奇观",
        "tags": ["实体改造", "匠造仪轨", "强画面感"],
    },
    {
        "dimension": "sandbox_simulation",
        "dimension_label": "沙盘模拟",
        "title": "百世生死推演镜",
        "mechanism": "在关键抉择前消耗心神推演未来分支，提前看清死局陷阱，并将推演中悟得的实战招式带回现实。",
        "cost_or_limit": "每次推演都有冷却期且无法直接赠予外物，现实中身体素质不过关依旧无法接住杀招。",
        "growth_path": "三日短局推演 → 月度多线博弈 → 布局百年格局推算",
        "tags": ["模拟器", "稳健苟道", "信息差"],
    },
    {
        "dimension": "relic_echo",
        "dimension_label": "遗音共鸣",
        "title": "旧物回响鉴真瞳",
        "mechanism": "触碰旧物或现场遗留痕迹即可重现最后三息记忆碎片，从受害者与幕后黑手留下的蛛丝马迹中锁定真相。",
        "cost_or_limit": "直面执念过深的凶物记忆会冲击心神，每日观测次数受精力与镇神药石限制。",
        "growth_path": "触物听音 → 还原完整作案链 → 借用旧主巅峰一击",
        "tags": ["悬疑探案", "鉴宝", "细节控"],
    },
    {
        "dimension": "cost_transfer",
        "dimension_label": "代价转移",
        "title": "因果典当账本",
        "mechanism": "可向客户或败者收购技艺、寿元或厄运债务进行跨对象典当置换，收取高额中介差价反哺自身。",
        "cost_or_limit": "账本绝不允许出现坏账，若对方违约逃债或抵押物作假，典当师本人须先行垫付半数代价。",
        "growth_path": "凡俗小额典当 → 强者秘术抵押 → 权柄跨界清算",
        "tags": ["交易流", "强剧情驱动", "权谋博弈"],
    },
    {
        "dimension": "weakpoint_lock",
        "dimension_label": "弱点洞悉",
        "title": "破妄标尺",
        "mechanism": "在战斗或交锋瞬间将敌人防线与功法运转的 0.1 秒漏洞放大成清晰轨迹，一击直切要害打穿防御。",
        "cost_or_limit": "高阶敌手漏洞极少且瞬息即逝，主角必须拥有匹配的身法与爆发力才能把握出手时机。",
        "growth_path": "识别动作破绽 → 洞穿真气节点 → 瓦解群体战阵核心",
        "tags": ["硬核战斗", "越级反杀", "精准打击"],
    },
    {
        "dimension": "alchemy_deconstruct",
        "dimension_label": "丹器重构",
        "title": "灵材提纯坩埚",
        "mechanism": "把众人嫌弃的废丹药渣、劣质矿石或瑕疵阵盘剥离杂质重新淬炼，变废为宝实现极低成本高收益。",
        "cost_or_limit": "提纯高阶废料需匹配足够温度的真火或灵脉，且产出极品数量过密容易引发黑市盯梢。",
        "growth_path": "废渣提纯 → 复合奇效丹阵 → 打造独家标准货源",
        "tags": ["种田发育", "性价比流", "技术革新"],
    },
    {
        "dimension": "beast_pact",
        "dimension_label": "山海御兽",
        "title": "异兽羁绊图鉴",
        "mechanism": "安抚并契约被世人视为灾祸的畸变凶兽或古代精怪，根据图鉴羁绊搭配解锁独特的合击与探宝天赋。",
        "cost_or_limit": "凶兽食量与脾性各异，初期极易噬主叛逃，须匹配专属驯养食谱与信任培养周期。",
        "growth_path": "单兽幼崽培养 → 多兽属性协同 → 万兽守护山海阵",
        "tags": ["御兽养成", "萌猛反差", "探险收容"],
    },
)

_CONFLICT_TEMPLATES: tuple[dict[str, Any], ...] = (
    {
        "title": "三十日债务清算倒计时",
        "premise": "宗门/豪门借高利灵贷强吞底层资产，逾期未清便以主角血脉抵债",
        "stakes": "失败则全家沦为矿奴或活祭耗材，胜出则反噬债主执掌资源命脉",
        "first_arc_goal": "前 30 章拆穿虚高账目并在公审当场以战力反杀幕后大债主",
        "tags": ["倒计时压迫", "阶层反转", "快节奏"],
        "channels": ("男频", "女频", "全年龄/脑洞"),
    },
    {
        "title": "名额顶替与公开清算",
        "premise": "主角拼命赢下的核心晋升名额被权贵子弟暗箱顶替，反遭发配死地灭口",
        "stakes": "忍气吞声必死无疑，唯有凭底牌在全城瞩目的大考现场当众翻案",
        "first_arc_goal": "以黑马身份杀回考核终榜，让顶替者与幕后考官身败名裂",
        "tags": ["打脸复仇", "公开处刑", "杀伐果断"],
        "channels": ("男频", "女频"),
    },
    {
        "title": "活棺/禁物内藏亲人旧物",
        "premise": "一次日常差事意外发现失踪多年的至亲竟与大势力秘祭案深度绑定",
        "stakes": "不查则至亲彻底湮灭，深查则直面庞然大物的灭口追杀",
        "first_arc_goal": "借伪装身份打入外围据点，截获首份指向幕后真凶的密档",
        "tags": ["悬疑主线", "寻亲复仇", "民俗诡异"],
        "channels": ("男频", "女频", "全年龄/脑洞"),
    },
    {
        "title": "三年后屠城/灭族劫数预警",
        "premise": "凭借重生或先知情报，主角提前知晓整座城邦/家族将在不久后覆灭",
        "stakes": "单打独斗无法抗衡大势，必须提前布局截胡机缘、培植班底改写终局",
        "first_arc_goal": "抢在仇敌之前拿下关键粮道/秘境控制权，完成第一轮原始资本积累",
        "tags": ["重生布局", "权谋经营", "信息差"],
        "channels": ("女频", "男频"),
    },
    {
        "title": "被误认绝世大能的骑虎难下局",
        "premise": "主角阴差阳错顶替高危身份，全势力上下都深信他手握毁天灭地的底牌",
        "stakes": "一旦露馅立刻被内外敌人分食，只能靠精准信息差一边演戏一边火速变强",
        "first_arc_goal": "借敌人内讧立威镇住七大长老，暗中将虚名炼成真实底牌",
        "tags": ["迪化反差", "悬疑喜剧", "反套路"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "title": "婚约背后牵动半朝兵权",
        "premise": "一纸看似羞辱的退婚/赐婚诏书，实则是皇帝与世家争夺兵符与密档的棋局",
        "stakes": "顺从安排便成联姻牺牲品，反客为主则能借力打力重写朝堂格局",
        "first_arc_goal": "当众拆穿退婚局中暗藏的栽赃毒计，反向拿捏权贵软肋立稳脚跟",
        "tags": ["古风权谋", "大女主", "强强博弈"],
        "channels": ("女频",),
    },
    {
        "title": "怪谈规则异变失控危机",
        "premise": "原本有律可循的城市/副本规则突然开始篡改条款，收容体系濒临崩溃",
        "stakes": "全城幸存者随时沦为污染体，唯有找到初代规则漏洞反制幕后主宰",
        "first_arc_goal": "连续破解三场高危规则杀局，夺取异常规则的局部改写权",
        "tags": ["规则怪谈", "智斗求生", "悬疑反转"],
        "channels": ("男频", "女频", "全年龄/脑洞"),
    },
    {
        "title": "破产宗门/商号百日复兴赌约",
        "premise": "濒临查封拍卖的残破宗门或商号，必须在百日大比/对赌前扭亏为盈",
        "stakes": "输掉赌约则祖产被仇敌兼并，赢下赌约即可撬动整条产业链话语权",
        "first_arc_goal": "用降维工艺与差异化产品引爆市场，打穿老牌垄断盟会的封锁",
        "tags": ["经营基建", "技术革新", "爽感稳"],
        "channels": ("男频", "女频", "全年龄/脑洞"),
    },
    {
        "title": "两界走私引发的双重追缉",
        "premise": "倒卖跨界物资带来暴利，却同时惊动了现实隐秘局与异界皇室暗卫",
        "stakes": "身份暴露将失去所有退路，必须在两界夹缝中快速建立独立武装与人脉",
        "first_arc_goal": "完成首批战略物资置换，借助异界秘药与现实科技双向破局",
        "tags": ["双穿门", "跨界倒爷", "信息差"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "title": "全城疫毒与秘方垄断战",
        "premise": "奇诡瘟疫席卷边城，世家医馆趁火打劫囤药居奇，底层百姓命悬一线",
        "stakes": "不仅关乎满城性命，更暗藏敌国投毒与皇室夺嫡的连环阴谋",
        "first_arc_goal": "研制低成本克制解药打穿药霸垄断，顺藤摸瓜揪出投毒内鬼",
        "tags": ["医毒双绝", "江湖权谋", "护短救世"],
        "channels": ("女频", "男频"),
    },
    {
        "title": "深渊首通权与星域生存配额",
        "premise": "高危副本每周倒计时刷新，首通排名直接决定城邦/文明的灵脉与生存配额",
        "stakes": "垫底城邦将被边缘化遗弃，唯有越级夺下隐藏首通才能逆转阶级",
        "first_arc_goal": "率领冷门班底越级斩杀隐藏领主，登顶世界榜引发全服震动",
        "tags": ["副本升级", "热血群像", "越级反杀"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "title": "被抹去七天记忆的身份迷局",
        "premise": "主角苏醒后发现自己站在案发现场，而所有熟人都坚称他早已叛变失踪",
        "stakes": "执法队与幕后黑手同时悬赏追杀，必须在记忆彻底崩坏前还原真相",
        "first_arc_goal": "顺着随身遗物拼出七天前的关键行动线，反杀栽赃自己的顶头上司",
        "tags": ["悬疑推理", "记忆迷局", "高能反转"],
        "channels": ("女频", "男频", "全年龄/脑洞"),
    },
)

_NEMESIS_TEMPLATES: tuple[dict[str, Any], ...] = (
    {
        "name": "严墨川",
        "title": "笑面藏刀的宗门执法堂副座",
        "threat": "手握刑罚与名额生杀大权，擅长以合规程序合法吞并底层功劳",
        "leverage_over_protagonist": "掌握主角出身黑档与亲人下落线索，屡次借公差设死局",
        "tags": ["权力压迫", "老谋深算", "高阶反派"],
        "channels": ("男频", "女频"),
    },
    {
        "name": "赵景珩",
        "title": "顶替主角功勋的世家天骄",
        "threat": "资源拉满且极度好面子，表面光风霁月实则暗养死士清扫知情者",
        "leverage_over_protagonist": "夺走本属主角的秘境名额/剑骨，并买通裁判制造冤案",
        "tags": ["宿命对立", "打脸靶心", "世家垄断"],
        "channels": ("男频", "女频"),
    },
    {
        "name": "谢沉舟",
        "title": "以天下为棋盘的摄政皇叔",
        "threat": "兵权在握、洞悉人心，每步退让都藏着更毒的连环后手",
        "leverage_over_protagonist": "握有主角家族旧案铁证，将主角逼入不得不入局对弈的境地",
        "tags": ["顶级权谋", "智商压制", "强强对峙"],
        "channels": ("女频", "男频"),
    },
    {
        "name": "鬼面司主",
        "title": "操控规则漏洞的诡市幕后执掌者",
        "threat": "从不亲自现身，却能篡改局部规则条款将猎物困死在无解循环里",
        "leverage_over_protagonist": "在主角首次触发金手指时便嗅到异常，视主角为最稀有藏品",
        "tags": ["幕后黑手", "规则怪谈", "压迫感"],
        "channels": ("男频", "女频", "全年龄/脑洞"),
    },
    {
        "name": "陆伯庸",
        "title": "把修仙界做成高利贷帝国的财阀长老",
        "threat": "用灵脉抵押与专利封锁绞杀所有新兴势力，比武力更致命的是断供",
        "leverage_over_protagonist": "手握主角宗门/商号的逾期借据，随时准备带队强拍资产",
        "tags": ["资本压迫", "商战博弈", "利益链条"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "name": "沈玉琅",
        "title": "伪装温婉的嫡系白莲表姐",
        "threat": "深谙舆论造势与后宅构陷，能把毒计包装成大义凛然的苦情戏",
        "leverage_over_protagonist": "前世正是她联手外人将主角推入绝境，今生仍占着先手名分",
        "tags": ["宅斗交锋", "舆论反杀", "前世宿怨"],
        "channels": ("女频",),
    },
    {
        "name": "铁面监军·裴岳",
        "title": "克扣军饷借敌刀杀人的边军权臣",
        "threat": "掌控粮道与军功核验，战场上敢把异己连同整支先锋营一起卖给敌军",
        "leverage_over_protagonist": "截断主角小队退路并污蔑其通敌，逼迫主角在两军夹击下杀出血路",
        "tags": ["铁血冲突", "军旅权谋", "杀伐果断"],
        "channels": ("男频",),
    },
    {
        "name": "零号收容体·镜渊",
        "title": "能够复刻人类记忆与弱点的智能异种",
        "threat": "越了解对手就越难被杀死，每次逃脱都会进化出针对主角招式的抗性",
        "leverage_over_protagonist": "窃取了主角失落七天的记忆碎片，不断以熟人面孔现身试探",
        "tags": ["科幻惊悚", "进化宿敌", "悬疑拉满"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "name": "白骨丹尊·曲无涯",
        "title": "以活人炼延寿灵丹的邪派大宗师",
        "threat": "表面是受万人敬仰的医道泰斗，暗地以疫病试药收割生机",
        "leverage_over_protagonist": "主角师门灭门案的真正主使，且对主角身怀的秘术志在必得",
        "tags": ["伪善反派", "医毒对决", "深仇大恨"],
        "channels": ("女频", "男频"),
    },
    {
        "name": "黑潮舰长·索伦",
        "title": "垄断星海航道与旧纪元遗迹的赏金霸主",
        "threat": "麾下舰队火力压倒性领先，信奉弱肉强食的绝对掠夺法则",
        "leverage_over_protagonist": "悬赏通缉主角船队，并抢先一步封锁了关键航道补给点",
        "tags": ["星际争霸", "资源争夺", "大场面"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "name": "守律仲裁者·司徒明",
        "title": "信奉绝对秩序的铁血异能猎人",
        "threat": "并非纯粹恶人，而是笃信所有“超纲外挂”都必将毁灭世界的极端卫道士",
        "leverage_over_protagonist": "拥有追踪异常因果波动的秘宝，一旦主角越界使用能力便如影随形",
        "tags": ["理念碰撞", "猫鼠博弈", "高张力"],
        "channels": ("男频", "女频", "全年龄/脑洞"),
    },
    {
        "name": "九幽妖主·青璃",
        "title": "觊觎人间气运的千年古妖",
        "threat": "善以人心贪念立契，每一次现身都伴随着整座州府的诡异异变",
        "leverage_over_protagonist": "与主角祖上留有百年未了血契，每逢月圆便派妖众上门索债",
        "tags": ["民俗妖邪", "百年宿债", "终极BOSS"],
        "channels": ("男频", "女频"),
    },
)

_RELATIONSHIP_TEMPLATES: tuple[dict[str, Any], ...] = (
    {
        "title": "各怀鬼胎的契约盟友",
        "dynamic": "双强利益绑定，人前默契联手掀翻政敌，人后互相试探底牌绝不交心",
        "tension_source": "双方家族背负旧怨，却只有联手才能活过眼前的连环杀局",
        "arc": "防备试探 → 绝境托付后背 → 彻底打破旧怨并肩立巅",
        "tags": ["强强联手", "利益同盟", "极限拉扯"],
        "channels": ("女频", "男频"),
    },
    {
        "title": "猫鼠博弈的宿敌搭档",
        "dynamic": "一个是暗中破局的局外人，一个是奉命追查的铁面执掌者，相爱相杀智斗拉满",
        "tension_source": "立场天然对立却在多桩诡案里被迫共享线索，彼此都是唯一能跟上对方思路的人",
        "arc": "步步设套 → 联手揭开共同幕后真凶 → 重塑阵营共识",
        "tags": ["相爱相杀", "双商在线", "悬疑张力"],
        "channels": ("女频", "男频", "全年龄/脑洞"),
    },
    {
        "title": "前世错付今生反转的权臣旧识",
        "dynamic": "前世立场错位终成遗憾，今生主角冷静抽身搞事业，反倒引得对方步步追随护航",
        "tension_source": "信息差造成的误解与未说出口的真相，让每一次交锋都带着暗涌克制",
        "arc": "疏离设防 → 真相剥茧显露 → 势均力敌重新结盟",
        "tags": ["重生拉扯", "古风权谋", "克制深情"],
        "channels": ("女频",),
    },
    {
        "title": "毒舌互怼的过命副手",
        "dynamic": "嘴上互相嫌弃算账分明，真到生死关头却第一时间替对方挡刀兜底",
        "tension_source": "截然相反的处事哲学（一个极度务实求稳，一个热血莽撞敢赌）不断碰撞笑点与火花",
        "arc": "临时拼团 → 磨合出默契战法 → 成为最不可替代的生死搭档",
        "tags": ["轻松互怼", "护短", "群像化学反应"],
        "channels": ("男频", "女频", "全年龄/脑洞"),
    },
    {
        "title": "假戏真做的身份掩护线",
        "dynamic": "为混入核心势力被迫假扮未婚夫妻/师徒，在无数双眼睛监视下演戏演成真默契",
        "tension_source": "任何一次破绽都会导致两人同时暴露身死，高危环境下信任被迅速催化",
        "arc": "尴尬立规矩 → 危机中临场接戏 → 假契约变成真靠山",
        "tags": ["双重身份", "先婚后爱/契约", "高危张力"],
        "channels": ("女频", "全年龄/脑洞"),
    },
    {
        "title": "清冷失势皇子与市井野心家",
        "dynamic": "一个手握正统名分却缺银缺人，一个出身寒门却精于算计与破局，彼此成就",
        "tension_source": "阶层鸿沟与朝堂猜忌，外界皆笑二人注定反目，实则早已签下共治暗契",
        "arc": "互相利用 → 共渡生死围城 → 打破门阀重写规矩",
        "tags": ["古风双强", "阶层反差", "事业共振"],
        "channels": ("女频", "男频"),
    },
    {
        "title": "亦师亦友的神秘幕后引路人",
        "dynamic": "身份成谜的残魂/旧阁主，只给关键点拨不白送战力，背后藏着不为人知的图谋",
        "tension_source": "既是恩师又可能是未来最大变数，主角必须在借势成长与提防反噬间走钢丝",
        "arc": "等价交易 → 并肩克敌 → 揭开身世真相平起平坐",
        "tags": ["悬念羁绊", "师徒博弈", "长线伏笔"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "title": "表面高冷实则护短的财阀/宗门靠山",
        "dynamic": "在外人面前冷酷无情、按规矩办事，唯独在主角遇险时屡屡破例撑腰",
        "tension_source": "彼此都不擅长直白表达软肋，总是用最硬核的资源交易掩饰关切",
        "arc": "冷眼旁观 → 暗中递刀护短 → 公开站台共抗强敌",
        "tags": ["反差萌", "护短撑腰", "双向奔赴"],
        "channels": ("女频",),
    },
    {
        "title": "全员各怀绝技的草根创业班底",
        "dynamic": "落魄账房、退伍斥候、怪脾气炼器师因主角聚成一支奇兵小队",
        "tension_source": "初期资源匮乏、理念分歧不断，外敌围剿下反而淬炼出铁板一块的凝聚力",
        "arc": "乌合之众 → 首战成名 → 各自独当一面撑起大局",
        "tags": ["群像养成", "草根逆袭", "热血羁绊"],
        "channels": ("男频", "女频", "全年龄/脑洞"),
    },
    {
        "title": "失忆搭档与暗中守护的旧日挚友",
        "dynamic": "主角遗忘了关键七天，而身边最沉默的搭档却悄悄背负着两人的共同秘密",
        "tension_source": "每恢复一段记忆都会颠覆对彼此的认知，信任在怀疑与真相之间反复拉扯",
        "arc": "戒备试探 → 拼合旧日真相 → 联手清算真正黑手",
        "tags": ["记忆悬疑", "深埋羁绊", "高能反转"],
        "channels": ("女频", "全年龄/脑洞"),
    },
    {
        "title": "死对头宗门/世家的双向卧底",
        "dynamic": "两人互相潜伏在对方阵营，结果在秘密联络点撞个正着，被迫结成信息共享黑市",
        "tension_source": "谁先举报谁一起完蛋，只能在互掐与互保中把两边的蠢上司耍得团团转",
        "arc": "互相拿捏把柄 → 联合倒卖情报 → 联手掀翻两方幕后黑手",
        "tags": ["双向卧底", "喜剧张力", "反套路"],
        "channels": ("女频", "男频", "全年龄/脑洞"),
    },
    {
        "title": "被捡回来的凶戾少年与冷静掌局者",
        "dynamic": "主角在泥潭中拉起一把锋利却危险的“恶犬”，教会他规矩也给他唯一归处",
        "tension_source": "对方对全世界充满敌意唯独听命于主角，一旦主角遇险便可能失控暴走",
        "arc": "驯服立约 → 双向救赎 → 成为最强守护利刃",
        "tags": ["救赎养成", "忠犬反差", "强情绪值"],
        "channels": ("女频",),
    },
)

_RHYTHM_TEMPLATES: tuple[dict[str, Any], ...] = (
    {
        "title": "三章一个小反杀 · 极速打脸流",
        "beat_pattern": "第1章抛死局与屈辱 → 第2章亮外挂抓漏洞 → 第3章当众反杀收战利品并抛更大悬念",
        "payoff_frequency": "每 1500 字一个微爽点，每 3 章一次完整打脸闭环",
        "tags": ["极速节奏", "打脸爽感", "高留存"],
        "channels": ("男频", "女频"),
    },
    {
        "title": "长线铺垫 + 大高潮总清算 · 权谋反转流",
        "beat_pattern": "前 5 章暗中落子藏拙 → 中段借刀引发敌人内耗 → 卷末多线伏笔齐炸一举翻盘",
        "payoff_frequency": "每章留信息差微钩，每 10 章一次高智商翻盘大爽点",
        "tags": ["权谋反转", "智商在线", "草蛇灰线"],
        "channels": ("女频", "男频"),
    },
    {
        "title": "数据量化阶梯突破 · 升级成长流",
        "beat_pattern": "明确下一档目标与资源缺口 → 高危实战兑现外挂 → 破境质变立威并解锁新地图",
        "payoff_frequency": "每 2–3 章一次可视化成长反馈，每 15 章跨一大阶",
        "tags": ["稳健升级", "量化正反馈", "热血成长"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "title": "从零到一资产翻倍 · 种田基建经营流",
        "beat_pattern": "接手烂摊子识别痛点 → 降维技术/信息差试产爆单 → 击退垄断打压扩充版图",
        "payoff_frequency": "每 3 章一次实打实的财富/势力扩张可视化节点",
        "tags": ["经营基建", "资产翻倍", "强安全感"],
        "channels": ("女频", "男频", "全年龄/脑洞"),
    },
    {
        "title": "一案套一案 · 单元悬疑解谜流",
        "beat_pattern": "诡异现场入局 → 抽丝剥茧排除伪线索 → 反常识真相揭晓并引出主线大阴谋",
        "payoff_frequency": "每 5–8 章完结一桩高能单元案，章末必留悬崖反转钩",
        "tags": ["单元探案", "悬疑烧脑", "强钩子"],
        "channels": ("女频", "男频", "全年龄/脑洞"),
    },
    {
        "title": "旁观者震惊视角 · 迪化反差轻喜流",
        "beat_pattern": "主角按常识做小事 → 各路大佬过度脑补惊为天人 → 误打误撞收割巨额红利",
        "payoff_frequency": "每章至少 1 次错位反差笑点 + 旁观者震惊反馈",
        "tags": ["迪化搞笑", "反差爽文", "轻松减压"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "title": "生死倒计时 · 规则博弈求生流",
        "beat_pattern": "亮明致命规则条款 → 路人触雷立威 → 主角反向卡规则漏洞反杀怪谈主宰",
        "payoff_frequency": "每章持续高压倒计时，每 4 章一次反客为主规则反杀",
        "tags": ["规则博弈", "高危紧张感", "反客为主"],
        "channels": ("男频", "女频", "全年龄/脑洞"),
    },
    {
        "title": "先抑后扬情绪拉满 · 强张力情感博弈流",
        "beat_pattern": "事业交锋中暗藏私下试探 → 绝境并肩催化信任裂变 → 关键节点情绪爆发逆转局势",
        "payoff_frequency": "每 2 章一次事业爽点与情感张力双线交错推进",
        "tags": ["情感拉扯", "事业爱情双线", "高粘性"],
        "channels": ("女频",),
    },
    {
        "title": "稳健苟道 · 底牌叠满再掀桌流",
        "beat_pattern": "人前低调蛰伏避锋芒 → 暗中疯狂刷满底牌与退路 → 敌人自以为稳赢时雷霆秒杀",
        "payoff_frequency": "前期持续积累安全感，每 8 章一次压倒性底牌全开碾压",
        "tags": ["苟道发育", "扮猪吃虎", "安全感拉满"],
        "channels": ("男频",),
    },
    {
        "title": "跨界搬运差价暴击 · 双穿倒爷流",
        "beat_pattern": "现实低价筹备奇货 → 异界降维换取稀世秘宝 → 两界实力与财富双向滚雪球",
        "payoff_frequency": "每 2–3 章一次跨界套利暴爽节点，双线交替不审美疲劳",
        "tags": ["双穿倒爷", "信息差套利", "双线爽感"],
        "channels": ("男频", "全年龄/脑洞"),
    },
    {
        "title": "群像接力高燃 · 多视角群像史诗流",
        "beat_pattern": "主角定战略框架 → 核心伙伴各自在分线大放异彩 → 决战时刻全员集结逆转绝境",
        "payoff_frequency": "每 4 章一次伙伴高光时刻，每卷一次全员燃向大合战",
        "tags": ["群像高燃", "人物立体", "大场面"],
        "channels": ("男频", "女频", "全年龄/脑洞"),
    },
    {
        "title": "高密度危机连环 · 快穿/副本闯关流",
        "beat_pattern": "空降残局立刻破冰 → 精准击穿副本核心矛盾 → 满载奖励结算并无缝切入高阶新图",
        "payoff_frequency": "每 6–10 章完整收官一个小副本，爽感干脆不拖沓",
        "tags": ["副本闯关", "高密度爽点", "换图新鲜感"],
        "channels": ("女频", "男频", "全年龄/脑洞"),
    },
)

SPARK_DIMENSION_ORDER: tuple[str, ...] = (
    "world",
    "protagonist",
    "golden_finger",
    "conflict",
    "nemesis",
    "relationship",
    "rhythm",
)

SPARK_DIMENSION_META: dict[str, dict[str, str]] = {
    "world": {"grid_key": "world_cards", "prefix": "world", "label": "世界观"},
    "protagonist": {"grid_key": "protagonist_cards", "prefix": "protag", "label": "主角人设"},
    "golden_finger": {"grid_key": "golden_finger_cards", "prefix": "gf", "label": "金手指机制"},
    "conflict": {"grid_key": "conflict_cards", "prefix": "conflict", "label": "核心冲突"},
    "nemesis": {"grid_key": "nemesis_cards", "prefix": "nemesis", "label": "宿敌反派"},
    "relationship": {"grid_key": "relationship_cards", "prefix": "rel", "label": "关系张力"},
    "rhythm": {"grid_key": "rhythm_cards", "prefix": "rhythm", "label": "爽点节奏"},
}

_EXTRA_DIMENSION_POOLS: dict[str, tuple[dict[str, Any], ...]] = {
    "conflict": _CONFLICT_TEMPLATES,
    "nemesis": _NEMESIS_TEMPLATES,
    "relationship": _RELATIONSHIP_TEMPLATES,
    "rhythm": _RHYTHM_TEMPLATES,
}


def default_dimensions_for_channel(channel: str) -> list[str]:
    if "女" in (channel or ""):
        return ["world", "protagonist", "golden_finger", "conflict", "relationship"]
    return ["world", "protagonist", "golden_finger", "conflict", "nemesis"]


def resolve_spark_dimensions(channel: str, dimensions: list[str] | None = None) -> list[str]:
    """Normalize enabled spark dimensions (always retaining base 3, capped at 6)."""
    if not dimensions:
        return default_dimensions_for_channel(channel)
    cleaned: list[str] = []
    for raw in dimensions:
        key = str(raw).strip().lower()
        if key.endswith("_cards"):
            key = key[:-6]
        if key in SPARK_DIMENSION_META and key not in cleaned:
            cleaned.append(key)
    for required in ("world", "protagonist", "golden_finger"):
        if required not in cleaned:
            cleaned.insert(0, required)
    # Preserve canonical presentation order, max 6 dimensions
    ordered = [d for d in SPARK_DIMENSION_ORDER if d in cleaned]
    return ordered[:6]


def _normalize_locked_map(locked: dict[str, list[dict[str, Any]]] | None) -> dict[str, list[dict[str, Any]]]:
    normalized: dict[str, list[dict[str, Any]]] = {}
    if not isinstance(locked, dict):
        return normalized
    for raw_key, items in locked.items():
        if not isinstance(items, list):
            continue
        key = str(raw_key).strip().lower()
        if key.endswith("_cards"):
            key = key[:-6]
        if key not in SPARK_DIMENSION_META:
            continue
        valid_items = [dict(it) for it in items if isinstance(it, dict) and str(it.get("title") or it.get("name") or "").strip()]
        if valid_items:
            normalized[key] = valid_items[:9]
    return normalized


def _merge_locked_and_candidates(
    *,
    locked_cards: list[dict[str, Any]],
    candidate_cards: list[dict[str, Any]],
    prefix: str,
) -> list[dict[str, Any]]:
    """Keep locked cards at their exact indices (0..8) and fill remaining slots without duplicate titles."""
    slots: list[dict[str, Any] | None] = [None] * 9
    seen_titles: set[str] = set()
    unplaced_locked: list[dict[str, Any]] = []

    for card in locked_cards:
        title = str(card.get("title") or card.get("name") or "").strip()
        if not title or title in seen_titles:
            continue
        cloned = dict(card)
        cloned["locked"] = True
        raw_idx = card.get("index")
        if isinstance(raw_idx, int) and 0 <= raw_idx < 9 and slots[raw_idx] is None:
            cloned["index"] = raw_idx
            cloned["id"] = str(cloned.get("id") or f"{prefix}_{raw_idx + 1}")
            slots[raw_idx] = cloned
            seen_titles.add(title)
        else:
            unplaced_locked.append(cloned)
            seen_titles.add(title)

    for card in unplaced_locked:
        for pos in range(9):
            if slots[pos] is None:
                card["index"] = pos
                card["id"] = str(card.get("id") or f"{prefix}_{pos + 1}")
                slots[pos] = card
                break

    cand_iter = iter(candidate_cards)
    for pos in range(9):
        if slots[pos] is not None:
            continue
        picked: dict[str, Any] | None = None
        for cand in cand_iter:
            title = str(cand.get("title") or cand.get("name") or "").strip()
            if not title or title in seen_titles:
                continue
            picked = dict(cand)
            picked["index"] = pos
            picked["id"] = f"{prefix}_{pos + 1}"
            picked.pop("locked", None)
            seen_titles.add(title)
            break
        if picked is not None:
            slots[pos] = picked

    # Safety backfill if candidates ran short
    for pos in range(9):
        if slots[pos] is None and candidate_cards:
            fallback_card = dict(candidate_cards[pos % len(candidate_cards)])
            fallback_card["index"] = pos
            fallback_card["id"] = f"{prefix}_{pos + 1}"
            slots[pos] = fallback_card

    return [s for s in slots if s is not None][:9]


_SPARK_CARD_LLM_SYSTEM_PROMPT = """你是一位资深中文网文立项主编与高概念创意总监。
请根据用户提供的「频道」「核心类型」「偏好标签」「启用的维度列表」「已锁定锚卡」与「抽卡批次种子」，一次性构思并生成各启用维度的 9 张互不重复的灵感卡牌。

严格要求：
1. 严禁出现以下陈旧套路与固定词：词条、词条剥离、因果词条、审计面板、违规审计、倒计时审计。
2. 如果用户提供了「已锁定锚卡」，所有新生成的其他维度与同维度未锁定卡片必须以锁定锚卡为故事核心，确保世界观、主角、金手指、冲突、宿敌、关系张力之间高度自洽与兼容，且不得重复已锁定卡片标题。
3. 金手指 9 张卡片必须覆盖多元机制维度（信息差推演、时间回溯、资源经营、规则契约、实体改造、残篇推演、空间锚点、代价转移、技艺破限、沙盘模拟等），每张卡片必须写清真实代价/限制边界（cost_or_limit）。
4. 世界观、主角人设与新增维度必须深度贴合用户输入的「频道」「核心类型」与「偏好标签」，开篇困境能 300 字内直接起冲突。

输出格式：只输出合法 JSON 对象（不要包裹任何额外说明文字），仅包含用户要求的维度数组键（每个数组恰好包含 9 个对象）：
- world_cards: [{"title", "tagline", "detail", "tags": [...]}]
- protagonist_cards: [{"name", "title", "persona", "motivation", "initial_crisis", "tags": [...]}]
- golden_finger_cards: [{"title", "mechanism", "cost_or_limit", "growth_path", "tags": [...]}]
- conflict_cards: [{"title", "premise", "stakes", "first_arc_goal", "tags": [...]}]
- nemesis_cards: [{"name", "title", "threat", "leverage_over_protagonist", "tags": [...]}]
- relationship_cards: [{"title", "dynamic", "tension_source", "arc", "tags": [...]}]
- rhythm_cards: [{"title", "beat_pattern", "payoff_frequency", "tags": [...]}]"""


def _contains_spark_avoid_trope(text: str) -> bool:
    lowered = text.lower()
    return any(trope.lower() in lowered for trope in _SPARK_AVOID_TROPES)


def _sanitize_spark_tags(tags: list[str] | None, *, genre: str) -> list[str]:
    clean: list[str] = []
    for raw in tags or []:
        t = str(raw).strip()
        if not t or _contains_spark_avoid_trope(t):
            continue
        if t not in clean:
            clean.append(t)
    if not clean:
        clean = [genre, "强金手指", "高智商博弈"]
    return clean


def _relevance_score(
    tpl: dict[str, Any],
    *,
    channel: str,
    genre: str,
    clean_tags: list[str],
) -> int:
    score = 0
    tpl_channels = tpl.get("channels") or ()
    if tpl_channels and any(c in channel or channel in c for c in tpl_channels):
        score += 3
    haystack = json.dumps(tpl, ensure_ascii=False).lower()
    for token in re.split(r"[/、，,\s·|+]+", f"{genre} {' '.join(clean_tags)}"):
        tok = token.strip().lower()
        if len(tok) >= 2 and tok in haystack:
            score += 4
    return score


def _select_from_pool(
    pool: tuple[dict[str, Any], ...],
    *,
    channel: str,
    genre: str,
    clean_tags: list[str],
    seed: int | None,
    salt: str,
    limit: int = 12,
) -> list[dict[str, Any]]:
    eff_seed = 1 if seed is None else int(seed)
    ranked: list[tuple[float, dict[str, Any]]] = []
    for item in pool:
        rel = _relevance_score(item, channel=channel, genre=genre, clean_tags=clean_tags)
        key_seed = f"{channel}|{genre}|{','.join(clean_tags)}|{eff_seed}|{salt}|{item.get('title', '')}"
        digest = int(hashlib.sha256(key_seed.encode("utf-8")).hexdigest()[:8], 16)
        jitter = digest / 0xFFFFFFFF  # 0.0 .. 1.0 deterministic per seed
        composite = rel * 0.45 + jitter * 2.5
        ranked.append((composite, dict(item)))
    ranked.sort(key=lambda pair: pair[0], reverse=True)
    return [pair[1] for pair in ranked[:limit]]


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


def _build_local_dimension_candidates(
    dim: str,
    *,
    eff_channel: str,
    eff_genre: str,
    clean_tags: list[str],
    seed: int | None,
) -> list[dict[str, Any]]:
    focus_tag = clean_tags[0]
    if dim == "world":
        selected = _select_from_pool(_WORLD_TEMPLATES, channel=eff_channel, genre=eff_genre, clean_tags=clean_tags, seed=seed, salt="world")
        return [
            {
                "index": idx,
                "id": f"world_{idx + 1}",
                "title": tpl["title"],
                "tagline": tpl["tagline"],
                "detail": f"[{eff_channel}·{eff_genre}] 聚焦「{clean_tags[idx % len(clean_tags)]}」冲突：{tpl['detail']}",
                "tags": list(dict.fromkeys([*clean_tags[:2], eff_genre, *tpl["tags"]]))[:4],
            }
            for idx, tpl in enumerate(selected)
        ]
    if dim == "protagonist":
        selected = _select_from_pool(_PROTAGONIST_TEMPLATES, channel=eff_channel, genre=eff_genre, clean_tags=clean_tags, seed=seed, salt="protag")
        return [
            {
                "index": idx,
                "id": f"protag_{idx + 1}",
                "name": tpl["name"],
                "title": tpl["title"],
                "persona": f"适配{eff_channel}「{eff_genre}」读者预期：{tpl['persona']}",
                "motivation": f"围绕「{clean_tags[(idx + 1) % len(clean_tags)]}」核心目标：{tpl['motivation']}",
                "initial_crisis": tpl["initial_crisis"],
                "tags": list(dict.fromkeys([*clean_tags[:2], *tpl["tags"], eff_channel]))[:4],
            }
            for idx, tpl in enumerate(selected)
        ]
    if dim == "golden_finger":
        selected = _select_from_pool(_GOLDEN_FINGER_TEMPLATES, channel=eff_channel, genre=eff_genre, clean_tags=clean_tags, seed=seed, salt="gf")
        return [
            {
                "index": idx,
                "id": f"gf_{idx + 1}",
                "title": tpl["title"],
                "mechanism": f"专为「{eff_genre}/{focus_tag}」定制：{tpl['mechanism']}",
                "cost_or_limit": tpl["cost_or_limit"],
                "growth_path": tpl["growth_path"],
                "tags": list(dict.fromkeys([str(tpl.get("dimension_label") or "核心机制"), *clean_tags[:2], *(tpl.get("tags") or [])]))[:4],
            }
            for idx, tpl in enumerate(selected)
        ]

    pool = _EXTRA_DIMENSION_POOLS[dim]
    prefix = SPARK_DIMENSION_META[dim]["prefix"]
    selected = _select_from_pool(pool, channel=eff_channel, genre=eff_genre, clean_tags=clean_tags, seed=seed, salt=dim)
    out: list[dict[str, Any]] = []
    for idx, tpl in enumerate(selected):
        card = {
            "index": idx,
            "id": f"{prefix}_{idx + 1}",
            **{k: v for k, v in tpl.items() if k != "channels"},
            "tags": list(dict.fromkeys([*clean_tags[:2], *(tpl.get("tags") or [])]))[:4],
        }
        out.append(card)
    return out


def draw_spark_grids(
    *,
    channel: str = "男频",
    genre: str = "都市高武",
    tags: list[str] | None = None,
    seed: int | None = None,
    dimensions: list[str] | None = None,
    locked: dict[str, list[dict[str, Any]]] | None = None,
) -> dict[str, list[dict[str, Any]]]:
    """Generate 9-card grids for all enabled dimensions, honoring locked cards in place."""
    eff_channel = (channel or "男频").strip() or "男频"
    eff_genre = (genre or "都市高武").strip() or "都市高武"
    clean_tags = _sanitize_spark_tags(tags, genre=eff_genre)
    active_dims = resolve_spark_dimensions(eff_channel, dimensions)
    locked_map = _normalize_locked_map(locked)

    result: dict[str, list[dict[str, Any]]] = {}
    for dim in active_dims:
        meta = SPARK_DIMENSION_META[dim]
        candidates = _build_local_dimension_candidates(
            dim,
            eff_channel=eff_channel,
            eff_genre=eff_genre,
            clean_tags=clean_tags,
            seed=seed,
        )
        result[meta["grid_key"]] = _merge_locked_and_candidates(
            locked_cards=locked_map.get(dim, []),
            candidate_cards=candidates,
            prefix=meta["prefix"],
        )
    return result


def _normalize_llm_card(
    dim: str,
    entry: dict[str, Any],
    fb_card: dict[str, Any],
    *,
    idx: int,
    prefix: str,
    clean_tags: list[str],
    genre: str,
) -> dict[str, Any] | None:
    if _contains_spark_avoid_trope(json.dumps(entry, ensure_ascii=False)):
        return None
    title = str(entry.get("title") or "").strip()
    if not title:
        return None
    item_tags = _sanitize_spark_tags(
        [str(t) for t in (entry.get("tags") or []) if str(t).strip()] or clean_tags[:2],
        genre=genre,
    )[:4]

    if dim == "world":
        return {
            "index": idx,
            "id": f"{prefix}_{idx + 1}",
            "title": title,
            "tagline": str(entry.get("tagline") or "").strip() or fb_card["tagline"],
            "detail": str(entry.get("detail") or "").strip() or fb_card["detail"],
            "tags": item_tags,
        }
    if dim == "protagonist":
        return {
            "index": idx,
            "id": f"{prefix}_{idx + 1}",
            "name": str(entry.get("name") or "").strip() or fb_card["name"],
            "title": title,
            "persona": str(entry.get("persona") or "").strip() or fb_card["persona"],
            "motivation": str(entry.get("motivation") or "").strip() or fb_card["motivation"],
            "initial_crisis": str(entry.get("initial_crisis") or "").strip() or fb_card["initial_crisis"],
            "tags": item_tags,
        }
    if dim == "golden_finger":
        return {
            "index": idx,
            "id": f"{prefix}_{idx + 1}",
            "title": title,
            "mechanism": str(entry.get("mechanism") or "").strip() or fb_card["mechanism"],
            "cost_or_limit": str(entry.get("cost_or_limit") or "").strip() or fb_card["cost_or_limit"],
            "growth_path": str(entry.get("growth_path") or "").strip() or fb_card["growth_path"],
            "tags": item_tags,
        }
    if dim == "conflict":
        return {
            "index": idx,
            "id": f"{prefix}_{idx + 1}",
            "title": title,
            "premise": str(entry.get("premise") or "").strip() or fb_card["premise"],
            "stakes": str(entry.get("stakes") or "").strip() or fb_card["stakes"],
            "first_arc_goal": str(entry.get("first_arc_goal") or "").strip() or fb_card["first_arc_goal"],
            "tags": item_tags,
        }
    if dim == "nemesis":
        return {
            "index": idx,
            "id": f"{prefix}_{idx + 1}",
            "name": str(entry.get("name") or "").strip() or fb_card["name"],
            "title": title,
            "threat": str(entry.get("threat") or "").strip() or fb_card["threat"],
            "leverage_over_protagonist": str(entry.get("leverage_over_protagonist") or "").strip() or fb_card["leverage_over_protagonist"],
            "tags": item_tags,
        }
    if dim == "relationship":
        return {
            "index": idx,
            "id": f"{prefix}_{idx + 1}",
            "title": title,
            "dynamic": str(entry.get("dynamic") or "").strip() or fb_card["dynamic"],
            "tension_source": str(entry.get("tension_source") or "").strip() or fb_card["tension_source"],
            "arc": str(entry.get("arc") or "").strip() or fb_card["arc"],
            "tags": item_tags,
        }
    return {
        "index": idx,
        "id": f"{prefix}_{idx + 1}",
        "title": title,
        "beat_pattern": str(entry.get("beat_pattern") or "").strip() or fb_card["beat_pattern"],
        "payoff_frequency": str(entry.get("payoff_frequency") or "").strip() or fb_card["payoff_frequency"],
        "tags": item_tags,
    }


def _normalize_llm_spark_grids(
    parsed: Any,
    *,
    active_dims: list[str],
    locked_map: dict[str, list[dict[str, Any]]],
    fallback: dict[str, list[dict[str, Any]]],
    clean_tags: list[str],
    genre: str,
) -> dict[str, list[dict[str, Any]]]:
    if not isinstance(parsed, dict):
        return fallback

    result: dict[str, list[dict[str, Any]]] = {}
    for dim in active_dims:
        meta = SPARK_DIMENSION_META[dim]
        grid_key = meta["grid_key"]
        prefix = meta["prefix"]
        fb_list = fallback[grid_key]
        raw_list = parsed.get(grid_key)

        llm_candidates: list[dict[str, Any]] = []
        if isinstance(raw_list, list):
            for entry in raw_list:
                if not isinstance(entry, dict):
                    continue
                norm = _normalize_llm_card(
                    dim,
                    entry,
                    fb_list[len(llm_candidates) % 9],
                    idx=len(llm_candidates),
                    prefix=prefix,
                    clean_tags=clean_tags,
                    genre=genre,
                )
                if norm is not None:
                    llm_candidates.append(norm)

        # Merge locked cards first, then LLM candidates, then local fallback
        combined_candidates = [*llm_candidates, *fb_list]
        result[grid_key] = _merge_locked_and_candidates(
            locked_cards=locked_map.get(dim, []),
            candidate_cards=combined_candidates,
            prefix=prefix,
        )
    return result


async def maybe_draw_spark_grids_with_llm(
    *,
    channel: str = "男频",
    genre: str = "都市高武",
    tags: list[str] | None = None,
    seed: int | None = None,
    dimensions: list[str] | None = None,
    locked: dict[str, list[dict[str, Any]]] | None = None,
    llm_mock_mode: bool = True,
) -> dict[str, list[dict[str, Any]]]:
    """Use LLM divergence in LIVE mode (anchored on locked cards); fall back smoothly to local grids."""
    eff_channel = (channel or "男频").strip() or "男频"
    eff_genre = (genre or "都市高武").strip() or "都市高武"
    clean_tags = _sanitize_spark_tags(tags, genre=eff_genre)
    active_dims = resolve_spark_dimensions(eff_channel, dimensions)
    locked_map = _normalize_locked_map(locked)

    fallback = draw_spark_grids(
        channel=eff_channel,
        genre=eff_genre,
        tags=clean_tags,
        seed=seed,
        dimensions=active_dims,
        locked=locked_map,
    )

    settings = get_settings()
    if llm_mock_mode or settings.llm_mock_mode or not settings.default_llm_api_key:
        return fallback

    dim_keys_text = ", ".join(
        f"{SPARK_DIMENSION_META[d]['grid_key']}（{SPARK_DIMENSION_META[d]['label']}）"
        for d in active_dims
    )
    locked_section = ""
    if locked_map:
        lines = []
        for d, cards in locked_map.items():
            label = SPARK_DIMENSION_META[d]["label"]
            for c in cards:
                desc = c.get("tagline") or c.get("mechanism") or c.get("premise") or c.get("persona") or c.get("threat") or c.get("dynamic") or c.get("description") or ""
                lines.append(f"- [{label}·已锁定锚卡] {c.get('title') or c.get('name')}：{desc}")
        locked_section = "已锁定锚卡（请围绕以下锚卡发散高兼容性的新卡，且勿重复其标题）：\n" + "\n".join(lines) + "\n"

    user_prompt = (
        f"频道：{eff_channel}\n"
        f"核心类型：{eff_genre}\n"
        f"偏好标签：{', '.join(clean_tags)}\n"
        f"抽卡批次种子：{seed if seed is not None else 1}\n"
        f"本次启用的维度数组键：{dim_keys_text}\n"
        f"{locked_section}"
        f"严禁包含词：{', '.join(_SPARK_AVOID_TROPES)}\n"
        "请输出包含上述全部启用维度数组键的九宫格候选 JSON："
    )
    try:
        from app.modules.llm_gateway.gateway import gateway

        raw = await asyncio.wait_for(
            gateway.complete(
                [
                    {"role": "system", "content": _SPARK_CARD_LLM_SYSTEM_PROMPT},
                    {"role": "user", "content": user_prompt},
                ],
                timeout=22.0,
                trace_name="prewriting.spark_card.draw_grids",
            ),
            timeout=26.0,
        )
        cleaned_raw = raw.strip()
        if cleaned_raw.startswith("```"):
            cleaned_raw = re.sub(
                r"^```(?:json)?\s*|\s*```$",
                "",
                cleaned_raw,
                flags=re.IGNORECASE | re.DOTALL,
            )
        parsed = json.loads(cleaned_raw)
        return _normalize_llm_spark_grids(
            parsed,
            active_dims=active_dims,
            locked_map=locked_map,
            fallback=fallback,
            clean_tags=clean_tags,
            genre=eff_genre,
        )
    except Exception as exc:
        logger.debug("spark_card LLM draw fallback to local multi-dimensional pool: %s", exc)
        return fallback


def _pick_optional_card(
    grids: dict[str, list[dict[str, Any]]],
    selections: dict[str, Any],
    dim: str,
) -> tuple[dict[str, Any] | None, int | None]:
    grid_key = SPARK_DIMENSION_META[dim]["grid_key"]
    cards = grids.get(grid_key)
    if not isinstance(cards, list) or not cards:
        return None, None
    raw_idx = selections.get(dim)
    if raw_idx is None:
        return None, None
    idx = max(0, min(len(cards) - 1, int(raw_idx)))
    return cards[idx], idx


async def run_spark_card_blueprint(
    kit_id: str,
    *,
    payload: dict[str, Any],
    llm_mock_mode: bool = True,
) -> tuple[BookBlueprint, dict[str, Any], dict[str, Any], dict[str, list[dict[str, Any]]]]:
    """Run Spark Card Wizard Skill and return (blueprint, deconstruction_notes, extracted_style, grids)."""
    channel = str(payload.get("channel") or "男频").strip()
    genre = str(payload.get("genre") or "都市高武").strip()
    raw_tags = payload.get("tags") or []
    tags = _sanitize_spark_tags([str(t).strip() for t in raw_tags if str(t).strip()], genre=genre)
    seed = payload.get("seed")
    raw_dims = payload.get("dimensions") if isinstance(payload.get("dimensions"), list) else None
    raw_locked = payload.get("locked") if isinstance(payload.get("locked"), dict) else None
    active_dims = resolve_spark_dimensions(channel, raw_dims)

    raw_grids = payload.get("spark_grids")
    raw_extra_grids = payload.get("extra_grids")
    grids: dict[str, list[dict[str, Any]]] | None = None
    if (
        isinstance(raw_grids, dict)
        and len(raw_grids.get("world_cards", [])) == 9
        and len(raw_grids.get("protagonist_cards", [])) == 9
        and len(raw_grids.get("golden_finger_cards", [])) == 9
    ):
        grids = {
            k: list(v)
            for k, v in raw_grids.items()
            if isinstance(v, list) and all(isinstance(x, dict) for x in v)
        }
        if isinstance(raw_extra_grids, dict):
            for k, v in raw_extra_grids.items():
                if isinstance(v, list) and len(v) > 0 and k not in grids:
                    grids[k] = list(v)
    else:
        grids = await maybe_draw_spark_grids_with_llm(
            channel=channel,
            genre=genre,
            tags=tags,
            seed=int(seed) if seed is not None else None,
            dimensions=active_dims,
            locked=raw_locked,
            llm_mock_mode=llm_mock_mode,
        )

    selections = dict(payload.get("selections") or {}) if isinstance(payload.get("selections"), dict) else {}
    w_idx = max(0, min(8, int(selections.get("world", payload.get("world_index", 0)))))
    p_idx = max(0, min(8, int(selections.get("protagonist", payload.get("protagonist_index", 0)))))
    g_idx = max(0, min(8, int(selections.get("golden_finger", payload.get("golden_finger_index", 0)))))

    world = grids["world_cards"][w_idx]
    protag = grids["protagonist_cards"][p_idx]
    gf = grids["golden_finger_cards"][g_idx]

    conflict_card, conflict_idx = _pick_optional_card(grids, selections, "conflict")
    nemesis_card, nemesis_idx = _pick_optional_card(grids, selections, "nemesis")
    rel_card, rel_idx = _pick_optional_card(grids, selections, "relationship")
    rhythm_card, rhythm_idx = _pick_optional_card(grids, selections, "rhythm")

    extra_tag_sources: list[str] = []
    for c in (conflict_card, nemesis_card, rel_card, rhythm_card):
        if c:
            extra_tag_sources.extend(c.get("tags") or [])

    merged_tags = list(
        dict.fromkeys([genre, *tags, *world.get("tags", []), *protag.get("tags", []), *extra_tag_sources])
    )[:6]
    custom_title = str(payload.get("title") or "").strip()
    title = custom_title or f"{world['title'][:4]}：从{gf['title'][:4]}开始打破规则"
    preset: StylePreset = payload.get("default_style_preset") or _infer_style_preset(genre, merged_tags)
    target_words = max(10000, int(payload.get("target_words") or 1200000))

    world_tagline = str(world.get("tagline") or world.get("detail") or world.get("description") or "")
    protag_name = str(protag.get("name") or "主角")
    protag_crisis = str(protag.get("initial_crisis") or protag.get("description") or "绝境开局")
    protag_persona = str(protag.get("persona") or protag.get("description") or "冷静果断")
    protag_motivation = str(protag.get("motivation") or "逆天改命")
    gf_mech = str(gf.get("mechanism") or gf.get("description") or "核心底牌机制")
    gf_cost = str(gf.get("cost_or_limit") or "每次调用需付出清晰代价或冷却窗口")
    gf_growth = str(gf.get("growth_path") or "初阶破局 → 中阶协同 → 终局改写规则")

    conflict_lead = ""
    if conflict_card:
        c_premise = str(conflict_card.get("premise") or conflict_card.get("description") or "")
        c_stakes = str(conflict_card.get("stakes") or "")
        conflict_lead = f"【核心冲突·{conflict_card['title']}】{c_premise}；{c_stakes}\n"

    nemesis_line = ""
    if nemesis_card:
        n_name = str(nemesis_card.get("name") or nemesis_card.get("title") or "宿敌")
        n_threat = str(nemesis_card.get("threat") or nemesis_card.get("description") or "")
        nemesis_line = f"宿敌「{n_name}（{nemesis_card['title']}）」虎视眈眈：{n_threat}。\n"

    rel_line = ""
    if rel_card:
        r_dyn = str(rel_card.get("dynamic") or rel_card.get("description") or "")
        rel_line = f"关系张力「{rel_card['title']}」：{r_dyn}。\n"

    synopsis = (
        f"{conflict_lead}"
        f"【{world['title']}】{world_tagline}。\n"
        f"{protag_name}（{protag['title']}）在{protag_crisis}之际，意外激活「{gf['title']}」——{gf_mech}。\n"
        f"{nemesis_line}{rel_line}"
        f"面对层层封锁与生死倒计时，主角以「{protag_persona}」破局反杀：既然旧秩序要我做耗材，那我就用这条底牌掀翻整张棋盘！"
    )

    if conflict_card:
        c_goal = str(conflict_card.get("first_arc_goal") or conflict_card.get("premise") or "")
        opening_hook = (
            f"第1章直切核心冲突「{conflict_card['title']}」：{protag_crisis}；"
            f"第2章激活「{gf['title']}」完成首次反杀并拿到关键筹码；"
            f"第3章锚定首卷目标「{c_goal}」，甩出全书主线悬念。"
        )
    else:
        opening_hook = (
            f"第1章直切危机：{protag_crisis}；"
            f"第2章激活「{gf['title']}」完成首次反杀并拿到关键筹码；"
            f"第3章借势入局「{world['title']}」核心利益网，甩出全书主线悬念。"
        )

    protagonist_obj = {
        "name": protag_name,
        "persona_tags": list(protag.get("tags", [])),
        "core_motivation": protag_motivation,
        "initial_situation": protag_crisis,
        "archetype": protag["title"],
    }
    golden_finger_obj = {
        "name": gf["title"],
        "mechanism": gf_mech,
        "cost_or_limit": gf_cost,
        "growth_path": gf_growth,
    }

    hard_constraints = [
        {
            "id": "hc_spark_gf_cost",
            "category": "power_system",
            "title": "金手指代价硬约束",
            "rule": f"{gf['title']}必须严格遵守限制：{gf_cost}，严禁无代价无限刷资源。",
            "strictness": "hard",
        },
        {
            "id": "hc_spark_protag_persona",
            "category": "character",
            "title": "主角人设底线",
            "rule": f"{protag_name}始终保持「{protag_persona}」决策逻辑，严禁降智圣母或无故送人头。",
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

    if nemesis_card:
        n_name = str(nemesis_card.get("name") or nemesis_card.get("title"))
        n_lev = str(nemesis_card.get("leverage_over_protagonist") or nemesis_card.get("threat") or "")
        hard_constraints.append(
            {
                "id": "hc_spark_nemesis_redline",
                "category": "character",
                "title": f"宿敌压迫红线：{n_name}",
                "rule": f"宿敌「{n_name}（{nemesis_card['title']}）」智商全程在线，保持对主角的实质筹码压制（{n_lev}），严禁沦为无脑送经验工具人。",
                "strictness": "hard",
            }
        )

    if rel_card:
        r_tension = str(rel_card.get("tension_source") or rel_card.get("dynamic") or "")
        r_arc = str(rel_card.get("arc") or "")
        hard_constraints.append(
            {
                "id": "hc_spark_relationship_redline",
                "category": "character",
                "title": f"关系张力红线：{rel_card['title']}",
                "rule": f"情感/搭档线须维持「{r_tension}」的核心拉扯，严格按「{r_arc or '防备→博弈→并肩'}」节奏递进，严禁无铺垫强行降智恋爱脑。",
                "strictness": "hard",
            }
        )

    style_profile: dict[str, Any] = {
        "avg_sentence_length": 19.5 if preset == "fierce_action" else 23.0,
        "verb_density": 0.24 if preset == "fierce_action" else 0.19,
        "dialogue_ratio": 0.34 if preset == "fierce_action" else 0.28,
        "narration_habit": "第三人称紧贴主角视角，短句推进冲突，善用感官特写与信息差反转",
        "tone_keywords": merged_tags[:4],
    }
    if rhythm_card:
        r_beat = str(rhythm_card.get("beat_pattern") or rhythm_card.get("description") or "")
        r_freq = str(rhythm_card.get("payoff_frequency") or "")
        style_profile["pacing_curve"] = f"{rhythm_card['title']}：{r_beat}（{r_freq}）"

    socratic_checks = run_socratic_checks(
        title=title,
        genre=genre,
        protagonist=protagonist_obj,
        golden_finger=golden_finger_obj,
        opening_hook=opening_hook,
        tags=merged_tags,
    )
    if nemesis_card:
        n_name = str(nemesis_card.get("name") or nemesis_card.get("title"))
        socratic_checks.append(
            {
                "question": f"宿敌「{n_name}（{nemesis_card['title']}）」为何不在前 10 章直接倾尽全力抹杀主角？",
                "risk": "若高阶反派的克制理由不够充分，读者会强烈质疑剧情逻辑合理性。",
                "recommendation": f"明确双方制衡筹码（{nemesis_card.get('leverage_over_protagonist') or '阵营顾忌/互握把柄'}），让前期博弈建立在真实利害之上。",
            }
        )
    if rel_card:
        socratic_checks.append(
            {
                "question": f"关系线「{rel_card['title']}」如何与主线升级/事业线形成互相推动，而非互相拖慢节奏？",
                "risk": "感情/搭档戏份如果脱离主线矛盾单独注水，容易引发核心追读读者跳章。",
                "recommendation": f"让每一次关系拉扯（「{rel_card.get('tension_source') or rel_card.get('dynamic')}」）都同步带来一条主线关键线索或筹码变动。",
            }
        )

    extra_md_lines: list[str] = []
    if conflict_card:
        extra_md_lines.append(
            f"- 核心冲突：{conflict_card['title']} — {conflict_card.get('premise', '')}（首卷目标：{conflict_card.get('first_arc_goal', '')}）"
        )
    if nemesis_card:
        extra_md_lines.append(
            f"- 核心宿敌：{nemesis_card.get('name', '')}（{nemesis_card['title']}）— {nemesis_card.get('threat', '')}"
        )
    if rel_card:
        extra_md_lines.append(
            f"- 关系张力：{rel_card['title']} — {rel_card.get('dynamic', '')}（弧光：{rel_card.get('arc', '')}）"
        )
    if rhythm_card:
        extra_md_lines.append(
            f"- 爽点节奏：{rhythm_card['title']} — {rhythm_card.get('beat_pattern', '')}（频率：{rhythm_card.get('payoff_frequency', '')}）"
        )

    norm_markdown = "\n".join(
        [
            f"# 《{title}》灵感立项开篇与节奏规范",
            "",
            f"- 频道/题材：{channel} / {genre}",
            f"- 核心标签：{'、'.join(merged_tags)}",
            f"- 世界观母题：{world['title']} — {world_tagline}",
            *extra_md_lines,
            "",
            "## 一、黄金三章推进规范",
            f"- 开篇切入：{opening_hook}",
            f"- 主角动机：{protag_motivation}",
            f"- 爽点兑现：围绕「{gf['title']}」制造信息差反杀，同时显性呈现代价「{gf_cost}」。",
            "",
            "## 二、文风与节奏约束",
            f"- 目标平均句长：约 {style_profile['avg_sentence_length']} 字/句",
            f"- 动词密度目标：{style_profile['verb_density']}",
            f"- 对话占比目标：{style_profile['dialogue_ratio']}",
            f"- 叙事习惯：{style_profile['narration_habit']}",
            *(
                [f"- 爽点节奏曲线：{style_profile['pacing_curve']}"]
                if style_profile.get("pacing_curve")
                else []
            ),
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

    selected_indices: dict[str, int] = {
        "world_index": w_idx,
        "protagonist_index": p_idx,
        "golden_finger_index": g_idx,
    }
    if conflict_idx is not None:
        selected_indices["conflict_index"] = conflict_idx
    if nemesis_idx is not None:
        selected_indices["nemesis_index"] = nemesis_idx
    if rel_idx is not None:
        selected_indices["relationship_index"] = rel_idx
    if rhythm_idx is not None:
        selected_indices["rhythm_index"] = rhythm_idx

    deconstruction_notes = {
        "channel": channel,
        "genre": genre,
        "dimensions": active_dims,
        "selected_indices": selected_indices,
        "spark_grids": grids,
        "norm_markdown": norm_markdown,
    }
    return blueprint, deconstruction_notes, style_profile, grids
