import {
  startMockWorkflowResumeStream,
  startMockWorkflowStream,
  type MockStreamController,
} from '@/mocks/sseSimulator'
import type { components } from '@/types/api.generated'
import type { SSEEventMessage, SSEEventName, StylePresetId } from '@/types/studio'

export const IS_MOCK_MODE = import.meta.env.VITE_USE_MOCK !== 'false'

type Schemas = components['schemas']
export type WorkflowStartResponse = Schemas['WorkflowStartResponse']
export type WorkflowStatusResponse = Schemas['WorkflowStatusResponse']
export type ConfirmRequest = Schemas['ConfirmRequest']
export type RetryRequest = Schemas['RetryRequest']
export type ChapterUpdate = Schemas['ChapterUpdate']
export type ChapterCreate = Schemas['ChapterCreate']
export type ChapterSummary = Schemas['ChapterSummary']
export type BookCreate = Schemas['BookCreate']
export type BookSummary = Schemas['BookSummary']
export type WorldBibleUpdate = Schemas['WorldBibleUpdate']
export type SnapshotSummary = Schemas['SnapshotSummary']
export type SnapshotUpdate = Schemas['SnapshotUpdate']
export type OpenLoopSummary = Schemas['OpenLoopSummary']
export type OpenLoopUpdate = Schemas['OpenLoopUpdate']
export type LoreDocumentCreate = Schemas['LoreDocumentCreate']
export type LoreDocumentSummary = Schemas['LoreDocumentSummary']
export type ByokSettingsUpdate = Schemas['ByokSettingsUpdate']
export type ByokSettingsResponse = Schemas['ByokSettingsResponse']

export class ApiConflictError extends Error {
  readonly status = 409
  constructor(message: string) {
    super(message)
    this.name = 'ApiConflictError'
  }
}

export interface WorkflowStreamHandle {
  confirmOutline: (editedOutline: string) => void
  cancel: () => void
}

const SSE_CONTRACT_EVENTS: readonly SSEEventName[] = [
  'step_change',
  'outline_delta',
  'wait_confirm',
  'draft_delta',
  'gate_warning',
  'deslop_diff',
  'completed',
  'error',
] as const

/**
 * 归一化后端根地址：兼容 `http://localhost:8000` 与 `http://localhost:8000/api/v1`
 */
function getApiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').trim()
  return raw.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')
}

export const DEFAULT_WORKSPACE_ID = '00000000-0000-4000-8000-000000000001'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isValidWorkflowId(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value)
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Workspace-ID': DEFAULT_WORKSPACE_ID,
      ...(init?.headers ?? {}),
    },
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    if (res.status === 409) {
      throw new ApiConflictError(detail || '乐观锁版本冲突 (HTTP 409)')
    }
    throw new Error(`HTTP ${res.status}${detail ? `: ${detail}` : ''}`)
  }
  return (await res.json()) as T
}

export async function listBooks(): Promise<BookSummary[]> {
  return apiJson<BookSummary[]>(`${getApiOrigin()}/api/v1/books`)
}

export async function createBookApi(payload: BookCreate): Promise<BookSummary> {
  return apiJson<BookSummary>(`${getApiOrigin()}/api/v1/books`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export interface BookDeleteResponse {
  book_id: string
  deleted: boolean
  unlinked_planning_kits: number
  world_bible_removed: boolean
}

export async function deleteBook(bookId: string): Promise<BookDeleteResponse> {
  return apiJson<BookDeleteResponse>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}`,
    { method: 'DELETE' }
  )
}

export async function deleteBookApi(bookId: string): Promise<BookDeleteResponse> {
  return deleteBook(bookId)
}

export async function updateWorldBibleApi(
  bookId: string,
  version: number,
  payload: WorldBibleUpdate
): Promise<BookSummary> {
  return apiJson<BookSummary>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/world-bible`,
    {
      method: 'PATCH',
      headers: { 'If-Match': String(version) },
      body: JSON.stringify(payload),
    }
  )
}

export async function listChaptersApi(bookId: string): Promise<ChapterSummary[]> {
  return apiJson<ChapterSummary[]>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/chapters`
  )
}

export async function createChapterApi(
  bookId: string,
  payload: ChapterCreate
): Promise<ChapterSummary> {
  return apiJson<ChapterSummary>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/chapters`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  )
}

export interface ChapterReviewMetrics {
  char_count: number
  paragraph_count: number
  avg_paragraph_chars: number
  dialogue_ratio: number
  exposition_ratio: number
  banned_hit_count: number
  banned_hits: string[]
  should_mark_style_dirty: boolean
  violations: string[]
}

export interface StyleDriftCheckItem {
  metric: string
  label: string
  actual: number
  target_range: [number, number]
  passed: boolean
}

export interface StyleDriftReport {
  status: 'ok' | 'drift'
  source: string
  target: Record<string, unknown>
  target_label: string
  measured: {
    char_count: number
    paragraph_count: number
    avg_paragraph_chars: number
    sentence_count: number
    avg_sentence_len: number
    dialogue_ratio: number
    em_dash_count: number
    em_dash_per_1k: number
  }
  checks: StyleDriftCheckItem[]
  warnings: Array<Record<string, unknown>>
}

export interface ChapterReviewResponse {
  book_id: string
  chapter_num: number
  status: 'unreviewed' | 'reviewed'
  workflow_id: string | null
  sidecar_status: string
  sidecar_elapsed_ms: number
  total_chars: number
  local_gates: {
    passed: boolean
    violations: Array<string | Record<string, unknown>>
    change_count: number
  }
  sidecar_warnings: Array<string | Record<string, unknown>>
  deslop_hits: Array<Record<string, unknown>>
  profile_style_metrics: ChapterReviewMetrics | null
  style_drift_report?: StyleDriftReport | null
  style_dirty_flag: boolean
  style_dirty_reason: string
  updated_at: string
}

export async function getChapterReviewApi(
  bookId: string,
  chapterNum: number
): Promise<ChapterReviewResponse> {
  return apiJson<ChapterReviewResponse>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/chapters/${chapterNum}/review`
  )
}

export interface ReviewPatchRequest {
  paragraph_index: number
  match_text: string
  rule_code: string
  truth?: string
  reason?: string
}

export interface ReviewPatchResponse {
  paragraph_index: number
  match_text: string
  replacement: string
  reason: string
  rule_code: string
}

export async function requestReviewPatchApi(
  bookId: string,
  chapterNum: number,
  payload: ReviewPatchRequest
): Promise<ReviewPatchResponse> {
  return apiJson<ReviewPatchResponse>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/chapters/${chapterNum}/review/patch`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  )
}

export async function rerunChapterReviewApi(
  bookId: string,
  chapterNum: number
): Promise<ChapterReviewResponse> {
  return apiJson<ChapterReviewResponse>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/chapters/${chapterNum}/review/run`,
    { method: 'POST' }
  )
}

export async function getChapterApi(
  bookId: string,
  chapterNum: number
): Promise<ChapterSummary> {
  return apiJson<ChapterSummary>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/chapters/${chapterNum}`
  )
}

export async function listSnapshotsApi(bookId: string): Promise<SnapshotSummary[]> {
  return apiJson<SnapshotSummary[]>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/snapshots`
  )
}

export async function listOpenLoopsApi(bookId: string): Promise<OpenLoopSummary[]> {
  return apiJson<OpenLoopSummary[]>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/open-loops`
  )
}

export async function listLoreDocumentsApi(bookId: string): Promise<LoreDocumentSummary[]> {
  return apiJson<LoreDocumentSummary[]>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/lore`
  )
}

export async function uploadLoreDocumentApi(
  bookId: string,
  payload: LoreDocumentCreate
): Promise<LoreDocumentSummary> {
  return apiJson<LoreDocumentSummary>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/lore`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  )
}

export async function deleteLoreDocumentApi(
  bookId: string,
  docId: string
): Promise<Record<string, unknown>> {
  return apiJson<Record<string, unknown>>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/lore/${encodeURIComponent(docId)}`,
    { method: 'DELETE' }
  )
}

export async function getByokSettingsApi(): Promise<ByokSettingsResponse> {
  return apiJson<ByokSettingsResponse>(`${getApiOrigin()}/api/v1/settings/byok`)
}

export async function saveByokSettingsApi(
  payload: ByokSettingsUpdate
): Promise<ByokSettingsResponse> {
  return apiJson<ByokSettingsResponse>(`${getApiOrigin()}/api/v1/settings/byok`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export async function clearByokKeyApi(): Promise<ByokSettingsResponse> {
  return apiJson<ByokSettingsResponse>(`${getApiOrigin()}/api/v1/settings/byok/key`, {
    method: 'DELETE',
  })
}

export async function getWorkflowStatus(
  workflowId: string
): Promise<WorkflowStatusResponse> {
  const origin = getApiOrigin()
  return apiJson<WorkflowStatusResponse>(`${origin}/api/v1/workflows/${workflowId}`)
}

export async function retryWorkflow(
  workflowId: string,
  payload: RetryRequest
): Promise<WorkflowStatusResponse> {
  const origin = getApiOrigin()
  const status = await getWorkflowStatus(workflowId)
  return apiJson<WorkflowStatusResponse>(
    `${origin}/api/v1/workflows/${workflowId}/retry`,
    {
      method: 'POST',
      headers: { 'If-Match': String(status.version) },
      body: JSON.stringify(payload),
    }
  )
}

export async function patchChapter(
  bookId: string,
  chapterNum: number,
  payload: ChapterUpdate,
  version: number
): Promise<{
  book_id: string
  num: number
  version: number
  word_count?: number
  downstream_marked_dirty?: boolean
  downstream_dirty_count?: number
}> {
  const origin = getApiOrigin()
  return apiJson(
    `${origin}/api/v1/books/${encodeURIComponent(bookId)}/chapters/${chapterNum}`,
    {
      method: 'PATCH',
      headers: { 'If-Match': String(version) },
      body: JSON.stringify(payload),
    }
  )
}

export interface SnapshotResyncResponse {
  book_id: string
  chapter_num: number
  version: number
  is_dirty: boolean
  facts: Record<string, unknown>
  changes_count: number
  reindexed_chunks: number
  rag_reindexed_async?: boolean
  downstream_dirty_count: number
}

export async function resyncChapterSnapshotApi(
  bookId: string,
  chapterNum: number
): Promise<SnapshotResyncResponse> {
  const origin = getApiOrigin()
  return apiJson<SnapshotResyncResponse>(
    `${origin}/api/v1/books/${encodeURIComponent(bookId)}/chapters/${chapterNum}/snapshot/resync`,
    { method: 'POST' }
  )
}

export async function patchSnapshot(
  bookId: string,
  chapterNum: number,
  payload: SnapshotUpdate,
  version: number
): Promise<{ book_id: string; num: number; version: number }> {
  const origin = getApiOrigin()
  return apiJson(
    `${origin}/api/v1/books/${encodeURIComponent(bookId)}/snapshots/${chapterNum}`,
    {
      method: 'PATCH',
      headers: { 'If-Match': String(version) },
      body: JSON.stringify(payload),
    }
  )
}

export async function patchOpenLoop(
  loopId: string,
  payload: OpenLoopUpdate,
  version: number
): Promise<{ loop_id: string; version: number }> {
  const origin = getApiOrigin()
  return apiJson(
    `${origin}/api/v1/open-loops/${encodeURIComponent(loopId)}`,
    {
      method: 'PATCH',
      headers: { 'If-Match': String(version) },
      body: JSON.stringify(payload),
    }
  )
}

function createLiveWorkflowConnector(
  onEvent: (msg: SSEEventMessage) => void
) {
  const origin = getApiOrigin()
  const abortController = new AbortController()
  let activeWorkflowId: string | null = null
  let eventSource: EventSource | null = null
  let lastEventIndex = 0
  let latestVersion = 1

  const mapStep = (rawStep?: string): { step: string; label: string; progress: number } => {
    const s = (rawStep || '').toLowerCase()
    if (s.includes('rag') || s === 'init') {
      return { step: 'context_retrieval', label: '检索上下文记忆与伏笔…', progress: 15 }
    }
    if (s.includes('outline')) {
      return { step: 'outline_generation', label: '正在流式生成本章细纲…', progress: 35 }
    }
    if (s.includes('confirm')) {
      return { step: 'wait_confirm', label: '细纲已生成，等待人工确认', progress: 45 }
    }
    if (s.includes('draft')) {
      return { step: 'drafting', label: '正在流式撰写正文…', progress: 70 }
    }
    if (s.includes('gate') || s.includes('sidecar') || s.includes('ledger')) {
      return { step: 'sidecar_review', label: '旁路门禁与去 AI 味审校中…', progress: 90 }
    }
    if (s.includes('final') || s === 'completed') {
      return { step: 'completed', label: '本章生成并落库完成', progress: 100 }
    }
    return { step: 'context_retrieval', label: `执行步骤：${rawStep || 'init'}`, progress: 20 }
  }

  const dispatchNormalized = (
    eventName: SSEEventName,
    parsed: Record<string, unknown>,
    wfId: string
  ) => {
    if (typeof parsed.event_index === 'number') {
      lastEventIndex = Math.max(lastEventIndex, parsed.event_index)
    }
    if (typeof parsed.version === 'number') {
      latestVersion = parsed.version
    }

    if (eventName === 'step_change') {
      const mapped = mapStep(String(parsed.current_step ?? parsed.step ?? ''))
      onEvent({
        event: 'step_change',
        data: {
          workflow_id: wfId,
          step: mapped.step,
          label: String(parsed.label ?? mapped.label),
          progress: typeof parsed.progress === 'number' ? parsed.progress : mapped.progress,
        },
      } as SSEEventMessage)
      return
    }

    if (eventName === 'outline_delta') {
      onEvent({
        event: 'outline_delta',
        data: {
          workflow_id: wfId,
          delta: String(parsed.delta ?? ''),
        },
      } as SSEEventMessage)
      return
    }

    if (eventName === 'draft_delta') {
      onEvent({
        event: 'draft_delta',
        data: {
          workflow_id: wfId,
          delta: String(parsed.delta ?? ''),
          paragraph_index: typeof parsed.paragraph_index === 'number' ? parsed.paragraph_index : 0,
        },
      } as SSEEventMessage)
      return
    }

    if (eventName === 'wait_confirm') {
      onEvent({
        event: 'wait_confirm',
        data: {
          workflow_id: wfId,
          outline_full: String(parsed.outline_full ?? ''),
          message: String(parsed.message ?? '细纲已生成，请审阅或微调后点击确认开始正文撰写'),
          hook_options: Array.isArray(parsed.hook_options)
            ? (parsed.hook_options as Array<{ direction: string; title: string; text: string }>)
            : undefined,
          chapter_title:
            typeof parsed.chapter_title === 'string' ? parsed.chapter_title : undefined,
        },
      } as SSEEventMessage)
      return
    }

    if (eventName === 'gate_warning') {
      if (parsed.warning && typeof parsed.warning === 'object') {
        onEvent({ event: 'gate_warning', data: parsed } as unknown as SSEEventMessage)
        return
      }
      const list: Array<Record<string, unknown>> = []
      if (Array.isArray(parsed.violations)) {
        for (const v of parsed.violations as Array<Record<string, unknown>>) {
          const snippet = String(v.snippet ?? '').trim()
          const pIdx =
            typeof v.paragraph_index === 'number'
              ? v.paragraph_index
              : snippet
                ? 0
                : -1
          list.push({
            id: `gw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            paragraph_index: pIdx,
            category: 'hard_constraint',
            severity: v.severity === 'error' ? 'error' : 'warning',
            title: String(v.rule ?? '一致性门禁告警'),
            excerpt: snippet,
            reason: String(v.message ?? '检测到与世界观/快照潜在冲突'),
            suggestion: '建议结合左侧 15 维快照核对并微调对应段落',
          })
        }
      }
      if (Array.isArray(parsed.warnings)) {
        for (const w of parsed.warnings as Array<unknown>) {
          if (!w) continue
          const item = typeof w === 'object' ? (w as Record<string, unknown>) : null
          const text = item
            ? String(item.message ?? item.reason ?? item.text ?? '')
            : String(w).trim()
          if (!text) continue
          const snippet = String(item?.snippet ?? item?.excerpt ?? '').trim()
          const pIdx =
            typeof item?.paragraph_index === 'number'
              ? item.paragraph_index
              : snippet
                ? 0
                : -1
          list.push({
            id: `gw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            paragraph_index: pIdx,
            category: parsed.source === 'local' ? 'hard_constraint' : 'semantic_consistency',
            severity:
              item?.severity === 'error' || parsed.passed === false ? 'error' : 'warning',
            title: item
              ? String(item.rule ?? item.title ?? (parsed.source === 'local' ? '确定性门禁提示' : '旁路语义门禁提示'))
              : parsed.source === 'local'
                ? '确定性门禁提示'
                : '旁路语义门禁提示',
            excerpt: snippet,
            reason: text,
            suggestion: '建议结合左侧 15 维快照核对并微调对应段落',
          })
        }
      }
      for (const warning of list) {
        onEvent({ event: 'gate_warning', data: { workflow_id: wfId, warning } } as SSEEventMessage)
      }
      return
    }

    if (eventName === 'deslop_diff') {
      if (parsed.diff && !Array.isArray(parsed.diff)) {
        onEvent({ event: 'deslop_diff', data: parsed } as unknown as SSEEventMessage)
        return
      }
      const diffs = Array.isArray(parsed.diff) ? (parsed.diff as Array<Record<string, unknown>>) : []
      for (const item of diffs) {
        const before = String(item.before ?? item.original_text ?? item.snippet ?? '')
        const after = String(item.after ?? item.suggested_text ?? '')
        if (!before) continue
        onEvent({
          event: 'deslop_diff',
          data: {
            workflow_id: wfId,
            diff: {
              id: `ds-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              paragraph_index: typeof item.paragraph_index === 'number' ? item.paragraph_index : 0,
              slop_type: '高频套话',
              original_text: before,
              suggested_text: after || before,
              reason: String(item.reason ?? item.message ?? '去 AI 味改写建议'),
            },
          },
        } as SSEEventMessage)
      }
      return
    }

    if (eventName === 'completed') {
      const totalChars =
        typeof parsed.total_chars === 'number'
          ? parsed.total_chars
          : typeof parsed.word_count === 'number'
            ? parsed.word_count
            : 0
      onEvent({
        event: 'completed',
        data: {
          workflow_id: wfId,
          total_chars: totalChars,
          warnings_count: typeof parsed.warnings_count === 'number' ? parsed.warnings_count : 0,
          deslop_count: typeof parsed.deslop_count === 'number' ? parsed.deslop_count : 0,
          version: typeof parsed.version === 'number' ? parsed.version : latestVersion,
          chapter_title:
            typeof parsed.chapter_title === 'string' ? parsed.chapter_title : undefined,
        },
      } as SSEEventMessage)
      return
    }

    if (eventName === 'error') {
      const rawMessage = parsed.message ?? parsed.error ?? '工作流执行失败，请重试'
      const rawStep =
        typeof parsed.step === 'string'
          ? parsed.step
          : typeof parsed.current_step === 'string'
            ? parsed.current_step
            : undefined
      onEvent({
        event: 'error',
        data: {
          workflow_id: wfId,
          code: String(parsed.code ?? 'WORKFLOW_ERROR'),
          step: rawStep,
          message: String(rawMessage),
        },
      } as SSEEventMessage)
      return
    }

    onEvent({ event: eventName, data: parsed } as unknown as SSEEventMessage)
  }

  const openStream = (workflowId: string, fromIndex: number) => {
    activeWorkflowId = workflowId
    lastEventIndex = Math.max(lastEventIndex, fromIndex)
    eventSource?.close()
    const streamUrl = `${origin}/api/v1/workflows/${encodeURIComponent(
      workflowId
    )}/stream?max_wait=240&from_index=${fromIndex}&workspace_id=${DEFAULT_WORKSPACE_ID}`
    const es = new EventSource(streamUrl)
    eventSource = es

    SSE_CONTRACT_EVENTS.forEach((eventName) => {
      es.addEventListener(eventName, (ev) => {
        const rawData = (ev as MessageEvent).data
        // Browser native EventSource connection errors fire an 'error' event with undefined data
        if (typeof rawData !== 'string' || !rawData.trim()) {
          return
        }
        try {
          const parsed = JSON.parse(rawData) as Record<string, unknown>
          dispatchNormalized(eventName, parsed, workflowId)
        } catch (parseErr) {
          onEvent({
            event: 'error',
            data: {
              workflow_id: workflowId,
              code: 'SSE_PARSE_ERROR',
              message:
                parseErr instanceof Error
                  ? parseErr.message
                  : `无法解析 SSE 事件 ${eventName}`,
            },
          })
        }
        if (eventName === 'wait_confirm' || eventName === 'completed' || eventName === 'error') {
          es.close()
        }
      })
    })

    es.onerror = () => {
      if (abortController.signal.aborted || es.readyState === EventSource.CLOSED) return
      es.close()
      // Check if workflow is still running (e.g. long LLM draft hit stream max_wait) and seamlessly reconnect
      void getWorkflowStatus(workflowId)
        .then((status) => {
          if (abortController.signal.aborted) return
          if (
            status.status === 'running' ||
            status.status === 'pending' ||
            status.status === 'waiting_confirm' ||
            status.status === 'completed'
          ) {
            openStream(workflowId, lastEventIndex)
            return
          }
          onEvent({
            event: 'error',
            data: {
              workflow_id: workflowId,
              code: status.current_step
                ? `${status.current_step.toUpperCase()}_ERROR`
                : 'WORKFLOW_FAILED',
              step: status.current_step || undefined,
              message: status.error || '工作流执行失败，可点击断点续传重试',
            },
          })
        })
        .catch(() => {
          if (abortController.signal.aborted) return
          onEvent({
            event: 'error',
            data: {
              workflow_id: workflowId,
              code: 'SSE_CONNECTION_ERROR',
              message: 'SSE 连接中断，可通过工作流状态接口恢复或重试',
            },
          })
        })
    }
  }

  const handle: WorkflowStreamHandle = {
    confirmOutline: (editedOutline: string) => {
      if (!activeWorkflowId) return
      const wfId = activeWorkflowId
      const body: ConfirmRequest = {
        decision: 'approve',
        note: editedOutline,
      }
      void getWorkflowStatus(wfId)
        .then((status) =>
          apiJson<WorkflowStatusResponse>(
            `${origin}/api/v1/workflows/${encodeURIComponent(wfId)}/confirm`,
            {
              method: 'POST',
              headers: { 'If-Match': String(status.version ?? latestVersion) },
              body: JSON.stringify(body),
            }
          )
        )
        .then(() => {
          if (!abortController.signal.aborted) {
            openStream(wfId, lastEventIndex)
          }
        })
        .catch((err) => {
          onEvent({
            event: 'error',
            data: {
              workflow_id: wfId,
              code: 'CONFIRM_ERROR',
              message: err instanceof Error ? err.message : '确认细纲请求失败',
            },
          })
        })
    },
    cancel: () => {
      abortController.abort()
      eventSource?.close()
    },
  }

  return {
    origin,
    abortController,
    getActiveWorkflowId: () => activeWorkflowId,
    setLatestVersion: (v: number) => {
      latestVersion = v
    },
    openStream,
    handle,
  }
}

/**
 * 统一工作流 SSE 客户端：
 * - VITE_USE_MOCK=true（默认）：调用前端内置 Mock SSE 模拟器，脱离后端独立演示
 * - VITE_USE_MOCK=false：严格对齐 contracts/openapi.yaml 真实后端接口：
 *   1) POST /api/v1/books/{book_id}/chapters/{num}/workflow/start?hint=...&auto_confirm=false (202)
 *   2) GET  /api/v1/workflows/{workflow_id}/stream?max_wait=30 (SSE 8 标准事件)
 *   3) POST /api/v1/workflows/{workflow_id}/confirm ({ decision: 'approve', note })
 */
export function startChapterGenerationStream(params: {
  bookId: string
  chapterId: string
  chapterNumber: number
  stylePreset: StylePresetId
  targetWordCount?: number
  instruction: string
  skillOverrides?: Record<string, string | null>
  modelProfileId?: string | null
  onEvent: (msg: SSEEventMessage) => void
}): WorkflowStreamHandle {
  if (IS_MOCK_MODE) {
    const mockController: MockStreamController = startMockWorkflowStream({
      chapterNumber: params.chapterNumber,
      stylePreset: params.stylePreset,
      instruction: params.instruction,
      onEvent: params.onEvent,
    })
    return {
      confirmOutline: mockController.confirmOutline,
      cancel: mockController.cancel,
    }
  }

  const conn = createLiveWorkflowConnector(params.onEvent)

  const hintText = [
    `[style:${params.stylePreset}]`,
    params.targetWordCount ? `[target_words:${params.targetWordCount}]` : '',
    params.instruction.trim(),
  ]
    .filter(Boolean)
    .join(' ')

  const startQuery = new URLSearchParams({
    hint: hintText,
    auto_confirm: 'false',
  })

  const startUrl = `${conn.origin}/api/v1/books/${encodeURIComponent(
    params.bookId
  )}/chapters/${params.chapterNumber}/workflow/start?${startQuery.toString()}`

  const hasOverrides =
    params.skillOverrides && Object.keys(params.skillOverrides).length > 0
  const hasModelOverride = Boolean(params.modelProfileId?.trim())
  const startBody: Record<string, unknown> = {}
  if (hasOverrides) startBody.skill_overrides = params.skillOverrides
  if (hasModelOverride) startBody.model_profile_id = params.modelProfileId!.trim()

  apiJson<WorkflowStartResponse>(startUrl, {
    method: 'POST',
    ...(Object.keys(startBody).length > 0
      ? { body: JSON.stringify(startBody) }
      : {}),
    signal: conn.abortController.signal,
  })
    .then(({ workflow_id }) => {
      if (conn.abortController.signal.aborted) return
      conn.openStream(workflow_id, 0)
    })
    .catch((err) => {
      if (err instanceof DOMException && err.name === 'AbortError') return
      params.onEvent({
        event: 'error',
        data: {
          workflow_id: conn.getActiveWorkflowId() ?? '',
          code: 'NETWORK_ERROR',
          message: err instanceof Error ? err.message : '无法连接后端工作流接口',
        },
      })
    })

  return conn.handle
}

/**
 * 工作流失败断点续传（对齐 POST /api/v1/workflows/{workflow_id}/retry + 重新挂载 SSE 流）：
 * - VITE_USE_MOCK=true：直接复用已持久化细纲产物从 drafting 断点恢复
 * - VITE_USE_MOCK=false：调用 retryWorkflow 后重新订阅 /workflows/{workflow_id}/stream
 */
export function resumeWorkflowStream(params: {
  workflowId: string
  fromStep?: string | null
  onEvent: (msg: SSEEventMessage) => void
}): WorkflowStreamHandle {
  if (IS_MOCK_MODE) {
    const controller = startMockWorkflowResumeStream({
      workflowId: params.workflowId,
      onEvent: params.onEvent,
    })
    return {
      confirmOutline: controller.confirmOutline,
      cancel: controller.cancel,
    }
  }

  if (!isValidWorkflowId(params.workflowId)) {
    params.onEvent({
      event: 'error',
      data: {
        workflow_id: params.workflowId,
        code: 'RETRY_ERROR',
        message: '没有可续传的真实工作流（未成功创建 workflow_id），请重新点击「生成本章」。',
      },
    })
    return { confirmOutline: () => {}, cancel: () => {} }
  }

  const conn = createLiveWorkflowConnector(params.onEvent)

  retryWorkflow(params.workflowId, { from_step: params.fromStep ?? null })
    .then((res) => {
      if (conn.abortController.signal.aborted) return
      if (typeof res.version === 'number') {
        conn.setLatestVersion(res.version)
      }
      const existingEvents = Array.isArray(res.step_artifacts?.stream_events)
        ? res.step_artifacts.stream_events.length
        : 0
      conn.openStream(params.workflowId, existingEvents)
    })
    .catch((err) => {
      if (err instanceof DOMException && err.name === 'AbortError') return
      params.onEvent({
        event: 'error',
        data: {
          workflow_id: params.workflowId,
          code: 'RETRY_ERROR',
          message: err instanceof Error ? err.message : '断点续传请求失败',
        },
      })
    })

  return conn.handle
}

export interface TitleBlurbItem {
  title: string
  style: string
  hook: string
}

export interface BlurbVariant {
  key: 'fanqie' | 'qidian' | 'general' | string
  label: string
  content: string
}

export interface TitleBlurbGenerateRequest {
  premise?: string
  use_book_context?: boolean
  genre?: string
  target_audience?: string
}

export interface TitleBlurbGenerateResponse {
  book_id: string
  source_mode: string
  context_used: {
    used_book_context?: boolean
    has_premise?: boolean
    genre?: string
    chapters_count?: number
    constraints_count?: number
  }
  titles: TitleBlurbItem[]
  blurbs: BlurbVariant[]
}

export async function generateTitleBlurbApi(
  bookId: string,
  payload: TitleBlurbGenerateRequest
): Promise<TitleBlurbGenerateResponse> {
  return apiJson<TitleBlurbGenerateResponse>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/title-blurb`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  )
}
