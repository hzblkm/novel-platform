import type {
  BookProject,
  FactSnapshot,
  LoreDocument,
  OpenLoop,
  StylePreset,
  VolumeNode,
  WorldBible,
} from '@/types/studio'

export const WORKSPACE_META = {
  workspace_id: 'ws_novel_cangming_01',
  book_id: '00000000-0000-4000-8000-000000000001',
  created_by: 'author_lin',
  book_title: '问道沧溟',
  genre: '古典仙侠 · 悬疑权谋',
  total_words: 128400,
}

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'fierce_action',
    name: '凌厉热血',
    tagline: '短句强动词 · 高压节奏',
    description: '聚焦招式碰撞与瞬息反杀，减少冗余抒情，强化冲突爽感与推进张力。',
    badge: '爽文节奏',
  },
  {
    id: 'dark_mystery',
    name: '诡谲悬疑',
    tagline: '冷峻克制 · 信息差压迫',
    description: '善用环境细节与对话留白，放大未知威压与层层反转的悬疑氛围。',
    badge: '悬疑氛围',
  },
  {
    id: 'classical_elegance',
    name: '古风雅正',
    tagline: '凝练隽永 · 意象绵长',
    description: '兼顾古典白话韵味与现代阅读流畅度，重视山川器物与人物风骨刻画。',
    badge: '古典质感',
  },
]

export const INITIAL_VOLUMES: VolumeNode[] = [
  {
    id: 'vol_1',
    title: '第一卷 · 青州暗潮',
    order: 1,
    chapters: [
      {
        id: 'ch_12',
        workspace_id: WORKSPACE_META.workspace_id,
        created_by: WORKSPACE_META.created_by,
        version: 4,
        volume_id: 'vol_1',
        number: 12,
        title: '无舌青铜铃',
        status: 'published',
        word_count: 3180,
        content:
          '铁匠铺的炉火熄了三天，盲眼老铁匠咽气前，枯瘦的五指死死攥着林玄的手腕，往他掌心塞了一只巴掌大的无舌青铜铃。\n\n“小哥儿，老头子这辈子打过九百把剑，唯独这铃铛不是凡铁。”老人咳出一口暗红血沫，声音低得像夜风刮过砂纸，“往后若在北冥剑冢撞见刻着九头蛇徽记的黑碑，切记千万莫要伸手去碰碑面——滴一滴心头血进铃耳，它自会替你开路。”',
      },
      {
        id: 'ch_14',
        workspace_id: WORKSPACE_META.workspace_id,
        created_by: WORKSPACE_META.created_by,
        version: 5,
        volume_id: 'vol_1',
        number: 14,
        title: '黑风峡断后',
        status: 'published',
        word_count: 3420,
        content:
          '黑风峡的雨下了整夜。陆青山横剑立在隘口，肩胛骨已被玄煞宗三长老震碎，却仍回过头冲林玄咧嘴笑了笑，把腰间那只带着裂纹的青铜酒葫芦抛了过去。\n\n“拿着，师弟，往北跑，别回头。”天亮时林玄折返峡口，只寻回师兄冰冷的尸身，亲手掘土掩埋在乱石岗下。',
      },
    ],
  },
  {
    id: 'vol_2',
    title: '第二卷 · 剑冢寒潭',
    order: 2,
    chapters: [
      {
        id: 'ch_40',
        workspace_id: WORKSPACE_META.workspace_id,
        created_by: WORKSPACE_META.created_by,
        version: 2,
        volume_id: 'vol_2',
        number: 40,
        title: '寒潭遇伏',
        status: 'published',
        word_count: 3250,
        content:
          '十月初七入夜，北冥剑冢外围寒雾弥漫。林玄循着残缺玉简上的星图摸至寒潭东岸，不料潭底忽起十二道血色箭影，玄煞宗血影卫早已借水雾隐匿身形，四面合围。',
      },
      {
        id: 'ch_41',
        workspace_id: WORKSPACE_META.workspace_id,
        created_by: WORKSPACE_META.created_by,
        version: 3,
        volume_id: 'vol_2',
        number: 41,
        title: '毒箭穿肩',
        status: 'published',
        word_count: 2980,
        content:
          '一支淬了玄阴寒毒的铁箭擦过水浪，直贯林玄左肩。剧痛炸开的瞬间，他强忍眩晕翻身滚入寒潭后方的钟乳石洞，左臂已彻底发麻失能，仅凭右手死死攥着残锋铁剑抵住洞壁喘息。\n\n洞外寒潭水面泛起细碎涟漪，血影卫统领的冷笑声隔着水雾缓缓逼近。',
      },
      {
        id: 'ch_42',
        workspace_id: WORKSPACE_META.workspace_id,
        created_by: WORKSPACE_META.created_by,
        version: 1,
        volume_id: 'vol_2',
        number: 42,
        title: '九头蛇碑与无舌铃',
        status: 'writing',
        word_count: 0,
        content: '',
        is_dirty: true,
      },
    ],
  },
]

export const INITIAL_FACT_SNAPSHOT: FactSnapshot = {
  id: 'snap_ch_42',
  workspace_id: WORKSPACE_META.workspace_id,
  created_by: WORKSPACE_META.created_by,
  version: 3,
  chapter_id: 'ch_42',
  chapter_number: 42,
  is_dirty: true,
  dirty_reason: '第 41 章《毒箭穿肩》已修订历史正文，系统已异步重算 lore_chunks，请校对本章 15 维状态快照后再开写。',
  updated_at: '2026-12-09 22:48',
  dimensions: [
    { key: 'timeline_anchor', label: '01 时间锚点', value: '天元历三百一十二年 · 十月初七亥时', group: 'scene' },
    { key: 'current_location', label: '02 当前地点', value: '北冥剑冢外围 · 寒潭后方钟乳石洞', group: 'scene' },
    { key: 'scene_atmosphere', label: '03 气候与氛围', value: '深秋浓雾、石壁滴水、寒气逼人、强敌合围', group: 'scene' },
    { key: 'present_characters', label: '04 在场角色', value: '林玄（洞内）；血影卫统领与六名暗桩（洞外寒潭岸）', group: 'scene' },
    { key: 'previous_chapter_cliffhanger', label: '05 上章章末状态', value: '第41章末左肩中淬毒铁箭，逃入石洞止血，追兵已踩水逼近', group: 'scene' },

    { key: 'protagonist_power_tier', label: '06 主角境界实力', value: '筑基中期（灵力余量约 45%）', group: 'character' },
    { key: 'protagonist_health_status', label: '07 伤势与体能', value: '左肩贯穿箭伤（含玄阴寒毒），左手暂时无法抬举', group: 'character' },
    { key: 'inventory_items', label: '08 核心持有物', value: '残锋铁剑、无舌青铜铃（第12章）、裂纹青铜酒葫芦、残缺玉简', group: 'character' },
    { key: 'resources_assets', label: '09 经济与消耗品', value: '下品灵石 18 枚、止血散半瓶、解毒丹已耗尽', group: 'character' },
    { key: 'character_relationships', label: '10 关键人际关系', value: '与玄煞宗死仇；承盲眼老铁匠临终嘱托；念师兄陆青山旧谊', group: 'character' },

    { key: 'faction_standing', label: '11 阵营与声望', value: '青云宗外门弃徒（被通缉）；玄煞宗血影卫必杀名单', group: 'world' },
    { key: 'character_mortality', label: '12 角色生死红线', value: '陆青山（第14章已死，禁复活）；盲眼老铁匠（第12章已死）', group: 'world' },
    { key: 'active_oaths', label: '13 已生效誓言/禁忌', value: '誓讨黑风峡血债；严禁赤手直接触碰九头蛇剑碑碑面', group: 'world' },
    { key: 'world_rules_active', label: '14 世界观硬规则', value: '剑冢禁空（筑基期不可御剑飞行）；玄阴寒毒遇剧烈灵力催动会加速攻心', group: 'world' },
    { key: 'information_asymmetry', label: '15 信息差与秘密', value: '血影卫不知林玄怀揣无舌青铜铃，误以为石洞是死路', group: 'world' },
  ],
}

export const INITIAL_OPEN_LOOPS: OpenLoop[] = [
  {
    id: 'LOOP-007',
    uuid: '10000000-0000-4000-8000-000000000007',
    summary: '盲眼老铁匠临终赠无舌青铜铃：见九头蛇剑碑须以心头血滴入铃耳，切忌赤手触碑。',
    planted_chapter: 12,
    target_hint: '本章石洞深处出现九头蛇黑碑，建议正式回收',
    status: 'triggered',
    closed_chapter: null,
    urgency: 'high',
  },
  {
    id: 'LOOP-004',
    uuid: '10000000-0000-4000-8000-000000000004',
    summary: '师兄陆青山于黑风峡断后阵亡，遗留裂纹青铜酒葫芦，林玄立誓手刃玄煞宗三长老。',
    planted_chapter: 14,
    target_hint: '可通过血影卫统领之口引出三长老行踪',
    status: 'open',
    closed_chapter: null,
    urgency: 'medium',
  },
  {
    id: 'LOOP-018',
    uuid: '10000000-0000-4000-8000-000000000018',
    summary: '残缺玉简背面隐现青云宗掌门私印，暗示黑风峡遇袭另有内鬼通风报信。',
    planted_chapter: 27,
    target_hint: '后续入剑冢核心后揭晓',
    status: 'open',
    closed_chapter: null,
    urgency: 'low',
  },
]

export const BYOK_PROVIDERS: {
  id: 'deepseek' | 'openai' | 'anthropic'
  name: string
  defaultBaseUrl: string
  models: { id: string; label: string }[]
}[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    models: [
      { id: 'deepseek/deepseek-chat', label: 'DeepSeek-V3 (高性价比中文网文主力)' },
      { id: 'deepseek/deepseek-reasoner', label: 'DeepSeek-R1 (强推理细纲推演)' },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    models: [
      { id: 'openai/gpt-4o', label: 'GPT-4o (均衡指令遵循)' },
      { id: 'openai/o3-mini', label: 'o3-mini (结构化逻辑门禁)' },
    ],
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    defaultBaseUrl: 'https://api.anthropic.com',
    models: [
      { id: 'anthropic/claude-3-7-sonnet', label: 'Claude 3.7 Sonnet (细腻文风与去 AI 味)' },
      { id: 'anthropic/claude-3-5-sonnet', label: 'Claude 3.5 Sonnet (稳定长文输出)' },
    ],
  },
]

export const INITIAL_BYOK_CONFIG = {
  provider: 'deepseek' as const,
  model: 'deepseek/deepseek-chat',
  baseUrl: 'https://api.deepseek.com/v1',
  maskedKey: 'sk-****9e4b',
  hasKey: true,
  updatedAt: '2026-12-09 21:30（AES-256-GCM 已加密）',
}

export const INITIAL_WORLD_BIBLE: WorldBible = {
  title: '问道沧溟',
  genre: '古典仙侠 · 悬疑权谋',
  defaultStylePreset: 'fierce_action',
  targetWords: 2000000,
  synopsis:
    '青云宗外门弃徒林玄携盲眼铁匠遗赠的无舌青铜铃踏入北冥剑冢，在玄煞宗追杀与宗门内鬼迷局中抽丝剥茧，以凡骨残剑叩问沧溟大道。',
  updatedAt: '2026-12-09 22:15',
  hardConstraints: [
    {
      id: 'rule_01',
      category: '力量体系',
      title: '境界划分与灵力上限',
      rule: '炼气→筑基→金丹→元婴→化神；筑基期严禁无借力御剑长途飞行，剑冢外围存在禁空禁制。',
      strictness: 'hard',
    },
    {
      id: 'rule_02',
      category: '禁忌铁律',
      title: '九头蛇黑碑触发条件',
      rule: '严禁赤手直接触碰九头蛇剑碑碑面，必须以心头血滴入第12章无舌青铜铃耳方能退散阴煞。',
      strictness: 'hard',
    },
    {
      id: 'rule_03',
      category: '角色红线',
      title: '已死亡角色不可无设定复活',
      rule: '师兄陆青山（第14章黑风峡战死）、盲眼老铁匠（第12章病逝）仅允许在明确回忆/倒叙中出现。',
      strictness: 'hard',
    },
    {
      id: 'rule_04',
      category: '地理时空',
      title: '青州至北冥剑冢脚程',
      rule: '青州城至北冥剑冢相距八百里，快马需三日，严禁出现无传送阵的一炷香瞬移。',
      strictness: 'soft',
    },
  ],
}

export const INITIAL_LORE_DOCUMENTS: LoreDocument[] = [
  {
    id: 'lore_doc_1',
    filename: '青云宗与玄煞宗势力考.md',
    format: 'md',
    sizeBytes: 14820,
    chunkCount: 18,
    status: 'indexed',
    preview: '# 势力分布\n青云宗盘踞青州东麓，戒律堂掌门私印暗藏玄机；玄煞宗血影卫专司暗杀与情报渗透…',
    uploadedAt: '2026-12-08 19:20',
  },
  {
    id: 'lore_doc_2',
    filename: '北冥剑冢地理与禁忌规则.txt',
    format: 'txt',
    sizeBytes: 9340,
    chunkCount: 11,
    status: 'indexed',
    preview: '北冥剑冢外围寒潭终年覆雾，潭后钟乳石洞连通第三重剑碑石阶，禁空禁制覆盖方圆三十里…',
    uploadedAt: '2026-12-09 14:05',
  },
]

export const SAMPLE_LORE_IMPORT_FILE = {
  filename: '玄煞宗暗桩体系与血影卫编制.md',
  content: `# 玄煞宗暗桩体系与血影卫编制

## 一、血影卫层级
血影卫直属玄煞宗三长老管辖，每队由一名统领（筑基后期）与六名暗桩（筑基初期至中期）组成，擅长水雾隐匿与玄阴寒毒弩箭。

## 二、玄阴寒毒特性
玄阴寒毒入体后会沿经脉麻痹受创肢体，若中毒者强行催动剧烈灵力，寒毒将加速攻心；唯有万年火莲或纯阳丹方能彻底根除。

## 三、黑风峡内应线索
十月初七黑风峡伏击案中，血影卫提前半日获知青云宗运送玉简的路线，令牌印记指向青云宗内阁长老一脉。`,
}

const BOOK_2_WORLD_BIBLE: WorldBible = {
  title: '雾港编年史',
  genre: '克苏鲁诡秘 · 蒸汽悬疑',
  defaultStylePreset: 'dark_mystery',
  targetWords: 1200000,
  synopsis:
    '蒸汽与煤雾笼罩的港口城市雾港，法医调查员顾沉在连续水手失踪案中触碰旧日神明禁忌真名，于理智崩溃边缘追查教会与航运财团的秘辛。',
  updatedAt: '2026-12-09 18:10',
  hardConstraints: [
    {
      id: 'mist_rule_01',
      category: '禁忌铁律',
      title: '旧日真名污染铁律',
      rule: '三阶以下凡人绝不可口诵或直视‘深渊织梦者’完整真名，否则三息内必然七窍流血发疯。',
      strictness: 'hard',
    },
    {
      id: 'mist_rule_02',
      category: '地理时空',
      title: '雾港宵禁与潮汐规律',
      rule: '每逢朔月子时雾港码头必涨黑潮，旧港灯塔熄灭后严禁渔船私自出港。',
      strictness: 'hard',
    },
  ],
}

export const INITIAL_BOOKS: BookProject[] = [
  {
    id: WORKSPACE_META.book_id,
    workspace_id: WORKSPACE_META.workspace_id,
    created_by: WORKSPACE_META.created_by,
    worldBible: INITIAL_WORLD_BIBLE,
    volumes: INITIAL_VOLUMES,
    activeChapterId: 'ch_42',
    factSnapshot: INITIAL_FACT_SNAPSHOT,
    openLoops: INITIAL_OPEN_LOOPS,
    loreDocuments: INITIAL_LORE_DOCUMENTS,
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    workspace_id: WORKSPACE_META.workspace_id,
    created_by: WORKSPACE_META.created_by,
    worldBible: BOOK_2_WORLD_BIBLE,
    volumes: [
      {
        id: 'mist_vol_1',
        title: '第一卷 · 煤雾码头',
        order: 1,
        chapters: [
          {
            id: 'mist_ch_1',
            workspace_id: WORKSPACE_META.workspace_id,
            created_by: WORKSPACE_META.created_by,
            version: 2,
            volume_id: 'mist_vol_1',
            number: 1,
            title: '七号泊位的无面水手',
            status: 'published',
            word_count: 2840,
            content:
              '朔月夜的煤雾浓得像化不开的墨汁。顾沉提着防风煤油灯蹲在七号泊位湿滑的木桩旁，掀开盖在尸身上的帆布——死者水手服干爽得反常，指缝里却卡着半片沾满冷磷光的深海鱼鳞。',
          },
          {
            id: 'mist_ch_2',
            workspace_id: WORKSPACE_META.workspace_id,
            created_by: WORKSPACE_META.created_by,
            version: 1,
            volume_id: 'mist_vol_1',
            number: 2,
            title: '旧灯塔日志',
            status: 'writing',
            word_count: 0,
            content: '',
          },
        ],
      },
    ],
    activeChapterId: 'mist_ch_2',
    factSnapshot: {
      id: 'snap_mist_ch_2',
      workspace_id: WORKSPACE_META.workspace_id,
      created_by: WORKSPACE_META.created_by,
      version: 1,
      chapter_id: 'mist_ch_2',
      chapter_number: 2,
      is_dirty: false,
      updated_at: '2026-12-09 18:10',
      dimensions: [
        { key: 'timeline_anchor', label: '01 时间锚点', value: '诡秘纪元一四二年 · 十一月初一子时', group: 'scene' },
        { key: 'current_location', label: '02 当前地点', value: '雾港七号泊位 → 旧港灯塔底层', group: 'scene' },
        { key: 'scene_atmosphere', label: '03 气候与氛围', value: '浓煤雾、海风腥冷、远方汽笛低鸣', group: 'scene' },
        { key: 'present_characters', label: '04 在场角色', value: '顾沉（法医调查员）；老守塔人霍克', group: 'scene' },
        { key: 'previous_chapter_cliffhanger', label: '05 上章章末状态', value: '在溺亡水手指缝发现冷磷深海鱼鳞与旧灯塔铜钥匙', group: 'scene' },
        { key: 'protagonist_power_tier', label: '06 主角能力阶位', value: '一阶守夜人（微弱灵视）', group: 'character' },
        { key: 'protagonist_health_status', label: '07 理智与体能', value: 'SAN 值 86/100，右腕轻微擦伤', group: 'character' },
        { key: 'inventory_items', label: '08 核心持有物', value: '法医勘验箱、防风煤油灯、旧灯塔铜钥匙、转轮手枪(6/6)', group: 'character' },
        { key: 'resources_assets', label: '09 资金与补给', value: '银镑 14 枚、镇静剂 2 支', group: 'character' },
        { key: 'character_relationships', label: '10 关键人际关系', value: '警署探长莱恩（半合作半戒备）', group: 'character' },
        { key: 'faction_standing', label: '11 阵营与声望', value: '市政法医处特聘顾问；隐秘教会观察名单', group: 'world' },
        { key: 'character_mortality', label: '12 角色生死红线', value: '大副马修（第1章已确认死亡）', group: 'world' },
        { key: 'active_oaths', label: '13 禁忌与守则', value: '严禁向凡人复述任何旧日音节', group: 'world' },
        { key: 'world_rules_active', label: '14 世界观硬规则', value: '三阶以下凡人听闻旧日真名三息必疯', group: 'world' },
        { key: 'information_asymmetry', label: '15 信息差与秘密', value: '航运财团不知顾沉已拿到旧灯塔铜钥匙', group: 'world' },
      ],
    },
    openLoops: [
      {
        id: 'MIST-001',
        uuid: '20000000-0000-4000-8000-000000000001',
        summary: '溺亡水手衣袋里藏着缺失第三页的《黑潮航行日志》，失踪页记录着沉船坐标。',
        planted_chapter: 1,
        target_hint: '在旧灯塔暗格中寻找残页线索',
        status: 'open',
        closed_chapter: null,
        urgency: 'high',
      },
    ],
    loreDocuments: [
      {
        id: 'mist_lore_1',
        filename: '雾港街区与航运财团档案.md',
        format: 'md',
        sizeBytes: 8620,
        chunkCount: 9,
        status: 'indexed',
        preview: '# 雾港地理\n旧港灯塔建于百年前，底部连接废弃潮汐排水渠，由东海航运财团暗中资助维护…',
        uploadedAt: '2026-12-09 18:05',
      },
    ],
  },
]
