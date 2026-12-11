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
  return apiJson<WorkflowStatusResponse>(
    `${origin}/api/v1/workflows/${workflowId}/retry`,
    {
      method: 'POST',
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

      const streamUrl = `${origin}/api/v1/workflows/${encodeURIComponent(
        workflow_id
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
                workflow_id,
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

      eventSource.onerror = () => {
        if (abortController.signal.aborted) return
        eventSource?.close()
        params.onEvent({
          event: 'error',
          data: {
            workflow_id,
            code: 'SSE_CONNECTION_ERROR',
            message: 'SSE 连接中断，可通过工作流状态接口恢复或重试',
          },
        })
      }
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
      const body: ConfirmRequest = {
        decision: 'approve',
        note: editedOutline,
      }
      void apiJson<WorkflowStatusResponse>(
        `${origin}/api/v1/workflows/${encodeURIComponent(
          activeWorkflowId
        )}/confirm`,
        {
          method: 'POST',
          body: JSON.stringify(body),
        }
      ).catch((err) => {
        params.onEvent({
          event: 'error',
          data: {
            workflow_id: activeWorkflowId ?? 'unknown',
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
