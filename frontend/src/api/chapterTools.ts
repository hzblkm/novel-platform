import {
  DEFAULT_WORKSPACE_ID,
  IS_MOCK_MODE,
  listSnapshotsApi,
} from '@/services/workflowClient'
import type { FactSnapshot, OpenLoop } from '@/types/studio'

export interface ChapterAnalyzeDimensions {
  pacing: number
  hook_strength: number
  conflict_tension: number
  character_consistency: number
  prose_quality: number
}

export interface ChapterAnalyzeIssue {
  severity: 'high' | 'medium' | 'low' | string
  category: string
  paragraph_index: number
  message: string
  suggestion: string
}

export interface ChapterAnalyzeResponse {
  book_id: string
  chapter_num: number
  chapter_title: string
  word_count: number
  overall_score: number
  analysis_mode: 'llm' | 'deterministic' | string
  dimensions: ChapterAnalyzeDimensions
  metrics: {
    paragraph_count: number
    avg_paragraph_chars: number
    dialogue_ratio: number
    deslop_hit_count: number
    sentence_length_distribution?: {
      short: number
      medium: number
      long: number
    }
  }
  highlights: string[]
  issues: ChapterAnalyzeIssue[]
  summary: string
  resolved_llm?: {
    model: string | null
    profile_id: string | null
    profile_name: string | null
    task_type: string | null
    source: string | null
  }
}

export interface StoryTimelineEntry {
  chapter_num: number
  period: string
  elapsed: string
  event: string
}

export interface StorySecretEntry {
  id: string
  secret: string
  status: 'hidden' | 'revealed'
  known_by: string[]
  method: string
}

export interface StoryOathEntry {
  id: string
  title: string
  status: string
  parties: string[]
  conditions: string
  consequence: string
}

export interface StoryDeadlineEntry {
  id: string
  title: string
  status: string
  trigger: string
  due_at: string
  overdue: boolean
}

export interface StorySnapshotOverviewItem {
  chapter_num: number
  version: number
  is_dirty: boolean
  dirty_reason?: string
  updated_at?: string
}

export interface StoryStatusPayload {
  book_id: string
  latest_chapter_num: number
  latest_version: number
  dirty_count: number
  source: 'story-bible' | 'snapshots' | 'mock'
  timeline: StoryTimelineEntry[]
  secret_states: StorySecretEntry[]
  oath_constraints: StoryOathEntry[]
  deadline_constraints: StoryDeadlineEntry[]
  snapshots: StorySnapshotOverviewItem[]
}

function getApiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').trim()
  return raw.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')
}

function buildMockChapterAnalysis(
  bookId: string,
  chapterNum: number,
  chapterTitle: string,
  content: string
): ChapterAnalyzeResponse {
  const body = content.trim()
  if (!body) {
    return {
      book_id: bookId,
      chapter_num: chapterNum,
      chapter_title: chapterTitle,
      word_count: 0,
      overall_score: 0,
      analysis_mode: 'deterministic',
      dimensions: {
        pacing: 0,
        hook_strength: 0,
        conflict_tension: 0,
        character_consistency: 0,
        prose_quality: 0,
      },
      metrics: {
        paragraph_count: 0,
        avg_paragraph_chars: 0,
        dialogue_ratio: 0,
        deslop_hit_count: 0,
        sentence_length_distribution: { short: 0, medium: 0, long: 0 },
      },
      highlights: [],
      issues: [
        {
          severity: 'high',
          category: 'content',
          paragraph_index: 0,
          message: '当前章节正文为空，无法进行有效质量评估。',
          suggestion: '请先生成或录入正文内容后再运行全面诊断。',
        },
      ],
      summary: '当前章节尚无正文内容，暂无可评估指标。',
    }
  }

  const wordCount = body.replace(/\s+/g, '').length
  const paragraphs = body
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
  const paragraphCount = paragraphs.length
  const avgParagraphChars = Math.round((wordCount / Math.max(1, paragraphCount)) * 10) / 10
  const dialogueMatches = body.match(/(?:“[^”]*”|「[^」]*」|"[^"]*")/g) || []
  const dialogueChars = dialogueMatches.reduce(
    (sum, m) => sum + m.replace(/\s+/g, '').length,
    0
  )
  const dialogueRatio = Math.round(Math.min(1, dialogueChars / Math.max(1, wordCount)) * 1000) / 1000

  const sentences = body
    .split(/[。！？；…\n]+/)
    .map((s) => s.replace(/\s+/g, ''))
    .filter((s) => s.length >= 2)
  const shortCnt = sentences.filter((s) => s.length <= 12).length
  const mediumCnt = sentences.filter((s) => s.length > 12 && s.length <= 30).length
  const longCnt = sentences.filter((s) => s.length > 30).length

  const clichePatterns = [
    '嘴角勾起',
    '空气仿佛凝固',
    '瞳孔骤缩',
    '深吸一口气',
    '倒吸一口凉气',
    '微微一愣',
    '眼中闪过',
    '宛如实质',
  ]
  const issues: ChapterAnalyzeIssue[] = []
  let deslopHits = 0
  paragraphs.forEach((p, idx) => {
    for (const pat of clichePatterns) {
      if (p.includes(pat)) {
        deslopHits += 1
        issues.push({
          severity: 'medium',
          category: 'deslop',
          paragraph_index: idx,
          message: `命中疑似 AI 套话「${pat}」，易削弱画面鲜活感。`,
          suggestion: '替换为符合人物当下处境的具体动作、神态或环境反馈。',
        })
      }
    }
  })

  const tail = paragraphs.slice(-2).join('\n')
  const hasHook = /[？?]|门|脚步|突然|忽然|声音|血|真相|秘密|冷笑|转身/.test(tail)
  const pacing = Math.min(96, Math.max(48, avgParagraphChars <= 105 ? 84 : 66) + (dialogueRatio >= 0.2 ? 6 : -4))
  const hookStrength = hasHook ? 82 : 61
  const conflictTension = Math.min(94, 62 + Math.round(Math.min(28, (body.match(/[杀战逼怒碎血冷抢赌追破斩危]/g)?.length || 0) * 3)))
  const characterConsistency = 86
  const proseQuality = Math.max(45, 92 - deslopHits * 7)
  const overall = Math.round(
    pacing * 0.22 +
      hookStrength * 0.2 +
      conflictTension * 0.2 +
      characterConsistency * 0.16 +
      proseQuality * 0.22
  )

  const highlights: string[] = []
  if (avgParagraphChars >= 25 && avgParagraphChars <= 100) {
    highlights.push(`段落长度控制良好（段均 ${avgParagraphChars} 字），阅读流畅。`)
  }
  if (dialogueRatio >= 0.2 && dialogueRatio <= 0.6) {
    highlights.push(`对话占比均衡（${(dialogueRatio * 100).toFixed(1)}%），人物互动清晰。`)
  }
  if (hasHook) {
    highlights.push('章末留有明显悬念或行动信号，利于拉动追读。')
  }
  if (deslopHits === 0) {
    highlights.push('未发现高频 AI 套话，语言质感较为自然。')
  }
  if (!hasHook) {
    issues.push({
      severity: 'medium',
      category: 'hook',
      paragraph_index: Math.max(0, paragraphCount - 1),
      message: '章末钩子强度偏弱，收束略显平淡。',
      suggestion: '在最后两段补入突发异响、关键提问或未决危机以提升翻页欲。',
    })
  }

  return {
    book_id: bookId,
    chapter_num: chapterNum,
    chapter_title: chapterTitle,
    word_count: wordCount,
    overall_score: overall,
    analysis_mode: 'deterministic',
    dimensions: {
      pacing,
      hook_strength: hookStrength,
      conflict_tension: conflictTension,
      character_consistency: characterConsistency,
      prose_quality: proseQuality,
    },
    metrics: {
      paragraph_count: paragraphCount,
      avg_paragraph_chars: avgParagraphChars,
      dialogue_ratio: dialogueRatio,
      deslop_hit_count: deslopHits,
      sentence_length_distribution: {
        short: shortCnt,
        medium: mediumCnt,
        long: longCnt,
      },
    },
    highlights,
    issues,
    summary: `本章共 ${wordCount} 字 / ${paragraphCount} 段，对话占比 ${(dialogueRatio * 100).toFixed(1)}%，命中套话提示 ${deslopHits} 处，综合评分 ${overall} 分（Mock 规则引擎）。`,
  }
}

export async function analyzeChapterApi(
  bookId: string,
  chapterNum: number,
  payload?: {
    model_profile_id?: string | null
    /** Optional Mock fallback context */
    chapterTitle?: string
    content?: string
  }
): Promise<ChapterAnalyzeResponse> {
  if (IS_MOCK_MODE) {
    await new Promise((r) => setTimeout(r, 220))
    return buildMockChapterAnalysis(
      bookId,
      chapterNum,
      payload?.chapterTitle || `第${chapterNum}章`,
      payload?.content || ''
    )
  }

  const res = await fetch(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/chapters/${chapterNum}/analyze`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Workspace-Id': DEFAULT_WORKSPACE_ID,
      },
      body: JSON.stringify({
        model_profile_id: payload?.model_profile_id ?? null,
      }),
    }
  )
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`分析章节失败 (HTTP ${res.status}): ${text || res.statusText}`)
  }
  return (await res.json()) as ChapterAnalyzeResponse
}

function normalizeTimeline(raw: unknown): StoryTimelineEntry[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      chapter_num: Number(item.chapter_num ?? idx + 1) || idx + 1,
      period: String(item.period || '时间未注'),
      elapsed: String(item.elapsed || ''),
      event: String(item.event || '').trim(),
    }))
    .filter((item) => item.event.length > 0)
    .sort((a, b) => a.chapter_num - b.chapter_num)
}

function normalizeSecrets(raw: unknown): StorySecretEntry[] {
  if (!raw || typeof raw !== 'object') return []
  return Object.entries(raw as Record<string, unknown>).map(([key, value]) => {
    const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
    return {
      id: key,
      secret: key,
      status: v.status === 'revealed' ? 'revealed' : 'hidden',
      known_by: Array.isArray(v.known_by) ? v.known_by.map(String) : [],
      method: String(v.method || ''),
    }
  })
}

function normalizeOaths(raw: unknown): StoryOathEntry[] {
  if (!raw || typeof raw !== 'object') return []
  return Object.entries(raw as Record<string, unknown>).map(([key, value]) => {
    const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
    return {
      id: key,
      title: key,
      status: String(v.status || 'active'),
      parties: Array.isArray(v.parties) ? v.parties.map(String) : [],
      conditions: String(v.conditions || ''),
      consequence: String(v.consequence || ''),
    }
  })
}

function normalizeDeadlines(raw: unknown): StoryDeadlineEntry[] {
  if (!raw || typeof raw !== 'object') return []
  return Object.entries(raw as Record<string, unknown>).map(([key, value]) => {
    const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
    return {
      id: key,
      title: key,
      status: String(v.status || 'active'),
      trigger: String(v.trigger || ''),
      due_at: String(v.due_at || ''),
      overdue: Boolean(v.overdue),
    }
  })
}

function buildMockStoryStatus(
  bookId: string,
  factSnapshot?: FactSnapshot,
  openLoops?: OpenLoop[]
): StoryStatusPayload {
  const latestChapter = factSnapshot?.chapter_number || 1
  const latestVersion = factSnapshot?.version || 1
  const timeline: StoryTimelineEntry[] = [
    {
      chapter_num: 1,
      period: '入夜·暴雨初歇',
      elapsed: '开篇当夜',
      event: '主角在旧城茶寮接获密信，正式卷入核心棋局。',
    },
    {
      chapter_num: Math.max(2, latestChapter - 1),
      period: '次日拂晓',
      elapsed: '经过半夜',
      event: '封锁线内突发变故，重要线索与关键证物现世。',
    },
    {
      chapter_num: Math.max(3, latestChapter),
      period: '午后阴云',
      elapsed: '累计第 2 天',
      event: '多方势力齐聚老码头，暗中盟约面临破裂危机。',
    },
  ]

  const secret_states: StorySecretEntry[] = [
    {
      id: '密信真正落款',
      secret: '密信真正落款',
      status: 'hidden',
      known_by: ['主角', '灰衣掌柜'],
      method: '暗记蜡印比对',
    },
    {
      id: '旧案内应身份',
      secret: '旧案内应身份',
      status: 'revealed',
      known_by: ['主角', '副官'],
      method: '码头截获手谕',
    },
  ]

  const oath_constraints: StoryOathEntry[] = [
    {
      id: '三日不泄密誓约',
      title: '三日不泄密誓约',
      status: 'active',
      parties: ['主角', '情报贩子'],
      conditions: '交出账册原件前不得向第三方透露交易地点',
      consequence: '情报网永久封杀并公开追缉令',
    },
  ]

  const deadline_constraints: StoryDeadlineEntry[] = [
    {
      id: '城门宵禁换防',
      title: '城门宵禁换防',
      status: 'active',
      trigger: '拿到通行令牌并潜出外城',
      due_at: `第 ${latestChapter + 2} 章前`,
      overdue: false,
    },
    {
      id: '旧账核验最后期限',
      title: '旧账核验最后期限',
      status: 'active',
      trigger: '核心伏笔未在限定节点前回收',
      due_at: `第 ${Math.max(1, latestChapter - 1)} 章前`,
      overdue: (openLoops?.filter((l) => l.status === 'open').length || 0) > 2,
    },
  ]

  const snapshots: StorySnapshotOverviewItem[] = Array.from(
    { length: Math.max(1, Math.min(latestChapter, 5)) },
    (_, i) => {
      const ch = i + 1
      const isLatest = ch === latestChapter
      return {
        chapter_num: ch,
        version: isLatest ? latestVersion : 1,
        is_dirty: isLatest ? Boolean(factSnapshot?.is_dirty) : false,
        dirty_reason: isLatest ? factSnapshot?.dirty_reason : undefined,
        updated_at: factSnapshot?.updated_at,
      }
    }
  )

  return {
    book_id: bookId,
    latest_chapter_num: latestChapter,
    latest_version: latestVersion,
    dirty_count: snapshots.filter((s) => s.is_dirty).length,
    source: 'mock',
    timeline,
    secret_states,
    oath_constraints,
    deadline_constraints,
    snapshots,
  }
}

export async function fetchStoryStatusApi(
  bookId: string,
  fallback?: { factSnapshot?: FactSnapshot; openLoops?: OpenLoop[] }
): Promise<StoryStatusPayload> {
  if (IS_MOCK_MODE) {
    return buildMockStoryStatus(bookId, fallback?.factSnapshot, fallback?.openLoops)
  }

  // 1) Try unified story-bible endpoint first
  try {
    const res = await fetch(
      `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/story-bible`,
      {
        headers: { 'X-Workspace-Id': DEFAULT_WORKSPACE_ID },
      }
    )
    if (res.ok) {
      const data = (await res.json()) as Record<string, unknown>
      const snapshotObj =
        (data.latest_snapshot as Record<string, unknown> | undefined) ||
        (data.snapshot as Record<string, unknown> | undefined) ||
        data
      const facts =
        (snapshotObj?.facts as Record<string, unknown> | undefined) ||
        (data.facts as Record<string, unknown> | undefined) ||
        snapshotObj

      const rawSnaps = Array.isArray(data.snapshots)
        ? (data.snapshots as Array<Record<string, unknown>>)
        : []
      const snapshots: StorySnapshotOverviewItem[] = rawSnaps.map((s) => ({
        chapter_num: Number(s.chapter_num ?? s.num ?? 0),
        version: Number(s.version ?? 1),
        is_dirty: Boolean(s.is_dirty),
        dirty_reason: s.dirty_reason ? String(s.dirty_reason) : undefined,
        updated_at: s.updated_at ? String(s.updated_at) : undefined,
      }))

      const dirtyCount =
        typeof data.dirty_count === 'number'
          ? data.dirty_count
          : snapshots.filter((s) => s.is_dirty).length

      return {
        book_id: bookId,
        latest_chapter_num: Number(
          snapshotObj?.chapter_num ?? data.chapter_num ?? fallback?.factSnapshot?.chapter_number ?? 0
        ),
        latest_version: Number(
          snapshotObj?.version ?? data.version ?? fallback?.factSnapshot?.version ?? 1
        ),
        dirty_count: dirtyCount,
        source: 'story-bible',
        timeline: normalizeTimeline(facts?.timeline),
        secret_states: normalizeSecrets(facts?.secret_states),
        oath_constraints: normalizeOaths(facts?.oath_constraints),
        deadline_constraints: normalizeDeadlines(facts?.deadline_constraints),
        snapshots,
      }
    }
    if (res.status !== 404) {
      throw new Error(`HTTP ${res.status}`)
    }
  } catch (err) {
    // Fall through to snapshots fallback below
    void err
  }

  // 2) Fallback to listSnapshotsApi
  const rawList = await listSnapshotsApi(bookId)
  const items = Array.isArray(rawList)
    ? (rawList as unknown as Array<Record<string, unknown>>)
    : []
  if (items.length === 0) {
    return {
      book_id: bookId,
      latest_chapter_num: 0,
      latest_version: 1,
      dirty_count: 0,
      source: 'snapshots',
      timeline: [],
      secret_states: [],
      oath_constraints: [],
      deadline_constraints: [],
      snapshots: [],
    }
  }

  const sorted = [...items].sort(
    (a, b) => Number(a.chapter_num ?? a.num ?? 0) - Number(b.chapter_num ?? b.num ?? 0)
  )
  const latest = sorted[sorted.length - 1]
  const rawFacts = latest.facts
  let parsedFacts: Record<string, unknown> = {}
  if (typeof rawFacts === 'string') {
    try {
      parsedFacts = JSON.parse(rawFacts) as Record<string, unknown>
    } catch {
      parsedFacts = {}
    }
  } else if (rawFacts && typeof rawFacts === 'object') {
    parsedFacts = rawFacts as Record<string, unknown>
  }

  const snapshots: StorySnapshotOverviewItem[] = sorted.map((s) => ({
    chapter_num: Number(s.chapter_num ?? s.num ?? 0),
    version: Number(s.version ?? 1),
    is_dirty: Boolean(s.is_dirty),
    dirty_reason: s.dirty_reason ? String(s.dirty_reason) : undefined,
    updated_at: s.updated_at ? String(s.updated_at) : undefined,
  }))

  return {
    book_id: bookId,
    latest_chapter_num: Number(latest.chapter_num ?? latest.num ?? 0),
    latest_version: Number(latest.version ?? 1),
    dirty_count: snapshots.filter((s) => s.is_dirty).length,
    source: 'snapshots',
    timeline: normalizeTimeline(parsedFacts.timeline),
    secret_states: normalizeSecrets(parsedFacts.secret_states),
    oath_constraints: normalizeOaths(parsedFacts.oath_constraints),
    deadline_constraints: normalizeDeadlines(parsedFacts.deadline_constraints),
    snapshots,
  }
}
