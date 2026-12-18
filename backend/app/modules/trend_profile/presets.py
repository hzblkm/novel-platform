"""Dual-platform built-in TrendStyleProfile presets (fanqie_gaowu_v1 & qidian_longform_v1)."""

from __future__ import annotations

from app.modules.trend_profile.lexicons import (
    DEFAULT_BANNED_LEXICONS_KEY,
    DEFAULT_BANNED_PHRASES_TOP,
)
from app.modules.trend_profile.schemas import (
    ChapterRhythm,
    GoldenChapterBeat,
    PacingContract,
    PremiseContract,
    StyleLexicon,
    TrendProfilePreset,
)

FANQIE_TONE_SAMPLES: tuple[str, ...] = (
    (
        "警报声压过雨点砸在铁皮棚顶的脆响。\n"
        "林砚抹掉眉骨滑下来的雨水，抬脚踢开挡路的铝梯。“三分钟前巡检组还说东区灵压平稳，现在防线已经退到二号闸门了？”\n"
        "通讯器那头只剩一阵电流滋啦声，紧接着响起值班队长发紧的嗓音：“别管谁写的报告，先撤到防空洞！”\n"
        "林砚没动。他盯着视野左下角跳出来的一行红字——再过四十七秒，二号闸门左侧承重柱就要从内部炸开。要是现在顺着主通道跑，刚好撞进第一波溃散兽潮的正中心。"
    ),
    (
        "“欠账三百八十万，今天要么签股权让渡书，要么把武馆这块老招牌拆下来抵息。”西装男把钢笔拍在茶几上，塑料笔帽弹了一圈。\n"
        "客厅里站着四个黑衣打手，堵死了防盗门。\n"
        "陈野拎起桌角那只掉漆的保温杯拧开盖子，喝了一口温茶：“拆招牌可以，但拆之前得先算一笔账——上周你堂弟带人砸碎我家药柜的时候，监控硬盘是不是忘了搬走？”\n"
        "西装男伸向烟盒的手停在半空，脸色立刻沉了下来。"
    ),
)

QIDIAN_TONE_SAMPLES: tuple[str, ...] = (
    (
        "青石阶上的霜气还没散尽，外门执事堂前已经排起了长队。\n"
        "沈长青将那枚边缘磨平的铜牌揣回袖中，顺着檐角阴影站到队尾。宗门三年前改了大比规矩，凡测出下品灵根者不再一律逐出山门，而是统一编入矿脉司服役五年。表面看是仁政，可去年秋末矿脉司报回来的伤亡名册上，偏偏少了丙字三号坑那批弟子的下落。\n"
        "前排一名新入门的少年转过头，压低声音问道：“师兄，听说这次领完符牌就能挑一门基础吐纳法？”\n"
        "“能挑，但别选写着‘速成’两个字的玉简。”沈长青看了一眼堂内正在翻账簿的灰袍长老，“矿道里灵气杂，越早强行开窍，三个月后反噬越重。”"
    ),
    (
        "议事厅里的炭盆烧得很足，窗外北风却依然顺着窗缝往里钻。\n"
        "赵衡把那封盖着边军火漆的密信折成三折，压在青铜镇纸底下。“西境三镇的粮草去年冬月已经拨过一次，按户部账面算，至少能撑到今年谷雨。他们现在急着报急缺军饷，只有两种可能——要么前线真的丢了仓城，要么中间经手的那条线出事了。”\n"
        "立在屏风旁的幕僚迟疑片刻：“可按大将军府的规矩，御史台没有兵部签押，查不得边镇库房。”\n"
        "“不查库房。”赵衡提起朱笔，在舆图上圈出漕运中转的渡口，“我们只查去年腊月这批米是从哪几家粮行的船走的。”"
    ),
)

PRESETS: dict[str, TrendProfilePreset] = {
    "fanqie_gaowu_v1": TrendProfilePreset(
        preset_key="fanqie_gaowu_v1",
        name="番茄免费高武强爽契约 v1",
        description="针对番茄免费广告留存模式：300字内入局、前三章交出机制型外挂与硬代价、高频对话、章末强钩子。",
        platform_target="fanqie",
        premise_contract=PremiseContract(
            subgenre="都市高武 · 机制级外挂（T1赛道：信息差 / 规则博弈 / 实体重构）",
            core_hook="前3章内完成底层危机入局、核心机制外挂亮牌、第一次越级反杀或实利兑现，节奏凌厉不拖泥带水。",
            anti_trope_twist="拒绝无脑降智群嘲与纯说明书开篇，金手指拥有明确代价与冷却边界，借信息差和机制压制破局。",
            hard_taboos=[
                "开篇连续超过400字纯设定或回忆铺垫而无即时冲突",
                "前3章未亮出核心外挂玩法或未兑现可见收益",
                "主角憋屈受气超过两章才反击或圣母放过死敌",
            ],
        ),
        pacing_contract=PacingContract(
            golden_3_chapters=[
                GoldenChapterBeat(
                    chapter_num=1,
                    must_hit="300字内落地身份反差与生死/债务压迫，1500字内触发正面冲突并激活金手指核心引子",
                    hook_type="倒计时危机或底牌反杀预告断章",
                ),
                GoldenChapterBeat(
                    chapter_num=2,
                    must_hit="利用机制型外挂完成首次越级收益或打脸逆转，并明确标注外挂代价/冷却边界",
                    hook_type="上位势力或暗处敌手升级施压悬念",
                ),
                GoldenChapterBeat(
                    chapter_num=3,
                    must_hit="完成首轮反派清算拿到实质资源筹码，顺势撬开更高层副本/榜单舞台",
                    hook_type="新阶层博弈或高危情报揭示断章",
                ),
            ],
            chapter_rhythm=ChapterRhythm(
                word_count_min=2000,
                word_count_max=2500,
                max_exposition_ratio=0.18,
                min_dialogue_ratio=0.32,
                max_avg_paragraph_chars=95,
                cliffhanger_required=True,
            ),
        ),
        style_lexicon=StyleLexicon(
            banned_phrases_top=list(DEFAULT_BANNED_PHRASES_TOP),
            banned_phrases_full_ref=DEFAULT_BANNED_LEXICONS_KEY,
            tone_anchor_samples=list(FANQIE_TONE_SAMPLES),
        ),
    ),
    "qidian_longform_v1": TrendProfilePreset(
        preset_key="qidian_longform_v1",
        name="起点付费长篇蓄势契约 v1",
        description="针对起点付费订阅追读模式：允许前3-5万字搭世界观与立人物，重战力自洽、动机一致与长线伏笔回收。",
        platform_target="qidian",
        premise_contract=PremiseContract(
            subgenre="东方仙侠 / 历史群像 · 长线架构与逻辑自洽",
            core_hook="前3-5万字扎实搭建世界规则、派系利害网与主角核心执念，以草蛇灰线的远距离伏笔驱动长期订阅追读。",
            anti_trope_twist="配角与敌手具备完整立场逻辑，绝不强行降智送人头；每次资源与实力跃迁严守世界观因果代价。",
            hard_taboos=[
                "战力体系、物品归属或时间线违背既有15维事实账本",
                "重要配角为服务爽点突然违背一贯动机强行降智",
                "长期遗忘或吞掉前序章已埋设的远距离伏笔线索",
            ],
        ),
        pacing_contract=PacingContract(
            golden_3_chapters=[
                GoldenChapterBeat(
                    chapter_num=1,
                    must_hit="立足日常处境与人物动机底色，在细节中埋入异常世界线索或身份隐秘",
                    hook_type="世界规则异常与远距离伏笔引子",
                ),
                GoldenChapterBeat(
                    chapter_num=2,
                    must_hit="通过具体事件或势力试探展现派系生态与主角处事原则，建立至少一条主要羁绊或暗敌线",
                    hook_type="利益暗流或后续变局前兆",
                ),
                GoldenChapterBeat(
                    chapter_num=3,
                    must_hit="付出合理代价跨越第一道成长门槛，确立第一卷十万字级的核心矛盾与主线目标",
                    hook_type="宏大格局逐步展开的长线悬念",
                ),
            ],
            chapter_rhythm=ChapterRhythm(
                word_count_min=2800,
                word_count_max=4000,
                max_exposition_ratio=0.35,
                min_dialogue_ratio=0.22,
                max_avg_paragraph_chars=160,
                cliffhanger_required=False,
            ),
        ),
        style_lexicon=StyleLexicon(
            banned_phrases_top=list(DEFAULT_BANNED_PHRASES_TOP),
            banned_phrases_full_ref=DEFAULT_BANNED_LEXICONS_KEY,
            tone_anchor_samples=list(QIDIAN_TONE_SAMPLES),
        ),
    ),
}


def list_presets() -> list[TrendProfilePreset]:
    return [PRESETS["fanqie_gaowu_v1"], PRESETS["qidian_longform_v1"]]


def get_preset(preset_key: str | None) -> TrendProfilePreset | None:
    if not preset_key:
        return None
    return PRESETS.get(preset_key.strip())


def default_preset_for_platform(platform_target: str) -> TrendProfilePreset:
    if platform_target == "qidian":
        return PRESETS["qidian_longform_v1"]
    return PRESETS["fanqie_gaowu_v1"]
