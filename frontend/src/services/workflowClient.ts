import {
  startMockWorkflowStream,
  type MockStreamController,
} from '@/mocks/sseSimulator'
import type { SSEEventMessage, StylePresetId } from '@/types/studio'

export const IS_MOCK_MODE = import.meta.env.VITE_USE_MOCK !== 'false'

export interface WorkflowStreamHandle {
  confirmOutline: (editedOutline: string) => void
  cancel: () => void
}

/**
 * 统一工作流 SSE 客户端：
 * - VITE_USE_MOCK=true（默认）：调用前端内置 Mock SSE 模拟器
 * - VITE_USE_MOCK=false：对接真实 FastAPI SSE 接口（严格监听 8 个标准事件名）
 */
export function startChapterGenerationStream(params: {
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

  // 真实后端 SSE 接入占位实现（严格按 8 个契约事件订阅）
  const baseUrl = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1'
  const abortController = new AbortController()
  let activeWorkflowId: string | null = null

  const sseEventNames = [
    'step_change',
    'outline_delta',
    'wait_confirm',
    'draft_delta',
    'gate_warning',
    'deslop_diff',
    'completed',
    'error',
  ] as const

  let eventSource: EventSource | null = null

  fetch(`${baseUrl}/chapters/${params.chapterId}/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      style_preset: params.stylePreset,
      instruction: params.instruction,
    }),
    signal: abortController.signal,
  })
    .then((res) => {
      if (!res.ok) throw new Error(`请求失败 (${res.status})`)
      return res.json() as Promise<{ workflow_id: string }>
    })
    .then(({ workflow_id }) => {
      activeWorkflowId = workflow_id
      eventSource = new EventSource(`${baseUrl}/workflows/${workflow_id}/stream`)
      sseEventNames.forEach((eventName) => {
        eventSource?.addEventListener(eventName, (ev) => {
          const parsed = JSON.parse((ev as MessageEvent).data)
          params.onEvent({ event: eventName, data: parsed } as SSEEventMessage)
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
          workflow_id: activeWorkflowId ?? 'unknown',
          code: 'NETWORK_ERROR',
          message: err instanceof Error ? err.message : '无法连接后端 SSE 流',
        },
      })
    })

  return {
    confirmOutline: (editedOutline: string) => {
      if (!activeWorkflowId) return
      void fetch(`${baseUrl}/workflows/${activeWorkflowId}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outline: editedOutline }),
      })
    },
    cancel: () => {
      abortController.abort()
      eventSource?.close()
    },
  }
}
