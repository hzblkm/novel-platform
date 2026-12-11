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
export type SnapshotUpdate = Schemas['SnapshotUpdate']
export type OpenLoopUpdate = Schemas['OpenLoopUpdate']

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

const DEFAULT_WORKSPACE_ID = '00000000-0000-4000-8000-000000000001'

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
    throw new Error(`HTTP ${res.status}${detail ? `: ${detail}` : ''}`)
  }
  return (await res.json()) as T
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
  payload: ChapterUpdate
): Promise<Record<string, unknown>> {
  const origin = getApiOrigin()
  return apiJson<Record<string, unknown>>(
    `${origin}/api/v1/books/${bookId}/chapters/${chapterNum}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  )
}

export async function patchSnapshot(
  bookId: string,
  chapterNum: number,
  payload: SnapshotUpdate
): Promise<Record<string, unknown>> {
  const origin = getApiOrigin()
  return apiJson<Record<string, unknown>>(
    `${origin}/api/v1/books/${bookId}/snapshots/${chapterNum}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  )
}

export async function patchOpenLoop(
  loopId: string,
  payload: OpenLoopUpdate
): Promise<Record<string, unknown>> {
  const origin = getApiOrigin()
  return apiJson<Record<string, unknown>>(
    `${origin}/api/v1/open-loops/${loopId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  )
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
  instruction: string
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

  const origin = getApiOrigin()
  const abortController = new AbortController()
  let activeWorkflowId: string | null = null
  let eventSource: EventSource | null = null
  let lastEventIndex = 0
  let latestVersion = 1

  const mapStep = (rawStep?: string): { step: string; label: string; progress: number } => {
    const s = (rawStep || '').toLowerCase()
    if (s.includes('rag') || s === 'init') return { step: 'retrieving', label: '检索上下文记忆与伏笔…', progress: 15 }
    if (s.includes('outline')) return { step: 'outline', label: '正在生成本章细纲…', progress: 35 }
    if (s.includes('confirm')) return { step: 'wait_confirm', label: '细纲已生成，等待人工确认', progress: 45 }
    if (s.includes('draft')) return { step: 'drafting', label: '正在流式撰写正文…', progress: 70 }
    if (s.includes('gate') || s.includes('sidecar') || s.includes('ledger')) {
      return { step: 'reviewing', label: '旁路门禁与去 AI 味审校中…', progress: 90 }
    }
    if (s.includes('final') || s === 'completed') return { step: 'completed', label: '本章生成并落库完成', progress: 100 }
    return { step: 'retrieving', label: `执行步骤：${rawStep || 'init'}`, progress: 20 }
  }

  const dispatchNormalized = (eventName: SSEEventName, parsed: Record<string, unknown>, wfId: string) => {
    if (typeof parsed.event_index === 'number') {
      lastEventIndex = Math.max(lastEventIndex, parsed.event_index)
    }
    if (typeof parsed.version === 'number') {
      latestVersion = parsed.version
    }

    if (eventName === 'step_change') {
      const mapped = mapStep(String(parsed.current_step ?? parsed.step ?? ''))
      params.onEvent({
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

    if (eventName === 'wait_confirm') {
      params.onEvent({
        event: 'wait_confirm',
        data: {
          workflow_id: wfId,
          message: String(parsed.message ?? '细纲已生成，请审阅或微调后点击确认开始正文撰写'),
        },
      } as SSEEventMessage)
      return
    }

    if (eventName === 'gate_warning') {
      if (parsed.warning) {
        params.onEvent({ event: 'gate_warning', data: parsed } as SSEEventMessage)
        return
      }
      const list: Array<Record<string, unknown>> = []
      if (Array.isArray(parsed.violations)) {
        for (const v of parsed.violations as Array<Record<string, unknown>>) {
          list.push({
            id: `gw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            rule: String(v.rule ?? 'consistency_gate'),
            severity: String(v.severity ?? 'warning'),
            message: String(v.message ?? ''),
            excerpt: String(v.snippet ?? ''),
            suggestion: '建议结合左侧 15 维快照核对并微调对应段落',
          })
        }
      }
      if (Array.isArray(parsed.warnings)) {
        for (const w of parsed.warnings as Array<unknown>) {
          list.push({
            id: `gw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            rule: 'semantic_gate',
            severity: 'warning',
            message: String(w),
            excerpt: '',
            suggestion: '旁路语义门禁提示，建议核对后一键修订',
          })
        }
      }
      for (const warning of list) {
        params.onEvent({ event: 'gate_warning', data: { workflow_id: wfId, warning } } as SSEEventMessage)
      }
      return
    }

    if (eventName === 'deslop_diff') {
      if (parsed.diff && !Array.isArray(parsed.diff)) {
        params.onEvent({ event: 'deslop_diff', data: parsed } as SSEEventMessage)
        return
      }
      const diffs = Array.isArray(parsed.diff) ? (parsed.diff as Array<Record<string, unknown>>) : []
      for (const item of diffs) {
        const before = String(item.before ?? item.snippet ?? '')
        const after = String(item.after ?? '')
        if (!before) continue
        params.onEvent({
          event: 'deslop_diff',
          data: {
            workflow_id: wfId,
            diff: {
              id: `ds-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              signal: String(item.rule ?? 'deslop_ai'),
              original: before,
              suggested: after || before,
              reason: String(item.reason ?? item.message ?? '去 AI 味改写建议'),
              applied: false,
            },
          },
        } as SSEEventMessage)
      }
      return
    }

    if (eventName === 'completed') {
      params.onEvent({
        event: 'completed',
        data: {
          workflow_id: wfId,
          word_count: typeof parsed.word_count === 'number' ? parsed.word_count : 0,
          message: String(parsed.message ?? '本章已完成生成并落库 15 维快照'),
        },
      } as SSEEventMessage)
      return
    }

    params.onEvent({ event: eventName, data: parsed } as SSEEventMessage)
  }

  const openStream = (workflowId: string, fromIndex: number) => {
    eventSource?.close()
    const streamUrl = `${origin}/api/v1/workflows/${encodeURIComponent(
      workflowId
    )}/stream?max_wait=180&from_index=${fromIndex}&workspace_id=${DEFAULT_WORKSPACE_ID}`
    const es = new EventSource(streamUrl)
    eventSource = es

    SSE_CONTRACT_EVENTS.forEach((eventName) => {
      es.addEventListener(eventName, (ev) => {
        try {
          const parsed = JSON.parse((ev as MessageEvent).data) as Record<string, unknown>
          dispatchNormalized(eventName, parsed, workflowId)
        } catch (parseErr) {
          params.onEvent({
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
      params.onEvent({
        event: 'error',
        data: {
          workflow_id: workflowId,
          code: 'SSE_CONNECTION_ERROR',
          message: 'SSE 连接中断，可通过工作流状态接口恢复或重试',
        },
      })
    }
  }

  const hintText = [
    `[style:${params.stylePreset}]`,
    params.instruction.trim(),
  ]
    .filter(Boolean)
    .join(' ')

  const startQuery = new URLSearchParams({
    hint: hintText,
    auto_confirm: 'false',
  })

  const startUrl = `${origin}/api/v1/books/${encodeURIComponent(
    params.bookId
  )}/chapters/${params.chapterNumber}/workflow/start?${startQuery.toString()}`

  apiJson<WorkflowStartResponse>(startUrl, {
    method: 'POST',
    signal: abortController.signal,
  })
    .then(({ workflow_id }) => {
      if (abortController.signal.aborted) return
      activeWorkflowId = workflow_id
      openStream(workflow_id, 0)
    })
    .catch((err) => {
      if (err instanceof DOMException && err.name === 'AbortError') return
      params.onEvent({
        event: 'error',
        data: {
          workflow_id: activeWorkflowId ?? 'unknown',
          code: 'NETWORK_ERROR',
          message: err instanceof Error ? err.message : '无法连接后端工作流接口',
        },
      })
    })

  return {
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
          params.onEvent({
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

  const origin = getApiOrigin()
  const abortController = new AbortController()
  let eventSource: EventSource | null = null

  retryWorkflow(params.workflowId, { from_step: params.fromStep ?? null })
    .then(() => {
      if (abortController.signal.aborted) return
      const streamUrl = `${origin}/api/v1/workflows/${encodeURIComponent(
        params.workflowId
      )}/stream?max_wait=120&workspace_id=${DEFAULT_WORKSPACE_ID}`
      eventSource = new EventSource(streamUrl)

      SSE_CONTRACT_EVENTS.forEach((eventName) => {
        eventSource?.addEventListener(eventName, (ev) => {
          try {
            const parsed = JSON.parse((ev as MessageEvent).data)
            params.onEvent({ event: eventName, data: parsed } as SSEEventMessage)
          } catch (parseErr) {
            params.onEvent({
              event: 'error',
              data: {
                workflow_id: params.workflowId,
                code: 'SSE_PARSE_ERROR',
                message:
                  parseErr instanceof Error
                    ? parseErr.message
                    : `无法解析 SSE 事件 ${eventName}`,
              },
            })
          }
          if (eventName === 'completed' || eventName === 'error') {
            eventSource?.close()
          }
        })
      })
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

  return {
    confirmOutline: () => {},
    cancel: () => {
      abortController.abort()
      eventSource?.close()
    },
  }
}
