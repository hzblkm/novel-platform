import {
  detectMockPuaReport,
  freezeKitToProfile,
  registerMockTrendProfile,
  type PlatformTarget,
  type PuaReportSummary,
} from '@/api/trendProfile'
import { DEFAULT_WORKSPACE_ID, IS_MOCK_MODE } from '@/services/workflowClient'
import type { StylePresetId } from '@/types/studio'

// ==================== 基础类型定义 ====================

export type BranchMode = 'A_gold_first' | 'B_outline_first'

export type BlueprintGenerateMode =
  | 'market_radar'
  | 'single_deconstruct'
  | 'forge_remix'
  | 'spark_card'

export type OutlineBookModule =
  | 'all'
  | 'mainline'
  | 'power_system'
  | 'character_tree'
  | 'faction_bonds'

export interface MarketRankItem {
  rank?: number
  title: string
  author?: string
  genre?: string
  tags?: string[]
  status?: string
  word_count?: number | string
  heat_score?: number | string
  blurb?: string
  hook?: string
}

export interface HotTrackInsight {
  track: string
  heat_level?: string
  tag_combinations: string[]
  rationale: string
}

export interface TitleBlurbFormula {
  formula_name: string
  pattern: string
  example: string
  conversion_tip: string
}

export interface ReaderPainPoint {
  pain_point: string
  emotional_payoff: string
  avoid_trap: string
}

export interface CandidateConcept {
  id: string
  title: string
  genre: string
  tags: string[]
  logline: string
  golden_finger: string
  opening_hook: string
  target_readers?: string
  mechanism_dimension?: string
  mechanism_label?: string
}

export interface RegenerateIdeasRequest {
  focus_combo?: string
  exclude_titles?: string[]
  avoid_tropes?: string[]
}

export interface RegenerateIdeasResponse {
  kit_id: string
  focus_combo?: string | null
  candidate_concepts: CandidateConcept[]
  market_insights: MarketInsights
  version?: number
}

export interface MarketInsights {
  summary: string
  hot_tracks: HotTrackInsight[]
  title_formulas: TitleBlurbFormula[]
  reader_pain_points: ReaderPainPoint[]
  candidate_concepts: CandidateConcept[]
}

export interface PrewritingIngestRequest {
  source_platform?: string
  board_name?: string
  captured_at?: string
  ingest_plugin?: string
  items?: MarketRankItem[]
  categories?: Array<Record<string, unknown>>
  raw_text?: string
  csv_text?: string
  image_base64?: string
  screenshot_note?: string
}

export interface PrewritingIngestResponse {
  kit_id: string
  source_platform: string
  board_name: string
  normalized_items: MarketRankItem[]
  market_insights: MarketInsights
  pua_report?: PuaReportSummary | null
  pua_warnings?: string[]
}

export interface StyleFingerprintProfile {
  avg_sentence_length: number
  verb_density: number
  dialogue_ratio: number
  narration_habit: string
  pacing_curve?: string
  hook_density?: string
  forbidden_cliches?: string[]
  signature_techniques?: string[]
}

export interface BlueprintHardConstraint {
  id?: string
  category: '力量体系' | '地理时空' | '禁忌铁律' | '角色红线'
  title: string
  rule: string
  strictness: 'hard' | 'soft'
}

export interface BookBlueprint {
  title: string
  alt_titles?: string[]
  genre: string
  channel?: string
  tags: string[]
  default_style_preset?: StylePresetId
  target_words: number
  golden_blurb: string
  logline: string
  core_selling_points: string[]
  protagonist: {
    name: string
    identity: string
    personality: string
    golden_finger: string
    core_motivation: string
  }
  world_setting: string
  hard_constraints: BlueprintHardConstraint[]
  opening_and_pacing_spec_md?: string
  custom_style_profile?: StyleFingerprintProfile
  opening_three_chapters?: Array<{
    chapter_num: number
    title: string
    hook: string
    conflict: string
  }>
}

export type SparkDimensionKey =
  | 'world'
  | 'protagonist'
  | 'golden_finger'
  | 'conflict'
  | 'nemesis'
  | 'relationship'
  | 'rhythm'

export type RemixSourceType = 'deconstruct' | 'rank_item' | 'blueprint'

export type RemixElementKey =
  | 'world'
  | 'protagonist'
  | 'golden_finger'
  | 'pacing'
  | 'style'
  | 'emotion'

export const REMIX_ELEMENT_OPTIONS: Array<{ key: RemixElementKey; label: string }> = [
  { key: 'world', label: '世界观' },
  { key: 'protagonist', label: '主角人设' },
  { key: 'golden_finger', label: '金手指机制' },
  { key: 'pacing', label: '开篇节奏' },
  { key: 'style', label: '文风指纹' },
  { key: 'emotion', label: '情绪爽点' },
]

export const SPARK_DIMENSION_OPTIONS: Array<{
  key: SparkDimensionKey
  label: string
  gridKey: string
  required?: boolean
  desc: string
}> = [
  { key: 'world', label: '世界观', gridKey: 'world_cards', required: true, desc: '舞台法则与核心秩序' },
  { key: 'protagonist', label: '主角人设', gridKey: 'protagonist_cards', required: true, desc: '身份反差与开篇困境' },
  { key: 'golden_finger', label: '金手指机制', gridKey: 'golden_finger_cards', required: true, desc: '核心底牌与代价边界' },
  { key: 'conflict', label: '核心冲突', gridKey: 'conflict_cards', desc: '串联全书的主线矛盾与首卷目标' },
  { key: 'nemesis', label: '宿敌反派', gridKey: 'nemesis_cards', desc: '高智商压迫靶心与利益筹码' },
  { key: 'relationship', label: '关系张力', gridKey: 'relationship_cards', desc: '双强/搭档/情感拉扯主轴' },
  { key: 'rhythm', label: '爽点节奏', gridKey: 'rhythm_cards', desc: '章节节拍密度与爽感闭环频率' },
]

export function defaultSparkDimensionsForChannel(channel: string): SparkDimensionKey[] {
  if (channel.includes('女')) {
    return ['world', 'protagonist', 'golden_finger', 'conflict', 'relationship']
  }
  return ['world', 'protagonist', 'golden_finger', 'conflict', 'nemesis']
}

export interface RemixCandidate {
  candidate_id: string
  source_type: RemixSourceType
  kit_id?: string | null
  title: string
  genre: string
  tags: string[]
  summary: string
  heat_label?: string | null
  board_label?: string | null
  has_style_fingerprint: boolean
  captured_at: string
}

export interface RemixSlotPayload {
  type: 'kit' | 'inline'
  kit_id?: string
  title?: string
  genre?: string
  tags?: string[]
  summary?: string
  selling_point?: string
  weight: number
  elements: RemixElementKey[]
}

export interface CollisionPairReport {
  source_a: string
  source_b: string
  tag_jaccard: number
  shared_tags: string[]
  gf_overlap: number
  risk_level: 'high' | 'medium' | 'low'
  suggestion: string
}

export interface CollisionReport {
  overall_risk: 'high' | 'medium' | 'low'
  max_overlap_score: number
  pairs: CollisionPairReport[]
  warnings: string[]
}

export interface SparkCardItem {
  id: string
  index?: number
  title: string
  subtitle?: string
  description: string
  tags: string[]
  hook_strength?: number
  locked?: boolean
  raw?: Record<string, unknown>
}

export interface SparkCardDrawRequest {
  channel: string
  genre: string
  tags: string[]
  seed?: number
  dimensions?: SparkDimensionKey[]
  locked?: Partial<Record<SparkDimensionKey, SparkCardItem[]>>
}

export interface SparkCardDrawResponse {
  channel: string
  genre: string
  tags: string[]
  dimensions: SparkDimensionKey[]
  grids: Partial<Record<SparkDimensionKey, SparkCardItem[]>>
}

export interface SocraticCheckItem {
  id: string
  dimension: string
  question: string
  risk_level: 'high' | 'medium' | 'low'
  convergence_advice: string
  accepted?: boolean
}

export interface EmpiricalMetrics {
  batch_summary: {
    chapter_count: number
    source_chapter_count: number
    max_chapters: number
    truncated: boolean
    total_chars: number
    avg_chars_per_chapter: number
    summary: string
  }
  golden_three_landing: {
    covered_chapters: number
    end_hook_hit_count: number
    chapters: Array<{
      chapter_num: number
      title: string
      char_count: number
      dialogue_ratio: number
      avg_sentence_length: number
      intensity_score: number
      has_end_hook: boolean
      landing_signals: string[]
      opening_snippet: string
      ending_hook_snippet: string
    }>
    summary: string
  }
  climax_cycle: {
    minor_climax_chapters: number[]
    major_climax_chapters: number[]
    minor_interval_chapters: number[]
    major_interval_chapters: number[]
    avg_minor_interval: number | null
    avg_major_interval: number | null
    baseline_mean_intensity: number
    baseline_std_intensity: number
    summary: string
  }
  golden_finger_cost_curve: {
    total_activation_hits: number
    total_cost_hits: number
    overall_cost_ratio: number
    trend: 'rising' | 'stable' | 'falling' | 'insufficient_data' | string
    points: Array<{
      chapter_num: number
      activation_hits: number
      cost_hits: number
      cost_ratio: number
      cost_intensity: number
      cost_excerpt: string
    }>
    summary: string
  }
  dialogue_and_sentence_fingerprint: {
    avg_dialogue_ratio: number
    min_dialogue_ratio: number
    max_dialogue_ratio: number
    avg_sentence_length: number
    median_sentence_length: number
    p90_sentence_length: number
    std_sentence_length: number
    short_sentence_ratio: number
    medium_sentence_ratio: number
    long_sentence_ratio: number
    sentence_count: number
    summary: string
  }
}

export type DeconstructCardCategory =
  | 'style_fingerprint'
  | 'opening_formula'
  | 'suspense_hooks'
  | 'character_frames'
  | 'payoff_beats'

export type DeconstructSampleScope = 'opening_only' | 'long_arc'

export interface DeconstructAssetCard {
  id: string
  category: DeconstructCardCategory
  title: string
  pattern: string
  evidence_chapters: number[]
  confidence_scope: DeconstructSampleScope
  suggested_slot: 'outline_rhythm' | 'prose_dialogue' | 'deslop_polish'
  style_metrics?: {
    dialogue_ratio_range?: [number, number] | null
    avg_sentence_len_range?: [number, number] | null
    paragraph_len_range?: [number, number] | null
    banned_cliches?: string[]
    max_em_dash_per_1k?: number | null
  } | null
}

export type DeconstructCardCounts = Partial<Record<DeconstructCardCategory, number>>

export interface BlueprintGenerateExtra {
  world_cards?: SparkCardItem[]
  protagonist_cards?: SparkCardItem[]
  golden_finger_cards?: SparkCardItem[]
  conflict_cards?: SparkCardItem[]
  nemesis_cards?: SparkCardItem[]
  relationship_cards?: SparkCardItem[]
  rhythm_cards?: SparkCardItem[]
  socratic_checks?: SocraticCheckItem[]
  opening_and_pacing_spec_md?: string
  style_fingerprint?: StyleFingerprintProfile
  empirical_metrics?: EmpiricalMetrics
  asset_cards?: DeconstructAssetCard[]
  card_counts?: DeconstructCardCounts
  sample_scope?: DeconstructSampleScope
  sample_scope_label?: string
  remix_summary?: string
  anti_collision_checks?: string[]
  collision_report?: CollisionReport
  element_mapping?: Record<
    string,
    {
      element: string
      label: string
      source_title: string
      source_kit_id?: string
      weight_percent: number
      is_fallback: boolean
    }
  >
}

export interface PrewritingKitSummary {
  kit_id: string
  title: string
  source_platform: string
  board_name: string
  mode?: BlueprintGenerateMode | 'ingest'
  status?: string
  book_id?: string | null
  captured_at: string
  items_count: number
  has_blueprint: boolean
  tags: string[]
}

export interface PrewritingKitDetail extends PrewritingKitSummary {
  normalized_items: MarketRankItem[]
  market_insights?: MarketInsights | null
  blueprint?: BookBlueprint | null
  extra?: BlueprintGenerateExtra | null
  pua_report?: PuaReportSummary | null
  pua_warnings?: string[]
}

export interface PrewritingPlugin {
  id: string
  plugin_key: string
  name: string
  plugin_type: 'builtin_skill' | 'webhook' | 'mcp_tool'
  description: string
  enabled: boolean
  version: string
  endpoint?: string
  manifest: Record<string, unknown>
  sandbox_verified?: boolean
  updated_at?: string
}

export interface GenerateBlueprintRequest {
  mode: BlueprintGenerateMode
  kit_id?: string
  payload: Record<string, unknown>
}

export interface GenerateBlueprintResponse {
  kit_id: string
  blueprint: BookBlueprint
  extra: BlueprintGenerateExtra
}

export interface InstantiateBookRequest {
  branch_mode: BranchMode
  title_override?: string
  author?: string
  trend_profile_id?: string | null
  platform_target?: PlatformTarget | null
}

export interface InstantiateBookResponse {
  book_id: string
  kit_id: string
  branch_mode: BranchMode
  title: string
  lore_chunks_indexed: number
  hard_constraints_count: number
  custom_style_profile?: StyleFingerprintProfile | Record<string, unknown>
  trend_profile_id?: string | null
  trend_profile_version?: number | null
}

export interface DeletePrewritingKitResponse {
  kit_id: string
  deleted: boolean
  unlinked_book_id?: string | null
  forced?: boolean
}

export interface BatchDeletePrewritingKitsResponse {
  deleted_ids: string[]
  skipped_instantiated_ids: string[]
  not_found_ids: string[]
  deleted_count: number
}

// ==================== 三级重型大纲树类型 ====================

export interface CharacterTreeNode {
  id: string
  name: string
  role: 'protagonist' | 'ally' | 'stage_antagonist' | 'final_boss' | 'mentor'
  role_label: string
  identity: string
  core_desire: string
  secret_or_flaw: string
  arc_summary: string
}

export interface FactionBondItem {
  id: string
  source: string
  target: string
  bond_type: string
  tension: string
  evolution: string
}

export interface BookOutlineL1 {
  mainline_md: string
  power_system_md: string
  core_conflict?: string
  theme_statement?: string
  anchored_gold_chapters?: number[]
  updated_at?: string
}

export interface CharacterTreeData {
  characters: CharacterTreeNode[]
  faction_bonds: FactionBondItem[]
}

export interface OutlineVolumeL2 {
  volume_num: number
  title: string
  chapter_start: number
  chapter_end: number
  core_conflict: string
  climax_design: string
  planned_loops: string[]
  status?: string
}

export interface ChapterBeat {
  beat_id: string
  order: number
  beat_type?: string
  title: string
  summary: string
  detail?: string
  word_budget: number
  emotional_turn?: string
  hook_note?: string
}

export interface OutlineChapterL3 {
  chapter_num: number
  volume_num: number
  title: string
  status: 'published' | 'draft' | 'writing' | 'planned'
  is_published?: boolean
  chapter_summary: string
  word_count?: number
  scene_type?: string
  beats: ChapterBeat[]
}

export interface ExtendOutlineResponse {
  book_id: string
  volume_num: number
  anchored_snapshot_chapter: number
  remaining_before: number
  chapter_start: number
  chapter_end: number
  generated_count: number
  summary: string
}

export interface CheckpointReportResponse {
  book_id: string
  volume_num: number
  latest_chapter_num: number
  window_size: number
  health_score: number
  overdue_loops: Array<{
    code: string
    title: string
    opened_chapter: number
    age_chapters: number
  }>
  scene_distribution: Record<string, number>
  pacing_warnings: string[]
  stage_summary: string
  persisted_to_volume: boolean
}

export interface OutlineTreeResponse {
  book_id: string
  title: string
  branch_mode: BranchMode
  custom_style_profile?: StyleFingerprintProfile | Record<string, unknown> | null
  book_outline: BookOutlineL1
  character_tree: CharacterTreeData
  volumes: OutlineVolumeL2[]
  chapters: OutlineChapterL3[]
}

export interface GenerateBookOutlineRequest {
  module: OutlineBookModule
  premise?: string
  target_chapters?: number
}

export interface GenerateVolumesRequest {
  volume_count?: number
  chapters_per_volume?: number
  premise?: string
}

export interface BatchGenerateBeatsRequest {
  chapter_start?: number
  chapter_count: number
}

export interface UpdateChapterBeatsRequest {
  beats: ChapterBeat[]
  title?: string
}

export interface CalibrateOutlineRequest {
  from_chapter?: number
  max_chapters?: number
}

export interface CalibrateOutlineResponse {
  book_id: string
  calibrated_chapters_count: number
  calibrated_chapters: number[]
  active_open_loops_linked: number
  summary: string
  chapters?: OutlineChapterL3[]
}

export interface SwitchBranchRequest {
  branch_mode: BranchMode
}

export interface SwitchBranchResponse {
  book_id: string
  previous_branch_mode: BranchMode
  branch_mode: BranchMode
  version: number
  dirty_snapshots: number
  anchored_gold_chapters: number[]
  alignment_warnings: string[]
  alignment_ok: boolean
}

// ==================== API 基础工具 ====================

function getApiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').trim()
  return raw.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')
}

async function prewritingFetch<T>(path: string, init?: RequestInit): Promise<T> {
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
    let message = rawText
    try {
      const parsed = JSON.parse(rawText) as { detail?: unknown; message?: string }
      if (typeof parsed.detail === 'string') {
        message = parsed.detail
      } else if (parsed.detail && typeof parsed.detail === 'object') {
        message = JSON.stringify(parsed.detail)
      } else if (typeof parsed.message === 'string') {
        message = parsed.message
      }
    } catch {
      // keep rawText
    }
    throw new Error(`HTTP ${res.status}${message ? `: ${message}` : ''}`)
  }
  return (await res.json()) as T
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

function nowTimeString(): string {
  return new Date().toISOString().slice(0, 16).replace('T', ' ')
}

function makeMockId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

// ==================== 响应归一化工具（兼容多形态后端结构） ====================

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {}
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v
    .map((item) => {
      if (typeof item === 'string') return item
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>
        const code = obj.code ? `[${String(obj.code)}] ` : ''
        const label = String(obj.title ?? obj.description ?? obj.name ?? obj.label ?? '')
        if (label) return `${code}${label}`
        return JSON.stringify(obj)
      }
      return String(item ?? '')
    })
    .filter(Boolean)
}

const FANQIE_PUA_START = 58344
const FANQIE_PUA_END = 58715
const FANQIE_PUA_CHARSET =
  'D在主特家军然表场4要只v和?6别还g现儿岁??此象月3出战工相o男直失世F都平文什VO将真T那当?会立些u是十张学气大爱两命全后东性通被1它乐接而感车山公了常以何可话先pi叫轻M士w着变尔快l个说少色里安花远7难师放t报认面道S?克地度I好机U民写把万同水新没书电吃像斯5为y白几日教看但第加候作上拉住有法r事应位利你声身国问马女他Y比父xAHNsX边美对所金活回意到z从j知又内因点Q三定8Rb正或夫向德听更?得告并本q过记L让打f人就者去原满体做经K走如孩cG给使物?最笑部?员等受k行一条果动光门头见往自解成处天能于名其发总母的死手入路进心来h时力多开已许d至由很界n小与Z想代么分生口再妈望次西风种带J?实情才这?E我神格长觉间年眼无不亲关结0友信下却重己老2音字m呢明之前高PB目太e9起稜她也W用方子英每理便四数期中C外样a海们任'

function containsPuaChars(input: string): boolean {
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    if (code >= 0xe000 && code <= 0xf8ff) return true
  }
  return false
}

export function decodeFanqiePuaText(input: string): string {
  if (!input) return ''
  if (!containsPuaChars(input)) return input
  const out: string[] = []
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    if (code >= FANQIE_PUA_START && code <= FANQIE_PUA_END) {
      const ch = FANQIE_PUA_CHARSET[code - FANQIE_PUA_START]
      if (ch && ch !== '?') out.push(ch)
    } else if (code < 0xe000 || code > 0xf8ff) {
      out.push(input[i])
    }
  }
  return out.join('')
}

export function extractInlineBracketTags(summaryText: string): string[] {
  const decoded = decodeFanqiePuaText(summaryText)
  if (!decoded) return []
  const bracketRegex = /【([^【】]{2,80})】|\[([^\[\]]{2,80})\]/g
  const collected: string[] = []
  let match: RegExpExecArray | null
  while ((match = bracketRegex.exec(decoded)) !== null) {
    const inner = match[1] ?? match[2] ?? ''
    if (!/[+＋/、|]/.test(inner)) continue
    const parts = inner.split(/[+＋/、|，,\s]+/)
    for (const part of parts) {
      const clean = part.trim()
      if (
        clean.length >= 2 &&
        clean.length <= 8 &&
        !/[！？。：:0-9%]/.test(clean) &&
        !/(评分|投资|刚出|压分|简介|读者|更新|欢迎|又名|选项|奖励)/.test(clean)
      ) {
        collected.push(clean)
      }
    }
  }
  return Array.from(new Set(collected)).slice(0, 8)
}

function parseChineseMetricNumber(raw: unknown, fallback: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.round(raw))
  }
  const text = String(raw ?? '').trim()
  if (!text) return fallback
  const match = text.match(/(\d+(?:\.\d+)?)\s*(亿|万|w|W|千|k|K)?/)
  if (!match) return fallback
  let val = parseFloat(match[1])
  if (!Number.isFinite(val)) return fallback
  const unit = (match[2] ?? '').toLowerCase()
  if (unit === '亿') {
    val *= 100_000_000
  } else if (unit === '万' || unit === 'w') {
    val *= 10_000
  } else if (unit === '千' || unit === 'k') {
    val *= 1_000
  }
  const rounded = Math.max(0, Math.round(val))
  return rounded > 0 ? rounded : fallback
}

function formatHeatWan(val: number): string {
  if (val >= 10000) {
    return `${(val / 10000).toFixed(1).replace(/\.0$/, '')}万`
  }
  return String(Math.max(0, Math.round(val)))
}

export function buildInsightsForRankItems(
  items: MarketRankItem[],
  sourcePlatform: string,
  boardName: string,
  focusCategory?: string
): MarketInsights {
  const normalizedAll = items.map((item) => {
    const title = decodeFanqiePuaText(item.title || '')
    const blurb = decodeFanqiePuaText(item.blurb || '')
    const genre = decodeFanqiePuaText(item.genre || '').trim() || undefined
    const inlineTags = extractInlineBracketTags(blurb)
    const rawTags = (item.tags ?? []).map((t) => decodeFanqiePuaText(t).trim()).filter(Boolean)
    const tags = Array.from(new Set([...(genre ? [genre] : []), ...rawTags, ...inlineTags]))
    return {
      ...item,
      title,
      blurb,
      genre,
      tags,
    }
  })

  const allCategoryNames = new Set(
    normalizedAll.map((it) => (it.genre || '').trim()).filter(Boolean)
  )

  const focus = focusCategory && focusCategory !== 'ALL' ? focusCategory.trim() : undefined
  const workingItems = focus
    ? normalizedAll.filter((it) => ((it.genre || '').trim() || '未分类') === focus)
    : normalizedAll
  const activeItems = workingItems.length > 0 ? workingItems : normalizedAll

  interface CatAgg {
    name: string
    items: MarketRankItem[]
    count: number
    maxHeat: number
    totalHeat: number
    subTagCounts: Map<string, number>
  }

  const catMap = new Map<string, CatAgg>()
  const globalSubTagCounts = new Map<string, number>()

  for (const item of activeItems) {
    const catKey = (item.genre || '').trim() || '未分类'
    const heat = parseChineseMetricNumber(item.heat_score, 0)
    let agg = catMap.get(catKey)
    if (!agg) {
      agg = {
        name: catKey,
        items: [],
        count: 0,
        maxHeat: 0,
        totalHeat: 0,
        subTagCounts: new Map<string, number>(),
      }
      catMap.set(catKey, agg)
    }
    agg.items.push(item)
    agg.count += 1
    agg.maxHeat = Math.max(agg.maxHeat, heat)
    agg.totalHeat += heat

    const itemTags = item.tags ?? []
    const itemSubTags = itemTags.filter((t) => t !== catKey && !allCategoryNames.has(t))
    const effectiveTags = itemSubTags.length > 0 ? itemSubTags : itemTags
    for (const tag of effectiveTags) {
      agg.subTagCounts.set(tag, (agg.subTagCounts.get(tag) ?? 0) + 1)
      if (!allCategoryNames.has(tag)) {
        globalSubTagCounts.set(tag, (globalSubTagCounts.get(tag) ?? 0) + 1)
      }
    }
  }

  const topSubTags = Array.from(globalSubTagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([tag]) => tag)

  const sortedByHeat = [...activeItems].sort(
    (a, b) => parseChineseMetricNumber(b.heat_score, 0) - parseChineseMetricNumber(a.heat_score, 0)
  )
  const topExamples = sortedByHeat
    .slice(0, 3)
    .map((it) => decodeFanqiePuaText(it.title).trim())
    .filter(Boolean)

  let summary = ''
  let hot_tracks: HotTrackInsight[] = []
  let primaryTrack = focus || '高热主赛道'
  let secondaryTag = topSubTags[0] || '反套路'
  let tertiaryTag = topSubTags[1] || '快节奏'

  if (!focus && catMap.size > 1) {
    const sortedCats = Array.from(catMap.values()).sort((a, b) => {
      if (b.maxHeat !== a.maxHeat) return b.maxHeat - a.maxHeat
      const avgDiff = b.totalHeat / Math.max(1, b.count) - a.totalHeat / Math.max(1, a.count)
      if (avgDiff !== 0) return avgDiff
      return b.count - a.count
    })

    primaryTrack = sortedCats[0].name
    secondaryTag = topSubTags[0] || sortedCats[1]?.name || '强金手指'
    tertiaryTag = topSubTags[1] || sortedCats[2]?.name || '高智商博弈'

    const topCatNames = sortedCats.slice(0, 3).map((c) => c.name).join(' / ')
    const topTagDisplay = (
      topSubTags.length > 0 ? topSubTags.slice(0, 4) : sortedCats.slice(0, 4).map((c) => c.name)
    ).join(' / ')

    summary = `已汇总分析「${sourcePlatform} · ${boardName}」全部 ${catMap.size} 个分类、共 ${activeItems.length} 本上榜作品；热度领跑分类为「${topCatNames}」，高频爆款微标签集中在「${topTagDisplay}」。`

    hot_tracks = sortedCats.slice(0, 4).map((cat) => {
      const catSubTags = Array.from(cat.subTagCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([t]) => t)
        .filter((t) => t !== cat.name)
      const tagCombo = Array.from(
        new Set([cat.name, ...catSubTags.slice(0, 4), ...topSubTags.slice(0, 2)])
      ).slice(0, 5)
      const topBook = [...cat.items].sort(
        (a, b) =>
          parseChineseMetricNumber(b.heat_score, 0) - parseChineseMetricNumber(a.heat_score, 0)
      )[0]
      const topBookHeat = topBook ? formatHeatWan(parseChineseMetricNumber(topBook.heat_score, 0)) : ''
      return {
        track: cat.name,
        heat_level: `${cat.count} 本 · 峰值 ${formatHeatWan(cat.maxHeat)}在读`,
        tag_combinations: tagCombo,
        rationale: topBook
          ? `榜首代表作《${topBook.title}》（${topBookHeat}在读），高频元素：${
              catSubTags.length > 0 ? catSubTags.slice(0, 3).join(' + ') : cat.name
            }`
          : `共 ${cat.count} 本在榜作品，具备稳定追读基本盘`,
      }
    })
  } else {
    const singleAgg = focus ? catMap.get(focus) : Array.from(catMap.values())[0]
    primaryTrack = focus || singleAgg?.name || '高热主赛道'
    const catSubTags = Array.from((singleAgg?.subTagCounts ?? globalSubTagCounts).entries())
      .sort((a, b) => b[1] - a[1])
      .map(([t]) => t)
      .filter((t) => t !== primaryTrack)

    secondaryTag = catSubTags[0] || topSubTags[0] || '强金手指'
    tertiaryTag = catSubTags[1] || topSubTags[1] || '快节奏'
    const fourthTag = catSubTags[2] || topSubTags[2] || '信息差'
    const maxHeat = singleAgg?.maxHeat ?? parseChineseMetricNumber(sortedByHeat[0]?.heat_score, 0)
    const tagSummaryList = (catSubTags.length > 0 ? catSubTags.slice(0, 4) : [primaryTrack]).join(
      ' / '
    )

    summary = `已完成「${sourcePlatform} · ${boardName}」【${primaryTrack}】赛道 ${activeItems.length} 本样本拆解，核心高频元素为「${tagSummaryList}」，提炼爆款书名/简介公式与 3 组备选脑洞。`

    hot_tracks = [
      {
        track: primaryTrack,
        heat_level: `${activeItems.length} 本 · 峰值 ${formatHeatWan(maxHeat)}在读`,
        tag_combinations:
          catSubTags.length > 0
            ? [primaryTrack, ...catSubTags.slice(0, 5)]
            : [primaryTrack, secondaryTag, tertiaryTag],
        rationale: topExamples[0]
          ? `聚焦【${primaryTrack}】共 ${activeItems.length} 本在榜样本，头部代表《${topExamples[0]}》`
          : `聚焦【${primaryTrack}】共 ${activeItems.length} 本在榜样本`,
      },
      {
        track: `微创新组合 1：${primaryTrack} + ${secondaryTag}`,
        heat_level: '上升趋势',
        tag_combinations: [primaryTrack, secondaryTag, '开篇强钩子'],
        rationale: `将「${primaryTrack}」基本盘与高频微标签「${secondaryTag}」强绑定，前 300 字见核心冲突`,
      },
      {
        track: `微创新组合 2：${primaryTrack} + ${tertiaryTag}`,
        heat_level: '高留存结构',
        tag_combinations: [primaryTrack, tertiaryTag, fourthTag],
        rationale: `用「${tertiaryTag} + ${fourthTag}」构建长线信息差与期待感，提升追读粘性`,
      },
    ]
  }

  const title_formulas: TitleBlurbFormula[] = [
    {
      formula_name: '头部书名转化结构',
      pattern: '【强身份/世界反差】+【直给金手指机制】+【即时冲突或结果钩子】',
      example:
        topExamples[0] || `在${primaryTrack}当底层，我靠「${secondaryTag}情报差」反杀豪门`,
      conversion_tip: `示例结构 A：在${primaryTrack}当底层，我靠「${secondaryTag}情报差」逆转死局；示例结构 B：${secondaryTag}降临：我能提前三分钟看见敌人底牌`,
    },
    {
      formula_name: '简介前三行留存套路',
      pattern:
        '第 1 行（处境危机） → 第 2 行（外挂兑现） → 第 3 行（爽感预期）',
      example: topExamples[1] || `开局濒临清算，我用${tertiaryTag}反控全局`,
      conversion_tip: '前三行完成身份危机 + 金手指机制直出 + 越级打脸预期，切忌纯设定说明书开局',
    },
  ]

  const reader_pain_points: ReaderPainPoint[] = [
    {
      pain_point: '反感憋屈受气超过两章才反击，要求首章见危机、次章有筹码、三章见爽感',
      emotional_payoff: '第 1 章前 1000 字落地硬冲突与即时压迫，第 2 章展示外挂首次实战收益',
      avoid_trap: '无脑圣母放过死敌导致后续反复被背刺',
    },
    {
      pain_point: `在「${primaryTrack} + ${secondaryTag}」题材中渴望主角智商在线、利益诉求清晰`,
      emotional_payoff: '用信息差与机制边界赢得博弈，配角各有算计不降智',
      avoid_trap: '金手指无任何代价限制导致战力通胀、中期失去紧张感',
    },
    {
      pain_point: '厌倦开篇大段世界观百科灌水，希望边推进事件边立设定',
      emotional_payoff: `第 3 章完成小反派清算并抬升更大的【${primaryTrack}】舞台悬念`,
      avoid_trap: '开篇超过三千字仍在回忆前世或堆砌地理名词',
    },
  ]

  const candidate_concepts = buildMultiMechanismConcepts({
    primaryTrack,
    secondaryTag,
    tertiaryTag,
    batchSeed: 0,
  })

  return {
    summary,
    hot_tracks,
    title_formulas,
    reader_pain_points,
    candidate_concepts,
  }
}

interface MechanismTemplate {
  dimension: string
  label: string
  title: (track: string, angle: string, comboLabel: string) => string
  logline: (comboLabel: string) => string
  tags: string[]
  goldenFinger: string
  openingHook: string
}

const FRONTEND_MECHANISM_POOL: MechanismTemplate[] = [
  {
    dimension: 'information_asymmetry',
    label: '信息差推演',
    title: (track, angle) => `${track}：我的情报日志每天提前刷新明日杀局（${angle}篇）`,
    logline: (combo) =>
      `切入「${combo}」，主角作为边缘人物每天子时能看到 3 条二十四小时内的隐秘事件预告，靠精准截胡与借刀布局反杀上位者。`,
    tags: ['信息差', '高智商博弈'],
    goldenFinger: '【明日密卷情报页】（每日刷新三条真实危机与机遇预告，每次改变节点消耗等量精神力）',
    openingHook: '第1章预告暴露同僚暗杀图谋→第2章反手设局截胡密藏→第3章锁定幕后大势力破绽。',
  },
  {
    dimension: 'resource_management',
    label: '资源经营',
    title: (track, angle) => `${track}：从零经营跨界供给工坊，用${angle}拿捏全局`,
    logline: (combo) =>
      `融合「${combo} + 资源经营」，主角盘活濒临破产的边缘据点，将低阶废料提纯重组为战略稀缺品并反向拿捏各方命脉。`,
    tags: ['资源经营', '势力养成'],
    goldenFinger: '【源质提纯与供给中枢】（将残破物资按比例提纯升阶，产能受限于据点版图与核心成员忠诚度）',
    openingHook: '第1章债主上门查封据点→第2章提纯急缺物资救活核心战力反杀恶霸→第3章垄断本地稀缺通道。',
  },
  {
    dimension: 'time_rewind',
    label: '时间回溯',
    title: (track, angle) => `三分钟回档：在${track}的${angle}杀局无限试错`,
    logline: (combo) =>
      `主打「${combo} + 时间回溯」，主角每次陷入绝境可触发有限时长的短时回档，在刀尖上反复校验最优解法后一击必杀。`,
    tags: ['时间回溯', '悬疑反转'],
    goldenFinger: '【三分钟沙盘回溯怀表】（致命危机或主动激活可回溯三分钟，每日限次且需稀缺源质修补时间裂痕）',
    openingHook: '第1章惨死于内鬼陷阱触发首轮回档→第2章精准反制并反抓内鬼→第3章发现更高层追杀名单。',
  },
  {
    dimension: 'rule_contract',
    label: '规则契约',
    title: (track, angle) => `${track}：等价天平契约书，靠${angle}让违约者生死自负`,
    logline: (combo) =>
      `切入「${combo} + 规则契约」，主角手持可签订强制因果契约的古老法典，借他人之手与规则漏洞反制凌驾律法之上的强敌。`,
    tags: ['规则契约', '智斗反套路'],
    goldenFinger: '【等价因果契约法典】（双方达成条件即可缔结不可违背的契约，违约方代价自动转为己方收益）',
    openingHook: '第1章被强逼签下不平等死契→第2章反利用文字漏洞合法反杀→第3章以契约网收编核心盟友。',
  },
  {
    dimension: 'entity_modification',
    label: '实体改造',
    title: (track, angle) => `${track}：我的万物重构炉把废铁改成了${angle}杀器`,
    logline: (combo) =>
      `结合「${combo} + 实体改造」，主角掌握跨界图纸推演与器物/躯体重构技术，把众人嫌弃的残次品改造成超规战力。`,
    tags: ['实体改造', '技术流'],
    goldenFinger: '【万物图纸重构熔炉】（拆解残缺器物或异化素材并重铸升阶，跨阶改造须匹配稀有催化核心）',
    openingHook: '第1章领到全队报废装备去送死→第2章当场重铸出超规杀器逆袭突围→第3章震慑各大派系。',
  },
  {
    dimension: 'spatial_anchor',
    label: '空间锚点',
    title: (track, angle) => `${track}：我有一座连接${angle}禁区的折叠避难所`,
    logline: (combo) =>
      `主打「${combo} + 空间锚点」，主角拥有可在危险现实与失落秘境间自由锚定的随身空间基地，实现跨界搬运与绝境脱身。`,
    tags: ['空间锚点', '双界穿梭'],
    goldenFinger: '【双界折跃星门钥匙】（绑定最多三个坐标并维持安全庇护空间，传送受空间乱流冷却限制）',
    openingHook: '第1章追杀绝境开启折叠空间门→第2章利用双界物资差反杀追兵→第3章建立隐秘前哨站。',
  },
]

function buildMultiMechanismConcepts(params: {
  primaryTrack: string
  secondaryTag: string
  tertiaryTag: string
  focusCombo?: string
  excludeTitles?: string[]
  avoidTropes?: string[]
  batchSeed?: number
}): CandidateConcept[] {
  const cleanedCombo = (params.focusCombo ?? '')
    .replace(/^微创新组合\s*\d*\s*[:：]\s*/, '')
    .trim()
  const comboParts = cleanedCombo
    ? cleanedCombo.split(/[+＋/×·,，|]+/).map((s) => s.trim()).filter(Boolean)
    : []

  const defaultAvoid = ['词条', '审计', '审计面板', '因果词条']
  const comboPartsLower = comboParts.map((s) => s.toLowerCase())
  const avoidList = Array.from(new Set([...defaultAvoid, ...(params.avoidTropes ?? [])]))
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t && !comboPartsLower.some((p) => p.includes(t) || t.includes(p)))

  const sanitizeScrapedTag = (raw: string | undefined, fallback: string): string => {
    const val = (raw ?? '').trim()
    if (!val) return fallback
    const low = val.toLowerCase()
    if (avoidList.some((kw) => low.includes(kw))) {
      return fallback
    }
    return val
  }

  const safePrimary = sanitizeScrapedTag(params.primaryTrack, '都市高武')
  const safeSecondary = sanitizeScrapedTag(params.secondaryTag, '高智商博弈')
  const safeTertiary = sanitizeScrapedTag(params.tertiaryTag, '快节奏')

  const effTrack = comboParts[0] || safePrimary
  const effAngle =
    comboParts[1] || (safeSecondary !== effTrack ? safeSecondary : safeTertiary) || '高智商博弈'
  const comboLabel = comboParts.length > 0 ? comboParts.join(' + ') : `${effTrack} + ${effAngle}`

  const excludeSet = new Set(
    (params.excludeTitles ?? []).map((t) => t.replace(/^《|》$/g, '').trim().toLowerCase()).filter(Boolean)
  )

  const seed = params.batchSeed ?? 0
  const n = FRONTEND_MECHANISM_POOL.length
  const ordered = Array.from({ length: n }, (_, i) => FRONTEND_MECHANISM_POOL[(seed * 3 + i) % n])
  const results: CandidateConcept[] = []

  for (let i = 0; i < ordered.length && results.length < 3; i += 1) {
    const tpl = ordered[i]
    let title = tpl.title(effTrack, effAngle, comboLabel)
    if (excludeSet.has(title.replace(/^《|》$/g, '').trim().toLowerCase())) {
      title = `${title} · 方案${seed + results.length + 1}`
    }
    const concept: CandidateConcept = {
      id: `concept_${tpl.dimension}_${seed}_${results.length + 1}`,
      mechanism_dimension: tpl.dimension,
      mechanism_label: tpl.label,
      title,
      genre: effTrack,
      tags: Array.from(new Set([...comboParts, effTrack, effAngle, ...tpl.tags])).slice(0, 4),
      logline: tpl.logline(comboLabel),
      golden_finger: tpl.goldenFinger,
      opening_hook: tpl.openingHook,
    }
    const fullText = `${concept.title} ${concept.logline} ${concept.golden_finger} ${concept.opening_hook}`.toLowerCase()
    if (avoidList.some((kw) => fullText.includes(kw))) {
      continue
    }
    results.push(concept)
  }

  return results
}

function normalizeLoadedRankItems(rawList: unknown[]): MarketRankItem[] {
  return rawList.map((entry, idx) => {
    const it = asRecord(entry)
    const hm = asRecord(it.heat_metric)
    const ex = asRecord(it.extra)
    const title = decodeFanqiePuaText(String(it.title ?? '')).trim()
    const summary = decodeFanqiePuaText(String(it.summary ?? it.blurb ?? '')).trim()
    const genre =
      decodeFanqiePuaText(
        String(ex.genre ?? it.genre ?? asStringArray(it.tags)[0] ?? '')
      ).trim() || undefined
    const author = decodeFanqiePuaText(String(ex.author ?? it.author ?? '')).trim() || undefined
    const rawTags = asStringArray(it.tags)
      .map((t) => decodeFanqiePuaText(t).trim())
      .filter(Boolean)
    const bracketTags = extractInlineBracketTags(summary)
    const tags = Array.from(new Set([...(genre ? [genre] : []), ...rawTags, ...bracketTags]))
    const heatScore =
      hm.value != null
        ? `${hm.value} ${decodeFanqiePuaText(String(hm.label ?? '在读'))}`
        : it.heat_score != null
          ? decodeFanqiePuaText(String(it.heat_score))
          : undefined

    return {
      rank: Number(it.rank ?? idx + 1) || idx + 1,
      title,
      author,
      genre,
      tags,
      status: decodeFanqiePuaText(String(ex.status ?? it.status ?? '')).trim() || undefined,
      word_count:
        typeof it.word_count === 'number' || typeof it.word_count === 'string'
          ? it.word_count
          : undefined,
      heat_score: heatScore,
      blurb: summary,
      hook: decodeFanqiePuaText(String(ex.hook ?? it.hook ?? '')).trim() || undefined,
    }
  })
}

function normalizeMarketInsights(raw: unknown): MarketInsights {
  const obj = asRecord(raw)
  const rawTracks = (obj.hot_tracks ?? obj.hot_tracks_and_tags ?? obj.tracks ?? []) as unknown[]
  let hot_tracks: HotTrackInsight[] = Array.isArray(rawTracks)
    ? rawTracks.map((item, idx) => {
        if (typeof item === 'string') {
          return { track: item, heat_level: '高热', tag_combinations: [item], rationale: '榜单高频出现' }
        }
        const r = asRecord(item)
        return {
          track: String(r.track ?? r.subgenre ?? r.name ?? `赛道 ${idx + 1}`),
          heat_level: String(r.heat_level ?? r.heat ?? r.score ?? 'S级高热'),
          tag_combinations: asStringArray(r.tag_combinations ?? r.tags ?? r.combo),
          rationale: String(r.rationale ?? r.reason ?? r.analysis ?? '榜单头部集中涌现'),
        }
      })
    : []

  const trackAndTags = asRecord(obj.track_and_tags)
  if (hot_tracks.length === 0 && Object.keys(trackAndTags).length > 0) {
    const rising = Array.isArray(trackAndTags.rising_tags)
      ? (trackAndTags.rising_tags as Array<Record<string, unknown>>).map((t) => String(t.tag ?? '')).filter(Boolean)
      : []
    const combos = asStringArray(trackAndTags.micro_innovation_combos)
    hot_tracks = [
      {
        track: String(trackAndTags.primary_track ?? '高热主赛道'),
        heat_level: `${Number(trackAndTags.sample_size ?? 10)} 本样本高热`,
        tag_combinations: rising.length > 0 ? rising : combos,
        rationale: combos.join('；') || '榜单高频标签聚集，具备微创新切入空间',
      },
      ...combos.slice(0, 2).map((combo, idx) => ({
        track: `微创新组合 ${idx + 1}`,
        heat_level: '上升趋势',
        tag_combinations: combo.split('+').map((s) => s.trim()).filter(Boolean),
        rationale: combo,
      })),
    ]
  }

  const rawFormulas = (obj.title_formulas ?? obj.title_and_blurb_formulas ?? obj.formulas ?? []) as unknown[]
  let title_formulas: TitleBlurbFormula[] = Array.isArray(rawFormulas)
    ? rawFormulas.map((item, idx) => {
        if (typeof item === 'string') {
          return { formula_name: `公式 ${idx + 1}`, pattern: item, example: '', conversion_tip: '' }
        }
        const r = asRecord(item)
        return {
          formula_name: String(r.formula_name ?? r.name ?? r.title ?? `爆款公式 ${idx + 1}`),
          pattern: String(r.pattern ?? r.template ?? r.formula ?? ''),
          example: String(r.example ?? (Array.isArray(r.examples) ? r.examples[0] ?? '' : '')),
          conversion_tip: String(r.conversion_tip ?? r.tip ?? r.blurb_formula ?? ''),
        }
      })
    : []

  const tsf = asRecord(obj.title_synopsis_formulas)
  if (title_formulas.length === 0 && Object.keys(tsf).length > 0) {
    const patterns = asStringArray(tsf.title_patterns)
    const hookLines = asStringArray(tsf.synopsis_three_line_hook)
    const examples = asStringArray(tsf.top_examples)
    title_formulas = [
      {
        formula_name: '头部书名转化结构',
        pattern: String(tsf.title_formula ?? ''),
        example: examples[0] ?? patterns[0] ?? '',
        conversion_tip: patterns.slice(0, 2).join('；'),
      },
      {
        formula_name: '简介前三行留存套路',
        pattern: hookLines.join(' → '),
        example: examples[1] ?? '',
        conversion_tip: '前三行完成身份危机 + 金手指外挂 + 反转期待',
      },
    ]
  }

  const rawPains = (obj.reader_pain_points ?? obj.reader_pain_points_and_pitfalls ?? obj.pain_points ?? []) as unknown[]
  let reader_pain_points: ReaderPainPoint[] = Array.isArray(rawPains)
    ? rawPains.map((item) => {
        if (typeof item === 'string') {
          return { pain_point: item, emotional_payoff: '强情绪兑现', avoid_trap: '避免前十章注水' }
        }
        const r = asRecord(item)
        return {
          pain_point: String(r.pain_point ?? r.emotion ?? r.point ?? ''),
          emotional_payoff: String(r.emotional_payoff ?? r.payoff ?? r.desire ?? ''),
          avoid_trap: String(r.avoid_trap ?? r.pitfall ?? r.taboo ?? ''),
        }
      })
    : []

  const rppObj = asRecord(obj.reader_pain_points)
  if (reader_pain_points.length === 0 && Object.keys(rppObj).length > 0) {
    const emo = asStringArray(rppObj.emotional_pain_points)
    const hits = asStringArray(rppObj.opening_three_chapter_must_hits)
    const traps = asStringArray(rppObj.poison_points_to_avoid)
    const maxLen = Math.max(emo.length, hits.length, traps.length)
    reader_pain_points = Array.from({ length: maxLen }, (_, idx) => ({
      pain_point: emo[idx] ?? '读者开篇期待强节奏代入',
      emotional_payoff: hits[idx] ?? '前 3 章快速兑现爽点与收益闭环',
      avoid_trap: traps[idx] ?? '严禁开篇长篇设定灌水或无脑圣母',
    }))
  }

  const rawConcepts = (
    obj.candidate_concepts ??
    obj.candidate_sparks ??
    obj.concepts ??
    obj.proposals ??
    []
  ) as unknown[]
  const candidate_concepts: CandidateConcept[] = Array.isArray(rawConcepts)
    ? rawConcepts.map((item, idx) => {
        const r = asRecord(item)
        return {
          id: String(r.id ?? `concept_${idx + 1}`),
          title: String(r.title ?? `备选脑洞 ${idx + 1}`),
          genre: String(r.genre ?? trackAndTags.primary_track ?? '都市脑洞 / 玄幻高武'),
          tags: asStringArray(r.tags ?? r.suggested_tags),
          logline: String(r.logline ?? r.core_spark ?? r.pitch ?? r.summary ?? ''),
          golden_finger: String(r.golden_finger ?? r.cheat ?? r.hook_mechanic ?? ''),
          opening_hook: String(r.opening_hook ?? r.opening_three_chapters ?? r.hook ?? ''),
          target_readers: r.target_readers ? String(r.target_readers) : undefined,
          mechanism_dimension: r.mechanism_dimension ? String(r.mechanism_dimension) : undefined,
          mechanism_label: r.mechanism_label ? String(r.mechanism_label) : undefined,
        }
      })
    : []

  return {
    summary: String(
      obj.summary ??
        obj.overview ??
        (trackAndTags.primary_track
          ? `已完成「${String(trackAndTags.source_platform ?? '')} · ${String(trackAndTags.board_name ?? '')}」${String(trackAndTags.primary_track)}赛道扫榜分析，提炼爆款书名/简介公式与 3 组备选脑洞。`
          : '已完成榜单赛道结构、书名转化公式与读者情绪爽点拆解。')
    ),
    hot_tracks,
    title_formulas,
    reader_pain_points,
    candidate_concepts,
  }
}

function normalizeBlueprint(raw: unknown): BookBlueprint {
  const r = asRecord(raw)
  const prot = asRecord(r.protagonist)
  const gfObj = asRecord(r.golden_finger)
  const gfText =
    Object.keys(gfObj).length > 0
      ? `${String(gfObj.name ?? '金手指')}：${String(gfObj.mechanism ?? '')}${gfObj.cost_or_limit ? `（代价：${String(gfObj.cost_or_limit)}）` : ''}`
      : String(prot.golden_finger ?? r.golden_finger ?? '万界契约回溯盘')

  const rawConstraints = Array.isArray(r.hard_constraints) ? r.hard_constraints : []
  const catAlias: Record<string, BlueprintHardConstraint['category']> = {
    力量体系: '力量体系',
    power_system: '力量体系',
    地理时空: '地理时空',
    geography: '地理时空',
    角色红线: '角色红线',
    character: '角色红线',
    禁忌铁律: '禁忌铁律',
    pacing: '禁忌铁律',
    world_rule: '禁忌铁律',
  }
  const hard_constraints: BlueprintHardConstraint[] = rawConstraints.map((c, idx) => {
    if (typeof c === 'string') {
      return {
        id: `hc_${idx + 1}`,
        category: '禁忌铁律',
        title: `核心红线 #${idx + 1}`,
        rule: c,
        strictness: 'hard',
      }
    }
    const co = asRecord(c)
    const rawCat = String(co.category ?? '禁忌铁律')
    const validCat: BlueprintHardConstraint['category'] = catAlias[rawCat] ?? '禁忌铁律'
    return {
      id: String(co.id ?? `hc_${idx + 1}`),
      category: validCat,
      title: String(co.title ?? `硬约束 #${idx + 1}`),
      rule: String(co.rule ?? co.description ?? ''),
      strictness: co.strictness === 'soft' ? 'soft' : 'hard',
    }
  })

  const rawProfile = asRecord(r.custom_style_profile ?? r.style_profile ?? r.style_fingerprint)
  const custom_style_profile: StyleFingerprintProfile | undefined =
    Object.keys(rawProfile).length > 0
      ? {
          avg_sentence_length: Number(rawProfile.avg_sentence_length ?? 18.5),
          verb_density: Number(rawProfile.verb_density ?? 0.24),
          dialogue_ratio: Number(rawProfile.dialogue_ratio ?? 0.36),
          narration_habit: String(rawProfile.narration_habit ?? '短句紧迫推进、动作先于心理'),
          pacing_curve: rawProfile.pacing_curve ? String(rawProfile.pacing_curve) : undefined,
          hook_density: rawProfile.hook_density ? String(rawProfile.hook_density) : undefined,
          forbidden_cliches: asStringArray(rawProfile.forbidden_cliches),
          signature_techniques: asStringArray(rawProfile.signature_techniques ?? rawProfile.tone_keywords),
        }
      : undefined

  const personaTags = asStringArray(prot.persona_tags)
  const sellingPoints = asStringArray(r.core_selling_points ?? r.selling_points)
  return {
    title: String(r.title ?? '未命名立项蓝图'),
    alt_titles: asStringArray(r.alt_titles),
    genre: String(r.genre ?? '玄幻脑洞'),
    channel: r.channel ? String(r.channel) : '男频',
    tags: asStringArray(r.tags),
    default_style_preset:
      r.default_style_preset === 'dark_mystery' || r.default_style_preset === 'classical_elegance'
        ? r.default_style_preset
        : 'fierce_action',
    target_words: Number(r.target_words ?? 1200000),
    golden_blurb: String(r.golden_blurb ?? r.synopsis ?? r.blurb ?? ''),
    logline: String(r.logline ?? r.one_sentence_pitch ?? r.opening_hook ?? ''),
    core_selling_points:
      sellingPoints.length > 0
        ? sellingPoints
        : [
            `核心金手指：${gfText}`,
            ...(r.opening_hook ? [`开篇钩子：${String(r.opening_hook)}`] : []),
          ],
    protagonist: {
      name: String(prot.name ?? '陈烬'),
      identity: String(prot.identity ?? prot.archetype ?? prot.initial_situation ?? '底层边陲守夜人'),
      personality: String(prot.personality ?? (personaTags.join('、') || '冷静果决、记仇护短')),
      golden_finger: gfText,
      core_motivation: String(prot.core_motivation ?? '查清灭门真相并登临绝顶'),
    },
    world_setting: String(r.world_setting ?? r.world_view ?? r.synopsis ?? ''),
    hard_constraints,
    opening_and_pacing_spec_md:
      r.opening_and_pacing_spec_md || r.deconstruction_norm_markdown
        ? String(r.opening_and_pacing_spec_md ?? r.deconstruction_norm_markdown)
        : undefined,
    custom_style_profile,
    opening_three_chapters: Array.isArray(r.opening_three_chapters)
      ? (r.opening_three_chapters as Array<Record<string, unknown>>).map((c, idx) => ({
          chapter_num: Number(c.chapter_num ?? idx + 1),
          title: String(c.title ?? `第${idx + 1}章`),
          hook: String(c.hook ?? ''),
          conflict: String(c.conflict ?? ''),
        }))
      : undefined,
  }
}

function normalizeOutlineTree(raw: unknown, fallbackBookId: string): OutlineTreeResponse {
  const r = asRecord(raw)
  const rawOutline = r.book_outline
  let book_outline: BookOutlineL1
  if (typeof rawOutline === 'string') {
    const sections = rawOutline.split(/\n(?=##\s)/)
    const powerPart = sections.find((s) => s.includes('战力') || s.includes('金手指')) ?? ''
    book_outline = {
      mainline_md: rawOutline,
      power_system_md: powerPart || rawOutline,
    }
  } else {
    const o = asRecord(rawOutline)
    book_outline = {
      mainline_md: String(o.mainline_md ?? o.mainline ?? o.markdown ?? o.summary ?? ''),
      power_system_md: String(o.power_system_md ?? o.power_system ?? ''),
      core_conflict: o.core_conflict ? String(o.core_conflict) : undefined,
      theme_statement: o.theme_statement ? String(o.theme_statement) : undefined,
      anchored_gold_chapters: Array.isArray(o.anchored_gold_chapters)
        ? o.anchored_gold_chapters.map(Number)
        : undefined,
      updated_at: o.updated_at ? String(o.updated_at) : undefined,
    }
  }

  const rawCharTree = r.character_tree
  const normalizeRole = (rawRole: unknown): CharacterTreeNode['role'] => {
    const s = String(rawRole ?? '').toLowerCase()
    if (s.includes('protag') || s.includes('主角')) return 'protagonist'
    if (s.includes('boss') || s.includes('终极')) return 'final_boss'
    if (s.includes('antag') || s.includes('反派')) return 'stage_antagonist'
    if (s.includes('mentor') || s.includes('师') || s.includes('引路')) return 'mentor'
    return 'ally'
  }
  const formatSecretOrFlaw = (c: Record<string, unknown>, altKey: 'flaw' | 'secret'): string => {
    const raw = c.secret_or_flaw ?? c[altKey] ?? c.traits
    if (typeof raw === 'string') return raw.trim()
    if (Array.isArray(raw)) {
      const items = asStringArray(raw).map((x) => x.trim()).filter(Boolean)
      if (items.length === 0) return ''
      // Heal legacy backend single-char split like ["记", "忆", "力", "极", "好"]
      if (items.length >= 3 && items.every((x) => x.length === 1)) {
        return items.join('')
      }
      return items.join('、')
    }
    return ''
  }
  let character_tree: CharacterTreeData
  if (Array.isArray(rawCharTree)) {
    character_tree = {
      characters: rawCharTree.map((item, idx) => {
        const c = asRecord(item)
        return {
          id: String(c.id ?? `char_${idx + 1}`),
          name: String(c.name ?? `角色 ${idx + 1}`),
          role: normalizeRole(c.role),
          role_label: String(c.role_label ?? c.role ?? '核心角色'),
          identity: String(c.identity ?? c.faction ?? ''),
          core_desire: String(c.core_desire ?? c.goal ?? c.power_tier ?? ''),
          secret_or_flaw: formatSecretOrFlaw(c, 'flaw'),
          arc_summary: String(c.arc_summary ?? c.arc ?? ''),
        }
      }),
      faction_bonds: [],
    }
  } else {
    const ct = asRecord(rawCharTree)
    const chars = Array.isArray(ct.characters) ? ct.characters : Array.isArray(ct.nodes) ? ct.nodes : []
    const bonds = Array.isArray(ct.faction_bonds)
      ? ct.faction_bonds
      : Array.isArray(ct.bonds)
        ? ct.bonds
        : Array.isArray(ct.relationships)
          ? ct.relationships
          : []
    character_tree = {
      characters: chars.map((item, idx) => {
        const c = asRecord(item)
        return {
          id: String(c.id ?? `char_${idx + 1}`),
          name: String(c.name ?? `角色 ${idx + 1}`),
          role: normalizeRole(c.role),
          role_label: String(c.role_label ?? c.tier ?? c.role ?? '核心角色'),
          identity: String(c.identity ?? c.faction ?? ''),
          core_desire: String(c.core_desire ?? c.motivation ?? c.power_tier ?? ''),
          secret_or_flaw: formatSecretOrFlaw(c, 'secret'),
          arc_summary: String(c.arc_summary ?? c.arc ?? ''),
        }
      }),
      faction_bonds: bonds.map((item, idx) => {
        const b = asRecord(item)
        return {
          id: String(b.id ?? `bond_${idx + 1}`),
          source: String(b.source ?? b.from ?? ''),
          target: String(b.target ?? b.to ?? ''),
          bond_type: String(b.bond_type ?? b.relation ?? '情感/阵营羁绊'),
          tension: String(b.tension ?? b.conflict ?? ''),
          evolution: String(b.evolution ?? b.arc ?? ''),
        }
      }),
    }
  }

  const rawVolumes = Array.isArray(r.volumes) ? r.volumes : []
  const volumes: OutlineVolumeL2[] = rawVolumes.map((item, idx) => {
    const v = asRecord(item)
    return {
      volume_num: Number(v.volume_num ?? v.order ?? idx + 1),
      title: String(v.title ?? `第${idx + 1}卷`),
      chapter_start: Number(v.chapter_start ?? idx * 30 + 1),
      chapter_end: Number(v.chapter_end ?? (idx + 1) * 30),
      core_conflict: String(v.core_conflict ?? v.summary ?? ''),
      climax_design: String(v.climax_design ?? v.climax ?? ''),
      planned_loops: asStringArray(v.planned_loops),
      status: v.status ? String(v.status) : 'active',
    }
  })

  const rawChapters = Array.isArray(r.chapters) ? r.chapters : []
  const chapters: OutlineChapterL3[] = rawChapters.map((item, idx) => {
    const ch = asRecord(item)
    const rawBeats = Array.isArray(ch.beats) ? ch.beats : []
    const beats: ChapterBeat[] = rawBeats.map((bItem, bIdx) => {
      const b = asRecord(bItem)
      return {
        beat_id: String(b.beat_id ?? b.id ?? `beat_${idx + 1}_${bIdx + 1}`),
        order: Number(b.order ?? b.beat_index ?? bIdx + 1),
        beat_type: b.beat_type ? String(b.beat_type) : undefined,
        title: String(b.title ?? b.label ?? `节拍 ${bIdx + 1}`),
        summary: String(b.summary ?? b.detail ?? b.description ?? b.content ?? ''),
        detail: b.detail ? String(b.detail) : undefined,
        word_budget: Number(b.word_budget ?? b.target_words ?? 600),
        emotional_turn: b.emotional_turn ? String(b.emotional_turn) : (b.beat_type ? String(b.beat_type) : undefined),
        hook_note: b.hook_note ? String(b.hook_note) : undefined,
      }
    })
    const chNum = Number(ch.chapter_num ?? ch.num ?? idx + 1)
    const matchedVol = volumes.find((v) => chNum >= v.chapter_start && chNum <= v.chapter_end)
    const rawStatus = String(ch.status ?? 'planned')
    const status: OutlineChapterL3['status'] =
      rawStatus === 'published' || rawStatus === 'draft' || rawStatus === 'writing'
        ? rawStatus
        : 'planned'
    const fallbackSummary = beats.map((b) => b.summary).filter(Boolean).slice(0, 2).join('；')
    return {
      chapter_num: chNum,
      volume_num: Number(ch.volume_num ?? matchedVol?.volume_num ?? 1),
      title: String(ch.title ?? `第${chNum}章`),
      status,
      is_published: Boolean(ch.is_published ?? status === 'published'),
      chapter_summary: String(ch.chapter_summary ?? ch.outline_summary ?? ch.summary ?? fallbackSummary),
      word_count: ch.word_count != null ? Number(ch.word_count) : undefined,
      scene_type: typeof ch.scene_type === 'string' ? ch.scene_type : '',
      beats,
    }
  })

  return {
    book_id: String(r.book_id ?? fallbackBookId),
    title: String(r.title ?? '当前作品'),
    branch_mode: r.branch_mode === 'B_outline_first' ? 'B_outline_first' : 'A_gold_first',
    custom_style_profile: asRecord(r.custom_style_profile),
    book_outline,
    character_tree,
    volumes,
    chapters,
  }
}

// ==================== 节拍渲染为细纲工具 ====================

export function renderBeatsToOutlineText(chapter: OutlineChapterL3): string {
  const totalBudget = chapter.beats.reduce((sum, b) => sum + (b.word_budget || 0), 0)
  const lines: string[] = [
    `【第 ${chapter.chapter_num} 章 · ${chapter.title}（三级大纲节拍注入 · 预计 ${totalBudget || 3000} 字）】`,
  ]
  if (chapter.chapter_summary.trim()) {
    lines.push(`核心章纲：${chapter.chapter_summary.trim()}`)
  }
  lines.push('')
  chapter.beats.forEach((beat, idx) => {
    lines.push(
      `${idx + 1}. [${beat.title}]（约 ${beat.word_budget} 字）${beat.summary}`
    )
    if (beat.emotional_turn) {
      lines.push(`   ↳ 情绪转折：${beat.emotional_turn}`)
    }
    if (beat.hook_note) {
      lines.push(`   ↳ 钩子/伏笔：${beat.hook_note}`)
    }
  })
  return lines.join('\n')
}

// ==================== 示例番茄男频新书榜 JSON ====================

export const SAMPLE_TOMATO_RANK_JSON = JSON.stringify(
  {
    source_platform: '番茄小说',
    board_name: '男频新书巅峰榜 TOP 10',
    captured_at: '2026-12-17',
    items: [
      {
        rank: 1,
        title: '高武：我把气血练成了词条收割机',
        author: '北岸听刀',
        genre: '高武世界 / 都市异能',
        tags: ['高武', '词条掠夺', '杀伐果断', '无女主'],
        heat_score: '98.4万在读',
        blurb: '考场被废当夜，他看见妖兽尸体上飘起金色词条【碎骨拳·圆满】，捡起即融！',
      },
      {
        rank: 2,
        title: '长生修仙：从给宗门古尸修棺开始',
        author: '青瓦寒灯',
        genre: '古典仙侠 / 苟道长生',
        tags: ['长生', '民俗诡异', '慢热反转', '系统面板'],
        heat_score: '84.1万在读',
        blurb: '每修补一口百年古棺，就能继承棺主一缕遗泽，直到他掀开祖师爷的玄铁棺……',
      },
      {
        rank: 3,
        title: '规则怪谈：我的SAN值越高，诡异越怕我',
        author: '白夜拾荒',
        genre: '灵异悬疑 / 规则怪谈',
        tags: ['规则怪谈', '智斗', '直播国运', '反套路'],
        heat_score: '79.6万在读',
        blurb: '别人靠背诵守则求生，他却把守则当漏洞说明书，逼得午夜列车长连夜改签。',
      },
      {
        rank: 4,
        title: '大明边军：我有一座跨时空军火库',
        author: '铁马冰河',
        genre: '历史架空 / 争霸种田',
        tags: ['明末', '边军崛起', '双穿', '工业克苏鲁'],
        heat_score: '72.3万在读',
        blurb: '崇祯二年九边皆崩，他提着一箱过期罐头和步枪图纸走进了大同死士营。',
      },
      {
        rank: 5,
        title: '宗门弃徒：你管这叫炼丹炉？这明明是核聚变',
        author: '玄铁重笔',
        genre: '玄幻脑洞 / 迪化搞笑',
        tags: ['玄幻脑洞', '科学修仙', '反差爽文', '群像'],
        heat_score: '68.9万在读',
        blurb: '丹峰嫌他灵根斑驳，他反手在荒山搭起磁约束灵气炉，把筑基丹按吨出货。',
      },
    ],
  },
  null,
  2
)

// ==================== 高仿真内置 Mock 数据引擎 ====================

const MOCK_INSIGHTS_DEFAULT: MarketInsights = {
  summary:
    '本期男频新书榜呈现「多元金手指机制 + 首章强屈辱反杀 + 民俗/规则/经营反差」三大流量主轴，前 3000 字内必须完成金手指可视化兑现，切忌长篇世界观科普。',
  hot_tracks: [
    {
      track: '高武都市 × 信息差反杀',
      heat_level: 'S+ 爆款主赛道',
      tag_combinations: ['高武', '信息差', '考场/宗门反转', '杀伐果断'],
      rationale: '反馈颗粒度清晰，每次靠先知情报截胡都能制造强烈心理优势，留存率高出均值 24%。',
    },
    {
      track: '中式民俗诡异 × 职业技能金手指',
      heat_level: 'S 级黑马赛道',
      tag_combinations: ['民俗修仙', '修棺/赶尸/纸扎', '苟道发育', '克系悬念'],
      rationale: '冷门古职业提供天然画面感与信息差，兼具猎奇氛围与稳健发育爽感。',
    },
    {
      track: '规则怪谈 × 反套路契约博弈',
      heat_level: 'A+ 稳定高粘性',
      tag_combinations: ['规则怪谈', '漏洞利用', '等价契约', '直播弹幕'],
      rationale: '读者审美已厌倦纯恐怖被动逃生，更偏爱主角利用规则契约反杀怪谈主宰。',
    },
  ],
  title_formulas: [
    {
      formula_name: '赛道锚定 + 反差动作型',
      pattern: '【赛道词】：从【卑微/猎奇职业】开始【逆天收益】',
      example: '《长生修仙：从给宗门古尸修棺开始》',
      conversion_tip: '书名控制在 14–18 字，冒号前锚定精准流量池，冒号后给出可脑补的强画面动作。',
    },
    {
      formula_name: '机制外显 + 极致反差型',
      pattern: '【高概念机制】：我能【跨维重构/预知杀局】，【反杀上位者】',
      example: '《三分钟情报差：在禁区杀局无限反杀》',
      conversion_tip: '简介前两行直接展示 1 次具体机制破局示例，点击率提升最显著。',
    },
    {
      formula_name: '反套路宣言 + 身份错位型',
      pattern: '你管这叫【传统设定】？这明明是【降维打击】',
      example: '《宗门弃徒：你管这叫炼丹炉？这明明是核聚变》',
      conversion_tip: '适合轻喜/脑洞赛道，首章结尾需立刻抛出旁观者震惊视角收尾。',
    },
  ],
  reader_pain_points: [
    {
      pain_point: '前 3 章铺垫过慢、憋屈感过长导致流失',
      emotional_payoff: '第 1 章内触发金手指并完成首次小反杀，第 3 章斩获越级战果',
      avoid_trap: '禁止在前 5000 字内插入超过 200 字的纯设定旁白或地图流水账。',
    },
    {
      pain_point: '反派降智、仇恨逻辑生硬引发出戏',
      emotional_payoff: '反派有真实利益链条（如名额顶替、寿元掠夺），打脸才具结构性爽感',
      avoid_trap: '避免无理由嘲讽的路人甲，反派行动必须服务于宗门/城邦的硬资源争夺。',
    },
    {
      pain_point: '中后期战力崩盘与金手指沦为摆设',
      emotional_payoff: '金手指具备清晰代价与进阶层级，随地图升级不断解锁新玩法',
      avoid_trap: '禁止无上限免费白给属性，必须绑定「代价 / 冷却 / 契约反噬」硬规则。',
    },
  ],
  candidate_concepts: [
    {
      id: 'concept_coffin_ledger',
      mechanism_dimension: 'entity_modification',
      mechanism_label: '实体改造',
      title: '民俗诡仙：我给古神修棺，顺手重塑了祂的法器',
      genre: '民俗仙侠 / 诡异悬疑',
      tags: ['民俗修仙', '修棺匠', '实体改造', '杀伐果断'],
      logline: '大荒诡雾降世，凡修仙者皆会寿尽尸变；底层守陵木匠凭一把「镇魂墨斗」，每修补一口凶棺即可剥离杂质、重铸棺内遗宝与古法阵纹。',
      golden_finger: '【镇魂墨斗】：可对破损古棺与残器进行榫卯重构赋灵，但每日需以阴沉木屑镇压自身煞气。',
      opening_hook: '师父死后头七，宗门长老强逼主角连夜钉死一口渗血的活人金棺——墨斗弹下，棺内竟传出他失踪三年的姐姐的声音。',
      target_readers: '喜爱《道诡异仙》《长生修仙》的男频高留存读者',
    },
    {
      id: 'concept_info_blade',
      mechanism_dimension: 'information_asymmetry',
      mechanism_label: '信息差推演',
      title: '高武：我的明日密卷每天提前剧透强敌破绽',
      genre: '高武都市 / 杀伐爽文',
      tags: ['高武', '信息差', '边军崛起', '快节奏'],
      logline: '灾变纪元武道倾轧，寒门少年觉醒「破妄密卷」，每夜子时可见未来 24 小时三条绝密变故与敌方功法死穴，步步截胡逆天改命。',
      golden_finger: '【破妄密卷】：预知短期危机与敌人真气运行盲点，强行改写节点需付出等量体能与冷却反噬。',
      opening_hook: '武考体测现场，权贵子弟买通考官废他经脉，他却凭昨晚密卷提前布下反制证物让对方当场身败名裂。',
      target_readers: '番茄高武/都市异能主力读者',
    },
    {
      id: 'concept_rule_contract',
      mechanism_dimension: 'rule_contract',
      mechanism_label: '规则契约',
      title: '规则怪谈：等价契约法典，违约鬼怪当场反噬',
      genre: '规则怪谈 / 智斗反套路',
      tags: ['规则怪谈', '规则契约', '反套路', '智斗'],
      logline: '当全球被卷入致命怪谈副本，唯有他携《等价因果契约法典》入局——抓准怪谈自身条款漏洞缔结反向契约，违约诡异自动抵押权柄。',
      golden_finger: '【等价因果契约法典】：双方触发条件即成强制契约，违约者代价折算为己方筹码，禁止单方强逼签字。',
      opening_hook: '午夜公交守则第 4 条写着“司机不会回头”，当无头司机猛地扭头恐吓全车人时，他亮出早已生效的违约索赔契约。',
      target_readers: '悬疑脑洞 / 轻喜反套路核心受众',
    },
  ],
}

const MOCK_SPARK_CARDS = {
  world_cards: [
    { id: 'w1', title: '灰雾民俗大荒', subtitle: '中式克系仙侠', description: '灵气被千年诡雾污染，修士越强越容易滋生“道畸”，唯有借助古器与民俗仪轨才能维持清醒。', tags: ['民俗诡异', '高辨识度', '强氛围'], hook_strength: 95 },
    { id: 'w2', title: '九重天穹浮岛', subtitle: '阶层压迫高武', description: '上三层垄断灵脉与长生药，下六层在酸雨废墟狩猎异兽，每一阶晋升都需要跨越血腥天梯。', tags: ['阶层反转', '高武', '资源争夺'], hook_strength: 91 },
    { id: 'w3', title: '大明蒸汽诡朝', subtitle: '历史架空克苏鲁', description: '永乐年间地底挖出玄铁巨炉，锦衣卫驾驭机关傀儡巡夜，皇权与不可名状古神暗中签契。', tags: ['历史脑洞', '锦衣卫', '蒸汽朋克'], hook_strength: 93 },
    { id: 'w4', title: '末日规则都市', subtitle: '现代异能怪谈', description: '午夜零点后城市地标化作规则副本，幸存者靠破解城市传说换取次日生存配额。', tags: ['规则怪谈', '都市悬疑', '智斗'], hook_strength: 89 },
    { id: 'w5', title: '万族星海擂台', subtitle: '科幻高武争霸', description: '蓝星被强行拖入星海试炼场，各文明以冷兵器与基因武道争夺宜居星域。', tags: ['星际高武', '国运', '大场面'], hook_strength: 87 },
    { id: 'w6', title: '无灵末法孤城', subtitle: '硬核求生修仙', description: '灵脉枯竭千年，仅剩七座巨城依托地火灵阵苟延残喘，城外是吞噬记忆的沙海。', tags: ['废土修仙', '硬核资源', '悬念'], hook_strength: 88 },
    { id: 'w7', title: '神明退休后的现代', subtitle: '都市反差奇幻', description: '神话诸神因信仰枯竭被迫再就业，凡人典当行悄悄回收神格碎片与过期神谕。', tags: ['都市奇幻', '典当行', '反差'], hook_strength: 86 },
    { id: 'w8', title: '剑冢纪元', subtitle: '古典热血剑修', description: '天下九州由九座太古剑冢镇压，剑修养剑即养命，断剑则人亡，剑气可斩因果。', tags: ['剑修', '古典热血', '群像'], hook_strength: 90 },
    { id: 'w9', title: '书界窃文录', subtitle: '东方志怪智斗', description: '凡人写就的志怪小说会在子夜具现成真，捉笔人以朱砂改字重写妖邪命运。', tags: ['志怪', '改字成真', '强创意'], hook_strength: 92 },
    { id: 'w10', title: '朱墙暗阁密档', subtitle: '古风朝堂权谋', description: '盛世皇城之下暗设三司密档，一纸婚书牵动半朝兵权更迭与廿年旧案。', tags: ['古风权谋', '宅斗宫斗', '强强联手'], hook_strength: 91 },
    { id: 'w11', title: '时空邮局回廊', subtitle: '悬疑时间循环', description: '凌晨四点零四分开启的复古邮局，能把信件寄给十年前或平行世界的自己。', tags: ['时空循环', '悬疑烧脑', '规则博弈'], hook_strength: 90 },
    { id: 'w12', title: '药谷毒经天下', subtitle: '医道江湖博弈', description: '疫病与蛊毒割据九州诸国，一剂千金方足以令边境大军停戈易帜。', tags: ['医毒双绝', '女强', '江湖权谋'], hook_strength: 89 },
    { id: 'w13', title: '万海浮岛舰队', subtitle: '蒸汽奇幻航海', description: '大陆沉没后的无尽雾海之上，浮空城邦靠捕获巨兽结晶与失落海图维持航行。', tags: ['蒸汽奇幻', '冒险种田', '势力争霸'], hook_strength: 88 },
    { id: 'w14', title: '宗门仙朝税赋', subtitle: '反套路宗门经营', description: '修仙界全面进入功德绩效时代，散修连呼吸灵气都要缴税，破产宗门危在旦夕。', tags: ['凡人流', '宗门经营', '反套路'], hook_strength: 90 },
    { id: 'w15', title: '双界当铺商路', subtitle: '跨界倒爷致富', description: '老旧当铺后门直通高武王朝，一袋精盐可换百年淬体宝药与失传古卷。', tags: ['双穿门', '信息差', '经营流'], hook_strength: 89 },
  ] as SparkCardItem[],
  protagonist_cards: [
    { id: 'p1', title: '守陵断指木匠', subtitle: '沈砚 · 沉稳狠辣', description: '出身低微的棺材铺学徒，通晓机关榫卯与丧葬禁忌，表面唯唯诺诺，遇杀局毫不留活口。', tags: ['底层逆袭', '智商在线', '反差狠人'], hook_strength: 96 },
    { id: 'p2', title: '被顶替状元的边卒', subtitle: '顾长夜 · 铁血记仇', description: '本是武院第一却遭权贵构陷发配死士营，习惯用最省力的杀招解决最嚣张的敌人。', tags: ['复仇主线', '杀伐果断', '铁血'], hook_strength: 93 },
    { id: 'p3', title: '怪谈规则拆解师', subtitle: '周执 · 毒舌冷静', description: '极度守序的细节控，把一切不可名状之物都当成违章条款来反向拆解。', tags: ['反套路', '冷静智斗', '高人设记忆点'], hook_strength: 92 },
    { id: 'p4', title: '假冒魔教圣子的卧底', subtitle: '陆沉 · 步步惊心', description: '正道派入魔宗的暗子，偏偏魔宗长老全员误认他是绝世魔胎，被迫一路演成魔尊。', tags: ['迪化', '双重身份', '强张力'], hook_strength: 94 },
    { id: 'p5', title: '寿元仅剩三月的剑奴', subtitle: '林烬 · 向死而生', description: '身中寒毒注定早夭，因毫无退路反而炼成世间最决绝的搏命剑意。', tags: ['倒计时压迫', '燃向', '宿命感'], hook_strength: 90 },
    { id: 'p6', title: '旧书摊瞎眼说书人', subtitle: '白青衫 · 洞察人心', description: '双目失明却能听见人心善恶与气运流动，擅长布局借刀杀人。', tags: ['幕后布局', '残缺美学', '悬疑'], hook_strength: 89 },
    { id: 'p7', title: '废丹房烧火杂役', subtitle: '陈默 · 苟道老六', description: '从不主动出风头，却把宗门废弃残渣提纯成绝世底牌，关键时刻一鸣惊人。', tags: ['苟道', '扮猪吃虎', '爽感稳'], hook_strength: 91 },
    { id: 'p8', title: '验尸房法医穿越者', subtitle: '许微之 · 专业碾压', description: '以现代法医与刑侦思维勘破仙侠诡案，用解剖刀对抗邪祟。', tags: ['专业流', '探案', '强逻辑'], hook_strength: 88 },
    { id: 'p9', title: '欠债三万灵石的宗主', subtitle: '宋不归 · 痞气护短', description: '接手濒临破产的破落仙门，靠坑蒙拐骗加铁血护犊把废柴弟子带成天下第一宗。', tags: ['宗门经营', '护短', '群像'], hook_strength: 90 },
    { id: 'p10', title: '重生护族的嫡女幕僚', subtitle: '沈清晏 · 笑面藏锋', description: '一睁眼回到被诬陷退婚前夜，把世家利益与人心算计精确到毫厘。', tags: ['重生布局', '古风权谋', '信息差'], hook_strength: 93 },
    { id: 'p11', title: '破产妖怪当铺新店主', subtitle: '姜岁晚 · 财迷护短', description: '接手负债累累的神秘当铺，在奇葩客户间收割珍宝与三界核心线报。', tags: ['轻松治愈', '经营流', '都市奇幻'], hook_strength: 89 },
    { id: 'p12', title: '农学院穿书逃荒姑娘', subtitle: '苏棠 · 实干基建', description: '遇荒地先测土质、遇蛮族先画防线，带全村流民在边疆筑起钢铁堡垒。', tags: ['种田基建', '女强', '爽感稳'], hook_strength: 91 },
    { id: 'p13', title: '退婚夜反签契约的医毒传人', subtitle: '林昭 · 绝不内耗', description: '嘴毒心稳，先救重伤大人物再收十倍筹码，医毒双绝反杀旧门阀。', tags: ['爽文大女主', '强强联手', '医毒双绝'], hook_strength: 92 },
    { id: 'p14', title: '预见三日分支的侧写师', subtitle: '楚辞 · 冷静破局', description: '能看穿搭档与嫌犯未来三天的命运死线，借微小变量撬动连环奇案。', tags: ['悬疑推理', '信息差', '智斗'], hook_strength: 90 },
    { id: 'p15', title: '捡战利品的边军斥候', subtitle: '周烬 · 狠辣求生', description: '退路被监军截断却反端敌营粮仓，用实打实军功砸碎门阀世袭壁垒。', tags: ['铁血军旅', '杀伐果断', '草根逆袭'], hook_strength: 91 },
  ] as SparkCardItem[],
  golden_finger_cards: [
    { id: 'g1', title: '镇魂墨斗 · 榫卯赋灵', subtitle: '封镇凶棺重构本命器', description: '对破损凶棺与古兵进行榫卯重构与镇魂封缄，使其蜕变为附带奇诡特性的本命重宝，但需以阴沉木镇压煞气。', tags: ['实体改造', '代价清晰', '长线可进阶'], hook_strength: 97 },
    { id: 'g2', title: '赤瞳标尺 · 弱点焊死', subtitle: '透视破绽一击必杀', description: '将敌人 0.1 秒的动作瑕疵锁定为永久破绽，击中即触发真实伤害并掠夺部分修为。', tags: ['战斗爽感', '画面感强', '越级反杀'], hook_strength: 94 },
    { id: 'g3', title: '因果典当账本', subtitle: '等价置换万物宿命', description: '可向活人或古尸收购寿命、技艺、霉运乃至杀机，放贷收取高额修为复利。', tags: ['交易流', '强剧情驱动', '高延展'], hook_strength: 93 },
    { id: 'g4', title: '三息回档铜钱', subtitle: '实战局部时间回溯', description: '消耗气血抛掷古钱，将局部战局回溯三息，在生死瞬间预判所有杀招。', tags: ['高智商战斗', '强紧张感', '时间回溯'], hook_strength: 92 },
    { id: 'g5', title: '万法拆解工作台', subtitle: '工业化魔改功法', description: '将残缺秘籍拆解为底层符文模块，自由拼装出无副作用的高效流水线法器。', tags: ['种田魔改', '残篇推演', '爽点密'], hook_strength: 90 },
    { id: 'g6', title: '等价因果契约法典', subtitle: '规则漏洞强制反制', description: '只要证明敌方违背当前领域/誓言条款，即可冻结其神通并收缴核心法宝筹码。', tags: ['规则契约', '反套路', '爽点独特'], hook_strength: 91 },
    { id: 'g7', title: '百世模拟残镜', subtitle: '推演分支规避死局', description: '每月可消耗灵髓开启一次未来推演，带回关键情报或一项临死前领悟的武意。', tags: ['沙盘模拟', '防翻车', '稳健'], hook_strength: 89 },
    { id: 'g8', title: '情绪共振星盘', subtitle: '敌意折服化作顿悟', description: '收集对手震惊、敬畏与懊悔的情绪波动，转化为顿悟火种与保命底牌，需不断挑战更高舞台。', tags: ['热血打脸', '情绪变现', '节奏快'], hook_strength: 91 },
    { id: 'g9', title: '山海图鉴 · 异兽驯养', subtitle: '收容畸变凶兽', description: '用血契收服被世人恐惧的诡异异兽，解锁跨物种羁绊与合击技。', tags: ['山海御兽', '收集癖', '萌猛反差'], hook_strength: 88 },
    { id: 'g10', title: '跨界信息差情报卷', subtitle: '每日剧透机缘坐标', description: '每日刷新三条高价值先知线报，标记宝物坐标与竞争者死穴，截胡必引原主反扑。', tags: ['信息差推演', '截胡爽感', '快节奏'], hook_strength: 94 },
    { id: 'g11', title: '万物熟练度破限炉', subtitle: '肝满技艺强制质变', description: '将功法武技火候具象为可突破瓶颈，每次满级破限必须经历高烈度实战方能蜕变。', tags: ['技艺破限', '稳健发育', '热血成长'], hook_strength: 92 },
    { id: 'g12', title: '家族气运共鸣族谱', subtitle: '族人崛起反哺家主', description: '族人每破境立功皆反哺底蕴，但族人陨落亦会气运反噬，逼迫主角严控全族风险。', tags: ['资源经营', '家族群像', '长线稳健'], hook_strength: 90 },
    { id: 'g13', title: '双界时空行囊', subtitle: '跨界搬运与灵田温养', description: '随身静滞空间支持两界物资调拨并加速灵植成熟，活物禁入且超重锁定传送。', tags: ['空间锚点', '基建囤货', '双穿门'], hook_strength: 89 },
    { id: 'g14', title: '旧物回响鉴真瞳', subtitle: '触物重现最后三息', description: '轻触旧物遗痕即可回放现场最后三息声影，深挖幕后凶手与千年秘辛。', tags: ['遗音共鸣', '悬疑探案', '细节流'], hook_strength: 91 },
    { id: 'g15', title: '灵材提纯坩埚', subtitle: '废渣重炼极品丹器', description: '剥离废丹劣矿中的杂质重写稳定配比，极低成本产出稀缺精品却受制于火候与黑市风声。', tags: ['丹器重构', '性价比流', '技术革新'], hook_strength: 88 },
  ] as SparkCardItem[],
}

function stableHashInt(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

const MOCK_EXTRA_SPARK_POOLS: Record<
  'conflict' | 'nemesis' | 'relationship' | 'rhythm',
  SparkCardItem[]
> = {
  conflict: [
    { id: 'cf1', title: '三十日债务清算倒计时', subtitle: '逾期以血脉/祖产抵债', description: '宗门或豪门借高利灵贷强吞底层资产，前 30 章拆穿账目并在公审当场反杀幕后债主。', tags: ['倒计时压迫', '阶层反转', '快节奏'], hook_strength: 95 },
    { id: 'cf2', title: '名额顶替与公开清算', subtitle: '大考现场当众翻案', description: '拼命赢下的晋升名额被权贵子弟暗箱顶替反遭灭口，黑马杀回终榜让幕后考官身败名裂。', tags: ['打脸复仇', '公开处刑', '杀伐果断'], hook_strength: 94 },
    { id: 'cf3', title: '禁物内藏亲人旧物', subtitle: '寻亲线牵出庞大秘祭阴谋', description: '日常差事意外发现失踪多年的至亲与大势力活祭案绑定，伪装潜入截获核心密档。', tags: ['悬疑主线', '寻亲复仇', '民俗诡异'], hook_strength: 93 },
    { id: 'cf4', title: '三年后屠城劫数预警', subtitle: '提前截胡机缘改写终局', description: '凭借先知或重生提前知晓城邦覆灭节点，抢在仇敌之前掌控关键粮道与秘境班底。', tags: ['重生布局', '权谋经营', '信息差'], hook_strength: 92 },
    { id: 'cf5', title: '婚约背后牵动半朝兵权', subtitle: '退婚局里反客为主', description: '一纸羞辱退婚诏书实为世家夺兵符棋局，当众拆穿栽赃毒计并拿捏权贵软肋。', tags: ['古风权谋', '大女主', '强强博弈'], hook_strength: 92 },
    { id: 'cf6', title: '怪谈规则异变失控危机', subtitle: '卡漏洞反制幕后主宰', description: '城市怪谈条款突然自行篡改，连破三场高危规则杀局夺取局部规则改写权。', tags: ['规则怪谈', '智斗求生', '悬疑反转'], hook_strength: 91 },
    { id: 'cf7', title: '破产宗门百日复兴赌约', subtitle: '降维工艺打穿行业垄断', description: '濒临查封拍卖的破落宗门/商号百日对赌扭亏为盈，凭独家工艺撕开老牌盟会封锁。', tags: ['经营基建', '技术革新', '爽感稳'], hook_strength: 90 },
    { id: 'cf8', title: '被误认绝世大能的骑虎难下局', subtitle: '边演戏边将虚名炼成真底牌', description: '阴差阳错顶替高危身份，全势力坚信他深不可测，借敌人内讧立威稳住七大长老。', tags: ['迪化反差', '悬疑喜剧', '反套路'], hook_strength: 91 },
    { id: 'cf9', title: '两界走私引发双重追缉', subtitle: '在两界夹缝建独立武装', description: '跨界倒卖暴利惊动现实隐秘局与异界皇室暗卫，借异界秘药与现代科技双向破局。', tags: ['双穿门', '跨界倒爷', '信息差'], hook_strength: 89 },
    { id: 'cf10', title: '全城疫毒与秘方垄断战', subtitle: '低成本解药击穿药霸垄断', description: '奇诡瘟疫席卷边城，世家医馆趁火打劫，自研解药救城并揪出背后投毒内鬼。', tags: ['医毒双绝', '江湖权谋', '护短救世'], hook_strength: 90 },
    { id: 'cf11', title: '被抹去七天记忆的身份迷局', subtitle: '在执法与黑手围剿中拼出真相', description: '苏醒于案发现场却被全员认定叛变，顺着随身遗物反杀栽赃自己的顶头上司。', tags: ['悬疑推理', '记忆迷局', '高能反转'], hook_strength: 91 },
  ],
  nemesis: [
    { id: 'nm1', title: '笑面藏刀的执法堂副座', subtitle: '严墨川 · 权力合规压迫', description: '手握刑罚与名额生杀大权，掌握主角出身黑档与亲人线索，屡次借公差设死局。', tags: ['权力压迫', '老谋深算', '高阶反派'], hook_strength: 95 },
    { id: 'nm2', title: '顶替功勋的世家天骄', subtitle: '赵景珩 · 宿命打脸靶心', description: '表面光风霁月实则暗养死士清扫知情者，夺走本属主角的秘境名额与剑骨。', tags: ['宿命对立', '打脸靶心', '世家垄断'], hook_strength: 94 },
    { id: 'nm3', title: '以天下为棋的摄政皇叔', subtitle: '谢沉舟 · 顶级权谋压制', description: '兵权在握洞悉人心，握有主角家族旧案铁证，每步退让都藏着更毒后手。', tags: ['顶级权谋', '智商压制', '强强对峙'], hook_strength: 93 },
    { id: 'nm4', title: '操控规则漏洞的诡市司主', subtitle: '鬼面司主 · 幕后执掌者', description: '从不亲自现身却能篡改局部规则条款，在主角首次激活底牌时便盯上这枚稀有猎物。', tags: ['幕后黑手', '规则怪谈', '压迫感'], hook_strength: 92 },
    { id: 'nm5', title: '高利贷仙门财阀长老', subtitle: '陆伯庸 · 资本断供绞杀', description: '用灵脉抵押与专利封锁绞杀新兴势力，手握逾期借据随时带队强拍资产。', tags: ['资本压迫', '商战博弈', '利益链条'], hook_strength: 91 },
    { id: 'nm6', title: '伪装温婉的嫡系白莲表姐', subtitle: '沈玉琅 · 舆论与后宅构陷', description: '把毒计包装成苦情戏，前世联手外人将主角推入绝境，今生仍占先手名分。', tags: ['宅斗交锋', '舆论反杀', '前世宿怨'], hook_strength: 90 },
    { id: 'nm7', title: '克扣军饷的铁面监军', subtitle: '裴岳 · 借敌刀杀人', description: '掌控粮道与军功核验，截断主角先锋队退路并污蔑通敌，逼主角两军夹击下杀出血路。', tags: ['铁血冲突', '军旅权谋', '杀伐果断'], hook_strength: 91 },
    { id: 'nm8', title: '复刻记忆的零号收容体', subtitle: '镜渊 · 进化型宿敌', description: '窃取主角失落七天记忆碎片，以熟人面孔现身试探，每次逃脱都会进化抗性。', tags: ['科幻惊悚', '进化宿敌', '悬疑拉满'], hook_strength: 92 },
    { id: 'nm9', title: '活人炼丹的伪善医道泰斗', subtitle: '曲无涯 · 灭门幕后真凶', description: '表面受万人敬仰暗地以疫病试药收割生机，对主角身怀秘术志在必得。', tags: ['伪善反派', '医毒对决', '深仇大恨'], hook_strength: 90 },
    { id: 'nm10', title: '绝对秩序铁血仲裁者', subtitle: '司徒明 · 理念猫鼠博弈', description: '笃信超纲外挂必毁世界，持有追踪异常因果波动的秘宝，主角一越界便如影随形。', tags: ['理念碰撞', '猫鼠博弈', '高张力'], hook_strength: 91 },
    { id: 'nm11', title: '千年血契古妖之主', subtitle: '青璃 · 百年索债终极BOSS', description: '善以人心贪念立契，与主角祖上留有百年未了血债，每逢月圆派妖众上门索命。', tags: ['民俗妖邪', '百年宿债', '终极BOSS'], hook_strength: 89 },
  ],
  relationship: [
    { id: 'rl1', title: '各怀鬼胎的契约盟友', subtitle: '防备试探 → 绝境托付后背', description: '双强利益绑定，人前默契联手掀翻政敌，人后互相试探底牌绝不轻易交心。', tags: ['强强联手', '利益同盟', '极限拉扯'], hook_strength: 95 },
    { id: 'rl2', title: '猫鼠博弈的宿敌搭档', subtitle: '步步设套 → 联手掀翻幕后黑手', description: '立场天然对立却在连环诡案里被迫共享线索，彼此都是唯一跟得上对方思路的人。', tags: ['相爱相杀', '双商在线', '悬疑张力'], hook_strength: 94 },
    { id: 'rl3', title: '前世错付今生反转的权臣旧识', subtitle: '疏离搞事业 → 势均力敌重盟', description: '今生主角冷静抽身专注破局，反倒引得前世错位的权臣步步追随暗中护航。', tags: ['重生拉扯', '古风权谋', '克制深情'], hook_strength: 93 },
    { id: 'rl4', title: '毒舌互怼的过命副手', subtitle: '临时拼团 → 不可替代生死搭档', description: '嘴上互相嫌弃算账分明，真到生死关头第一时间替对方挡刀兜底。', tags: ['轻松互怼', '护短', '群像化学反应'], hook_strength: 91 },
    { id: 'rl5', title: '假戏真做的身份掩护线', subtitle: '立规矩演戏 → 假契约成真靠山', description: '为混入核心势力假扮未婚夫妻/师徒，任何破绽都会双双暴露，高危环境催化信任。', tags: ['双重身份', '契约搭档', '高危张力'], hook_strength: 92 },
    { id: 'rl6', title: '失势皇子与市井野心家', subtitle: '互相利用 → 共渡围城重写规矩', description: '一个有正统名分缺银缺人，一个寒门精算破局，暗签共治契约打破门阀。', tags: ['古风双强', '阶层反差', '事业共振'], hook_strength: 92 },
    { id: 'rl7', title: '亦师亦友的神秘幕后引路人', subtitle: '等价交易 → 揭开身世平起平坐', description: '身份成谜的残魂/旧阁主只给点拨不白送战力，既是恩师又暗藏未知图谋。', tags: ['悬念羁绊', '师徒博弈', '长线伏笔'], hook_strength: 90 },
    { id: 'rl8', title: '高冷护短的财阀/宗门靠山', subtitle: '冷眼旁观 → 公开站台撑腰', description: '对旁人按规矩冷酷无情，唯独在主角遇险时屡屡用硬核资源交易掩饰护短。', tags: ['反差萌', '护短撑腰', '双向奔赴'], hook_strength: 91 },
    { id: 'rl9', title: '草根奇兵创业班底', subtitle: '乌合之众 → 各自独当一面', description: '落魄账房、退伍斥候与怪脾气炼器师因主角聚成奇兵，外敌围剿下淬成铁板一块。', tags: ['群像养成', '草根逆袭', '热血羁绊'], hook_strength: 90 },
    { id: 'rl10', title: '死对头阵营的双向卧底', subtitle: '互握把柄 → 联合倒卖情报翻盘', description: '两人潜伏对方阵营却在联络点撞个正着，被迫结成情报黑市把两边蠢上司耍团团转。', tags: ['双向卧底', '喜剧张力', '反套路'], hook_strength: 92 },
    { id: 'rl11', title: '失忆搭档与沉默守护旧友', subtitle: '戒备试探 → 拼合旧日真相', description: '主角遗忘关键七天，身边最沉默的搭档却背负两人共同秘密，每次恢复记忆皆是反转。', tags: ['记忆悬疑', '深埋羁绊', '高能反转'], hook_strength: 90 },
  ],
  rhythm: [
    { id: 'rh1', title: '三章一个小反杀 · 极速打脸流', subtitle: '每 1500 字微爽点 / 每 3 章闭环', description: '第1章抛死局与屈辱 → 第2章亮底牌抓漏洞 → 第3章当众反杀收战利品并抛更大悬念。', tags: ['极速节奏', '打脸爽感', '高留存'], hook_strength: 95 },
    { id: 'rh2', title: '长线铺垫总清算 · 权谋反转流', subtitle: '每章信息差微钩 / 每 10 章大翻盘', description: '前 5 章暗中落子藏拙 → 中段借刀引发内耗 → 卷末多线伏笔齐炸一举翻盘。', tags: ['权谋反转', '智商在线', '草蛇灰线'], hook_strength: 93 },
    { id: 'rh3', title: '阶梯量化突破 · 升级成长流', subtitle: '每 2–3 章成长反馈 / 每 15 章跨阶', description: '明确下一档资源缺口 → 高危实战兑现外挂 → 破境质变立威解锁新地图。', tags: ['稳健升级', '量化正反馈', '热血成长'], hook_strength: 92 },
    { id: 'rh4', title: '资产翻倍扩张 · 种田基建经营流', subtitle: '每 3 章资产/势力扩张节点', description: '接手烂摊子识别痛点 → 降维技术试产爆单 → 击退垄断打压扩充版图。', tags: ['经营基建', '资产翻倍', '强安全感'], hook_strength: 91 },
    { id: 'rh5', title: '一案套一案 · 单元悬疑解谜流', subtitle: '每 5–8 章完结高能单元案', description: '诡异现场入局 → 抽丝剥茧排除伪线索 → 反常识真相揭晓引出主线大阴谋。', tags: ['单元探案', '悬疑烧脑', '强钩子'], hook_strength: 92 },
    { id: 'rh6', title: '旁观者震惊视角 · 迪化反差轻喜流', subtitle: '每章至少 1 次错位反差笑点', description: '主角按常识做小事 → 各路大佬过度脑补惊为天人 → 误打误撞收割巨额红利。', tags: ['迪化搞笑', '反差爽文', '轻松减压'], hook_strength: 90 },
    { id: 'rh7', title: '生死倒计时 · 规则博弈求生流', subtitle: '每 4 章一次反客为主规则反杀', description: '亮明致命规则条款 → 路人触雷立威 → 主角反向卡规则漏洞反杀怪谈主宰。', tags: ['规则博弈', '高危紧张感', '反客为主'], hook_strength: 92 },
    { id: 'rh8', title: '先抑后扬 · 事业情感双线博弈流', subtitle: '每 2 章事业爽点与情感张力交错', description: '事业交锋中暗藏私下试探 → 绝境并肩催化信任裂变 → 关键节点情绪爆发逆转局势。', tags: ['情感拉扯', '双线推进', '高粘性'], hook_strength: 93 },
    { id: 'rh9', title: '底牌叠满再掀桌 · 稳健苟道流', subtitle: '每 8 章一次压倒性底牌碾压', description: '人前低调蛰伏避锋芒 → 暗中刷满底牌与退路 → 敌人自以为稳赢时雷霆秒杀。', tags: ['苟道发育', '扮猪吃虎', '安全感拉满'], hook_strength: 91 },
    { id: 'rh10', title: '跨界差价暴击 · 双穿倒爷流', subtitle: '每 2–3 章双线交替套利爽点', description: '现实低价筹备奇货 → 异界降维换取稀世秘宝 → 两界实力与财富双向滚雪球。', tags: ['双穿倒爷', '信息差套利', '双线爽感'], hook_strength: 90 },
    { id: 'rh11', title: '群像接力高燃 · 多视角群像流', subtitle: '每 4 章伙伴高光 / 每卷全员合战', description: '主角定战略框架 → 核心伙伴分线大放异彩 → 决战时刻全员集结逆转绝境。', tags: ['群像高燃', '人物立体', '大场面'], hook_strength: 89 },
  ],
}

function mergeMockLockedAndCandidates(
  lockedCards: SparkCardItem[] | undefined,
  candidates: SparkCardItem[],
  prefix: string
): SparkCardItem[] {
  const slots: Array<SparkCardItem | null> = Array(9).fill(null)
  const seenTitles = new Set<string>()
  const unplaced: SparkCardItem[] = []

  for (const card of lockedCards ?? []) {
    const title = card.title.trim()
    if (!title || seenTitles.has(title)) continue
    const cloned: SparkCardItem = { ...card, locked: true }
    if (typeof card.index === 'number' && card.index >= 0 && card.index < 9 && !slots[card.index]) {
      slots[card.index] = { ...cloned, index: card.index }
      seenTitles.add(title)
    } else {
      unplaced.push(cloned)
      seenTitles.add(title)
    }
  }
  for (const card of unplaced) {
    const freeIdx = slots.findIndex((s) => s === null)
    if (freeIdx >= 0) slots[freeIdx] = { ...card, index: freeIdx }
  }
  let candIdx = 0
  for (let i = 0; i < 9; i += 1) {
    if (slots[i]) continue
    while (candIdx < candidates.length && seenTitles.has(candidates[candIdx].title.trim())) {
      candIdx += 1
    }
    if (candIdx < candidates.length) {
      const c = candidates[candIdx]
      candIdx += 1
      seenTitles.add(c.title.trim())
      slots[i] = { ...c, id: `${prefix}_${i + 1}`, index: i, locked: false }
    }
  }
  return slots.filter((s): s is SparkCardItem => s !== null).slice(0, 9)
}

function buildDynamicSparkCards(params: {
  channel: string
  genre: string
  tags: string[]
  seed?: number
  dimensions?: SparkDimensionKey[]
  locked?: Partial<Record<SparkDimensionKey, SparkCardItem[]>>
}): {
  dimensions: SparkDimensionKey[]
  grids: Partial<Record<SparkDimensionKey, SparkCardItem[]>>
} {
  const avoid = ['词条', '词条剥离', '因果词条', '审计面板', '违规审计']
  const effChannel = params.channel.trim() || '男频'
  const effGenre = params.genre.trim() || '都市高武'
  const cleanTags = Array.from(
    new Set(
      params.tags
        .map((t) => t.trim())
        .filter((t) => t && !avoid.some((kw) => t.toLowerCase().includes(kw)))
    )
  )
  const finalTags = cleanTags.length > 0 ? cleanTags : [effGenre, '高智商博弈', '快节奏']
  const seed = Number.isFinite(params.seed) ? Number(params.seed) : 1
  const requestedDims =
    params.dimensions && params.dimensions.length > 0
      ? params.dimensions
      : defaultSparkDimensionsForChannel(effChannel)
  const activeDims = Array.from(
    new Set<SparkDimensionKey>(['world', 'protagonist', 'golden_finger', ...requestedDims])
  ).slice(0, 6)

  const rankPool = (items: SparkCardItem[], salt: string): SparkCardItem[] => {
    const scored = items.map((card) => {
      const hay = `${card.title} ${card.subtitle ?? ''} ${card.description} ${card.tags.join(' ')}`.toLowerCase()
      let rel = 0
      if (effChannel.includes('女') && /(女强|权谋|宅斗|重生|医毒|典当|治愈|情感|双强|婚约)/.test(hay)) rel += 3
      if (effChannel.includes('男') && /(高武|剑|边军|苟道|宗门|规则|仙侠|穿越|打脸|升级)/.test(hay)) rel += 2
      for (const token of `${effGenre} ${finalTags.join(' ')}`.split(/[/、，,\s·|+]+/)) {
        const tok = token.trim().toLowerCase()
        if (tok.length >= 2 && hay.includes(tok)) rel += 4
      }
      const jitter = (stableHashInt(`${effChannel}|${effGenre}|${finalTags.join(',')}|${seed}|${salt}|${card.id}`) % 1000) / 1000
      return { card, score: rel * 0.45 + jitter * 2.5 }
    })
    scored.sort((a, b) => b.score - a.score)
    return scored.map((s) => s.card)
  }

  const grids: Partial<Record<SparkDimensionKey, SparkCardItem[]>> = {}

  const worldCands = rankPool(MOCK_SPARK_CARDS.world_cards, 'w').map((c, idx) => ({
    ...c,
    id: `world_${idx + 1}`,
    index: idx,
    description: `[${effChannel} · ${effGenre}] 聚焦「${finalTags[idx % finalTags.length]}」冲突：${c.description}`,
    tags: Array.from(new Set([...finalTags.slice(0, 2), effGenre, ...c.tags])).slice(0, 4),
  }))
  grids.world = mergeMockLockedAndCandidates(params.locked?.world, worldCands, 'world')

  const protCands = rankPool(MOCK_SPARK_CARDS.protagonist_cards, 'p').map((c, idx) => ({
    ...c,
    id: `protag_${idx + 1}`,
    index: idx,
    description: `适配${effChannel}「${effGenre}」与「${finalTags[(idx + 1) % finalTags.length]}」期待：${c.description}`,
    tags: Array.from(new Set([...finalTags.slice(0, 2), ...c.tags, effChannel])).slice(0, 4),
  }))
  grids.protagonist = mergeMockLockedAndCandidates(params.locked?.protagonist, protCands, 'protag')

  const gfCands = rankPool(MOCK_SPARK_CARDS.golden_finger_cards, 'g').map((c, idx) => ({
    ...c,
    id: `gf_${idx + 1}`,
    index: idx,
    description: `面向「${effGenre} / ${finalTags[0]}」：${c.description}`,
    tags: Array.from(new Set([...c.tags, ...finalTags.slice(0, 2)])).slice(0, 4),
  }))
  grids.golden_finger = mergeMockLockedAndCandidates(params.locked?.golden_finger, gfCands, 'gf')

  for (const dim of ['conflict', 'nemesis', 'relationship', 'rhythm'] as const) {
    if (!activeDims.includes(dim)) continue
    const prefix = dim === 'relationship' ? 'rel' : dim
    const cands = rankPool(MOCK_EXTRA_SPARK_POOLS[dim], dim).map((c, idx) => ({
      ...c,
      id: `${prefix}_${idx + 1}`,
      index: idx,
      tags: Array.from(new Set([...finalTags.slice(0, 2), ...c.tags])).slice(0, 4),
    }))
    grids[dim] = mergeMockLockedAndCandidates(params.locked?.[dim], cands, prefix)
  }

  return { dimensions: activeDims, grids }
}

const MOCK_SOCRATIC_CHECKS: SocraticCheckItem[] = [
  {
    id: 'soc_1',
    dimension: '金手指代价与上限',
    question: '如果主角修补一口凶棺就能无代价剥离顶级词条，第 30 章后如何避免战力直接通胀失控？',
    risk_level: 'high',
    convergence_advice: '补强硬约束：每次剥离都会在体表留下“墨煞刻痕”，超过三道必引动阴神索命，必须寻找高阶镇魂木或炼化煞气才能扩容。',
  },
  {
    id: 'soc_2',
    dimension: '开篇第一钩子力度',
    question: '第 1 章仅交代主角在棺材铺打杂是否过于平淡？读者在前 800 字内能看到的生死危机是什么？',
    risk_level: 'high',
    convergence_advice: '倒叙/切入危机：开篇第一句直接落在“宗门押来一口渗黑血的活人金棺，子时前钉不死全铺陪葬”，300 字内亮出镇魂墨斗异象。',
  },
  {
    id: 'soc_3',
    dimension: '长期主线与感情牵引',
    question: '除了不断打怪升级收词条，驱动主角跨越三个大地图的核心情感锚点是什么？',
    risk_level: 'medium',
    convergence_advice: '埋入长线悬念：金棺内刻着失踪姐姐的生辰八字与半枚宗门敕令，将个人寻亲、宗门祭炼活棺阴谋与诡雾源头三线拧紧。',
  },
  {
    id: 'soc_4',
    dimension: '差异化防撞车校验',
    question: '当前民俗修仙竞品较多，你的作品与《长生修仙》类竞品在视觉意象和爽感节奏上有何不可替代的区分度？',
    risk_level: 'low',
    convergence_advice: '强化“鲁班榫卯 + 弹墨定魂 + 拆棺反杀”的工匠实战动作描写，打造区别于传统掐诀念咒的硬派工匠搏杀质感。',
  },
]

const MOCK_DEFAULT_BLUEPRINT: BookBlueprint = {
  title: '民俗诡仙：我给古神修棺，顺手抄了祂的命格',
  alt_titles: [
    '大荒守棺人：开局弹墨镇活尸',
    '长生从修棺开始，我剥离了祖师爷的剑骨',
  ],
  genre: '民俗仙侠 · 诡异悬疑',
  channel: '男频',
  tags: ['民俗修仙', '修棺匠', '词条剥离', '杀伐果断', '悬疑反转'],
  default_style_preset: 'dark_mystery',
  target_words: 1500000,
  golden_blurb:
    '大荒诡雾肆虐，凡踏入仙途者皆逃不过“寿尽道畸”。\n沈砚只是边陲义庄一名断指木匠，直到师父头七那夜，青阳宗长老押来一口渗血的紫金活棺，命他子时前钉死，否则全庄陪葬。\n绝境之下，沈砚弹出祖传【镇魂墨斗】，竟在凶棺之上看见一行猩红小字——\n【可剥离词条：青阳剑骨（紫）· 残缺剑意（金）】\n更让他浑身冰凉的是，棺板内侧，刻着他失踪三年的姐姐的名字……\n自此，他提墨斗、背棺钉，一路修遍大荒凶棺，顺手抄了漫天古神的命格！',
  logline: '底层守棺木匠凭【镇魂墨斗】封镇诡异凶棺并剥离亡者命格词条，在层层诡雾与宗门活祭阴谋中杀出一条长生路。',
  core_selling_points: [
    '强辨识度职业金手指：弹墨线、打镇魂钉、剥离词条，可视化动作与数值正反馈拉满',
    '双线强驱动：表线“打怪封棺换词条”爽感密集，里线“失踪姐姐与古神活棺阴谋”拉高追读',
    '硬核代价约束：墨煞刻痕反噬机制杜绝无脑无敌，保障百万字长线战力不崩',
  ],
  protagonist: {
    name: '沈砚',
    identity: '青石镇义庄修棺学徒（原没落鲁班墨门遗孤）',
    personality: '表面沉默寡言、守规矩，实则心思缜密、有仇必报、出手极狠',
    golden_finger: '【镇魂墨斗】：可显化凶棺/诡物执念与命格词条，完成封镇仪轨后永久剥离收录',
    core_motivation: '追查姐姐被封入活棺的真相，斩断大荒诡雾幕后献祭链条',
  },
  world_setting:
    '九州被“太古灰雾”割裂为九座灵火护城与广袤诡域。灵气中混杂古神呓语，修士突破大境必渡“畸变劫”，死后尸身若不以阴沉木棺镇压便会化作祸乱一方的“道诡”。各大仙宗表面除魔，暗中却以活人炼制“延寿灵棺”。',
  hard_constraints: [
    {
      id: 'hc_pw_1',
      category: '力量体系',
      title: '镇魂墨斗煞气上限',
      rule: '沈砚每剥离一道紫色以上词条都会在左臂刻下一道墨煞纹，同阶最多承载 3 道，超限必触发阴神反噬失控。',
      strictness: 'hard',
    },
    {
      id: 'hc_pw_2',
      category: '禁忌铁律',
      title: '子时封棺不可断线',
      rule: '镇魂墨线一旦弹出必须在三息内钉入四方棺角，中途断线则棺主执念反扑且词条永久损毁。',
      strictness: 'hard',
    },
    {
      id: 'hc_pw_3',
      category: '角色红线',
      title: '左手无名指断指设定',
      rule: '沈砚三年前为救姐姐被妖棺夹断左手无名指，握凿与掐诀须体现单指缺失的特殊手法，绝不可误写为十指完好。',
      strictness: 'hard',
    },
    {
      id: 'hc_pw_4',
      category: '地理时空',
      title: '灰雾宵禁铁律',
      rule: '青石镇日落敲三更鼓后绝不允许任何凡人越过白灯笼界碑，仙宗执法队亦不敢在无灯火条件下入雾。',
      strictness: 'hard',
    },
  ],
  opening_and_pacing_spec_md: `### 《赛道开篇与节奏规范》
- **前 300 字抓手**：禁止环境散文式开篇，首段直接以“渗血紫金活棺抬进义庄 + 倒计时一炷香”建立窒息感。
- **黄金三章节奏**：
  - 第 1 章：死局压迫 → 镇魂墨斗觉醒显字 → 强行钉棺完成首次词条剥离，反震宗门外门执事。
  - 第 2 章：棺底发现姐姐旧物与青阳宗密令 → 当夜灭口危机来临 → 利用义庄机关与新词条反杀追兵。
  - 第 3 章：借尸还魂顶替杂役身份潜入青阳宗外山葬剑崖 → 看见百口悬崖古棺，抛出全书第一个大爽点预期。
- **去 AI 味语言铁律**：禁用“心中涌起一股莫名的情绪”“仿佛时间静止了一瞬”；一律改用木屑声、血腥味、墨线绷紧的触觉细节推进。`,
  custom_style_profile: {
    avg_sentence_length: 16.4,
    verb_density: 0.28,
    dialogue_ratio: 0.34,
    narration_habit: '冷峻短句切镜头，感官细节先行，章末 120 字内必留强反转钩子',
    pacing_curve: '300字起冲突 · 1500字小兑现 · 2800字大钩子',
    hook_density: '每章 >= 2 个微悬念 + 1 个章末悬崖钩',
    forbidden_cliches: ['不由得倒吸一口凉气', '眼神中闪过一丝不易察觉的', '空气仿佛凝固了', '深吸一口气'],
    signature_techniques: ['工匠器械特写', '民俗禁忌数字', '短促对话压迫', '感官留白'],
  },
  opening_three_chapters: [
    {
      chapter_num: 1,
      title: '头七夜，紫金活棺进义庄',
      hook: '墨斗弹响瞬间，棺板内侧浮现失踪姐姐的生辰八字与金色词条提示',
      conflict: '青阳宗执事逼迫沈砚子时前封死凶棺，封不住便拿他填棺',
    },
    {
      chapter_num: 2,
      title: '墨煞入骨，反杀灭口人',
      hook: '剥离【青阳剑骨】后，反手在义庄停尸房设下鲁班索命局',
      conflict: '灭口暗哨夜袭义庄，试图焚毁活棺与知情木匠',
    },
    {
      chapter_num: 3,
      title: '悬崖百棺，我来收租了',
      hook: '持夺来的外门腰牌登临葬剑崖，墨斗视野中整面山崖亮起漫天紫金词条',
      conflict: '外山管事刁难验身，沈砚以精准修棺手艺震慑全场并锁定第一口秘棺',
    },
  ],
}

// 内存态 Mock 数据库（支持离线全链路增删改查）
let mockKits: PrewritingKitDetail[] = [
  {
    kit_id: 'kit_tomato_20261217',
    title: '番茄男频新书巅峰榜 · 12月扫榜档案',
    source_platform: '番茄小说',
    board_name: '男频新书巅峰榜 TOP 10',
    mode: 'market_radar',
    status: 'draft',
    book_id: null,
    captured_at: '2026-12-17 09:30',
    items_count: 5,
    has_blueprint: true,
    tags: ['高武', '民俗修仙', '规则怪谈', '词条掠夺'],
    normalized_items: (JSON.parse(SAMPLE_TOMATO_RANK_JSON) as { items: MarketRankItem[] }).items,
    market_insights: MOCK_INSIGHTS_DEFAULT,
    blueprint: MOCK_DEFAULT_BLUEPRINT,
    extra: {
      socratic_checks: MOCK_SOCRATIC_CHECKS,
      opening_and_pacing_spec_md: MOCK_DEFAULT_BLUEPRINT.opening_and_pacing_spec_md,
      style_fingerprint: MOCK_DEFAULT_BLUEPRINT.custom_style_profile,
    },
  },
]

let mockPlugins: PrewritingPlugin[] = [
  {
    id: 'plg_tomato_json_norm',
    plugin_key: 'tomato_rank_normalizer',
    name: '番茄 / 起点榜单标准化清洗器',
    plugin_type: 'builtin_skill',
    description: '内置安全解析器，将 JSON / CSV / 粘贴文本统一归一化为标准榜单结构并提取标签共现矩阵。',
    enabled: true,
    version: '1.2.0',
    sandbox_verified: true,
    updated_at: '2026-12-15 14:20',
    manifest: {
      plugin_key: 'tomato_rank_normalizer',
      plugin_type: 'builtin_skill',
      capabilities: ['ingest.json', 'ingest.csv', 'ingest.raw_text'],
      max_items: 100,
    },
  },
  {
    id: 'plg_vision_ocr',
    plugin_key: 'board_screenshot_ocr',
    name: '榜单截图视觉抽取器（Vision OCR）',
    plugin_type: 'builtin_skill',
    description: '从手机或桌面榜单截图中提取书名、排名、热度值与一句话简介。',
    enabled: true,
    version: '1.0.4',
    sandbox_verified: true,
    updated_at: '2026-12-16 11:05',
    manifest: {
      plugin_key: 'board_screenshot_ocr',
      plugin_type: 'builtin_skill',
      capabilities: ['ingest.image_base64'],
      max_image_mb: 8,
    },
  },
  {
    id: 'plg_mcp_qidian_radar',
    plugin_key: 'mcp_trend_radar',
    name: '行业趋势 MCP 情报桥接器',
    plugin_type: 'mcp_tool',
    description: '通过官方 MCP 协议拉取外部编辑部周报与细分赛道留存率基线（只读白名单）。',
    enabled: false,
    version: '0.9.1',
    endpoint: 'mcp://editorial-radar.internal/v1',
    sandbox_verified: true,
    updated_at: '2026-12-14 18:00',
    manifest: {
      plugin_key: 'mcp_trend_radar',
      plugin_type: 'mcp_tool',
      endpoint: 'mcp://editorial-radar.internal/v1',
      readonly: true,
    },
  },
  {
    id: 'plg_webhook_feishu',
    plugin_key: 'editorial_webhook_sync',
    name: '立项蓝图评审 Webhook 推送',
    plugin_type: 'webhook',
    description: '拍板建书时向团队审稿频道推送蓝图摘要与黄金三章大纲（强制 HTTPS 且拦截内网 SSRF）。',
    enabled: false,
    version: '1.1.0',
    endpoint: 'https://hooks.example.com/novel-prewriting',
    sandbox_verified: true,
    updated_at: '2026-12-12 09:40',
    manifest: {
      plugin_key: 'editorial_webhook_sync',
      plugin_type: 'webhook',
      endpoint: 'https://hooks.example.com/novel-prewriting',
      timeout_ms: 5000,
    },
  },
]

const mockOutlineTrees = new Map<string, OutlineTreeResponse>()

function createMockOutlineTree(
  bookId: string,
  title = '剑骨镇岳',
  branchMode: BranchMode = 'A_gold_first',
  blueprint?: BookBlueprint
): OutlineTreeResponse {
  const protName = blueprint?.protagonist.name || (title.includes('剑骨') ? '林玄' : '沈砚')
  const genre = blueprint?.genre || '古典仙侠 · 长篇连载'
  const goldenFinger = blueprint?.protagonist.golden_finger || '无舌青铜铃 / 古器共鸣'

  return {
    book_id: bookId,
    title,
    branch_mode: branchMode,
    custom_style_profile: blueprint?.custom_style_profile ?? MOCK_DEFAULT_BLUEPRINT.custom_style_profile,
    book_outline: {
      mainline_md: `### 核心宏观主线（${genre}）
- **起（第 1–30 章 · 破局立身）**：${protName}在绝境中激活「${goldenFinger}」，完成底层反杀并查明第一条幕后血案线索，以假身份切入核心宗门外山。
- **承（第 31–120 章 · 宗门暗战与黑风峡夺宝）**：围绕上古遗迹与内鬼卧底展开多方博弈，逐步集齐三件关键秘钥，建立自己的暗线盟友网。
- **转（第 121–260 章 · 九州动荡与真相倾覆）**：揭穿所谓正道护城大阵实为收割苍生寿元的巨型祭坛，${protName}被迫叛出旧秩序，在灰雾禁区铸就新道统。
- **合（第 261–360 章 · 斩神定鼎）**：直面幕后古神残躯与背叛师门的终极 Boss，以凡人之躯重写天地铁律，终结轮回献祭。`,
      power_system_md: `### 境界与战力跃迁路线
1. **炼气 / 淬骨境（1–35 章）**：凡胎初醒，依赖器械机关与金手指局部破局，严禁凭空秒杀高阶修士。
2. **筑基 / 凝罡境（36–100 章）**：气血化罡，可承载最多 3 道高阶秘术/词条，超出上限触发反噬。
3. **金丹 / 镇岳境（101–210 章）**：开辟洞天领域，单挑宗门长老级别战力，开始直面大域诡异源头。
4. **元婴 / 斩道境（211–360 章）**：法则对抗，可改写局部天地禁忌，代价是每动用一次法则之力需承接因果劫。`,
      core_conflict: `${protName}追查至亲/师门真相的过程中，逐步发现维系人间秩序的仙宗体系本身就是最大诡异源头。`,
      theme_statement: '在注定畸变的浊世里，以匠心与锋刃守住人间最后一线清醒。',
      anchored_gold_chapters: branchMode === 'A_gold_first' ? [1, 2, 3] : [],
      updated_at: nowTimeString(),
    },
    character_tree: {
      characters: [
        {
          id: 'char_protagonist',
          name: protName,
          role: 'protagonist',
          role_label: '主角',
          identity: blueprint?.protagonist.identity || '青云宗外门弃徒 / 守陵木匠',
          core_desire: blueprint?.protagonist.core_motivation || '查清黑风峡血案与失踪至亲真相',
          secret_or_flaw: '旧伤未愈且金手指带有煞气反噬上限，绝不轻信任何高位者',
          arc_summary: '从只求自保的孤狼，蜕变为敢于掀翻千年仙宗棋盘的破局者。',
        },
        {
          id: 'char_ally_1',
          name: '苏清晏',
          role: 'ally',
          role_label: '核心配角 / 情报搭档',
          identity: '藏经阁抄录女修（实为古剑阁暗桩）',
          core_desire: '寻回被篡改的太古禁史残卷',
          secret_or_flaw: '身负寒脉诅咒，每动用一次推演术便会遗忘一段记忆',
          arc_summary: '从与主角互相利用试探，到成为唯一能托付后背的生死同盟。',
        },
        {
          id: 'char_antag_1',
          name: '严墨川',
          role: 'stage_antagonist',
          role_label: '阶段反派（第一卷）',
          identity: '青云宗执法堂副堂主 / 黑风峡秘密采药督办',
          core_desire: '以活人精血续命突破金丹，掩盖宗门私炼邪器丑闻',
          secret_or_flaw: '极度自负于出身世家，轻视底层杂役与工匠手段',
          arc_summary: '第一卷中段步步紧逼制造最大生存危机，最终在卷末大高潮被主角借地势反杀。',
        },
        {
          id: 'char_boss_final',
          name: '太虚道尊 · 陆玄溟',
          role: 'final_boss',
          role_label: '终极 Boss',
          identity: '九宗盟主 · 活了三千年的初代护城大阵主持者',
          core_desire: '以九州苍生为柴薪，完成飞升旧神仪轨',
          secret_or_flaw: '自身早已半神半诡，必须每甲子吞噬一名天命剑骨维系人形',
          arc_summary: '贯穿全书幕后的终极黑手，所有早期伏笔最终皆指向其太虚殿。',
        },
      ],
      faction_bonds: [
        {
          id: 'bond_1',
          source: protName,
          target: '苏清晏',
          bond_type: '互利试探 → 生死知己',
          tension: '双方各自隐瞒身世底牌，初期对同一件秘宝存在争夺',
          evolution: '第一卷末共同血战突围后正式结盟，形成智谋+武力双核。',
        },
        {
          id: 'bond_2',
          source: protName,
          target: '严墨川',
          bond_type: '血海死敌（压迫 vs 猎杀）',
          tension: '严墨川手握第一条至亲失踪线索，且掌控外门生杀大权',
          evolution: '从暗中周旋反制升级为卷末当众揭露丑闻并绝地反杀。',
        },
        {
          id: 'bond_3',
          source: '青云宗执法堂',
          target: '太虚道尊 · 陆玄溟',
          bond_type: '黑手套与幕后主宰',
          tension: '执法堂以为自己在谋私利，实则只是太虚殿培养的耗材',
          evolution: '第二卷中段彻底决裂，牵出更庞大的九宗献祭网络。',
        },
      ],
    },
    volumes: [
      {
        volume_num: 1,
        title: '第一卷 · 幽林斩枷',
        chapter_start: 1,
        chapter_end: 30,
        core_conflict: `${protName}在绝境中觉醒金手指，一面躲避执法堂暗杀，一面借宗门试炼反挖黑风峡阴谋。`,
        climax_design: '第 28–30 章：血月地宫祭坛开启，严墨川当众祭炼活棺，主角引爆提前埋设的阵眼与无舌铜铃，当众反杀严墨川并夺得太古残图。',
        planned_loops: ['计划伏笔：棺板内侧生辰八字', '计划伏笔：无舌青铜铃九头蛇纹', '计划伏笔：青云宗外山密道图纸'],
        status: 'active',
      },
      {
        volume_num: 2,
        title: '第二卷 · 黑风诡市',
        chapter_start: 31,
        chapter_end: 65,
        core_conflict: '逃出宗门围剿后潜入三不管黑风诡市，在各方势力混战中破解残图秘密并追查内鬼。',
        climax_design: '第 62–65 章：黑风峡地脉倒灌，三宗联军合围石洞，主角以残锋剑引动地火反客为主，逼出潜伏十年的宗门内鬼。',
        planned_loops: ['计划伏笔：黑风诡市拍卖会断剑', '计划伏笔：苏清晏寒脉解药线索'],
        status: 'planned',
      },
      {
        volume_num: 3,
        title: '第三卷 · 剑斩太虚',
        chapter_start: 66,
        chapter_end: 100,
        core_conflict: '直抵灵火王城，揭露九宗延寿大阵背后的苍生献祭真相，联合边军与散修掀起反旗。',
        climax_design: '第 96–100 章：九重天阶封神大典现场，主角携百口镇魂棺破阵登顶，斩断太虚道尊第一道法身。',
        planned_loops: ['计划伏笔：太虚殿地底初代护城阵碑'],
        status: 'planned',
      },
    ],
    chapters: [
      {
        chapter_num: 1,
        volume_num: 1,
        title: blueprint?.opening_three_chapters?.[0]?.title || '雨夜断枷，凶棺入庄',
        status: branchMode === 'A_gold_first' ? 'published' : 'writing',
        is_published: branchMode === 'A_gold_first',
        chapter_summary:
          '开篇直接落入暴雨夜死局：青云宗外门执事押来渗血紫金活棺，限子时前封棺否则全庄陪葬。主角在极度压迫下触发祖传古器异象，完成首次能力兑现，并在棺内发现与失踪亲人相关的惊人刻字。',
        word_count: branchMode === 'A_gold_first' ? 3120 : 0,
        beats: [
          {
            beat_id: 'b_1_1',
            order: 1,
            title: '死局压顶：渗血活棺抬入门',
            summary: '暴雨敲打义庄瓦片，执法堂执事一脚踹开木门，将贴满碎裂黄符的紫金棺砸在灵堂正中，立下一炷香生死军令状。',
            word_budget: 650,
            emotional_turn: '压抑窒息 → 退无可退',
            hook_note: '埋入左手无名指断指细节与黄符异香',
          },
          {
            beat_id: 'b_1_2',
            order: 2,
            title: '金手指觉醒：弹墨显字',
            summary: '棺盖发出指甲抓挠声，旁人四散奔逃；主角咬破指尖濡湿墨斗弹线，视野中首次浮现金色词条与执念弱点。',
            word_budget: 800,
            emotional_turn: '濒死紧绷 → 掌控破局',
            hook_note: '明确展示词条剥离与墨煞刻痕反噬红线',
          },
          {
            beat_id: 'b_1_3',
            order: 3,
            title: '强钉四角：首战反震执事',
            summary: '三息内连下四枚阴沉木棺钉封死凶棺，顺势剥离残缺剑意反震企图趁火打劫的执事，赢得喘息之机。',
            word_budget: 900,
            emotional_turn: '绝地反击 → 初次立威',
            hook_note: '执事察觉异常，埋下夜间灭口杀机',
          },
          {
            beat_id: 'b_1_4',
            order: 4,
            title: '章末悬崖钩：棺板血字',
            summary: '夜深人静清理木屑时，主角从棺缝夹层摸出半枚断玉，借油灯看清棺盖内侧刻着的生辰八字——竟属于失踪三年的至亲。',
            word_budget: 650,
            emotional_turn: '余悸未消 → 寒意直冲天灵',
            hook_note: '强章末钩子，驱动第 2 章追查与反杀',
          },
        ],
      },
      {
        chapter_num: 2,
        volume_num: 1,
        title: blueprint?.opening_three_chapters?.[1]?.title || '停尸房设局，夜斩暗哨',
        status: branchMode === 'A_gold_first' ? 'published' : 'planned',
        is_published: branchMode === 'A_gold_first',
        chapter_summary:
          '主角迅速推演执法堂必派人灭口，借义庄地形与鲁班榫卯布下杀阵。三名黑衣暗哨潜入放火，主角利用刚剥离的新能力配合地形反杀两人、活捉一人，审出外山葬剑崖的秘密。',
        word_count: branchMode === 'A_gold_first' ? 3050 : 0,
        beats: [
          {
            beat_id: 'b_2_1',
            order: 1,
            title: '冷静复盘与停尸房布防',
            summary: '主角没有逃亡，而是反推对手灭口窗口，利用停尸板、桐油与悬梁墨线在雨夜布置三重陷阱。',
            word_budget: 700,
            emotional_turn: '悲愤收敛 → 冷静猎手',
          },
          {
            beat_id: 'b_2_2',
            order: 2,
            title: '三名暗哨夜袭与初交锋',
            summary: '三名炼气境暗哨翻墙入庄，先手点火封门，却踏入主角预留的声响诱饵区间。',
            word_budget: 850,
            emotional_turn: '危机爆发 → 节奏加速',
          },
          {
            beat_id: 'b_2_3',
            order: 3,
            title: '工匠杀招与能力连携反杀',
            summary: '凭借新得词条看破刀势破绽，借机关弹绳绞杀两人，一凿钉穿头目肩胛骨将其生擒。',
            word_budget: 850,
            emotional_turn: '高燃爽感 → 干脆利落',
          },
          {
            beat_id: 'b_2_4',
            order: 4,
            title: '审讯秘闻与顶替腰牌',
            summary: '撬出“葬剑崖百口灵棺”与严墨川名号，处理现场后换上外门杂役腰牌，连夜冒雨上山。',
            word_budget: 600,
            emotional_turn: '真相一角 → 主动入局',
          },
        ],
      },
      {
        chapter_num: 3,
        volume_num: 1,
        title: blueprint?.opening_three_chapters?.[2]?.title || '登临葬剑崖，满山皆紫光',
        status: branchMode === 'A_gold_first' ? 'published' : 'planned',
        is_published: branchMode === 'A_gold_first',
        chapter_summary:
          '主角凭缴获腰牌混入青云宗外山葬剑崖，面对外门管事刁难从容露出一手古法验棺手艺立住脚跟；入夜巡山时开启金手指视野，整面悬崖上百口古棺齐刷刷亮起稀世词条微光。',
        word_count: branchMode === 'A_gold_first' ? 3280 : 0,
        beats: [
          {
            beat_id: 'b_3_1',
            order: 1,
            title: '山门验身与管事刁难',
            summary: '外山管事怀疑来历，故意拿一口渗阴气的破损青铜棺考校，企图借机扣人。',
            word_budget: 750,
            emotional_turn: '暗藏杀机 → 临危不乱',
          },
          {
            beat_id: 'b_3_2',
            order: 2,
            title: '古法验棺震慑全场',
            summary: '主角三句点破棺底阴煞漏洞，顺手以木楔稳住异动，赢得旁观老杂役敬畏并顺理成章拿到夜巡钥匙。',
            word_budget: 850,
            emotional_turn: '专业碾压 → 站稳脚跟',
          },
          {
            beat_id: 'b_3_3',
            order: 3,
            title: '初遇苏清晏与藏经阁暗线',
            summary: '在崖边石亭偶遇抄录碑文的苏清晏，两人围绕一口无名古棺试探交锋，互留钩子。',
            word_budget: 700,
            emotional_turn: '棋逢对手 → 暗线建立',
          },
          {
            beat_id: 'b_3_4',
            order: 4,
            title: '黄金三章大高潮期待',
            summary: '子夜雾散，主角立于葬剑崖巅弹出墨线，视野中百口悬崖古棺同时浮现紫金字迹——这里对别人是绝地，对他却是宝库。',
            word_budget: 700,
            emotional_turn: '大开眼界 → 强烈追读欲',
          },
        ],
      },
    ],
  }
}

export function seedMockOutlineTreeForBook(
  bookId: string,
  title: string,
  branchMode: BranchMode,
  blueprint?: BookBlueprint
): void {
  mockOutlineTrees.set(bookId, createMockOutlineTree(bookId, title, branchMode, blueprint))
}

function getOrCreateMockTree(bookId: string): OutlineTreeResponse {
  const existing = mockOutlineTrees.get(bookId)
  if (existing) return existing
  const created = createMockOutlineTree(bookId)
  mockOutlineTrees.set(bookId, created)
  return created
}

// ==================== API 客户端导出 ====================

export async function ingestMarketRadar(
  req: PrewritingIngestRequest
): Promise<PrewritingIngestResponse> {
  if (IS_MOCK_MODE) {
    await sleep(420)
    let normalized: MarketRankItem[] = []
    if (req.items && req.items.length > 0) {
      normalized = req.items
    } else if (req.csv_text?.trim()) {
      const lines = req.csv_text
        .trim()
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      normalized = lines.slice(lines[0]?.includes('书名') || lines[0]?.includes('title') ? 1 : 0).map((line, i) => {
        const cols = line.split(/[,\t|]/).map((c) => c.trim())
        return {
          rank: i + 1,
          title: cols[0] || `导入作品 ${i + 1}`,
          genre: cols[1] || '网文热门赛道',
          tags: cols[2] ? cols[2].split(/[\/、\s]+/).filter(Boolean) : ['高概念', '快节奏'],
          heat_score: cols[3] || '75万在读',
          blurb: cols[4] || '自动清洗提取的核心卖点简介。',
        }
      })
    } else if (req.raw_text?.trim()) {
      const lines = req.raw_text
        .trim()
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      normalized = lines.slice(0, 12).map((line, i) => ({
        rank: i + 1,
        title: line.replace(/^\d+[\.、\s]+/, '').slice(0, 28),
        genre: '高热新书赛道',
        tags: ['高概念', '强钩子', '爽感密集'],
        heat_score: `${Math.max(45, 96 - i * 6)}万热度`,
        blurb: line,
      }))
    } else if (req.image_base64) {
      normalized = [
        {
          rank: 1,
          title: '截图识别：高武从拆解妖魔基因开始',
          genre: '高武脑洞',
          tags: ['高武', '基因词条', '杀伐果断'],
          heat_score: '92.1万在读',
          blurb: req.screenshot_note || '已通过 Vision OCR 从上传榜单截图自动识别提取。',
        },
        {
          rank: 2,
          title: '截图识别：民俗修仙之十里红棺',
          genre: '民俗悬疑仙侠',
          tags: ['民俗', '修棺', '悬疑反转'],
          heat_score: '81.5万在读',
          blurb: '截图识别提取：中式民俗诡异赛道黑马。',
        },
        {
          rank: 3,
          title: '截图识别：诡异末世我的安全屋能无限升级',
          genre: '末世囤货 / 规则怪谈',
          tags: ['安全屋', '种田升级', '末日'],
          heat_score: '74.8万在读',
          blurb: '截图识别提取：强安全感基建 + 外部危机反差。',
        },
      ]
    } else {
      normalized = (JSON.parse(SAMPLE_TOMATO_RANK_JSON) as { items: MarketRankItem[] }).items
    }

    const kitId = makeMockId('kit')
    const platform = req.source_platform?.trim() || '番茄小说'
    const board = req.board_name?.trim() || '自定义导入榜单'
    const newKit: PrewritingKitDetail = {
      kit_id: kitId,
      title: `${platform} · ${board}`,
      source_platform: platform,
      board_name: board,
      mode: 'market_radar',
      status: 'draft',
      book_id: null,
      captured_at: req.captured_at || nowTimeString(),
      items_count: normalized.length,
      has_blueprint: false,
      tags: Array.from(new Set(normalized.flatMap((i) => i.tags ?? []))).slice(0, 6),
      normalized_items: normalized,
      market_insights: {
        ...MOCK_INSIGHTS_DEFAULT,
        summary: `已解析来自「${platform} · ${board}」的 ${normalized.length} 条榜单样本。头部作品普遍采用「前 300 字死局入场 + 机制可视化兑现 + 强差异化职业/民俗标签」结构。`,
      },
      blueprint: null,
      extra: null,
    }
    const mockPuaReport = detectMockPuaReport(
      JSON.stringify(req),
      normalized.length
    )
    mockKits = [
      {
        ...newKit,
        pua_report: mockPuaReport,
        pua_warnings: mockPuaReport?.warnings ?? [],
      },
      ...mockKits,
    ]
    return {
      kit_id: kitId,
      source_platform: platform,
      board_name: board,
      normalized_items: normalized,
      market_insights: newKit.market_insights!,
      pua_report: mockPuaReport,
      pua_warnings: mockPuaReport?.warnings ?? [],
    }
  }

  const liveItems = (req.items ?? []).map((item, idx) => ({
    rank: Number(item.rank ?? idx + 1) || idx + 1,
    title: String(item.title || `榜单作品#${idx + 1}`).trim() || `榜单作品#${idx + 1}`,
    tags: item.tags ?? (item.genre ? [item.genre] : []),
    heat_metric:
      (item as unknown as Record<string, unknown>).heat_metric ?? {
        label: '在读',
        value: parseChineseMetricNumber(item.heat_score, 80000),
      },
    word_count: parseChineseMetricNumber(item.word_count, 300000),
    summary: String((item as unknown as Record<string, unknown>).summary ?? item.blurb ?? ''),
    extra: {
      author: item.author ?? '',
      genre: item.genre ?? '',
      status: item.status ?? '',
      hook: item.hook ?? '',
      ...((item as unknown as Record<string, unknown>).extra as Record<string, unknown> | undefined),
    },
  }))
  const livePayload = {
    source_platform: req.source_platform || 'fanqie_male',
    board_name: req.board_name || '男频新书榜',
    captured_at: req.captured_at || '',
    ingest_plugin: req.ingest_plugin || 'standard_json',
    items: liveItems,
    categories: req.categories ?? [],
    raw_text: req.raw_text,
    csv_text: req.csv_text,
    image_base64: req.image_base64,
    screenshot_note: req.screenshot_note,
  }

  const raw = await prewritingFetch<Record<string, unknown>>('/api/v1/prewriting/ingest', {
    method: 'POST',
    body: JSON.stringify(livePayload),
  })
  const normalizedItems = Array.isArray(raw.normalized_items)
    ? normalizeLoadedRankItems(raw.normalized_items)
    : []
  const sourcePlatform = decodeFanqiePuaText(
    String(raw.source_platform ?? req.source_platform ?? '未知平台')
  )
  const boardName = decodeFanqiePuaText(String(raw.board_name ?? req.board_name ?? '榜单'))
  const rawInsightsObj = asRecord(raw.market_insights)
  const rawIngestMeta = asRecord(rawInsightsObj.ingest_meta)
  const backendPuaReport =
    (raw.pua_report as PuaReportSummary | undefined) ??
    (rawIngestMeta.pua_report as PuaReportSummary | undefined) ??
    null
  const backendPuaWarnings = Array.isArray(raw.pua_warnings)
    ? asStringArray(raw.pua_warnings)
    : backendPuaReport?.warnings ?? []

  const distinctGenres = new Set(
    normalizedItems.map((it) => (it.genre || '').trim()).filter(Boolean)
  )
  const hasSubTags = normalizedItems.some((it) => (it.tags ?? []).some((t) => t !== it.genre))
  const rawInsightsHasPua = containsPuaChars(JSON.stringify(rawInsightsObj))
  const shouldRebuildInsights =
    !backendPuaReport?.has_pua &&
    normalizedItems.length > 0 &&
    (distinctGenres.size > 1 || rawInsightsHasPua || hasSubTags)

  return {
    kit_id: String(raw.kit_id ?? ''),
    source_platform: sourcePlatform,
    board_name: boardName,
    normalized_items: normalizedItems,
    market_insights: shouldRebuildInsights
      ? buildInsightsForRankItems(normalizedItems, sourcePlatform, boardName)
      : normalizeMarketInsights(raw.market_insights),
    pua_report: backendPuaReport,
    pua_warnings: backendPuaWarnings,
  }
}

export async function listPrewritingKits(): Promise<PrewritingKitSummary[]> {
  if (IS_MOCK_MODE) {
    await sleep(120)
    return mockKits.map(({ normalized_items: _n, market_insights: _m, blueprint: _b, extra: _e, ...summary }) => summary)
  }
  const raw = await prewritingFetch<unknown>('/api/v1/prewriting/kits')
  const rows = Array.isArray(raw) ? raw : Array.isArray(asRecord(raw).items) ? (asRecord(raw).items as unknown[]) : []
  return rows.map((item, idx) => {
    const r = asRecord(item)
    const bp = asRecord(r.blueprint_data ?? r.blueprint)
    const mi = asRecord(r.market_insights)
    const meta = asRecord(mi.ingest_meta)
    const track = asRecord(mi.track_and_tags)
    const risingTags = Array.isArray(track.rising_tags)
      ? (track.rising_tags as Array<Record<string, unknown>>)
          .map((t) => decodeFanqiePuaText(String(t.tag ?? '')).trim())
          .filter(Boolean)
      : []
    const rawItems = Array.isArray(r.normalized_items)
      ? r.normalized_items
      : Array.isArray(mi.raw_items)
        ? mi.raw_items
        : Array.isArray(mi.normalized_items)
          ? mi.normalized_items
          : []
    const sourcePlatform = decodeFanqiePuaText(
      String(r.source_platform ?? meta.source_platform ?? track.source_platform ?? r.source_mode ?? '工作区')
    )
    const boardName = decodeFanqiePuaText(
      String(r.board_name ?? meta.board_name ?? track.board_name ?? r.source_mode ?? '选题灵感')
    )
    return {
      kit_id: String(r.kit_id ?? r.id ?? `kit_${idx + 1}`),
      title: decodeFanqiePuaText(
        String(bp.title ?? r.title ?? meta.board_name ?? track.board_name ?? r.board_name ?? `立项档案 #${idx + 1}`)
      ),
      source_platform: sourcePlatform,
      board_name: boardName,
      mode: (r.mode ?? r.source_mode ?? 'market_radar') as PrewritingKitSummary['mode'],
      status: r.status ? String(r.status) : undefined,
      book_id: r.book_id ? String(r.book_id) : null,
      captured_at: String(r.captured_at ?? meta.captured_at ?? r.created_at ?? '').slice(0, 16).replace('T', ' ') || '最近',
      items_count: Number(r.items_count ?? track.sample_size ?? rawItems.length ?? 0),
      has_blueprint: Boolean(r.has_blueprint ?? (Object.keys(bp).length > 0 && bp.title)),
      tags: asStringArray(r.tags).length > 0 ? asStringArray(r.tags) : asStringArray(bp.tags).length > 0 ? asStringArray(bp.tags) : risingTags,
    }
  })
}

export async function getPrewritingKit(kitId: string): Promise<PrewritingKitDetail> {
  if (IS_MOCK_MODE) {
    await sleep(120)
    const found = mockKits.find((k) => k.kit_id === kitId) ?? mockKits[0]
    return found
  }
  const raw = await prewritingFetch<Record<string, unknown>>(
    `/api/v1/prewriting/kits/${encodeURIComponent(kitId)}`
  )
  const bpRaw = asRecord(raw.blueprint_data ?? raw.blueprint)
  const mi = asRecord(raw.market_insights)
  const meta = asRecord(mi.ingest_meta)
  const track = asRecord(mi.track_and_tags)
  const notes = asRecord(raw.deconstruction_notes)
  const style = asRecord(raw.extracted_style)
  const hasBlueprint = Boolean(Object.keys(bpRaw).length > 0 && bpRaw.title)
  const normalizedBlueprint = hasBlueprint ? normalizeBlueprint(bpRaw) : null
  const extra: BlueprintGenerateExtra | null =
    Object.keys(notes).length > 0 || Object.keys(style).length > 0 || normalizedBlueprint
      ? {
          opening_and_pacing_spec_md:
            (notes.norm_markdown ? String(notes.norm_markdown) : undefined) ??
            normalizedBlueprint?.opening_and_pacing_spec_md,
          style_fingerprint:
            Object.keys(style).length > 0
              ? (style as unknown as StyleFingerprintProfile)
              : normalizedBlueprint?.custom_style_profile,
          empirical_metrics:
            notes.empirical_metrics && typeof notes.empirical_metrics === 'object'
              ? (notes.empirical_metrics as EmpiricalMetrics)
              : undefined,
        }
      : null

  const sourcePlatform = decodeFanqiePuaText(
    String(raw.source_platform ?? meta.source_platform ?? track.source_platform ?? raw.source_mode ?? '工作区')
  )
  const boardName = decodeFanqiePuaText(
    String(raw.board_name ?? meta.board_name ?? track.board_name ?? raw.source_mode ?? '选题灵感')
  )
  const rawItemsSource = Array.isArray(raw.normalized_items)
    ? raw.normalized_items
    : Array.isArray(mi.raw_items)
      ? mi.raw_items
      : Array.isArray(mi.normalized_items)
        ? mi.normalized_items
        : []
  const normalizedItems = normalizeLoadedRankItems(rawItemsSource)
  const distinctGenres = new Set(
    normalizedItems.map((it) => (it.genre || '').trim()).filter(Boolean)
  )
  const hasSubTags = normalizedItems.some((it) => (it.tags ?? []).some((t) => t !== it.genre))
  const rawInsightsHasPua = Object.keys(mi).length > 0 && containsPuaChars(JSON.stringify(mi))
  const shouldRebuildInsights =
    normalizedItems.length > 0 && (distinctGenres.size > 1 || rawInsightsHasPua || hasSubTags)

  const hasRegenerated = Number(mi.regen_count ?? 0) > 0 && Array.isArray(mi.candidate_sparks)
  let marketInsights: MarketInsights | null = null
  if (Object.keys(mi).length > 0) {
    if (shouldRebuildInsights) {
      const rebuilt = buildInsightsForRankItems(normalizedItems, sourcePlatform, boardName)
      const normalizedStored = normalizeMarketInsights(mi)
      marketInsights =
        hasRegenerated && normalizedStored.candidate_concepts.length > 0 && !containsPuaChars(JSON.stringify(mi.candidate_sparks))
          ? { ...rebuilt, candidate_concepts: normalizedStored.candidate_concepts }
          : rebuilt
    } else {
      marketInsights = normalizeMarketInsights(mi)
    }
  }

  const metaPuaReport = (meta.pua_report as PuaReportSummary | undefined) ?? null
  return {
    kit_id: String(raw.kit_id ?? raw.id ?? kitId),
    title: decodeFanqiePuaText(
      String(bpRaw.title ?? raw.title ?? meta.board_name ?? track.board_name ?? raw.board_name ?? '立项档案')
    ),
    source_platform: sourcePlatform,
    board_name: boardName,
    mode: (raw.mode ?? raw.source_mode ?? 'market_radar') as PrewritingKitDetail['mode'],
    status: raw.status ? String(raw.status) : undefined,
    book_id: raw.book_id ? String(raw.book_id) : null,
    captured_at: String(raw.captured_at ?? meta.captured_at ?? raw.created_at ?? '').slice(0, 16).replace('T', ' '),
    items_count:
      normalizedItems.length > 0
        ? normalizedItems.length
        : Number(raw.items_count ?? track.sample_size ?? 0),
    has_blueprint: hasBlueprint,
    tags: asStringArray(bpRaw.tags ?? raw.tags),
    normalized_items: normalizedItems,
    market_insights: marketInsights,
    blueprint: normalizedBlueprint,
    extra,
    pua_report: metaPuaReport,
    pua_warnings: metaPuaReport?.warnings ?? [],
  }
}

let mockRegenBatchCounter = 1

export async function regenerateMarketIdeas(
  kitId: string,
  req: RegenerateIdeasRequest = {}
): Promise<RegenerateIdeasResponse> {
  if (IS_MOCK_MODE) {
    await sleep(320)
    mockRegenBatchCounter += 1
    const targetKit = mockKits.find((k) => k.kit_id === kitId) ?? mockKits[0]
    const insights = targetKit?.market_insights ?? MOCK_INSIGHTS_DEFAULT
    const firstTrack = insights.hot_tracks[0]
    const primaryTrack = firstTrack?.track || targetKit?.tags[0] || '都市高武'
    const secondaryTag = firstTrack?.tag_combinations?.[1] || targetKit?.tags[1] || '信息差'
    const tertiaryTag = firstTrack?.tag_combinations?.[2] || targetKit?.tags[2] || '快节奏'

    const nextConcepts = buildMultiMechanismConcepts({
      primaryTrack,
      secondaryTag,
      tertiaryTag,
      focusCombo: req.focus_combo,
      excludeTitles: req.exclude_titles,
      avoidTropes: req.avoid_tropes,
      batchSeed: mockRegenBatchCounter,
    })

    const nextInsights: MarketInsights = {
      ...insights,
      candidate_concepts: nextConcepts,
    }
    if (targetKit) {
      mockKits = mockKits.map((k) =>
        k.kit_id === targetKit.kit_id ? { ...k, market_insights: nextInsights } : k
      )
    }
    return {
      kit_id: kitId || targetKit?.kit_id || 'mock_kit',
      focus_combo: req.focus_combo ?? null,
      candidate_concepts: nextConcepts,
      market_insights: nextInsights,
      version: mockRegenBatchCounter,
    }
  }

  const raw = await prewritingFetch<Record<string, unknown>>(
    `/api/v1/prewriting/kits/${encodeURIComponent(kitId)}/ideas/regenerate`,
    {
      method: 'POST',
      body: JSON.stringify({
        focus_combo: req.focus_combo || null,
        exclude_titles: req.exclude_titles ?? [],
        avoid_tropes: req.avoid_tropes ?? [],
      }),
    }
  )
  const normalizedInsights = normalizeMarketInsights(raw.market_insights)
  const rawSparks = Array.isArray(raw.candidate_sparks) ? raw.candidate_sparks : []
  const candidateConcepts =
    rawSparks.length > 0
      ? normalizeMarketInsights({ candidate_sparks: rawSparks }).candidate_concepts
      : normalizedInsights.candidate_concepts

  return {
    kit_id: String(raw.kit_id ?? kitId),
    focus_combo: raw.focus_combo ? String(raw.focus_combo) : null,
    candidate_concepts: candidateConcepts,
    market_insights: {
      ...normalizedInsights,
      candidate_concepts: candidateConcepts,
    },
    version: raw.version != null ? Number(raw.version) : undefined,
  }
}

export async function deletePrewritingKit(
  kitId: string,
  options?: { force?: boolean }
): Promise<DeletePrewritingKitResponse> {
  const force = Boolean(options?.force)
  if (IS_MOCK_MODE) {
    await sleep(160)
    const target = mockKits.find((k) => k.kit_id === kitId)
    if (!target) {
      throw new Error('HTTP 404: planning kit not found')
    }
    const isInstantiated = target.status === 'instantiated' || Boolean(target.book_id)
    if (isInstantiated && !force) {
      throw new Error(
        'HTTP 409: 该档案已关联作品，如需移除请传入 ?force=true 仅解除关联并归档/删除策划档案'
      )
    }
    mockKits = mockKits.filter((k) => k.kit_id !== kitId)
    return {
      kit_id: kitId,
      deleted: true,
      unlinked_book_id: target.book_id ?? null,
      forced: Boolean(force && isInstantiated),
    }
  }

  const query = force ? '?force=true' : ''
  return prewritingFetch<DeletePrewritingKitResponse>(
    `/api/v1/prewriting/kits/${encodeURIComponent(kitId)}${query}`,
    { method: 'DELETE' }
  )
}

export async function batchDeletePrewritingKits(
  kitIds: string[],
  options?: { force?: boolean }
): Promise<BatchDeletePrewritingKitsResponse> {
  const force = Boolean(options?.force)
  if (IS_MOCK_MODE) {
    await sleep(200)
    const deletedIds: string[] = []
    const skippedInstantiatedIds: string[] = []
    const notFoundIds: string[] = []
    const deletedSet = new Set<string>()
    for (const id of Array.from(new Set(kitIds.map((x) => x.trim()).filter(Boolean)))) {
      const target = mockKits.find((k) => k.kit_id === id)
      if (!target) {
        notFoundIds.push(id)
        continue
      }
      const isInstantiated = target.status === 'instantiated' || Boolean(target.book_id)
      if (isInstantiated && !force) {
        skippedInstantiatedIds.push(id)
        continue
      }
      deletedSet.add(id)
      deletedIds.push(id)
    }
    mockKits = mockKits.filter((k) => !deletedSet.has(k.kit_id))
    return {
      deleted_ids: deletedIds,
      skipped_instantiated_ids: skippedInstantiatedIds,
      not_found_ids: notFoundIds,
      deleted_count: deletedIds.length,
    }
  }

  return prewritingFetch<BatchDeletePrewritingKitsResponse>(
    '/api/v1/prewriting/kits/batch-delete',
    {
      method: 'POST',
      body: JSON.stringify({ kit_ids: kitIds, force }),
    }
  )
}

export async function listPrewritingPlugins(): Promise<PrewritingPlugin[]> {
  if (IS_MOCK_MODE) {
    await sleep(120)
    return [...mockPlugins]
  }
  const raw = await prewritingFetch<unknown>('/api/v1/prewriting/plugins')
  const rows = Array.isArray(raw) ? raw : Array.isArray(asRecord(raw).items) ? (asRecord(raw).items as unknown[]) : []
  return rows.map((item, idx) => {
    const r = asRecord(item)
    const manifest = asRecord(r.manifest)
    const ep = asRecord(r.endpoint_config)
    const rawType = String(r.execution_type ?? r.plugin_type ?? 'builtin_skill')
    const plugin_type: PrewritingPlugin['plugin_type'] =
      rawType === 'webhook' || rawType === 'mcp_tool' ? rawType : 'builtin_skill'
    const pluginKey = String(r.plugin_id ?? r.plugin_key ?? r.key ?? `plugin_${idx + 1}`)
    return {
      id: pluginKey,
      plugin_key: pluginKey,
      name: String(r.name ?? pluginKey),
      plugin_type,
      description: String(r.description ?? manifest.description ?? `分类：${String(r.category ?? 'ideation')}`),
      enabled: Boolean(r.is_enabled ?? r.enabled ?? true),
      version: String(r.plugin_version ?? r.version ?? '1.0.0'),
      endpoint: ep.url ? String(ep.url) : r.endpoint ? String(r.endpoint) : undefined,
      manifest: Object.keys(manifest).length > 0 ? manifest : r,
      sandbox_verified: Boolean(r.sandbox_verified ?? true),
      updated_at: r.updated_at ? String(r.updated_at).slice(0, 16).replace('T', ' ') : undefined,
    }
  })
}

export async function registerPrewritingPlugin(
  manifest: Record<string, unknown>
): Promise<PrewritingPlugin> {
  if (IS_MOCK_MODE) {
    await sleep(260)
    const serialized = JSON.stringify(manifest).toLowerCase()
    if (
      serialized.includes('127.0.0.1') ||
      serialized.includes('localhost') ||
      serialized.includes('169.254.') ||
      serialized.includes('file://') ||
      serialized.includes('subprocess') ||
      serialized.includes('eval(') ||
      serialized.includes('shell_exec')
    ) {
      throw new Error(
        'HTTP 400: 安全沙箱拒绝注册 Manifest — 检测到禁止的内网 SSRF 地址、本地文件协议或危险脚本执行声明。'
      )
    }
    const name = String(manifest.name ?? '').trim()
    const key = String(manifest.plugin_key ?? '').trim()
    if (!name || !key) {
      throw new Error('HTTP 422: Manifest 必须包含非空的 plugin_key 与 name 字段。')
    }
    const rawType = String(manifest.plugin_type ?? 'webhook')
    const pluginType: PrewritingPlugin['plugin_type'] =
      rawType === 'builtin_skill' || rawType === 'mcp_tool' ? rawType : 'webhook'
    const created: PrewritingPlugin = {
      id: makeMockId('plg'),
      plugin_key: key,
      name,
      plugin_type: pluginType,
      description: String(manifest.description ?? '自定义扩展插件'),
      enabled: manifest.enabled !== false,
      version: String(manifest.version ?? '1.0.0'),
      endpoint: manifest.endpoint ? String(manifest.endpoint) : undefined,
      manifest,
      sandbox_verified: true,
      updated_at: nowTimeString(),
    }
    mockPlugins = [created, ...mockPlugins]
    return created
  }
  const pluginId = String(manifest.plugin_id ?? manifest.plugin_key ?? '').trim()
  const execType = String(manifest.execution_type ?? manifest.plugin_type ?? 'webhook')
  const endpointUrl = manifest.endpoint ? String(manifest.endpoint) : undefined
  const adaptedManifest: Record<string, unknown> = {
    plugin_id: pluginId,
    name: String(manifest.name ?? pluginId),
    version: String(manifest.version ?? '1.0.0'),
    category: String(manifest.category ?? 'ingest'),
    execution_type: execType,
    input_schema: asRecord(manifest.input_schema),
    output_mapping: asRecord(manifest.output_mapping),
    required_capabilities: Array.isArray(manifest.required_capabilities)
      ? manifest.required_capabilities
      : ['text'],
    allowed_tables: Array.isArray(manifest.allowed_tables) ? manifest.allowed_tables : ['planning_kits'],
    requested_scopes: Array.isArray(manifest.requested_scopes) ? manifest.requested_scopes : [],
    endpoint_config:
      Object.keys(asRecord(manifest.endpoint_config)).length > 0
        ? asRecord(manifest.endpoint_config)
        : endpointUrl
          ? { url: endpointUrl }
          : {},
  }
  const raw = await prewritingFetch<Record<string, unknown>>('/api/v1/prewriting/plugins', {
    method: 'POST',
    body: JSON.stringify({
      manifest: adaptedManifest,
      is_enabled: manifest.is_enabled ?? manifest.enabled ?? true,
    }),
  })
  const returnedKey = String(raw.plugin_id ?? raw.plugin_key ?? pluginId)
  const ep = asRecord(raw.endpoint_config)
  return {
    id: returnedKey,
    plugin_key: returnedKey,
    name: String(raw.name ?? manifest.name ?? '自定义插件'),
    plugin_type:
      raw.execution_type === 'builtin_skill' || raw.execution_type === 'mcp_tool'
        ? raw.execution_type
        : 'webhook',
    description: String(raw.description ?? manifest.description ?? ''),
    enabled: Boolean(raw.is_enabled ?? raw.enabled ?? true),
    version: String(raw.plugin_version ?? raw.version ?? '1.0.0'),
    endpoint: ep.url ? String(ep.url) : endpointUrl,
    manifest: asRecord(raw.manifest ?? adaptedManifest),
    sandbox_verified: Boolean(raw.sandbox_verified ?? true),
    updated_at: raw.updated_at ? String(raw.updated_at).slice(0, 16).replace('T', ' ') : nowTimeString(),
  }
}

export async function togglePrewritingPlugin(
  pluginId: string,
  patch: { enabled?: boolean; manifest?: Record<string, unknown> }
): Promise<PrewritingPlugin> {
  if (IS_MOCK_MODE) {
    await sleep(160)
    mockPlugins = mockPlugins.map((p) =>
      p.id === pluginId
        ? {
            ...p,
            enabled: patch.enabled ?? p.enabled,
            manifest: patch.manifest ?? p.manifest,
            updated_at: nowTimeString(),
          }
        : p
    )
    const hit = mockPlugins.find((p) => p.id === pluginId)
    if (!hit) throw new Error('插件不存在')
    return hit
  }
  const raw = await prewritingFetch<Record<string, unknown>>(
    `/api/v1/prewriting/plugins/${encodeURIComponent(pluginId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        is_enabled: patch.enabled,
      }),
    }
  )
  const returnedKey = String(raw.plugin_id ?? raw.plugin_key ?? pluginId)
  const ep = asRecord(raw.endpoint_config)
  return {
    id: returnedKey,
    plugin_key: returnedKey,
    name: String(raw.name ?? '插件'),
    plugin_type:
      raw.execution_type === 'builtin_skill' || raw.execution_type === 'mcp_tool'
        ? raw.execution_type
        : 'webhook',
    description: String(raw.description ?? ''),
    enabled: Boolean(raw.is_enabled ?? raw.enabled ?? patch.enabled ?? true),
    version: String(raw.plugin_version ?? raw.version ?? '1.0.0'),
    endpoint: ep.url ? String(ep.url) : undefined,
    manifest: asRecord(raw.manifest),
    sandbox_verified: Boolean(raw.sandbox_verified ?? true),
    updated_at: raw.updated_at ? String(raw.updated_at).slice(0, 16).replace('T', ' ') : nowTimeString(),
  }
}

export async function generateBlueprint(
  req: GenerateBlueprintRequest
): Promise<GenerateBlueprintResponse> {
  if (IS_MOCK_MODE) {
    await sleep(520)
    const kitId = req.kit_id || makeMockId('kit')
    const p = req.payload

    if (req.mode === 'single_deconstruct') {
      const sampleText = String(p.sample_text ?? '')
      const sourceTitle = String(p.source_title ?? '对标爆款样章')
      const charCount = sampleText.replace(/\s+/g, '').length
      const sentences = sampleText.split(/[。！？!?]+/).filter((s) => s.trim().length > 0)
      const avgLen =
        sentences.length > 0
          ? Number((charCount / sentences.length).toFixed(1))
          : 15.8
      const dialogueMatches = sampleText.match(/[“"「][^”"」]+[”"」]/g) ?? []
      const dialogueChars = dialogueMatches.join('').length
      const dialogueRatio =
        charCount > 0 ? Number(Math.min(0.75, Math.max(0.18, dialogueChars / charCount)).toFixed(2)) : 0.38

      const styleFingerprint: StyleFingerprintProfile = {
        avg_sentence_length: avgLen,
        verb_density: 0.29,
        dialogue_ratio: dialogueRatio,
        narration_habit: '去水分短句直推，情绪藏在动作与物件细节中，拒绝上帝视角总结。',
        pacing_curve: '开篇 260 字建立压迫 → 每 650 字一次微反转 → 章末 100 字强悬念',
        hook_density: '2.4 钩 / 3000 字',
        forbidden_cliches: ['不由得', '深吸一口气', '眼神骤冷', '空气仿佛凝固'],
        signature_techniques: ['三段式短句加速', '对话打断制造张力', '冷峻物件特写'],
      }
      const specMd = `### 《${sourceTitle} · 赛道开篇与节奏规范》
1. **开篇黄金 300 字**：跳过日常起床与人物履历，直接切入「利益被夺 / 生死倒计时」的第一现场。
2. **镜头切换节奏**：平均句长控制在 **${avgLen} 字** 左右，战斗或对峙段落连续使用 3 句以上 12 字内短句拉高紧迫感。
3. **对话与旁白配比**：对话占比约 **${Math.round(dialogueRatio * 100)}%**，严禁用旁白替读者总结情绪，必须通过动作停顿与对手反应外化爽感。
4. **金手指落地准则**：首章完成“感知异常 → 首次触发 → 可量化回报”闭环，同时埋下明确代价红线。
5. **去 AI 味红线**：彻底禁用翻译腔与情绪总结词，人物台词须贴合身份阶层。`

      const blueprint: BookBlueprint = {
        ...MOCK_DEFAULT_BLUEPRINT,
        title: `${sourceTitle}（拆书立项派生版）`,
        opening_and_pacing_spec_md: specMd,
        custom_style_profile: styleFingerprint,
      }
      const mockAssetCards: DeconstructAssetCard[] = [
        {
          id: 'card_style_01',
          category: 'style_fingerprint',
          title: '句长与节奏区间指纹',
          pattern: `控制均句长约 ${Math.max(8, avgLen - 5)}–${avgLen + 6} 字，对话比维持 ${Math.round(Math.max(0.08, dialogueRatio - 0.08) * 100)}–${Math.round(Math.min(0.85, dialogueRatio + 0.08) * 100)}%。`,
          evidence_chapters: [1, 2, 3],
          confidence_scope: 'opening_only',
          suggested_slot: 'prose_dialogue',
          style_metrics: {
            dialogue_ratio_range: [
              Number(Math.max(0.05, dialogueRatio - 0.08).toFixed(2)),
              Number(Math.min(0.85, dialogueRatio + 0.08).toFixed(2)),
            ],
            avg_sentence_len_range: [Math.max(8, avgLen - 5), avgLen + 6],
            paragraph_len_range: [24, 95],
            max_em_dash_per_1k: 3,
            banned_cliches: [],
          },
        },
        {
          id: 'card_opening_01',
          category: 'opening_formula',
          title: '黄金首章压迫切入公式',
          pattern: '首段直接切入危机现场与利益冲突，前 300 字亮出主角处境，章末抛出追读钩子。',
          evidence_chapters: [1],
          confidence_scope: 'opening_only',
          suggested_slot: 'outline_rhythm',
        },
        {
          id: 'card_hook_01',
          category: 'suspense_hooks',
          title: '反转揭秘型断章',
          pattern: '章末停在局势骤变或底牌初现瞬间，用信息差拉高下章翻页欲。',
          evidence_chapters: [1, 2],
          confidence_scope: 'opening_only',
          suggested_slot: 'outline_rhythm',
        },
        {
          id: 'card_char_01',
          category: 'character_frames',
          title: '压迫者与被压迫者博弈（已去人名化）',
          pattern: '上位施压方借规则发难，主角借信息差拆招，形成持续逆袭张力。',
          evidence_chapters: [1, 2],
          confidence_scope: 'opening_only',
          suggested_slot: 'prose_dialogue',
        },
        {
          id: 'card_payoff_01',
          category: 'payoff_beats',
          title: '小高潮/嗨点释放周期',
          pattern: '每轮蓄压后及时兑现局部突破与反制反馈，并配套明确代价或冷却约束。',
          evidence_chapters: [2, 3],
          confidence_scope: 'opening_only',
          suggested_slot: 'outline_rhythm',
        },
      ]
      const extra: BlueprintGenerateExtra = {
        opening_and_pacing_spec_md: specMd,
        style_fingerprint: styleFingerprint,
        socratic_checks: MOCK_SOCRATIC_CHECKS,
        asset_cards: mockAssetCards,
        card_counts: {
          style_fingerprint: 1,
          opening_formula: 1,
          suspense_hooks: 1,
          character_frames: 1,
          payoff_beats: 1,
        },
        sample_scope: 'opening_only',
        sample_scope_label: '前 3 章 · 开书层样本（高置信开篇/文风，非长线结论）',
      }
      upsertMockKit(kitId, blueprint, req.mode, extra)
      return { kit_id: kitId, blueprint, extra }
    }

    if (req.mode === 'forge_remix') {
      const slots = Array.isArray(p.slots)
        ? (p.slots as RemixSlotPayload[])
        : []
      const refs = Array.isArray(p.references)
        ? (p.references as Array<{ title?: string; weight?: number; selling_point?: string; tags?: string[]; elements?: RemixElementKey[] }>)
        : []
      const normalizedSlots =
        slots.length > 0
          ? slots.map((s) => {
              const kit = s.type === 'kit' && s.kit_id ? mockKits.find((k) => k.kit_id === s.kit_id) : undefined
              return {
                title: s.title || kit?.blueprint?.title || kit?.title || '对标书',
                weight: Number(s.weight ?? 0),
                selling_point: s.selling_point || s.summary || kit?.blueprint?.logline || '',
                tags: s.tags && s.tags.length > 0 ? s.tags : kit?.tags ?? [],
                elements: s.elements ?? [],
                kit_id: s.kit_id,
              }
            })
          : refs.map((r) => ({
              title: r.title || '对标书',
              weight: Number(r.weight ?? 0),
              selling_point: r.selling_point || '',
              tags: r.tags ?? [],
              elements: r.elements ?? [],
              kit_id: undefined,
            }))

      const elemLabelMap = Object.fromEntries(REMIX_ELEMENT_OPTIONS.map((o) => [o.key, o.label]))
      const antiRules = Array.isArray(p.anti_collision_rules)
        ? (p.anti_collision_rules as string[]).map((x) => String(x).trim()).filter(Boolean)
        : []
      const microInnovation =
        antiRules.join('；') ||
        String(p.micro_innovation ?? '引入差异化代价边界与原创势力架构，杜绝与对标书撞车')
      const summary = normalizedSlots
        .map((r) => {
          const elText = r.elements.length > 0 ? `[${r.elements.map((e) => elemLabelMap[e] ?? e).join('/')}]` : ''
          return `《${r.title}》${elText}(${r.weight}%)`
        })
        .join(' + ')
      const pickFor = (el: RemixElementKey) => {
        const matched = normalizedSlots.filter((s) => s.elements.includes(el)).sort((a, b) => b.weight - a.weight)
        if (matched.length > 0) return { slot: matched[0], fallback: false }
        const top = [...normalizedSlots].sort((a, b) => b.weight - a.weight)[0]
        return { slot: top, fallback: true }
      }
      const elementMapping: BlueprintGenerateExtra['element_mapping'] = {}
      for (const opt of REMIX_ELEMENT_OPTIONS) {
        const picked = pickFor(opt.key)
        if (picked.slot) {
          elementMapping[opt.key] = {
            element: opt.key,
            label: opt.label,
            source_title: picked.slot.title,
            source_kit_id: picked.slot.kit_id,
            weight_percent: picked.slot.weight,
            is_fallback: picked.fallback,
          }
        }
      }
      const pairs: CollisionPairReport[] = []
      const warnings: string[] = []
      let maxOverlap = 0
      for (let i = 0; i < normalizedSlots.length; i += 1) {
        for (let j = i + 1; j < normalizedSlots.length; j += 1) {
          const a = normalizedSlots[i]
          const b = normalizedSlots[j]
          const setA = new Set(a.tags.map((t) => t.toLowerCase()))
          const setB = new Set(b.tags.map((t) => t.toLowerCase()))
          const shared = Array.from(setA).filter((t) => setB.has(t))
          const unionSize = new Set([...setA, ...setB]).size
          const jaccard = unionSize > 0 ? Number((shared.length / unionSize).toFixed(3)) : 0
          maxOverlap = Math.max(maxOverlap, jaccard)
          const risk: 'high' | 'medium' | 'low' = jaccard >= 0.55 ? 'high' : jaccard >= 0.3 ? 'medium' : 'low'
          const suggestion =
            risk === 'high'
              ? `《${a.title}》与《${b.title}》标签重合度偏高，建议替换跨赛道对标。`
              : risk === 'medium'
                ? `《${a.title}》与《${b.title}》存在中度元素重叠，建议强化微创新区隔。`
                : '跨元素互补性良好，撞车风险低。'
          if (risk !== 'low') warnings.push(suggestion)
          pairs.push({
            source_a: a.title,
            source_b: b.title,
            tag_jaccard: jaccard,
            shared_tags: shared,
            gf_overlap: jaccard,
            risk_level: risk,
            suggestion,
          })
        }
      }
      const collisionReport: CollisionReport = {
        overall_risk: maxOverlap >= 0.55 ? 'high' : maxOverlap >= 0.3 ? 'medium' : 'low',
        max_overlap_score: maxOverlap,
        pairs,
        warnings,
      }

      const customTitle = String(p.title ?? p.working_title ?? '').trim() || '熔炉破界：双轨微创新立项书'
      const mergedTags = Array.from(
        new Set([...normalizedSlots.flatMap((s) => s.tags), '三书熔炉', '防撞车微创新'])
      ).slice(0, 6)
      const worldSrc = pickFor('world').slot
      const protSrc = pickFor('protagonist').slot
      const gfSrc = pickFor('golden_finger').slot
      const blueprint: BookBlueprint = {
        ...MOCK_DEFAULT_BLUEPRINT,
        title: customTitle,
        genre: String(p.genre ?? '玄幻高武 · 多书熔炉融合'),
        tags: mergedTags,
        world_setting: worldSrc
          ? `承接《${worldSrc.title}》世界观张力并 100% 重构势力地标：${worldSrc.selling_point || MOCK_DEFAULT_BLUEPRINT.world_setting}`
          : MOCK_DEFAULT_BLUEPRINT.world_setting,
        protagonist: {
          ...MOCK_DEFAULT_BLUEPRINT.protagonist,
          identity: protSrc ? `融合《${protSrc.title}》主角弧光的原创主角` : MOCK_DEFAULT_BLUEPRINT.protagonist.identity,
          golden_finger: gfSrc
            ? `重构自《${gfSrc.title}》的核心机制（${gfSrc.selling_point || '差异化代价机制'}）`
            : MOCK_DEFAULT_BLUEPRINT.protagonist.golden_finger,
        },
        logline: `融合 ${summary || '多本爆款核心基因'}，叠加防撞车约束「${microInnovation}」，打造差异化长篇立项。`,
        core_selling_points: [
          `元素配方：${summary || '多书权重配比'}`,
          `防撞车微创新：${microInnovation}`,
          '开篇黄金三章已完成节奏锚定，确保前万字追读留存拉满',
        ],
      }
      const extra: BlueprintGenerateExtra = {
        remix_summary: summary,
        element_mapping: elementMapping,
        collision_report: collisionReport,
        anti_collision_checks:
          antiRules.length > 0
            ? antiRules
            : [
                '核心金手指触发载体与对标书完全区隔（原创代价规则）',
                '主要势力命名、力量境界与世界地理 100% 重构去重',
                `已将微创新要求注入世界观硬约束：${microInnovation}`,
              ],
        socratic_checks: MOCK_SOCRATIC_CHECKS,
      }
      upsertMockKit(kitId, blueprint, req.mode, extra)
      return { kit_id: kitId, blueprint, extra }
    }

    if (req.mode === 'spark_card') {
      const channel = String(p.channel ?? '男频')
      const genre = String(p.genre ?? '民俗仙侠 / 玄幻脑洞')
      const tags = Array.isArray(p.tags) ? (p.tags as string[]) : ['高概念', '杀伐果断']
      const seed = p.seed != null ? Number(p.seed) : 1
      const dims = Array.isArray(p.dimensions) ? (p.dimensions as SparkDimensionKey[]) : undefined
      const selections = (p.selections && typeof p.selections === 'object' ? p.selections : {}) as Record<string, number>

      const drawn = buildDynamicSparkCards({ channel, genre, tags, seed, dimensions: dims })
      const passedSpark = asRecord(p.spark_grids)
      const passedExtra = asRecord(p.extra_grids)
      const worldList = Array.isArray(passedSpark.world_cards) ? (passedSpark.world_cards as SparkCardItem[]) : drawn.grids.world ?? []
      const protList = Array.isArray(passedSpark.protagonist_cards) ? (passedSpark.protagonist_cards as SparkCardItem[]) : drawn.grids.protagonist ?? []
      const gfList = Array.isArray(passedSpark.golden_finger_cards) ? (passedSpark.golden_finger_cards as SparkCardItem[]) : drawn.grids.golden_finger ?? []
      const conflictList = Array.isArray(passedExtra.conflict_cards) ? (passedExtra.conflict_cards as SparkCardItem[]) : drawn.grids.conflict ?? []
      const nemesisList = Array.isArray(passedExtra.nemesis_cards) ? (passedExtra.nemesis_cards as SparkCardItem[]) : drawn.grids.nemesis ?? []
      const relList = Array.isArray(passedExtra.relationship_cards) ? (passedExtra.relationship_cards as SparkCardItem[]) : drawn.grids.relationship ?? []
      const rhythmList = Array.isArray(passedExtra.rhythm_cards) ? (passedExtra.rhythm_cards as SparkCardItem[]) : drawn.grids.rhythm ?? []

      const wCard = worldList[selections.world ?? 0] ?? worldList.find((c) => c.id === String(p.selected_world_card ?? '')) ?? worldList[0]
      const pCard = protList[selections.protagonist ?? 0] ?? protList.find((c) => c.id === String(p.selected_protagonist_card ?? '')) ?? protList[0]
      const gCard = gfList[selections.golden_finger ?? 0] ?? gfList.find((c) => c.id === String(p.selected_golden_finger_card ?? '')) ?? gfList[0]
      const cCard = selections.conflict != null ? conflictList[selections.conflict] : undefined
      const nCard = selections.nemesis != null ? nemesisList[selections.nemesis] : undefined
      const rCard = selections.relationship != null ? relList[selections.relationship] : undefined
      const rhCard = selections.rhythm != null ? rhythmList[selections.rhythm] : undefined

      const generatedTitle =
        wCard && pCard && gCard
          ? `${wCard.title.slice(0, 4)}：从${pCard.title}开始，靠${gCard.title.split('·')[0].trim()}破局`
          : MOCK_DEFAULT_BLUEPRINT.title

      const extraConstraints: BlueprintHardConstraint[] = []
      if (nCard) {
        extraConstraints.push({
          id: 'hc_spark_nemesis_redline',
          category: '角色红线',
          title: `宿敌压迫红线：${nCard.title}`,
          rule: `宿敌「${nCard.subtitle || nCard.title}」智商全程在线：${nCard.description}`,
          strictness: 'hard',
        })
      }
      if (rCard) {
        extraConstraints.push({
          id: 'hc_spark_rel_redline',
          category: '角色红线',
          title: `关系张力红线：${rCard.title}`,
          rule: `关系主轴保持「${rCard.subtitle || rCard.title}」拉扯节奏：${rCard.description}`,
          strictness: 'hard',
        })
      }

      const blueprint: BookBlueprint = {
        ...MOCK_DEFAULT_BLUEPRINT,
        title: generatedTitle,
        channel,
        genre,
        tags: Array.from(
          new Set([
            ...tags,
            ...(wCard?.tags ?? []),
            ...(gCard?.tags ?? []),
            ...(cCard?.tags ?? []),
          ])
        ).slice(0, 6),
        world_setting: wCard ? `${wCard.title}：${wCard.description}` : MOCK_DEFAULT_BLUEPRINT.world_setting,
        protagonist: {
          ...MOCK_DEFAULT_BLUEPRINT.protagonist,
          identity: pCard ? `${pCard.title}（${pCard.subtitle ?? ''}）` : MOCK_DEFAULT_BLUEPRINT.protagonist.identity,
          golden_finger: gCard ? `${gCard.title}：${gCard.description}` : MOCK_DEFAULT_BLUEPRINT.protagonist.golden_finger,
        },
        hard_constraints: [...MOCK_DEFAULT_BLUEPRINT.hard_constraints, ...extraConstraints],
        custom_style_profile: rhCard
          ? {
              ...(MOCK_DEFAULT_BLUEPRINT.custom_style_profile as StyleFingerprintProfile),
              pacing_curve: `${rhCard.title}：${rhCard.description}`,
            }
          : MOCK_DEFAULT_BLUEPRINT.custom_style_profile,
        golden_blurb:
          wCard && pCard && gCard
            ? `${cCard ? `【核心冲突 · ${cCard.title}】${cCard.description}\n` : ''}在「${wCard.title}」的铁律下，${wCard.description}\n主角身为「${pCard.title}」，${pCard.description}\n绝境中他觉醒「${gCard.title}」——${gCard.description}${nCard ? `\n宿敌「${nCard.title}」虎视眈眈：${nCard.description}` : ''}${rCard ? `\n关系张力「${rCard.title}」：${rCard.description}` : ''}`
            : MOCK_DEFAULT_BLUEPRINT.golden_blurb,
      }

      const extra: BlueprintGenerateExtra = {
        world_cards: worldList,
        protagonist_cards: protList,
        golden_finger_cards: gfList,
        conflict_cards: conflictList.length > 0 ? conflictList : undefined,
        nemesis_cards: nemesisList.length > 0 ? nemesisList : undefined,
        relationship_cards: relList.length > 0 ? relList : undefined,
        rhythm_cards: rhythmList.length > 0 ? rhythmList : undefined,
        socratic_checks: MOCK_SOCRATIC_CHECKS,
      }
      upsertMockKit(kitId, blueprint, req.mode, extra)
      return { kit_id: kitId, blueprint, extra }
    }

    // market_radar direct blueprint
    const conceptTitle = String(p.title ?? '').trim()
    const gfOverride = String(p.golden_finger ?? '').trim()
    const hookOverride = String(p.opening_hook ?? '').trim()
    const focusCombo = String(p.focus_combo ?? '').trim()
    const extraPainConstraints = Array.isArray(p.extra_constraints)
      ? (p.extra_constraints as string[])
          .map((c) => String(c).trim())
          .filter(Boolean)
          .map((rule, idx) => ({
            id: `hc_radar_custom_${idx + 1}`,
            category: '禁忌铁律' as const,
            title: `读者痛点定制约束 #${idx + 1}`,
            rule,
            strictness: 'hard' as const,
          }))
      : []
    const blueprint: BookBlueprint = {
      ...MOCK_DEFAULT_BLUEPRINT,
      title: conceptTitle || MOCK_DEFAULT_BLUEPRINT.title,
      genre: String(p.genre ?? MOCK_DEFAULT_BLUEPRINT.genre),
      logline: String(p.logline ?? MOCK_DEFAULT_BLUEPRINT.logline),
      tags: Array.isArray(p.tags) && p.tags.length > 0 ? (p.tags as string[]) : MOCK_DEFAULT_BLUEPRINT.tags,
      protagonist: {
        ...MOCK_DEFAULT_BLUEPRINT.protagonist,
        golden_finger: gfOverride || MOCK_DEFAULT_BLUEPRINT.protagonist.golden_finger,
      },
      golden_blurb: [
        focusCombo ? `【微创新组合：${focusCombo}】` : '',
        String(p.logline ?? MOCK_DEFAULT_BLUEPRINT.logline),
        gfOverride ? `核心底牌：${gfOverride}` : '',
        hookOverride ? `开篇钩子：${hookOverride}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      hard_constraints: [...MOCK_DEFAULT_BLUEPRINT.hard_constraints, ...extraPainConstraints],
    }
    const extra: BlueprintGenerateExtra = {
      socratic_checks: MOCK_SOCRATIC_CHECKS,
      opening_and_pacing_spec_md: blueprint.opening_and_pacing_spec_md,
      style_fingerprint: blueprint.custom_style_profile,
    }
    upsertMockKit(kitId, blueprint, req.mode, extra)
    return { kit_id: kitId, blueprint, extra }
  }

  const adaptedPayload: Record<string, unknown> = { ...req.payload }
  if (req.mode === 'forge_remix') {
    if (Array.isArray(req.payload.slots) && req.payload.slots.length > 0) {
      adaptedPayload.title = req.payload.title || req.payload.working_title
      adaptedPayload.slots = req.payload.slots
    } else if (Array.isArray(req.payload.references) && !req.payload.sources) {
      const refs = req.payload.references as Array<Record<string, unknown>>
      adaptedPayload.title = req.payload.working_title || req.payload.title
      adaptedPayload.sources = refs.map((r) => ({
        title: String(r.title ?? '参考样章'),
        genre: String(req.payload.genre ?? '都市高武'),
        summary: String(r.selling_point ?? ''),
        element_focus: String(r.selling_point ?? ''),
      }))
      adaptedPayload.weights = refs.map((r) => Number(r.weight ?? 0))
    }
    if (req.payload.micro_innovation && !Array.isArray(adaptedPayload.anti_collision_rules)) {
      adaptedPayload.anti_collision_rules = [String(req.payload.micro_innovation)]
    }
  } else if (req.mode === 'spark_card') {
    const parseCardIdx = (val: unknown): number => {
      const m = String(val ?? '').match(/(\d+)/)
      return m ? Math.max(0, Math.min(8, Number(m[1]) - 1)) : 0
    }
    if (adaptedPayload.world_index == null && req.payload.selected_world_card) {
      adaptedPayload.world_index = parseCardIdx(req.payload.selected_world_card)
    }
    if (adaptedPayload.protagonist_index == null && req.payload.selected_protagonist_card) {
      adaptedPayload.protagonist_index = parseCardIdx(req.payload.selected_protagonist_card)
    }
    if (adaptedPayload.golden_finger_index == null && req.payload.selected_golden_finger_card) {
      adaptedPayload.golden_finger_index = parseCardIdx(req.payload.selected_golden_finger_card)
    }
  }

  const raw = await prewritingFetch<Record<string, unknown>>('/api/v1/prewriting/blueprints/generate', {
    method: 'POST',
    body: JSON.stringify({ ...req, payload: adaptedPayload }),
  })
  const blueprint = normalizeBlueprint(raw.blueprint)
  const rawNotes = asRecord(raw.deconstruction_notes)
  const rawStyle = asRecord(raw.extracted_style)
  const rawGrids = asRecord(raw.spark_grids)
  const bpRaw = asRecord(raw.blueprint)
  const rawSocratic = Array.isArray(bpRaw.socratic_checks) ? bpRaw.socratic_checks : []
  const rawExtra = asRecord(raw.extra)
  const rawRecipeList = Array.isArray(rawNotes.recipe)
    ? (rawNotes.recipe as Array<Record<string, unknown>>)
    : Array.isArray(rawNotes.remix_recipe)
      ? (rawNotes.remix_recipe as Array<Record<string, unknown>>)
      : []

  const mergedExtra: BlueprintGenerateExtra = {
    ...(rawExtra as BlueprintGenerateExtra),
    world_cards:
      (rawExtra.world_cards as SparkCardItem[] | undefined) ??
      normalizeSparkCardList(rawGrids.world_cards, 'world'),
    protagonist_cards:
      (rawExtra.protagonist_cards as SparkCardItem[] | undefined) ??
      normalizeSparkCardList(rawGrids.protagonist_cards, 'protagonist'),
    golden_finger_cards:
      (rawExtra.golden_finger_cards as SparkCardItem[] | undefined) ??
      normalizeSparkCardList(rawGrids.golden_finger_cards, 'golden_finger'),
    conflict_cards:
      (rawExtra.conflict_cards as SparkCardItem[] | undefined) ??
      normalizeSparkCardList(rawGrids.conflict_cards, 'conflict'),
    nemesis_cards:
      (rawExtra.nemesis_cards as SparkCardItem[] | undefined) ??
      normalizeSparkCardList(rawGrids.nemesis_cards, 'nemesis'),
    relationship_cards:
      (rawExtra.relationship_cards as SparkCardItem[] | undefined) ??
      normalizeSparkCardList(rawGrids.relationship_cards, 'relationship'),
    rhythm_cards:
      (rawExtra.rhythm_cards as SparkCardItem[] | undefined) ??
      normalizeSparkCardList(rawGrids.rhythm_cards, 'rhythm'),
    socratic_checks:
      (rawExtra.socratic_checks as SocraticCheckItem[] | undefined) ??
      rawSocratic.map((item, idx) => {
        const s = asRecord(item)
        return {
          id: `soc_${idx + 1}`,
          dimension: `逻辑体检 #${idx + 1}`,
          question: String(s.question ?? ''),
          risk_level: String(s.risk ?? '').includes('高') ? 'high' : 'medium',
          convergence_advice: String(s.recommendation ?? ''),
        }
      }),
    opening_and_pacing_spec_md:
      (rawExtra.opening_and_pacing_spec_md as string | undefined) ??
      (rawNotes.norm_markdown ? String(rawNotes.norm_markdown) : blueprint.opening_and_pacing_spec_md),
    style_fingerprint:
      (rawExtra.style_fingerprint as StyleFingerprintProfile | undefined) ??
      (Object.keys(rawStyle).length > 0
        ? (rawStyle as unknown as StyleFingerprintProfile)
        : blueprint.custom_style_profile),
    empirical_metrics:
      (rawExtra.empirical_metrics as EmpiricalMetrics | undefined) ??
      (rawNotes.empirical_metrics && typeof rawNotes.empirical_metrics === 'object'
        ? (rawNotes.empirical_metrics as EmpiricalMetrics)
        : undefined),
    asset_cards: Array.isArray(rawExtra.asset_cards)
      ? (rawExtra.asset_cards as DeconstructAssetCard[])
      : Array.isArray(rawNotes.asset_cards)
        ? (rawNotes.asset_cards as DeconstructAssetCard[])
        : undefined,
    card_counts:
      (rawExtra.card_counts as DeconstructCardCounts | undefined) ??
      (rawNotes.card_counts && typeof rawNotes.card_counts === 'object'
        ? (rawNotes.card_counts as DeconstructCardCounts)
        : undefined),
    sample_scope:
      (rawExtra.sample_scope as DeconstructSampleScope | undefined) ??
      (rawNotes.sample_scope === 'long_arc' || rawNotes.sample_scope === 'opening_only'
        ? (rawNotes.sample_scope as DeconstructSampleScope)
        : undefined),
    sample_scope_label:
      (rawExtra.sample_scope_label as string | undefined) ??
      (rawNotes.sample_scope_label ? String(rawNotes.sample_scope_label) : undefined),
    remix_summary:
      (rawExtra.remix_summary as string | undefined) ??
      (rawRecipeList.length > 0
        ? rawRecipeList
            .map((r) => {
              const t = String(r.title ?? r.source_title ?? '')
              const w = Number(r.weight ?? r.weight_percent ?? 0)
              const f = r.element_focus ? `[${String(r.element_focus)}]` : ''
              return `《${t}》${f}(${w}%)`
            })
            .join(' + ')
        : undefined),
    anti_collision_checks:
      (rawExtra.anti_collision_checks as string[] | undefined) ??
      asStringArray(rawNotes.anti_collision_rules ?? rawNotes.anti_collision_strategy),
    collision_report:
      (rawExtra.collision_report as CollisionReport | undefined) ??
      (rawNotes.collision_report && typeof rawNotes.collision_report === 'object'
        ? (rawNotes.collision_report as CollisionReport)
        : undefined),
    element_mapping:
      (rawExtra.element_mapping as BlueprintGenerateExtra['element_mapping']) ??
      (rawNotes.element_mapping && typeof rawNotes.element_mapping === 'object'
        ? (rawNotes.element_mapping as BlueprintGenerateExtra['element_mapping'])
        : undefined),
  }
  return {
    kit_id: String(raw.kit_id ?? req.kit_id ?? ''),
    blueprint,
    extra: mergedExtra,
  }
}

function normalizeSparkCardList(arr: unknown, dim: SparkDimensionKey): SparkCardItem[] | undefined {
  if (!Array.isArray(arr)) return undefined
  const prefix = dim === 'protagonist' ? 'protag' : dim === 'golden_finger' ? 'gf' : dim === 'relationship' ? 'rel' : dim
  return arr.map((item, idx) => {
    const c = asRecord(item)
    let subtitle: string | undefined
    let description = ''
    if (dim === 'world') {
      subtitle = c.tagline ? String(c.tagline) : undefined
      description = String(c.detail ?? c.description ?? '')
    } else if (dim === 'protagonist') {
      subtitle = c.name ? String(c.name) : undefined
      description = String(c.persona ?? c.description ?? '')
    } else if (dim === 'golden_finger') {
      subtitle = c.cost_or_limit ? `代价：${String(c.cost_or_limit)}` : undefined
      description = String(c.mechanism ?? c.description ?? '')
    } else if (dim === 'conflict') {
      subtitle = c.stakes ? String(c.stakes) : undefined
      description = String(c.premise ?? c.description ?? '')
    } else if (dim === 'nemesis') {
      subtitle = c.name ? `${String(c.name)} · 宿敌` : undefined
      description = String(c.threat ?? c.description ?? '')
    } else if (dim === 'relationship') {
      subtitle = c.arc ? String(c.arc) : undefined
      description = String(c.dynamic ?? c.description ?? '')
    } else {
      subtitle = c.payoff_frequency ? String(c.payoff_frequency) : undefined
      description = String(c.beat_pattern ?? c.description ?? '')
    }
    const rawTags = asStringArray(c.tags)
    return {
      id: String(c.id ?? `${prefix}_${idx + 1}`),
      index: typeof c.index === 'number' ? c.index : idx,
      title: String(c.title ?? c.name ?? `卡片 #${idx + 1}`),
      subtitle,
      description,
      tags:
        rawTags.length > 0
          ? rawTags
          : dim === 'golden_finger'
            ? [
                String(c.growth_path ?? '阶段进化')
                  .split('→')[0]
                  .trim() || '机制外挂',
                '代价清晰',
              ]
            : [],
      hook_strength: typeof c.hook_strength === 'number' ? c.hook_strength : 94 - (idx % 6),
      locked: Boolean(c.locked),
      raw: c,
    }
  })
}

export async function listRemixCandidates(params?: {
  source?: RemixSourceType
  q?: string
  tag?: string
  limit?: number
}): Promise<RemixCandidate[]> {
  if (IS_MOCK_MODE) {
    await sleep(120)
    const out: RemixCandidate[] = []
    for (const kit of mockKits) {
      if (kit.mode === 'single_deconstruct' && kit.blueprint) {
        out.push({
          candidate_id: kit.kit_id,
          source_type: 'deconstruct',
          kit_id: kit.kit_id,
          title: kit.blueprint.title || kit.title,
          genre: kit.blueprint.genre || '拆书样本',
          tags: kit.blueprint.tags || kit.tags,
          summary: kit.blueprint.logline || kit.blueprint.golden_blurb || '',
          board_label: '单本爆款拆书档案',
          has_style_fingerprint: Boolean(kit.extra?.style_fingerprint || kit.blueprint.custom_style_profile),
          captured_at: kit.captured_at,
        })
      } else if (kit.has_blueprint && kit.blueprint) {
        out.push({
          candidate_id: kit.kit_id,
          source_type: 'blueprint',
          kit_id: kit.kit_id,
          title: kit.blueprint.title || kit.title,
          genre: kit.blueprint.genre || '立项蓝图',
          tags: kit.blueprint.tags || kit.tags,
          summary: kit.blueprint.logline || kit.blueprint.golden_blurb || '',
          board_label: '已有立项蓝图',
          has_style_fingerprint: Boolean(kit.extra?.style_fingerprint || kit.blueprint.custom_style_profile),
          captured_at: kit.captured_at,
        })
      }
      for (let i = 0; i < (kit.normalized_items ?? []).length; i += 1) {
        const it = kit.normalized_items[i]
        out.push({
          candidate_id: `${kit.kit_id}#rank${it.rank ?? i + 1}`,
          source_type: 'rank_item',
          kit_id: kit.kit_id,
          title: it.title,
          genre: it.genre || (it.tags?.[0] ?? ''),
          tags: it.tags ?? [],
          summary: it.blurb || it.hook || '',
          heat_label: it.heat_score ? String(it.heat_score) : null,
          board_label: `${kit.source_platform} · ${kit.board_name}`,
          has_style_fingerprint: false,
          captured_at: kit.captured_at,
        })
      }
    }
    const q = (params?.q ?? '').trim().toLowerCase()
    const tag = (params?.tag ?? '').trim().toLowerCase()
    return out
      .filter((c) => (!params?.source ? true : c.source_type === params.source))
      .filter((c) => (!q ? true : `${c.title} ${c.genre} ${c.summary} ${c.tags.join(' ')}`.toLowerCase().includes(q)))
      .filter((c) => (!tag ? true : c.tags.some((t) => t.toLowerCase().includes(tag)) || c.genre.toLowerCase().includes(tag)))
      .slice(0, params?.limit ?? 50)
  }

  const sp = new URLSearchParams()
  if (params?.source) sp.set('source', params.source)
  if (params?.q?.trim()) sp.set('q', params.q.trim())
  if (params?.tag?.trim()) sp.set('tag', params.tag.trim())
  if (params?.limit) sp.set('limit', String(params.limit))
  const qs = sp.toString() ? `?${sp.toString()}` : ''
  const raw = await prewritingFetch<unknown>(`/api/v1/prewriting/remix-candidates${qs}`)
  const rows = Array.isArray(raw) ? raw : []
  return rows.map((item) => {
    const r = asRecord(item)
    return {
      candidate_id: String(r.candidate_id ?? ''),
      source_type: (r.source_type === 'deconstruct' || r.source_type === 'rank_item' ? r.source_type : 'blueprint') as RemixSourceType,
      kit_id: r.kit_id ? String(r.kit_id) : null,
      title: decodeFanqiePuaText(String(r.title ?? '')),
      genre: decodeFanqiePuaText(String(r.genre ?? '')),
      tags: asStringArray(r.tags).map((t) => decodeFanqiePuaText(t)),
      summary: decodeFanqiePuaText(String(r.summary ?? '')),
      heat_label: r.heat_label ? decodeFanqiePuaText(String(r.heat_label)) : null,
      board_label: r.board_label ? decodeFanqiePuaText(String(r.board_label)) : null,
      has_style_fingerprint: Boolean(r.has_style_fingerprint),
      captured_at: String(r.captured_at ?? '').slice(0, 16).replace('T', ' '),
    }
  })
}

export async function drawSparkCards(req: SparkCardDrawRequest): Promise<SparkCardDrawResponse> {
  if (IS_MOCK_MODE) {
    await sleep(260)
    const built = buildDynamicSparkCards({
      channel: req.channel,
      genre: req.genre,
      tags: req.tags,
      seed: req.seed,
      dimensions: req.dimensions,
      locked: req.locked,
    })
    return {
      channel: req.channel,
      genre: req.genre,
      tags: req.tags,
      dimensions: built.dimensions,
      grids: built.grids,
    }
  }

  const serializedLocked: Record<string, Array<Record<string, unknown>>> = {}
  if (req.locked) {
    for (const [dim, cards] of Object.entries(req.locked)) {
      if (!Array.isArray(cards) || cards.length === 0) continue
      serializedLocked[dim] = cards.map((c) => ({
        ...(c.raw ?? {
          id: c.id,
          title: c.title,
          tagline: c.subtitle,
          detail: c.description,
          mechanism: c.description,
          persona: c.description,
          premise: c.description,
          threat: c.description,
          dynamic: c.description,
          beat_pattern: c.description,
          tags: c.tags,
        }),
        index: c.index,
        locked: true,
      }))
    }
  }

  const raw = await prewritingFetch<Record<string, unknown>>('/api/v1/prewriting/spark-cards/draw', {
    method: 'POST',
    body: JSON.stringify({
      channel: req.channel,
      genre: req.genre,
      tags: req.tags,
      seed: req.seed,
      dimensions: req.dimensions,
      locked: serializedLocked,
    }),
  })
  const extraGrids = asRecord(raw.extra_grids)
  const dims = Array.isArray(raw.dimensions)
    ? (raw.dimensions as SparkDimensionKey[])
    : defaultSparkDimensionsForChannel(req.channel)
  const grids: Partial<Record<SparkDimensionKey, SparkCardItem[]>> = {
    world: normalizeSparkCardList(raw.world_cards, 'world'),
    protagonist: normalizeSparkCardList(raw.protagonist_cards, 'protagonist'),
    golden_finger: normalizeSparkCardList(raw.golden_finger_cards, 'golden_finger'),
  }
  for (const dim of ['conflict', 'nemesis', 'relationship', 'rhythm'] as const) {
    const gk = `${dim}_cards`
    const list = normalizeSparkCardList(extraGrids[gk] ?? raw[gk], dim)
    if (list && list.length > 0) {
      grids[dim] = list
    }
  }
  return {
    channel: String(raw.channel ?? req.channel),
    genre: String(raw.genre ?? req.genre),
    tags: asStringArray(raw.tags),
    dimensions: dims,
    grids,
  }
}

function upsertMockKit(
  kitId: string,
  blueprint: BookBlueprint,
  mode: BlueprintGenerateMode,
  extra: BlueprintGenerateExtra
) {
  const idx = mockKits.findIndex((k) => k.kit_id === kitId)
  if (idx >= 0) {
    mockKits = mockKits.map((k, i) =>
      i === idx
        ? {
            ...k,
            title: blueprint.title,
            mode,
            has_blueprint: true,
            blueprint,
            extra: { ...(k.extra ?? {}), ...extra },
          }
        : k
    )
  } else {
    mockKits = [
      {
        kit_id: kitId,
        title: blueprint.title,
        source_platform: mode === 'spark_card' ? '灵感九宫格' : mode === 'forge_remix' ? '三书熔炉' : '爆款拆书',
        board_name: mode,
        mode,
        captured_at: nowTimeString(),
        items_count: 1,
        has_blueprint: true,
        tags: blueprint.tags,
        normalized_items: [],
        market_insights: null,
        blueprint,
        extra,
      },
      ...mockKits,
    ]
  }
}

export async function instantiateBookFromKit(
  kitId: string,
  req: InstantiateBookRequest,
  mockBlueprintFallback?: BookBlueprint
): Promise<InstantiateBookResponse> {
  if (IS_MOCK_MODE) {
    await sleep(420)
    const kit = mockKits.find((k) => k.kit_id === kitId)
    const bp = mockBlueprintFallback ?? kit?.blueprint ?? MOCK_DEFAULT_BLUEPRINT
    const finalTitle = req.title_override?.trim() || bp.title
    const newBookId = makeMockId('book')
    seedMockOutlineTreeForBook(newBookId, finalTitle, req.branch_mode, bp)
    let boundProfileId = req.trend_profile_id ?? null
    let boundProfileVer: number | null = boundProfileId ? 1 : null
    if (!boundProfileId && req.platform_target) {
      const frozen = await freezeKitToProfile(kitId, {
        platform_target: req.platform_target,
        name: `${finalTitle} 契约`,
      })
      registerMockTrendProfile(frozen)
      boundProfileId = frozen.profile_id
      boundProfileVer = frozen.version
    }
    return {
      book_id: newBookId,
      kit_id: kitId,
      branch_mode: req.branch_mode,
      title: finalTitle,
      lore_chunks_indexed: 18,
      hard_constraints_count: bp.hard_constraints.length,
      custom_style_profile: bp.custom_style_profile,
      trend_profile_id: boundProfileId,
      trend_profile_version: boundProfileVer,
    }
  }

  const raw = await prewritingFetch<Record<string, unknown>>(
    `/api/v1/prewriting/blueprints/${encodeURIComponent(kitId)}/instantiate`,
    {
      method: 'POST',
      body: JSON.stringify(req),
    }
  )
  return {
    book_id: String(raw.book_id ?? ''),
    kit_id: String(raw.kit_id ?? kitId),
    branch_mode: raw.branch_mode === 'B_outline_first' ? 'B_outline_first' : 'A_gold_first',
    title: String(raw.title ?? req.title_override ?? '新建作品'),
    lore_chunks_indexed: Number(raw.lore_chunks_indexed ?? 0),
    hard_constraints_count: Number(raw.hard_constraints_count ?? 0),
    custom_style_profile: asRecord(raw.custom_style_profile),
    trend_profile_id: raw.trend_profile_id ? String(raw.trend_profile_id) : null,
    trend_profile_version:
      raw.trend_profile_version != null ? Number(raw.trend_profile_version) : null,
  }
}

// ==================== 三级重型大纲树 API ====================

export async function getOutlineTree(bookId: string): Promise<OutlineTreeResponse> {
  if (IS_MOCK_MODE) {
    await sleep(160)
    return structuredClone(getOrCreateMockTree(bookId))
  }
  const raw = await prewritingFetch<Record<string, unknown>>(
    `/api/v1/books/${encodeURIComponent(bookId)}/outline/tree`
  )
  return normalizeOutlineTree(raw, bookId)
}

export async function generateBookOutlineL1(
  bookId: string,
  req: GenerateBookOutlineRequest
): Promise<OutlineTreeResponse> {
  if (IS_MOCK_MODE) {
    await sleep(480)
    const tree = getOrCreateMockTree(bookId)
    const tag = `[已局部刷新: ${req.module} · ${nowTimeString()}]`
    if (req.module === 'all' || req.module === 'mainline') {
      tree.book_outline.mainline_md = `${tree.book_outline.mainline_md.split('\n\n> ')[0]}\n\n> ${tag} ${
        req.premise ? `按前提「${req.premise}」重塑主线节拍，强化每 30 章大高潮兑现。` : '已结合已写黄金三章锚点同步主线张力。'
      }`
    }
    if (req.module === 'all' || req.module === 'power_system') {
      tree.book_outline.power_system_md = `${tree.book_outline.power_system_md.split('\n\n> ')[0]}\n\n> ${tag} 已校对战力天花板与反噬代价曲线，目标篇幅 ${req.target_chapters ?? 360} 章。`
    }
    if (req.module === 'all' || req.module === 'character_tree') {
      if (!tree.character_tree.characters.some((c) => c.id === 'char_mentor_new')) {
        tree.character_tree.characters.push({
          id: 'char_mentor_new',
          name: '墨七公',
          role: 'mentor',
          role_label: '隐世引路人',
          identity: '断臂古墨门残存长老',
          core_desire: '寻找能承受三道以上墨煞刻痕的传人',
          secret_or_flaw: '半身已石化，每出手一次寿元折损十年',
          arc_summary: '第一卷末现身传授镇魂古诀，第二卷为护主角突围燃尽残躯。',
        })
      }
    }
    if (req.module === 'all' || req.module === 'faction_bonds') {
      if (!tree.character_tree.faction_bonds.some((b) => b.id === 'bond_refresh_1')) {
        tree.character_tree.faction_bonds.push({
          id: 'bond_refresh_1',
          source: '墨门遗孤阵营',
          target: '古剑阁暗桩',
          bond_type: '历史宿怨 → 被迫结盟',
          tension: '三百年前灭门旧案双方各执一词',
          evolution: '面对太虚殿共同威胁时放下前嫌，共享地宫密道坐标。',
        })
      }
    }
    tree.book_outline.updated_at = nowTimeString()
    mockOutlineTrees.set(bookId, tree)
    return structuredClone(tree)
  }

  await prewritingFetch<Record<string, unknown>>(
    `/api/v1/books/${encodeURIComponent(bookId)}/outline/book`,
    {
      method: 'POST',
      body: JSON.stringify(req),
    }
  )
  return getOutlineTree(bookId)
}

export async function generateVolumesL2(
  bookId: string,
  req: GenerateVolumesRequest
): Promise<OutlineTreeResponse> {
  if (IS_MOCK_MODE) {
    await sleep(460)
    const tree = getOrCreateMockTree(bookId)
    const volCount = Math.max(1, Math.min(8, req.volume_count ?? 3))
    const perVol = Math.max(10, req.chapters_per_volume ?? 30)
    const titles = [
      '幽林斩枷',
      '黑风诡市',
      '剑斩太虚',
      '灰雾北征',
      '古神陨落',
      '重定山海',
      '终焉之契',
      '万古长明',
    ]
    tree.volumes = Array.from({ length: volCount }, (_, idx) => {
      const start = idx * perVol + 1
      const end = (idx + 1) * perVol
      const prev = tree.volumes[idx]
      return {
        volume_num: idx + 1,
        title: prev?.title || `第${idx + 1}卷 · ${titles[idx % titles.length]}`,
        chapter_start: start,
        chapter_end: end,
        core_conflict:
          prev?.core_conflict ||
          `第 ${start}–${end} 章核心冲突：${req.premise?.trim() || '围绕新地图核心资源与隐藏势力展开破局博弈'}。`,
        climax_design:
          prev?.climax_design ||
          `第 ${end - 2}–${end} 章卷末大高潮：揭穿本卷幕后主谋并完成境界突破，顺势推开下一卷地图。`,
        planned_loops: prev?.planned_loops ?? [
          `计划伏笔：第${idx + 1}卷核心秘钥线索`,
          `计划伏笔：关键配角身份反转铺垫`,
        ],
        status: idx === 0 ? 'active' : 'planned',
      }
    })
    mockOutlineTrees.set(bookId, tree)
    return structuredClone(tree)
  }

  await prewritingFetch<Record<string, unknown>>(
    `/api/v1/books/${encodeURIComponent(bookId)}/volumes/generate`,
    {
      method: 'POST',
      body: JSON.stringify(req),
    }
  )
  return getOutlineTree(bookId)
}

export async function batchGenerateVolumeBeats(
  bookId: string,
  volumeNum: number,
  req: BatchGenerateBeatsRequest
): Promise<OutlineTreeResponse> {
  if (IS_MOCK_MODE) {
    await sleep(540)
    const tree = getOrCreateMockTree(bookId)
    const vol = tree.volumes.find((v) => v.volume_num === volumeNum) ?? tree.volumes[0]
    const existingNums = new Set(tree.chapters.map((c) => c.chapter_num))
    const volChapters = tree.chapters.filter((c) => c.volume_num === volumeNum)
    const defaultStart =
      volChapters.length > 0
        ? Math.max(...volChapters.map((c) => c.chapter_num)) + 1
        : vol?.chapter_start ?? 1
    const startNum = req.chapter_start ?? defaultStart
    const count = Math.max(1, Math.min(15, req.chapter_count))

    for (let i = 0; i < count; i++) {
      const num = startNum + i
      if (existingNums.has(num)) continue
      tree.chapters.push({
        chapter_num: num,
        volume_num: volumeNum,
        title: `第${num}章 · ${i % 2 === 0 ? '暗流涌动与破局线索' : '狭路反杀与钩子反转'}`,
        status: 'planned',
        is_published: false,
        chapter_summary: `承接第 ${Math.max(1, num - 1)} 章悬念，本章节围绕「${vol?.title ?? `第${volumeNum}卷`}」核心矛盾推进 1000+ 字精细节奏，完成一次小爽点兑现并抛出下一章新危机。`,
        word_count: 0,
        beats: [
          {
            beat_id: `b_${num}_1`,
            order: 1,
            title: '承接钩子与现场定调',
            summary: `紧接第 ${Math.max(1, num - 1)} 章章末悬念，300 字内交代现场压迫与敌我站位。`,
            word_budget: 650,
            emotional_turn: '承接紧张',
          },
          {
            beat_id: 'b_' + num + '_2',
            order: 2,
            title: '信息差博弈与试探交锋',
            summary: '主角借地形与已有情报反试探对手底牌，暴露反派隐藏的利益链条。',
            word_budget: 800,
            emotional_turn: '悬念升级',
          },
          {
            beat_id: 'b_' + num + '_3',
            order: 3,
            title: '能力兑现与局部压制',
            summary: '严格遵守世界观硬约束，以代价可控的方式完成一次干脆利落的局部反杀/破局。',
            word_budget: 900,
            emotional_turn: '爽感释放',
          },
          {
            beat_id: 'b_' + num + '_4',
            order: 4,
            title: '意外战利品与章末悬崖钩',
            summary: '清点现场时发现指向更高层势力的关键证物，同时远方传来新的警钟声。',
            word_budget: 650,
            emotional_turn: '高悬念收尾',
            hook_note: `衔接第 ${num + 1} 章`,
          },
        ],
      })
    }
    tree.chapters.sort((a, b) => a.chapter_num - b.chapter_num)
    mockOutlineTrees.set(bookId, tree)
    return structuredClone(tree)
  }

  await prewritingFetch<Record<string, unknown>>(
    `/api/v1/books/${encodeURIComponent(bookId)}/volumes/${volumeNum}/beats/batch`,
    {
      method: 'POST',
      body: JSON.stringify(req),
    }
  )
  return getOutlineTree(bookId)
}

export async function updateChapterBeats(
  bookId: string,
  chapterNum: number,
  req: UpdateChapterBeatsRequest
): Promise<OutlineChapterL3> {
  if (IS_MOCK_MODE) {
    await sleep(200)
    const tree = getOrCreateMockTree(bookId)
    const ordered = req.beats.map((b, idx) => ({ ...b, order: idx + 1 }))
    const idx = tree.chapters.findIndex((c) => c.chapter_num === chapterNum)
    if (idx >= 0) {
      tree.chapters[idx] = {
        ...tree.chapters[idx],
        title: req.title?.trim() || tree.chapters[idx].title,
        beats: ordered,
      }
      mockOutlineTrees.set(bookId, tree)
      return structuredClone(tree.chapters[idx])
    }
    const created: OutlineChapterL3 = {
      chapter_num: chapterNum,
      volume_num: 1,
      title: req.title?.trim() || `第${chapterNum}章`,
      status: 'planned',
      is_published: false,
      chapter_summary: '已保存自定义节拍。',
      beats: ordered,
    }
    tree.chapters.push(created)
    tree.chapters.sort((a, b) => a.chapter_num - b.chapter_num)
    mockOutlineTrees.set(bookId, tree)
    return structuredClone(created)
  }

  const backendBeats = req.beats.map((b, idx) => ({
    beat_index: idx + 1,
    beat_type: b.beat_type || (idx === 0 ? 'hook' : idx === req.beats.length - 1 ? 'payoff_cliffhanger' : 'conflict'),
    title: b.title || `节拍 ${idx + 1}`,
    summary: b.summary || b.title || '推进主线冲突',
    detail: b.detail || b.summary || b.title || '推进本节拍核心冲突与信息差反转。',
    word_budget: Math.max(100, Math.min(3000, Number(b.word_budget || 500))),
  }))
  const raw = await prewritingFetch<Record<string, unknown>>(
    `/api/v1/books/${encodeURIComponent(bookId)}/chapters/${chapterNum}/beats`,
    {
      method: 'PUT',
      body: JSON.stringify({ beats: backendBeats, title: req.title }),
    }
  )
  const normalized = normalizeOutlineTree({ chapters: [raw] }, bookId)
  return normalized.chapters[0] ?? {
    chapter_num: chapterNum,
    volume_num: 1,
    title: req.title ?? `第${chapterNum}章`,
    status: 'planned',
    chapter_summary: '',
    beats: req.beats,
  }
}

export async function calibrateOutlineBySnapshots(
  bookId: string,
  req: CalibrateOutlineRequest = {}
): Promise<CalibrateOutlineResponse> {
  if (IS_MOCK_MODE) {
    await sleep(480)
    const tree = getOrCreateMockTree(bookId)
    const fromCh = req.from_chapter ?? 1
    const maxCh = req.max_chapters ?? 10
    const targets = tree.chapters
      .filter((c) => !c.is_published && c.status !== 'published' && c.chapter_num >= fromCh)
      .slice(0, maxCh)

    targets.forEach((ch) => {
      if (!ch.chapter_summary.includes('【已按最新快照滚动校准】')) {
        ch.chapter_summary = `【已按最新快照滚动校准】${ch.chapter_summary}`
      }
      if (ch.beats[0]) {
        ch.beats[0].hook_note = '已对齐最新 15 维快照伤势/持有物与活跃 open_loops'
      }
    })
    mockOutlineTrees.set(bookId, tree)
    return {
      book_id: bookId,
      calibrated_chapters_count: targets.length,
      calibrated_chapters: targets.map((c) => c.chapter_num),
      active_open_loops_linked: 3,
      summary: `已依据最新 15 维事实快照与 3 条活跃 open_loops，滚动校准 ${targets.length} 个未发布章节的章纲与节拍。`,
      chapters: structuredClone(tree.chapters),
    }
  }

  const raw = await prewritingFetch<Record<string, unknown>>(
    `/api/v1/books/${encodeURIComponent(bookId)}/outline/calibrate`,
    {
      method: 'POST',
      body: JSON.stringify(req),
    }
  )
  const calibratedList = Array.isArray(raw.calibrated_chapters)
    ? raw.calibrated_chapters.map(Number)
    : []
  return {
    book_id: String(raw.book_id ?? bookId),
    calibrated_chapters_count: Number(raw.calibrated_chapters_count ?? calibratedList.length),
    calibrated_chapters: calibratedList,
    active_open_loops_linked: Number(
      raw.active_open_loops_linked ?? raw.open_loops_linked ?? raw.open_loops_count ?? 0
    ),
    summary: String(
      raw.summary ??
        `已滚动校准 ${Number(raw.calibrated_chapters_count ?? calibratedList.length)} 个未发布章，并关联活跃伏笔。`
    ),
  }
}

export async function switchBookBranchMode(
  bookId: string,
  req: SwitchBranchRequest
): Promise<SwitchBranchResponse> {
  if (IS_MOCK_MODE) {
    await sleep(320)
    const tree = getOrCreateMockTree(bookId)
    const prev = tree.branch_mode
    tree.branch_mode = req.branch_mode
    const publishedGold = tree.chapters
      .filter((c) => c.chapter_num <= 3 && (c.is_published || (c.word_count ?? 0) > 0))
      .map((c) => c.chapter_num)
    tree.book_outline.anchored_gold_chapters = publishedGold

    const warnings: string[] = []
    let dirtySnapshots = 0
    if (prev !== req.branch_mode) {
      if (req.branch_mode === 'B_outline_first' && publishedGold.length > 0) {
        warnings.push(
          `检测到已存在黄金三章正文（第 ${publishedGold.join('、')} 章），切换至 B 分支后 L1 总纲已自动锚定前 3 章既有事实。`
        )
        dirtySnapshots = 1
      } else if (req.branch_mode === 'A_gold_first') {
        warnings.push(
          '已切回 A 分支（黄金三章先行）：建议完成第 1–3 章打样定调后，点击「按最新快照滚动校准后续章纲」对齐第 4 章及后续节拍。'
        )
      }
    }
    mockOutlineTrees.set(bookId, tree)
    return {
      book_id: bookId,
      previous_branch_mode: prev,
      branch_mode: req.branch_mode,
      version: Math.floor(Date.now() / 1000) % 100,
      dirty_snapshots: dirtySnapshots,
      anchored_gold_chapters: publishedGold,
      alignment_warnings: warnings,
      alignment_ok: warnings.length === 0,
    }
  }

  const raw = await prewritingFetch<Record<string, unknown>>(
    `/api/v1/books/${encodeURIComponent(bookId)}/branch`,
    {
      method: 'PATCH',
      body: JSON.stringify(req),
    }
  )
  return {
    book_id: String(raw.book_id ?? bookId),
    previous_branch_mode:
      raw.previous_branch_mode === 'B_outline_first' ? 'B_outline_first' : 'A_gold_first',
    branch_mode: raw.branch_mode === 'B_outline_first' ? 'B_outline_first' : 'A_gold_first',
    version: Number(raw.version ?? 1),
    dirty_snapshots: Array.isArray(raw.dirty_snapshots)
      ? raw.dirty_snapshots.length
      : Number(raw.dirty_snapshots ?? 0),
    anchored_gold_chapters: Array.isArray(raw.anchored_gold_chapters)
      ? raw.anchored_gold_chapters.map(Number)
      : [],
    alignment_warnings: asStringArray(raw.alignment_warnings),
    alignment_ok: Boolean(raw.alignment_ok ?? true),
  }
}

export interface DeleteOutlineChaptersResponse {
  book_id: string
  deleted_chapters: number[]
  skipped_published: number[]
  deleted_count: number
}

export async function deleteOutlineChapter(
  bookId: string,
  chapterNum: number
): Promise<DeleteOutlineChaptersResponse> {
  if (IS_MOCK_MODE) {
    await sleep(200)
    const tree = getOrCreateMockTree(bookId)
    tree.chapters = tree.chapters.filter(
      (c) => !(c.chapter_num === chapterNum && !c.is_published && c.word_count === 0)
    )
    return {
      book_id: bookId,
      deleted_chapters: [chapterNum],
      skipped_published: [],
      deleted_count: 1,
    }
  }
  return prewritingFetch<DeleteOutlineChaptersResponse>(
    `/api/v1/books/${encodeURIComponent(bookId)}/outline/chapters/${chapterNum}`,
    { method: 'DELETE' }
  )
}

export async function batchDeleteOutlineChapters(
  bookId: string,
  req: { chapter_nums?: number[]; range_start?: number; range_end?: number } = {}
): Promise<DeleteOutlineChaptersResponse> {
  if (IS_MOCK_MODE) {
    await sleep(260)
    const tree = getOrCreateMockTree(bookId)
    const deleted: number[] = []
    const skipped: number[] = []
    tree.chapters = tree.chapters.filter((c) => {
      const inNums = req.chapter_nums?.length
        ? req.chapter_nums.includes(c.chapter_num)
        : true
      const inRange =
        (req.range_start == null || c.chapter_num >= req.range_start) &&
        (req.range_end == null || c.chapter_num <= req.range_end)
      if (inNums && inRange) {
        if (c.is_published || c.status === 'published' || (c.word_count ?? 0) > 0) {
          skipped.push(c.chapter_num)
          return true
        }
        deleted.push(c.chapter_num)
        return false
      }
      return true
    })
    return {
      book_id: bookId,
      deleted_chapters: deleted,
      skipped_published: skipped,
      deleted_count: deleted.length,
    }
  }
  return prewritingFetch<DeleteOutlineChaptersResponse>(
    `/api/v1/books/${encodeURIComponent(bookId)}/outline/chapters/batch-delete`,
    {
      method: 'POST',
      body: JSON.stringify(req),
    }
  )
}

export async function extendOutlineChapters(
  bookId: string,
  req: { batch_size?: number; volume_num?: number } = {}
): Promise<ExtendOutlineResponse> {
  const batchSize = req.batch_size ?? 10
  if (IS_MOCK_MODE) {
    await sleep(360)
    const tree = getOrCreateMockTree(bookId)
    const start = (tree.chapters[tree.chapters.length - 1]?.chapter_num ?? 0) + 1
    const end = start + batchSize - 1
    return {
      book_id: bookId,
      volume_num: req.volume_num ?? 1,
      anchored_snapshot_chapter: Math.max(1, start - 1),
      remaining_before: 0,
      chapter_start: start,
      chapter_end: end,
      generated_count: batchSize,
      summary: `已模拟滚动续生第 ${start}–${end} 章带 scene_type 标签的 L3 细纲。`,
    }
  }

  return prewritingFetch<ExtendOutlineResponse>(
    `/api/v1/books/${encodeURIComponent(bookId)}/outline/chapters/extend`,
    {
      method: 'POST',
      body: JSON.stringify({ batch_size: batchSize, volume_num: req.volume_num ?? null }),
    }
  )
}

export async function runOutlineCheckpoint(
  bookId: string,
  req: { window_size?: number; volume_num?: number } = {}
): Promise<CheckpointReportResponse> {
  if (IS_MOCK_MODE) {
    await sleep(320)
    return {
      book_id: bookId,
      volume_num: req.volume_num ?? 1,
      latest_chapter_num: 10,
      window_size: req.window_size ?? 10,
      health_score: 88,
      overdue_loops: [],
      scene_distribution: { 压迫蓄力: 3, 信息差反转: 3, 爽点兑现: 3, 换图过渡: 1 },
      pacing_warnings: [],
      stage_summary: '【阶段卷摘要 · Mock】主线节奏健康，场面分布均衡。',
      persisted_to_volume: true,
    }
  }

  return prewritingFetch<CheckpointReportResponse>(
    `/api/v1/books/${encodeURIComponent(bookId)}/outline/checkpoint`,
    {
      method: 'POST',
      body: JSON.stringify({
        window_size: req.window_size ?? 10,
        volume_num: req.volume_num ?? null,
      }),
    }
  )
}
