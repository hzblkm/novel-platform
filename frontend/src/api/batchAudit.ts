import {
  ApiConflictError,
  DEFAULT_WORKSPACE_ID,
  IS_MOCK_MODE,
  type StyleDriftReport,
} from '@/services/workflowClient'
import type { ChapterItem } from '@/types/studio'

export type BatchAuditMode = 'scan_only' | 'deslop_rewrite'

export interface BatchAuditHit {
  rule: string
  severity: string
  message: string
  snippet: string
  match_text: string
  paragraph_index: number
}

export interface BatchAuditParagraphDiff {
  paragraph_index: number
  original: string
  revised: string
  changed: boolean
  hits: BatchAuditHit[]
  has_issues: boolean
}

export interface BatchAuditChapterResult {
  chapter_id: string
  chapter_num: number
  title: string
  normalized_title: string
  version: number
  status: string
  original_word_count: number
  revised_word_count: number
  deslop_hit_count: number
  review_required_count: number
  style_drift_status: 'ok' | 'drift' | 'unconfigured'
  style_drift_warnings: Array<Record<string, unknown>>
  style_drift_report: StyleDriftReport | null
  changed_paragraph_count: number
  risk_level: 'high' | 'medium' | 'low'
  hits: BatchAuditHit[]
  paragraphs: BatchAuditParagraphDiff[]
  original_content: string
  revised_content: string
}

export interface BatchAuditResponse {
  book_id: string
  book_title: string
  mode: BatchAuditMode
  normalize_format: boolean
  truncated: boolean
  max_batch_chapters: number
  deslop_skill: { id: string; name: string; slot: string } | null
  style_target_source: string
  style_target_label: string
  resolved_llm?: {
    model: string | null
    profile_id: string | null
    profile_name: string | null
    task_type: string | null
    source: string | null
  }
  persisted: boolean
  summary: {
    chapter_count: number
    total_original_words: number
    total_revised_words: number
    total_deslop_hits: number
    total_drift_warnings: number
    total_changed_paragraphs: number
    high_risk_chapters: number[]
  }
  chapters: BatchAuditChapterResult[]
}

export interface BatchAuditRequestPayload {
  volume_id?: string | null
  chapter_ids?: string[]
  mode?: BatchAuditMode
  deslop_skill_id?: string | null
  model_profile_id?: string | null
  normalize_format?: boolean
}

function getApiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').trim()
  return raw.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')
}

function countNonSpace(text: string): number {
  return text.replace(/\s+/g, '').length
}

function mockNormalizeParagraph(p: string, normalizeFormat: boolean): string {
  let s = p.trim()
  if (normalizeFormat) {
    s = s
      .replace(/\.{3,}/g, '……')
      .replace(/--+/g, '——')
      .replace(/[!！]{2,}/g, '！')
      .replace(/[?？]{2,}/g, '？')
      .replace(/([\u4e00-\u9fff]),/g, '$1，')
      .replace(/([\u4e00-\u9fff])!/g, '$1！')
      .replace(/([\u4e00-\u9fff])\?/g, '$1？')
  }
  s = s.replace(/空气仿佛凝固了?/g, '屋内一时死寂')
  return s
}

export function buildMockBatchAuditResponse(
  bookId: string,
  bookTitle: string,
  chapters: ChapterItem[],
  payload: BatchAuditRequestPayload
): BatchAuditResponse {
  const mode: BatchAuditMode = payload.mode ?? 'scan_only'
  const normalizeFormat = payload.normalize_format ?? true
  let totalOrig = 0
  let totalRev = 0
  let totalHits = 0
  let totalChanged = 0
  const highRisk: number[] = []

  const results: BatchAuditChapterResult[] = chapters.slice(0, 30).map((ch) => {
    const origParas = (ch.content || '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    const hits: BatchAuditHit[] = []
    const paraDiffs: BatchAuditParagraphDiff[] = origParas.map((orig, idx) => {
      let rev = mockNormalizeParagraph(orig, normalizeFormat)
      if (mode === 'deslop_rewrite') {
        rev = rev
          .replace(/瞳孔一缩/g, '目光一紧')
          .replace(/倒吸一口凉气/g, '呼吸一滞')
          .replace(/嘴角勾起/g, '扯了扯嘴角')
          .replace(/——/g, '，')
      }
      const paraHits: BatchAuditHit[] = []
      if (/空气仿佛凝固|瞳孔一缩|倒吸一口凉气|嘴角勾起/.test(orig)) {
        paraHits.push({
          rule: 'cliche-density-tic',
          severity: 'advisory',
          message: '检测到高频 AI 套词',
          snippet: orig.slice(0, 40),
          match_text: orig.slice(0, 20),
          paragraph_index: idx,
        })
      }
      if ((orig.match(/——/g) || []).length >= 2) {
        paraHits.push({
          rule: 'em-dash',
          severity: 'advisory',
          message: '破折号过密；建议改标点',
          snippet: orig.slice(0, 40),
          match_text: '——',
          paragraph_index: idx,
        })
      }
      hits.push(...paraHits)
      const changed = orig !== rev
      return {
        paragraph_index: idx,
        original: orig,
        revised: rev,
        changed,
        hits: paraHits,
        has_issues: changed || paraHits.length > 0,
      }
    })
    const revisedContent = paraDiffs.map((p) => p.revised).join('\n\n')
    const origWc = countNonSpace(ch.content || '')
    const revWc = countNonSpace(revisedContent)
    const changedCnt = paraDiffs.filter((p) => p.changed).length
    totalOrig += origWc
    totalRev += revWc
    totalHits += hits.length
    totalChanged += changedCnt
    const riskLevel: 'high' | 'medium' | 'low' =
      hits.length >= 4 ? 'high' : hits.length >= 1 ? 'medium' : 'low'
    if (riskLevel === 'high') highRisk.push(ch.number)

    return {
      chapter_id: ch.id,
      chapter_num: ch.number,
      title: ch.title,
      normalized_title: `第${ch.number}章 ${ch.title.replace(/^第\d+章\s*/, '')}`.trim(),
      version: ch.version,
      status: ch.status,
      original_word_count: origWc,
      revised_word_count: revWc,
      deslop_hit_count: hits.length,
      review_required_count: 0,
      style_drift_status: 'unconfigured',
      style_drift_warnings: [],
      style_drift_report: null,
      changed_paragraph_count: changedCnt,
      risk_level: riskLevel,
      hits,
      paragraphs: paraDiffs,
      original_content: ch.content || '',
      revised_content: revisedContent,
    }
  })

  return {
    book_id: bookId,
    book_title: bookTitle,
    mode,
    normalize_format: normalizeFormat,
    truncated: false,
    max_batch_chapters: 30,
    deslop_skill: null,
    style_target_source: '',
    style_target_label: '',
    persisted: false,
    summary: {
      chapter_count: results.length,
      total_original_words: totalOrig,
      total_revised_words: totalRev,
      total_deslop_hits: totalHits,
      total_drift_warnings: 0,
      total_changed_paragraphs: totalChanged,
      high_risk_chapters: highRisk,
    },
    chapters: results,
  }
}

export async function runBatchAuditApi(
  bookId: string,
  payload: BatchAuditRequestPayload,
  mockContext?: { bookTitle: string; chapters: ChapterItem[] }
): Promise<BatchAuditResponse> {
  if (IS_MOCK_MODE) {
    const chs = mockContext?.chapters ?? []
    return buildMockBatchAuditResponse(bookId, mockContext?.bookTitle ?? '当前作品', chs, payload)
  }

  const res = await fetch(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/chapters/batch-audit`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Workspace-ID': DEFAULT_WORKSPACE_ID,
      },
      body: JSON.stringify(payload),
    }
  )
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    if (res.status === 409) {
      throw new ApiConflictError(detail || '版本冲突 (HTTP 409)')
    }
    try {
      const parsed = JSON.parse(detail) as { error?: { message?: string }; detail?: string }
      throw new Error(parsed.error?.message || parsed.detail || `HTTP ${res.status}`)
    } catch {
      throw new Error(detail || `HTTP ${res.status}`)
    }
  }
  return (await res.json()) as BatchAuditResponse
}

export function buildBatchExportTxt(
  bookTitle: string,
  chapters: BatchAuditChapterResult[]
): string {
  const blocks = chapters.map((ch) => {
    const paragraphs = ch.revised_content
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `　　${p}`)
      .join('\n\n')
    return `${ch.normalized_title}\n\n${paragraphs}`
  })
  const header = bookTitle ? `《${bookTitle}》发布前预审清洗稿\n${'='.repeat(32)}\n\n` : ''
  return `${header}${blocks.join('\n\n\n')}\n`
}

export function triggerTxtDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
