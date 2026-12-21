import { DEFAULT_WORKSPACE_ID, IS_MOCK_MODE } from '@/services/workflowClient'
import type { BookBlueprint, BranchMode } from '@/api/prewriting'
import type { PlatformTarget } from '@/api/trendProfile'

export interface PlanQuestion {
  step: number
  key: string
  title: string
  prompt: string
  options: string[]
}

export interface PlanAnswerEntry {
  step: number
  key: string
  question: string
  answer: string
}

export interface PlanModeResponse {
  session_id: string
  kit_id: string
  platform_target: PlatformTarget | 'custom'
  idea: string
  current_step: number
  completed: boolean
  answers: PlanAnswerEntry[]
  next_question: PlanQuestion | null
  blueprint: BookBlueprint | null
  trend_profile_draft: Record<string, unknown> | null
}

export interface GuidedStepState {
  step_num: number
  group_num: number
  group_title: string
  title: string
  description: string
  optional: boolean
  status: 'empty' | 'draft' | 'edited' | 'skipped'
  content: Record<string, unknown>
}

export interface GuidedSessionResponse {
  session_id: string
  kit_id: string
  title: string
  idea: string
  platform_target: PlatformTarget | 'custom'
  steps: GuidedStepState[]
  version: number
}

export interface GuidedInstantiateResponse {
  book_id: string
  kit_id: string
  title: string
  branch_mode: BranchMode
  volumes_created: number
  chapters_seeded: number
  trend_profile_id: string | null
  trend_profile_version: number | null
  blueprint: BookBlueprint
}

function getApiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').trim()
  return raw.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')
}

async function gpFetch<T>(path: string, init?: RequestInit, timeoutMs = 95_000): Promise<T> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${getApiOrigin()}${path}`, {
      ...init,
      signal: controller.signal,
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
  } finally {
    window.clearTimeout(timer)
  }
}

// ==================== Plan Mode ====================

export async function startPlanModeApi(payload: {
  idea: string
  platform_target: PlatformTarget
  title_hint?: string
}): Promise<PlanModeResponse> {
  if (IS_MOCK_MODE) {
    return {
      session_id: `pm_${Date.now().toString(36)}`,
      kit_id: `kit_pm_${Date.now().toString(36)}`,
      platform_target: payload.platform_target,
      idea: payload.idea,
      current_step: 1,
      completed: false,
      answers: [],
      next_question: {
        step: 1,
        key: 'crisis_countdown',
        title: '开局压迫源与倒计时',
        prompt: '第 1 章 72 小时内，是什么具体危机把主角逼到绝路？',
        options: [
          '债务/考核死期只剩 48 小时，逾期就要被清算除名',
          '亲人或同伴突然出事，必须当夜凑齐关键筹码或物证',
          '突遭上位者栽赃陷害，被押进高危处境等待处置',
        ],
      },
      blueprint: null,
      trend_profile_draft: null,
    }
  }
  return gpFetch<PlanModeResponse>('/api/v1/prewriting/plan-mode/start', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function answerPlanModeApi(
  sessionId: string,
  answer: string
): Promise<PlanModeResponse> {
  return gpFetch<PlanModeResponse>(
    `/api/v1/prewriting/plan-mode/${encodeURIComponent(sessionId)}/answer`,
    { method: 'POST', body: JSON.stringify({ answer }) }
  )
}

export async function drawPlanModeSparksApi(
  sessionId: string
): Promise<{ session_id: string; step: number; sparks: string[] }> {
  if (IS_MOCK_MODE) {
    return {
      session_id: sessionId,
      step: 1,
      sparks: [
        '暴雨夜停电，高利贷与稽查组同时敲门。',
        '气血复测被故意动了手脚，三天后面临除名。',
        '值班夜收到明天自己才会说出口的求救录音。',
      ],
    }
  }
  return gpFetch(`/api/v1/prewriting/plan-mode/${encodeURIComponent(sessionId)}/sparks`, {
    method: 'POST',
  })
}

// ==================== Guided Mode ====================

export async function createGuidedSessionApi(payload: {
  title?: string
  idea?: string
  platform_target: PlatformTarget
  template_id?: string
}): Promise<GuidedSessionResponse> {
  return gpFetch<GuidedSessionResponse>('/api/v1/prewriting/guided-mode/sessions', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function regenerateGuidedStepApi(
  sessionId: string,
  stepNum: number,
  hint = ''
): Promise<GuidedSessionResponse> {
  return gpFetch<GuidedSessionResponse>(
    `/api/v1/prewriting/guided-mode/${encodeURIComponent(sessionId)}/steps/${stepNum}/regenerate`,
    { method: 'POST', body: JSON.stringify({ hint }) },
    95_000
  )
}

export async function patchGuidedStepApi(
  sessionId: string,
  stepNum: number,
  payload: { content?: Record<string, unknown>; skip?: boolean }
): Promise<GuidedSessionResponse> {
  return gpFetch<GuidedSessionResponse>(
    `/api/v1/prewriting/guided-mode/${encodeURIComponent(sessionId)}/steps/${stepNum}`,
    { method: 'PATCH', body: JSON.stringify(payload) }
  )
}

export async function instantiateGuidedSessionApi(
  sessionId: string,
  payload: { branch_mode: BranchMode; title_override?: string; author?: string }
): Promise<GuidedInstantiateResponse> {
  return gpFetch<GuidedInstantiateResponse>(
    `/api/v1/prewriting/guided-mode/${encodeURIComponent(sessionId)}/instantiate`,
    { method: 'POST', body: JSON.stringify(payload) }
  )
}
