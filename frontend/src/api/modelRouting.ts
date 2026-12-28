import { DEFAULT_WORKSPACE_ID, IS_MOCK_MODE } from '@/services/workflowClient'

export type LlmTaskType = 'outline_plan' | 'draft_bulk' | 'polish_climax'

export const LLM_TASK_TYPE_OPTIONS: Array<{
  id: LlmTaskType
  label: string
  hint: string
}> = [
  {
    id: 'outline_plan',
    label: '大纲 / 卷纲 / 拆书',
    hint: '用于三级大纲、细纲规划与复杂策划（如 Gemini 4 Carbon / GPT-6.2）',
  },
  {
    id: 'draft_bulk',
    label: '日常初稿 / 旁路消痕',
    hint: '用于日常章节初稿流式生成与旁路审校（如 DeepSeek V4.1 / Gemini 4 Hydrogen）',
  },
  {
    id: 'polish_climax',
    label: '精修 / 批量去 AI 味',
    hint: '用于高潮精修与发书前批量去 AI 味改写（如 Claude 5.5）',
  },
]

export interface ModelProfile {
  id: string
  name: string
  model: string
  base_url: string | null
  inherit_default: boolean
  has_api_key: boolean
  masked_key: string | null
}

export interface ModelProfileSaveInput {
  id?: string
  name: string
  model: string
  base_url?: string | null
  api_key?: string | null
  inherit_default: boolean
}

export interface ModelRoutingState {
  model_profiles: ModelProfile[]
  task_routing: Record<LlmTaskType, string | null>
  max_profiles: number
}

let mockState: ModelRoutingState = {
  model_profiles: [],
  task_routing: {
    outline_plan: null,
    draft_bulk: null,
    polish_climax: null,
  },
  max_profiles: 12,
}

function getApiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').trim()
  return raw.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')
}

export async function getModelRoutingApi(): Promise<ModelRoutingState> {
  if (IS_MOCK_MODE) return mockState
  const res = await fetch(`${getApiOrigin()}/api/v1/settings/model-routing`, {
    headers: { 'X-Workspace-ID': DEFAULT_WORKSPACE_ID },
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`)
  }
  return (await res.json()) as ModelRoutingState
}

export async function saveModelRoutingApi(payload: {
  model_profiles: ModelProfileSaveInput[]
  task_routing: Record<LlmTaskType, string | null>
}): Promise<ModelRoutingState> {
  if (IS_MOCK_MODE) {
    mockState = {
      model_profiles: payload.model_profiles.map((p, idx) => ({
        id: p.id || `mock_${idx + 1}`,
        name: p.name,
        model: p.model,
        base_url: p.inherit_default ? null : (p.base_url || null),
        inherit_default: p.inherit_default,
        has_api_key: Boolean(p.api_key && !p.inherit_default),
        masked_key: p.api_key && !p.inherit_default ? 'sk-****mock' : null,
      })),
      task_routing: payload.task_routing,
      max_profiles: 12,
    }
    return mockState
  }

  const res = await fetch(`${getApiOrigin()}/api/v1/settings/model-routing`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Workspace-ID': DEFAULT_WORKSPACE_ID,
    },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(detail || `HTTP ${res.status}`)
  }
  return (await res.json()) as ModelRoutingState
}
