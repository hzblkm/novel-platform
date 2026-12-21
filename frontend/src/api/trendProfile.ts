import {
  ApiConflictError,
  DEFAULT_WORKSPACE_ID,
  IS_MOCK_MODE,
} from '@/services/workflowClient'

export type PlatformTarget = 'fanqie' | 'qidian' | 'custom'

export interface GoldenChapterBeat {
  chapter_num: 1 | 2 | 3
  must_hit: string
  hook_type: string
}

export interface ChapterRhythm {
  word_count_min: number
  word_count_max: number
  max_exposition_ratio: number
  min_dialogue_ratio: number
  max_avg_paragraph_chars: number
  cliffhanger_required: boolean
}

export interface PremiseContract {
  subgenre: string
  core_hook: string
  anti_trope_twist: string
  hard_taboos: string[]
}

export interface PacingContract {
  golden_3_chapters: GoldenChapterBeat[]
  chapter_rhythm: ChapterRhythm
}

export interface StyleLexicon {
  banned_phrases_top: string[]
  banned_phrases_full_ref: string
  tone_anchor_samples: string[]
}

export interface TrendProfileDraftResponse {
  kit_id: string
  source_mode: string
  platform_target: PlatformTarget
  preset_key: string
  name: string
  premise_contract: PremiseContract
  pacing_contract: PacingContract
  style_lexicon: StyleLexicon
  field_sources: Record<string, string>
}

export interface FreezeProfilePayload {
  platform_target: PlatformTarget
  preset_key?: string | null
  name?: string | null
  premise_contract?: PremiseContract | null
  pacing_contract?: PacingContract | null
  golden_3_chapters?: GoldenChapterBeat[] | null
  style_lexicon?: StyleLexicon | null
  tone_anchor_samples?: string[] | null
  banned_phrases_top?: string[] | null
}

export interface TrendProfilePreset {
  preset_key: string
  name: string
  description: string
  platform_target: PlatformTarget
  premise_contract: PremiseContract
  pacing_contract: PacingContract
  style_lexicon: StyleLexicon
}

export interface TrendProfileSummary {
  profile_id: string
  workspace_id: string
  created_by: string
  version: number
  name: string
  preset_key?: string | null
  source_kit_id?: string | null
  platform_target: PlatformTarget
  status: 'draft' | 'active' | 'archived'
  conflict_resolution_policy: 'ledger_gt_profile'
  premise_contract: PremiseContract
  pacing_contract: PacingContract
  style_lexicon: StyleLexicon
  created_at?: string
  updated_at?: string
}

export interface TrendProfilePatchResponse {
  profile: TrendProfileSummary
  change_scope: 'initial' | 'style_lexicon_only' | 'premise_or_platform' | 'mixed'
  synced_books_count: number
  marked_style_dirty_chapters: number
  historical_chapters_preserved: boolean
}

export interface BookProfileBindingResponse {
  book_id: string
  version: number
  trend_profile_id?: string | null
  trend_profile_version?: number | null
  profile?: TrendProfileSummary | null
}

export interface StyleRewriteResponse {
  book_id: string
  num: number
  version: number
  applied_profile_version?: number | null
  style_dirty: boolean
  banned_hits_before: number
  banned_hits_after: number
  attempts: number
  ledger_diff: Array<Record<string, unknown>>
  word_count: number
  content: string
}

export interface PuaCategoryStat {
  category: string
  book_count: number
  avg_reads: number
  median_reads: number
  max_reads: number
  surge_count: number
  sample_last_chapters?: string[]
}

export interface PuaLastChapterItem {
  rank: number
  category: string
  reads: number
  rank_diff: number
  last_chapter: string
}

export interface PuaReportSummary {
  has_pua: boolean
  total_items: number
  contaminated_items: number
  clean_items: number
  contaminated_ratio: number
  contaminated_fields?: Record<string, number>
  category_stats?: PuaCategoryStat[]
  plaintext_last_chapters?: PuaLastChapterItem[]
  warnings?: string[]
}

export class TrendProfileApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: Record<string, unknown>

  constructor(
    message: string,
    status: number,
    code = 'api_error',
    details?: Record<string, unknown>
  ) {
    super(message)
    this.name = 'TrendProfileApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export const DEFAULT_BANNED_PHRASES_TOP: string[] = [
  '不由得',
  '嘴角勾起一抹弧度',
  '空气仿佛凝固',
  '瞳孔骤缩',
  '深吸一口气',
  '心中掀起了惊涛骇浪',
  '一丝不易察觉的',
  '宛如实质',
  '这一刻',
  '淡淡地说道',
  '微微一愣',
  '眼中闪过一丝',
]

export const MOCK_TREND_PRESETS: TrendProfilePreset[] = [
  {
    preset_key: 'fanqie_gaowu_v1',
    name: '番茄免费高武强爽契约 v1',
    description:
      '针对番茄免费广告留存模式：前3章交核心机制外挂、高频对话、短段推进与章末强钩子。',
    platform_target: 'fanqie',
    premise_contract: {
      subgenre: '都市高武 · 机制级外挂',
      core_hook: '前3章内完成底层危机入局、核心机制外挂亮牌、第一次越级反杀与实利兑现。',
      anti_trope_twist: '拒绝无脑降智群嘲与纯说明书开篇，外挂带明确代价与冷却边界。',
      hard_taboos: [
        '开篇连续超过400字纯设定或回忆铺垫而无即时冲突',
        '前3章未亮出核心外挂玩法或未兑现可见收益',
      ],
    },
    pacing_contract: {
      golden_3_chapters: [
        { chapter_num: 1, must_hit: '300字内落地压迫危机并触发外挂引子', hook_type: '危机倒计时断章' },
        { chapter_num: 2, must_hit: '兑现首次越级收益与硬代价边界', hook_type: '上位势力升级施压' },
        { chapter_num: 3, must_hit: '完成首轮反派清算并开启更高副本', hook_type: '高危情报揭示断章' },
      ],
      chapter_rhythm: {
        word_count_min: 2000,
        word_count_max: 2500,
        max_exposition_ratio: 0.18,
        min_dialogue_ratio: 0.32,
        max_avg_paragraph_chars: 95,
        cliffhanger_required: true,
      },
    },
    style_lexicon: {
      banned_phrases_top: DEFAULT_BANNED_PHRASES_TOP,
      banned_phrases_full_ref: 'builtin:zh_webnovel_ai_slop_v1',
      tone_anchor_samples: [
        '警报声压过雨点砸在铁皮棚顶的脆响。林砚抬脚踢开挡路的铝梯，盯着视野左下角跳出来的红字倒计时，直接扣下了扳机。',
      ],
    },
  },
  {
    preset_key: 'qidian_longform_v1',
    name: '起点付费长篇蓄势契约 v1',
    description:
      '针对起点付费订阅追读模式：允许前3-5万字搭世界观与立人物，重长线伏笔回收与战力自洽。',
    platform_target: 'qidian',
    premise_contract: {
      subgenre: '东方仙侠 / 历史群像 · 长线架构与逻辑自洽',
      core_hook: '前3-5万字扎实搭建世界规则、派系利害网与主角核心执念，以长线伏笔驱动追读。',
      anti_trope_twist: '配角与敌手具备完整立场逻辑，绝不强行降智送人头。',
      hard_taboos: [
        '战力体系、物品归属或时间线违背既有15维事实账本',
        '长期遗忘前序章已埋设的远距离伏笔线索',
      ],
    },
    pacing_contract: {
      golden_3_chapters: [
        { chapter_num: 1, must_hit: '确立日常处境与执念并埋入异常线索', hook_type: '远距离伏笔引子' },
        { chapter_num: 2, must_hit: '铺陈派系利害与主角处事原则', hook_type: '利益暗流前兆' },
        { chapter_num: 3, must_hit: '付出合理代价跨过第一道成长门槛', hook_type: '卷纲主线展开悬念' },
      ],
      chapter_rhythm: {
        word_count_min: 2800,
        word_count_max: 4000,
        max_exposition_ratio: 0.35,
        min_dialogue_ratio: 0.22,
        max_avg_paragraph_chars: 160,
        cliffhanger_required: false,
      },
    },
    style_lexicon: {
      banned_phrases_top: DEFAULT_BANNED_PHRASES_TOP,
      banned_phrases_full_ref: 'builtin:zh_webnovel_ai_slop_v1',
      tone_anchor_samples: [
        '青石阶上的霜气还没散尽，沈长青将那枚边缘磨平的铜牌揣回袖中，顺着檐角阴影站到执事堂队尾，静静翻看去岁秋末的矿坑名册。',
      ],
    },
  },
]

let mockProfilesStore: TrendProfileSummary[] = []
const mockBookBindings = new Map<string, string | null>()

function getApiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').trim()
  return raw.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')
}

async function trendFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${getApiOrigin()}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Workspace-ID': DEFAULT_WORKSPACE_ID,
      'X-User-ID': DEFAULT_WORKSPACE_ID,
      ...(init?.headers ?? {}),
    },
  })
  if (!res.ok) {
    const rawText = await res.text().catch(() => '')
    let message = rawText || `HTTP ${res.status}`
    let code = 'api_error'
    let details: Record<string, unknown> | undefined
    try {
      const parsed = JSON.parse(rawText) as {
        error?: { code?: string; message?: string; details?: Record<string, unknown> }
        detail?: string
      }
      if (parsed.error) {
        message = parsed.error.message || message
        code = parsed.error.code || code
        details = parsed.error.details
      } else if (typeof parsed.detail === 'string') {
        message = parsed.detail
      }
    } catch {
      // keep rawText
    }
    if (res.status === 409) {
      throw new ApiConflictError(message)
    }
    throw new TrendProfileApiError(message, res.status, code, details)
  }
  return (await res.json()) as T
}

export async function listTrendProfilePresets(): Promise<TrendProfilePreset[]> {
  if (IS_MOCK_MODE) {
    return MOCK_TREND_PRESETS
  }
  return trendFetch<TrendProfilePreset[]>('/api/v1/trend-profiles/presets')
}

export async function listTrendProfiles(): Promise<TrendProfileSummary[]> {
  if (IS_MOCK_MODE) {
    return [...mockProfilesStore]
  }
  return trendFetch<TrendProfileSummary[]>('/api/v1/trend-profiles')
}

export async function getTrendProfile(profileId: string): Promise<TrendProfileSummary | null> {
  if (IS_MOCK_MODE) {
    return mockProfilesStore.find((p) => p.profile_id === profileId) ?? null
  }
  return trendFetch<TrendProfileSummary>(
    `/api/v1/trend-profiles/${encodeURIComponent(profileId)}`
  )
}

export async function getKitProfileDraft(
  kitId: string,
  params: {
    platform_target?: PlatformTarget
    preset_key?: string | null
  } = {},
  mockFallback?: {
    title?: string
    genre?: string
    logline?: string
    opening_three_chapters?: Array<{ chapter_num: number; title?: string; summary?: string }>
    hard_constraints?: Array<{ rule?: string }>
    opening_and_pacing_spec_md?: string
    dialogue_ratio?: number
    avg_sentence_length?: number
  }
): Promise<TrendProfileDraftResponse> {
  const platform = params.platform_target ?? 'fanqie'
  if (IS_MOCK_MODE) {
    const preset =
      MOCK_TREND_PRESETS.find((p) => p.preset_key === params.preset_key) ??
      MOCK_TREND_PRESETS.find((p) => p.platform_target === platform) ??
      MOCK_TREND_PRESETS[0]

    const extractedTaboos = (mockFallback?.hard_constraints ?? [])
      .map((c) => String(c.rule ?? '').trim())
      .filter(Boolean)
    const extractedGolden = (mockFallback?.opening_three_chapters ?? [])
      .filter((ch) => [1, 2, 3].includes(Number(ch.chapter_num)) && (ch.summary || ch.title))
      .map((ch) => ({
        chapter_num: Number(ch.chapter_num) as 1 | 2 | 3,
        must_hit: String(ch.summary || ch.title || '').trim(),
        hook_type: ch.title ? `节拍锚点：${ch.title}` : '危机反转与悬念断章',
      }))
    const mergedGolden = [1, 2, 3].map((n) => {
      const hit = extractedGolden.find((b) => b.chapter_num === n)
      if (hit) return hit
      return (
        preset.pacing_contract.golden_3_chapters.find((b) => b.chapter_num === n) ?? {
          chapter_num: n as 1 | 2 | 3,
          must_hit: `第${n}章推进核心矛盾`,
          hook_type: '悬念断章',
        }
      )
    })
    const rawMd = String(mockFallback?.opening_and_pacing_spec_md ?? '').trim()
    const toneSamples =
      rawMd.length >= 25
        ? [rawMd.replace(/#+\s*/g, '').slice(0, 220).trim()]
        : structuredClone(preset.style_lexicon.tone_anchor_samples)

    const rhythm = structuredClone(preset.pacing_contract.chapter_rhythm)
    if (
      typeof mockFallback?.dialogue_ratio === 'number' &&
      mockFallback.dialogue_ratio >= 0.05 &&
      mockFallback.dialogue_ratio <= 0.75
    ) {
      rhythm.min_dialogue_ratio = Number(
        Math.max(0.16, mockFallback.dialogue_ratio * 0.9).toFixed(2)
      )
    }

    return {
      kit_id: kitId,
      source_mode: 'mock_workshop',
      platform_target: platform,
      preset_key: params.preset_key ?? preset.preset_key,
      name: `${mockFallback?.title?.trim() || '立项契约'} · ${platform === 'qidian' ? '起点' : '番茄'}契约`,
      premise_contract: {
        subgenre: mockFallback?.genre?.trim() || preset.premise_contract.subgenre,
        core_hook: mockFallback?.logline?.trim() || preset.premise_contract.core_hook,
        anti_trope_twist: preset.premise_contract.anti_trope_twist,
        hard_taboos:
          extractedTaboos.length > 0
            ? extractedTaboos.slice(0, 8)
            : structuredClone(preset.premise_contract.hard_taboos),
      },
      pacing_contract: {
        golden_3_chapters: mergedGolden,
        chapter_rhythm: rhythm,
      },
      style_lexicon: {
        banned_phrases_top: [...preset.style_lexicon.banned_phrases_top],
        banned_phrases_full_ref: preset.style_lexicon.banned_phrases_full_ref,
        tone_anchor_samples: toneSamples,
      },
      field_sources: {
        premise_contract: mockFallback?.logline ? 'kit+preset' : `preset:${preset.preset_key}`,
        golden_3_chapters:
          extractedGolden.length === 3
            ? 'kit:workshop'
            : extractedGolden.length > 0
              ? 'kit+preset'
              : `preset:${preset.preset_key}`,
        tone_anchor_samples: rawMd.length >= 25 ? 'kit:workshop' : `preset:${preset.preset_key}`,
      },
    }
  }

  const qs = new URLSearchParams({ platform_target: platform })
  if (params.preset_key) qs.set('preset_key', params.preset_key)
  return trendFetch<TrendProfileDraftResponse>(
    `/api/v1/prewriting/kits/${encodeURIComponent(kitId)}/profile-draft?${qs.toString()}`
  )
}

export async function freezeKitToProfile(
  kitId: string,
  payload: FreezeProfilePayload
): Promise<TrendProfileSummary> {
  if (IS_MOCK_MODE) {
    const preset =
      MOCK_TREND_PRESETS.find((p) => p.preset_key === payload.preset_key) ??
      MOCK_TREND_PRESETS.find((p) => p.platform_target === payload.platform_target) ??
      MOCK_TREND_PRESETS[0]
    const basePacing = structuredClone(payload.pacing_contract ?? preset.pacing_contract)
    if (payload.golden_3_chapters && payload.golden_3_chapters.length > 0) {
      basePacing.golden_3_chapters = structuredClone(payload.golden_3_chapters)
    }
    const baseStyle = structuredClone(payload.style_lexicon ?? preset.style_lexicon)
    if (payload.banned_phrases_top) {
      baseStyle.banned_phrases_top = payload.banned_phrases_top.slice(0, 15)
    }
    if (payload.tone_anchor_samples && payload.tone_anchor_samples.length > 0) {
      baseStyle.tone_anchor_samples = payload.tone_anchor_samples.slice(0, 2)
    }
    const created: TrendProfileSummary = {
      profile_id: `prof_mock_${Date.now().toString(36)}`,
      workspace_id: DEFAULT_WORKSPACE_ID,
      created_by: DEFAULT_WORKSPACE_ID,
      version: 1,
      name: payload.name?.trim() || `${preset.name}`,
      preset_key: preset.preset_key,
      source_kit_id: kitId,
      platform_target: payload.platform_target,
      status: 'active',
      conflict_resolution_policy: 'ledger_gt_profile',
      premise_contract: structuredClone(payload.premise_contract ?? preset.premise_contract),
      pacing_contract: basePacing,
      style_lexicon: baseStyle,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    mockProfilesStore = [created, ...mockProfilesStore]
    return created
  }

  return trendFetch<TrendProfileSummary>(
    `/api/v1/prewriting/kits/${encodeURIComponent(kitId)}/freeze-profile`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  )
}

export interface CreateTrendProfileRequest {
  name: string
  preset_key?: string | null
  platform_target?: PlatformTarget
}

export async function createTrendProfileApi(
  req: CreateTrendProfileRequest
): Promise<TrendProfileSummary> {
  if (IS_MOCK_MODE) {
    const base =
      MOCK_TREND_PRESETS.find((p) => p.platform_target === req.platform_target) ??
      MOCK_TREND_PRESETS[0]
    const created: TrendProfileSummary = {
      profile_id: `tp_${Date.now().toString(36)}`,
      workspace_id: DEFAULT_WORKSPACE_ID,
      created_by: DEFAULT_WORKSPACE_ID,
      version: 1,
      name: req.name,
      preset_key: req.preset_key ?? base.preset_key,
      platform_target: req.platform_target ?? base.platform_target,
      status: 'active',
      conflict_resolution_policy: 'ledger_gt_profile',
      premise_contract: structuredClone(base.premise_contract),
      pacing_contract: structuredClone(base.pacing_contract),
      style_lexicon: structuredClone(base.style_lexicon),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    mockProfilesStore.unshift(created)
    return created
  }
  return trendFetch<TrendProfileSummary>('/api/v1/trend-profiles', {
    method: 'POST',
    body: JSON.stringify(req),
  })
}

export async function bindBookTrendProfile(
  bookId: string,
  bookVersion: number,
  profileId: string | null
): Promise<BookProfileBindingResponse> {
  if (IS_MOCK_MODE) {
    mockBookBindings.set(bookId, profileId)
    const found = profileId
      ? mockProfilesStore.find((p) => p.profile_id === profileId) ?? null
      : null
    return {
      book_id: bookId,
      version: bookVersion + 1,
      trend_profile_id: profileId,
      trend_profile_version: found?.version ?? null,
      profile: found,
    }
  }

  return trendFetch<BookProfileBindingResponse>(
    `/api/v1/books/${encodeURIComponent(bookId)}/trend-profile`,
    {
      method: 'PUT',
      headers: {
        'If-Match': `"${bookVersion}"`,
      },
      body: JSON.stringify({ profile_id: profileId }),
    }
  )
}

export async function styleRewriteChapterApi(
  bookId: string,
  chapterNum: number,
  chapterVersion: number,
  mockContentFallback?: string
): Promise<StyleRewriteResponse> {
  if (IS_MOCK_MODE) {
    let content = mockContentFallback ?? ''
    let hitsBefore = 0
    for (const phrase of DEFAULT_BANNED_PHRASES_TOP) {
      if (content.includes(phrase)) {
        hitsBefore += content.split(phrase).length - 1
        content = content.split(phrase).join('')
      }
    }
    return {
      book_id: bookId,
      num: chapterNum,
      version: chapterVersion + 1,
      applied_profile_version: 1,
      style_dirty: false,
      banned_hits_before: hitsBefore,
      banned_hits_after: 0,
      attempts: 1,
      ledger_diff: [],
      word_count: content.replace(/\s+/g, '').length,
      content,
    }
  }

  return trendFetch<StyleRewriteResponse>(
    `/api/v1/books/${encodeURIComponent(bookId)}/chapters/${chapterNum}/style-rewrite`,
    {
      method: 'POST',
      headers: {
        'If-Match': `"${chapterVersion}"`,
      },
    }
  )
}

export function registerMockTrendProfile(profile: TrendProfileSummary): void {
  if (!mockProfilesStore.some((p) => p.profile_id === profile.profile_id)) {
    mockProfilesStore = [profile, ...mockProfilesStore]
  }
}

export function detectMockPuaReport(rawTextOrJson: string, itemsCount: number): PuaReportSummary | null {
  const matches = rawTextOrJson.match(/[\uE000-\uF8FF]/g)
  if (!matches || matches.length === 0) return null
  return {
    has_pua: true,
    total_items: itemsCount,
    contaminated_items: itemsCount,
    clean_items: 0,
    contaminated_ratio: 1,
    warnings: [
      `检测到 ${matches.length} 个 Unicode PUA 字体混淆乱码字符，已自动隔离乱码书名/简介，不进入拆书与 RRF 检索，同时保留分类数值与明文最新章节。`,
    ],
  }
}
