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

export interface SparkCardItem {
  id: string
  title: string
  subtitle?: string
  description: string
  tags: string[]
  hook_strength?: number
}

export interface SocraticCheckItem {
  id: string
  dimension: string
  question: string
  risk_level: 'high' | 'medium' | 'low'
  convergence_advice: string
  accepted?: boolean
}

export interface BlueprintGenerateExtra {
  world_cards?: SparkCardItem[]
  protagonist_cards?: SparkCardItem[]
  golden_finger_cards?: SparkCardItem[]
  socratic_checks?: SocraticCheckItem[]
  opening_and_pacing_spec_md?: string
  style_fingerprint?: StyleFingerprintProfile
  remix_summary?: string
  anti_collision_checks?: string[]
}

export interface PrewritingKitSummary {
  kit_id: string
  title: string
  source_platform: string
  board_name: string
  mode?: BlueprintGenerateMode | 'ingest'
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
}

export interface InstantiateBookResponse {
  book_id: string
  kit_id: string
  branch_mode: BranchMode
  title: string
  lore_chunks_indexed: number
  hard_constraints_count: number
  custom_style_profile?: StyleFingerprintProfile | Record<string, unknown>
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
  beats: ChapterBeat[]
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
          secret_or_flaw: String(c.secret_or_flaw ?? c.flaw ?? asStringArray(c.traits).join('、')),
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
          secret_or_flaw: String(c.secret_or_flaw ?? c.secret ?? asStringArray(c.traits).join('、')),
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
    '本期番茄男频新书榜呈现「高概念机制 + 首章强屈辱反杀 + 民俗/工业反差」三大流量主轴，前 3000 字内必须完成金手指可视化兑现，切忌长篇世界观科普。',
  hot_tracks: [
    {
      track: '高武词条掠夺 / 数据化成长',
      heat_level: 'S+ 爆款主赛道',
      tag_combinations: ['高武', '词条掠夺', '考场/宗门反转', '杀伐果断'],
      rationale: '反馈颗粒度极细，每一次击杀或事件都能弹出明确数值/词条收益，留存率高出均值 24%。',
    },
    {
      track: '中式民俗诡异 × 职业技能金手指',
      heat_level: 'S 级黑马赛道',
      tag_combinations: ['民俗修仙', '修棺/赶尸/纸扎', '苟道发育', '克系悬念'],
      rationale: '冷门古职业提供天然画面感与信息差，兼具猎奇氛围与稳健发育爽感。',
    },
    {
      track: '规则怪谈 × 反套路智斗',
      heat_level: 'A+ 稳定高粘性',
      tag_combinations: ['规则怪谈', '漏洞利用', '反客为主', '直播弹幕'],
      rationale: '读者审美已厌倦纯恐怖被动逃生，更偏爱主角利用逻辑 Bug 反杀怪谈主宰。',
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
      formula_name: '机制外显 + 极致量化型',
      pattern: '【高概念系统】：我把【核心资源】练成了【跨维收割机】',
      example: '《高武：我把气血练成了词条收割机》',
      conversion_tip: '简介前两行直接展示 1 次具体词条合成示例，点击率提升最显著。',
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
      title: '民俗诡仙：我给古神修棺，顺手抄了祂的命格',
      genre: '民俗仙侠 / 诡异悬疑',
      tags: ['民俗修仙', '修棺匠', '命格词条', '杀伐果断'],
      logline: '大荒诡雾降世，凡修仙者皆会寿尽尸变；底层守陵木匠凭一把「镇魂墨斗」，每修补一口凶棺即可剥离棺主生前绝学与一道命格词条。',
      golden_finger: '【镇魂墨斗】：量棺尺可显化亡者执念与金色词条，镇压凶棺即永久收录，但每日需以阴沉木屑镇压自身煞气。',
      opening_hook: '师父死后头七，宗门长老强逼主角连夜钉死一口渗血的活人金棺——墨斗弹下，棺内竟传出他失踪三年的姐姐的声音。',
      target_readers: '喜爱《道诡异仙》《长生修仙》的男频高留存读者',
    },
    {
      id: 'concept_trait_blade',
      title: '高武：我的斩妖刀能把敌人的破绽焊死成弱点',
      genre: '高武都市 / 杀伐爽文',
      tags: ['高武', '弱点显化', '边军崛起', '快节奏'],
      logline: '灾变纪元武道倾轧，寒门少年觉醒「赤瞳标尺」，能看见一切强敌功法与妖王躯壳上的绝对死穴，一刀钉死即剥夺对方十年修为。',
      golden_finger: '【赤瞳标尺】：透视敌方气血断点，破点必暴击并吸收残余武意，连续破点会累积目盲反噬。',
      opening_hook: '武考体测现场，权贵子弟买通考官废他经脉，他却在考官护体罡气眉心处看见了一道发亮的红线。',
      target_readers: '番茄高武/都市异能主力读者',
    },
    {
      id: 'concept_rule_auditor',
      title: '规则怪谈：我是怪谈合规审计员，违章鬼怪原地销毁',
      genre: '规则怪谈 / 智斗反套路',
      tags: ['规则怪谈', '反套路', '职场黑幽默', '智斗'],
      logline: '当全球被卷入致命怪谈副本，唯有他带着《诡异世界行政处罚法》进入考场——凡是不按规则执行的鬼怪，一律开具罚单没收鬼器。',
      golden_finger: '【猩红审计章】：判定诡异行为违反本副本明文条款后，可冻结其 30 秒能力并强行征收其规则权柄。',
      opening_hook: '午夜公交守则第 4 条写着“司机不会回头”，当无头司机猛地扭头恐吓全车人时，他默默亮出了违规举证相机。',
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
  ] as SparkCardItem[],
  protagonist_cards: [
    { id: 'p1', title: '守陵断指木匠', subtitle: '沈砚 · 沉稳狠辣', description: '出身低微的棺材铺学徒，通晓机关榫卯与丧葬禁忌，表面唯唯诺诺，遇杀局毫不留活口。', tags: ['底层逆袭', '智商在线', '反差狠人'], hook_strength: 96 },
    { id: 'p2', title: '被顶替状元的边卒', subtitle: '顾长夜 · 铁血记仇', description: '本是武院第一却遭权贵构陷发配死士营，习惯用最省力的杀招解决最嚣张的敌人。', tags: ['复仇主线', '杀伐果断', '铁血'], hook_strength: 93 },
    { id: 'p3', title: '怪谈合规审计员', subtitle: '周执 · 毒舌冷静', description: '极度守序的强迫症患者，把一切不可名状之物都当成违章建筑来拆解评估。', tags: ['反套路', '冷静智斗', '高人设记忆点'], hook_strength: 92 },
    { id: 'p4', title: '假冒魔教圣子的卧底', subtitle: '陆沉 · 步步惊心', description: '正道派入魔宗的暗子，偏偏魔宗长老全员误认他是绝世魔胎，被迫一路演成魔尊。', tags: ['迪化', '双重身份', '强张力'], hook_strength: 94 },
    { id: 'p5', title: '寿元仅剩三月的剑奴', subtitle: '林烬 · 向死而生', description: '身中寒毒注定早夭，因毫无退路反而炼成世间最决绝的搏命剑意。', tags: ['倒计时压迫', '燃向', '宿命感'], hook_strength: 90 },
    { id: 'p6', title: '旧书摊瞎眼说书人', subtitle: '白青衫 · 洞察人心', description: '双目失明却能听见人心善恶与气运流动，擅长布局借刀杀人。', tags: ['幕后布局', '残缺美学', '悬疑'], hook_strength: 89 },
    { id: 'p7', title: '废丹房烧火杂役', subtitle: '陈默 · 苟道老六', description: '从不主动出风头，却把宗门废弃残渣提纯成绝世底牌，关键时刻一鸣惊人。', tags: ['苟道', '扮猪吃虎', '爽感稳'], hook_strength: 91 },
    { id: 'p8', title: '验尸房法医穿越者', subtitle: '许微之 · 专业碾压', description: '以现代法医与刑侦思维勘破仙侠诡案，用解剖刀对抗邪祟。', tags: ['专业流', '探案', '强逻辑'], hook_strength: 88 },
    { id: 'p9', title: '欠债三万灵石的宗主', subtitle: '宋不归 · 痞气护短', description: '接手濒临破产的破落仙门，靠坑蒙拐骗加铁血护犊把废柴弟子带成天下第一宗。', tags: ['宗门经营', '护短', '群像'], hook_strength: 90 },
  ] as SparkCardItem[],
  golden_finger_cards: [
    { id: 'g1', title: '镇魂墨斗 · 命格剥离', subtitle: '修棺镇凶即夺词条', description: '每封镇一口凶棺或镇压一头诡物，即可剥离其金色词条融入己身，但需以古木煞气平衡反噬。', tags: ['词条收集', '代价清晰', '长线可进阶'], hook_strength: 97 },
    { id: 'g2', title: '赤瞳标尺 · 弱点焊死', subtitle: '透视破绽一击必杀', description: '将敌人 0.1 秒的动作瑕疵锁定为永久破绽，击中即触发真实伤害并掠夺部分修为。', tags: ['战斗爽感', '画面感强', '越级反杀'], hook_strength: 94 },
    { id: 'g3', title: '因果典当账本', subtitle: '等价置换万物宿命', description: '可向活人或古尸收购寿命、技艺、霉运乃至杀机，放贷收取高额修为复利。', tags: ['交易流', '强剧情驱动', '高延展'], hook_strength: 93 },
    { id: 'g4', title: '三息回档铜钱', subtitle: '实战局部时间回溯', description: '消耗气血抛掷古钱，将局部战局回溯三息，在生死瞬间预判所有杀招。', tags: ['高智商战斗', '强紧张感', '不无敌'], hook_strength: 92 },
    { id: 'g5', title: '万法拆解工作台', subtitle: '工业化魔改功法', description: '将残缺秘籍拆解为底层符文模块，自由拼装出无副作用的高效流水线法器。', tags: ['种田魔改', '脑洞', '爽点密'], hook_strength: 90 },
    { id: 'g6', title: '猩红违规审计章', subtitle: '规则漏洞强制执法', description: '只要证明敌方违背当前领域/誓言条款，即可冻结其神通并没收核心法宝。', tags: ['规则智斗', '反套路', '爽点独特'], hook_strength: 91 },
    { id: 'g7', title: '百世模拟残镜', subtitle: '推演分支规避死局', description: '每月可消耗灵髓开启一次未来推演，带回关键情报或一项临死前领悟的武意。', tags: ['模拟器', '防翻车', '稳健'], hook_strength: 89 },
    { id: 'g8', title: '杀意熔炉', subtitle: '敌意越重增幅越狂', description: '感知方圆百丈针对自身的杀意并转化为锻体真火，仇家越多升级越快。', tags: ['热血打脸', '仇恨变现', '节奏快'], hook_strength: 91 },
    { id: 'g9', title: '山海图鉴 · 异兽驯养', subtitle: '收容畸变凶兽', description: '用血契收服被世人恐惧的诡异异兽，解锁跨物种羁绊与合击技。', tags: ['御兽', '收集癖', '萌猛反差'], hook_strength: 88 },
  ] as SparkCardItem[],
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
    mockKits = [newKit, ...mockKits]
    return {
      kit_id: kitId,
      source_platform: platform,
      board_name: board,
      normalized_items: normalized,
      market_insights: newKit.market_insights!,
    }
  }

  const liveItems = (req.items ?? []).map((item, idx) => ({
    rank: Number(item.rank ?? idx + 1),
    title: item.title,
    tags: item.tags ?? (item.genre ? [item.genre] : []),
    heat_metric:
      (item as unknown as Record<string, unknown>).heat_metric ?? {
        label: '在读',
        value:
          typeof item.heat_score === 'number'
            ? item.heat_score
            : parseInt(String(item.heat_score ?? '80000').replace(/[^\d]/g, ''), 10) || 80000,
      },
    word_count:
      typeof item.word_count === 'number'
        ? item.word_count
        : parseInt(String(item.word_count ?? '300000').replace(/[^\d]/g, ''), 10) || 300000,
    summary: String((item as unknown as Record<string, unknown>).summary ?? item.blurb ?? ''),
    extra: {
      author: item.author ?? '',
      genre: item.genre ?? '',
      status: item.status ?? '',
      hook: item.hook ?? '',
    },
  }))
  const livePayload = {
    source_platform: req.source_platform || 'fanqie_male',
    board_name: req.board_name || '男频新书榜',
    captured_at: req.captured_at || '',
    ingest_plugin: req.ingest_plugin || 'standard_json',
    items: liveItems,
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
    ? (raw.normalized_items as Array<Record<string, unknown>>).map((it, idx) => {
        const hm = asRecord(it.heat_metric)
        const ex = asRecord(it.extra)
        return {
          rank: Number(it.rank ?? idx + 1),
          title: String(it.title ?? ''),
          author: ex.author ? String(ex.author) : undefined,
          genre: ex.genre ? String(ex.genre) : asStringArray(it.tags)[0],
          tags: asStringArray(it.tags),
          word_count: typeof it.word_count === 'number' ? it.word_count : undefined,
          heat_score: hm.value != null ? `${hm.value} ${String(hm.label ?? '在读')}` : undefined,
          blurb: String(it.summary ?? it.blurb ?? ''),
        } as MarketRankItem
      })
    : []
  return {
    kit_id: String(raw.kit_id ?? ''),
    source_platform: String(raw.source_platform ?? req.source_platform ?? '未知平台'),
    board_name: String(raw.board_name ?? req.board_name ?? '榜单'),
    normalized_items: normalizedItems,
    market_insights: normalizeMarketInsights(raw.market_insights),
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
    const track = asRecord(mi.track_and_tags)
    const risingTags = Array.isArray(track.rising_tags)
      ? (track.rising_tags as Array<Record<string, unknown>>).map((t) => String(t.tag ?? '')).filter(Boolean)
      : []
    const rawItems = Array.isArray(r.normalized_items)
      ? r.normalized_items
      : Array.isArray(mi.normalized_items)
        ? mi.normalized_items
        : []
    return {
      kit_id: String(r.kit_id ?? r.id ?? `kit_${idx + 1}`),
      title: String(bp.title ?? r.title ?? track.board_name ?? r.board_name ?? `立项档案 #${idx + 1}`),
      source_platform: String(r.source_platform ?? track.source_platform ?? r.source_mode ?? '工作区'),
      board_name: String(r.board_name ?? track.board_name ?? r.source_mode ?? '选题灵感'),
      mode: (r.mode ?? r.source_mode ?? 'market_radar') as PrewritingKitSummary['mode'],
      captured_at: String(r.captured_at ?? r.created_at ?? '').slice(0, 16).replace('T', ' ') || '最近',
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
        }
      : null
  return {
    kit_id: String(raw.kit_id ?? raw.id ?? kitId),
    title: String(bpRaw.title ?? raw.title ?? track.board_name ?? raw.board_name ?? '立项档案'),
    source_platform: String(raw.source_platform ?? track.source_platform ?? raw.source_mode ?? '工作区'),
    board_name: String(raw.board_name ?? track.board_name ?? raw.source_mode ?? '选题灵感'),
    mode: (raw.mode ?? raw.source_mode ?? 'market_radar') as PrewritingKitDetail['mode'],
    captured_at: String(raw.captured_at ?? raw.created_at ?? '').slice(0, 16).replace('T', ' '),
    items_count: Array.isArray(raw.normalized_items)
      ? raw.normalized_items.length
      : Number(raw.items_count ?? track.sample_size ?? 0),
    has_blueprint: hasBlueprint,
    tags: asStringArray(bpRaw.tags ?? raw.tags),
    normalized_items: Array.isArray(raw.normalized_items)
      ? (raw.normalized_items as MarketRankItem[])
      : [],
    market_insights: Object.keys(mi).length > 0 ? normalizeMarketInsights(mi) : null,
    blueprint: normalizedBlueprint,
    extra,
  }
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
      const extra: BlueprintGenerateExtra = {
        opening_and_pacing_spec_md: specMd,
        style_fingerprint: styleFingerprint,
        socratic_checks: MOCK_SOCRATIC_CHECKS,
      }
      upsertMockKit(kitId, blueprint, req.mode, extra)
      return { kit_id: kitId, blueprint, extra }
    }

    if (req.mode === 'forge_remix') {
      const refs = Array.isArray(p.references)
        ? (p.references as Array<{ title?: string; weight?: number; selling_point?: string }>)
        : []
      const microInnovation = String(p.micro_innovation ?? '引入工匠实操机制与代价反噬约束，杜绝与原书世界观撞车')
      const summary = refs
        .map((r) => `《${r.title || '对标书'}》(${r.weight ?? 0}%)`)
        .join(' + ')
      const customTitle = String(p.working_title ?? '').trim() || '九幽炼器师：我用三界禁忌熔出镇世词条'
      const blueprint: BookBlueprint = {
        ...MOCK_DEFAULT_BLUEPRINT,
        title: customTitle,
        genre: String(p.genre ?? '玄幻高武 · 多书熔炉融合'),
        tags: ['三书熔炉', '机制反转', '高燃节奏', '微创新防撞车'],
        logline: `融合 ${summary || '三本头部爆款核心爽感基因'}，叠加微创新「${microInnovation}」，打造高转化高留存全新长篇。`,
        core_selling_points: [
          `结构基因融合：${summary || '40% 强世界观 + 40% 高频爽点节奏 + 20% 悬疑反转'}`,
          `防撞车微创新：${microInnovation}`,
          '开篇黄金三章已完成节奏锚定，确保前万字追读留存拉满',
        ],
      }
      const extra: BlueprintGenerateExtra = {
        remix_summary: summary,
        anti_collision_checks: [
          '核心金手指触发载体与对标书完全区隔（原创职业仪轨）',
          '主要势力命名、力量境界与世界地理 100% 重构去重',
          `已将微创新要求注入世界观硬约束：${microInnovation}`,
        ],
        socratic_checks: MOCK_SOCRATIC_CHECKS,
      }
      upsertMockKit(kitId, blueprint, req.mode, extra)
      return { kit_id: kitId, blueprint, extra }
    }

    if (req.mode === 'spark_card') {
      const selectedWorld = String(p.selected_world_card ?? '')
      const selectedProt = String(p.selected_protagonist_card ?? '')
      const selectedGf = String(p.selected_golden_finger_card ?? '')
      const channel = String(p.channel ?? '男频')
      const genre = String(p.genre ?? '民俗仙侠 / 玄幻脑洞')
      const tags = Array.isArray(p.tags) ? (p.tags as string[]) : ['高概念', '杀伐果断']

      const wCard = MOCK_SPARK_CARDS.world_cards.find((c) => c.id === selectedWorld)
      const pCard = MOCK_SPARK_CARDS.protagonist_cards.find((c) => c.id === selectedProt)
      const gCard = MOCK_SPARK_CARDS.golden_finger_cards.find((c) => c.id === selectedGf)

      const generatedTitle =
        wCard && pCard && gCard
          ? `${wCard.title.slice(0, 4)}：从${pCard.title}开始，靠${gCard.title.split('·')[0].trim()}杀穿诸天`
          : MOCK_DEFAULT_BLUEPRINT.title

      const blueprint: BookBlueprint = {
        ...MOCK_DEFAULT_BLUEPRINT,
        title: generatedTitle,
        channel,
        genre,
        tags: Array.from(new Set([...tags, ...(wCard?.tags ?? []), ...(gCard?.tags ?? [])])).slice(0, 6),
        world_setting: wCard ? `${wCard.title}：${wCard.description}` : MOCK_DEFAULT_BLUEPRINT.world_setting,
        protagonist: {
          ...MOCK_DEFAULT_BLUEPRINT.protagonist,
          identity: pCard ? `${pCard.title}（${pCard.subtitle ?? ''}）` : MOCK_DEFAULT_BLUEPRINT.protagonist.identity,
          golden_finger: gCard ? `${gCard.title}：${gCard.description}` : MOCK_DEFAULT_BLUEPRINT.protagonist.golden_finger,
        },
        golden_blurb:
          wCard && pCard && gCard
            ? `在「${wCard.title}」的铁律下，${wCard.description}\n主角身为「${pCard.title}」，${pCard.description}\n绝境中他觉醒「${gCard.title}」——${gCard.description}\n从底层小卒到掀翻棋盘，这一世，他只靠手里的规则说话！`
            : MOCK_DEFAULT_BLUEPRINT.golden_blurb,
      }

      const extra: BlueprintGenerateExtra = {
        world_cards: MOCK_SPARK_CARDS.world_cards,
        protagonist_cards: MOCK_SPARK_CARDS.protagonist_cards,
        golden_finger_cards: MOCK_SPARK_CARDS.golden_finger_cards,
        socratic_checks: MOCK_SOCRATIC_CHECKS,
      }
      upsertMockKit(kitId, blueprint, req.mode, extra)
      return { kit_id: kitId, blueprint, extra }
    }

    // market_radar direct blueprint
    const conceptTitle = String(p.title ?? '').trim()
    const blueprint: BookBlueprint = {
      ...MOCK_DEFAULT_BLUEPRINT,
      title: conceptTitle || MOCK_DEFAULT_BLUEPRINT.title,
      genre: String(p.genre ?? MOCK_DEFAULT_BLUEPRINT.genre),
      logline: String(p.logline ?? MOCK_DEFAULT_BLUEPRINT.logline),
      tags: Array.isArray(p.tags) && p.tags.length > 0 ? (p.tags as string[]) : MOCK_DEFAULT_BLUEPRINT.tags,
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
  if (req.mode === 'forge_remix' && Array.isArray(req.payload.references) && !req.payload.sources) {
    const refs = req.payload.references as Array<Record<string, unknown>>
    adaptedPayload.title = req.payload.working_title || req.payload.title
    adaptedPayload.sources = refs.map((r) => ({
      title: String(r.title ?? '参考样章'),
      genre: String(req.payload.genre ?? '都市高武'),
      summary: String(r.selling_point ?? ''),
      element_focus: String(r.selling_point ?? ''),
    }))
    adaptedPayload.weights = refs.map((r) => Number(r.weight ?? 0))
    if (req.payload.micro_innovation) {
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
  const mapCardList = (arr: unknown, kind: 'world' | 'prot' | 'gf'): SparkCardItem[] | undefined => {
    if (!Array.isArray(arr)) return undefined
    return arr.map((item, idx) => {
      const c = asRecord(item)
      return {
        id: String(c.id ?? `${kind}_${idx + 1}`),
        title: String(c.title ?? c.name ?? `卡片 #${idx + 1}`),
        subtitle: c.tagline
          ? String(c.tagline)
          : c.name
            ? String(c.name)
            : c.cost_or_limit
              ? `代价：${String(c.cost_or_limit)}`
              : undefined,
        description: String(c.detail ?? c.persona ?? c.mechanism ?? c.description ?? ''),
        tags: asStringArray(c.tags),
        hook_strength: 5 - (idx % 2),
      }
    })
  }
  const rawExtra = asRecord(raw.extra)
  const mergedExtra: BlueprintGenerateExtra = {
    ...(rawExtra as BlueprintGenerateExtra),
    world_cards: (rawExtra.world_cards as SparkCardItem[] | undefined) ?? mapCardList(rawGrids.world_cards, 'world'),
    protagonist_cards:
      (rawExtra.protagonist_cards as SparkCardItem[] | undefined) ?? mapCardList(rawGrids.protagonist_cards, 'prot'),
    golden_finger_cards:
      (rawExtra.golden_finger_cards as SparkCardItem[] | undefined) ??
      mapCardList(rawGrids.golden_finger_cards, 'gf'),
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
    remix_summary:
      (rawExtra.remix_summary as string | undefined) ??
      (Array.isArray(rawNotes.recipe)
        ? (rawNotes.recipe as Array<Record<string, unknown>>)
            .map((r) => `《${String(r.title ?? '')}》(${Number(r.weight ?? 0)}%)`)
            .join(' + ')
        : undefined),
    anti_collision_checks:
      (rawExtra.anti_collision_checks as string[] | undefined) ??
      asStringArray(rawNotes.anti_collision_rules),
  }
  return {
    kit_id: String(raw.kit_id ?? req.kit_id ?? ''),
    blueprint,
    extra: mergedExtra,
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
    return {
      book_id: newBookId,
      kit_id: kitId,
      branch_mode: req.branch_mode,
      title: finalTitle,
      lore_chunks_indexed: 18,
      hard_constraints_count: bp.hard_constraints.length,
      custom_style_profile: bp.custom_style_profile,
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
