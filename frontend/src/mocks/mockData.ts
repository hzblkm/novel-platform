import type {
  FactSnapshot,
  OpenLoop,
  StylePreset,
  VolumeNode,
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
