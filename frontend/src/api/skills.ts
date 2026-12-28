import { ApiConflictError, DEFAULT_WORKSPACE_ID } from '@/services/workflowClient'

export type WritingSkillSlot =
  | 'outline_rhythm'
  | 'prose_dialogue'
  | 'deslop_polish'

export const WRITING_SKILL_SLOTS: Array<{
  id: WritingSkillSlot
  label: string
  hint: string
}> = [
  {
    id: 'outline_rhythm',
    label: '章纲节奏',
    hint: '作用于细纲生成节点（节拍、钩子、推进速度）',
  },
  {
    id: 'prose_dialogue',
    label: '文风与对话',
    hint: '作用于正文撰写节点（句式节奏、对白风格、视角细节）',
  },
  {
    id: 'deslop_polish',
    label: '去 AI 味精修',
    hint: '作用于旁路审校节点（套话替换、去腔调、精修偏好）',
  },
]

export const PRIORITY_LOCK_LABEL =
  'World Bible & 15 维快照真值 > locked 核心卡 > 挂载的 writing_skill > 默认系统 Prompt'

export interface StyleMetricsTarget {
  dialogue_ratio_range?: [number, number] | null
  avg_sentence_len_range?: [number, number] | null
  paragraph_len_range?: [number, number] | null
  banned_cliches?: string[]
  max_em_dash_per_1k?: number | null
}

export interface WritingSkillSummary {
  id: string
  workspace_id: string
  name: string
  slot: WritingSkillSlot
  slot_label: string
  description: string
  source_filename: string
  source_format: 'md' | 'txt' | 'zip'
  token_estimate: number
  is_truncated: boolean
  excerpt: string
  metadata: Record<string, unknown>
  tags?: string[]
  style_metrics?: StyleMetricsTarget | null
  style_metrics_label?: string
  version: number
  created_by: string
  created_at: string
  updated_at: string
}

export interface BookSkillSlotsResponse {
  book_id: string
  book_version: number
  slots: Record<WritingSkillSlot, WritingSkillSummary | null>
  priority_rule: string
  max_slot_chars: number
}

export interface SkillPreviewResponse {
  book_id: string
  skill_id: string
  skill_name: string
  slot: WritingSkillSlot
  slot_label: string
  is_truncated: boolean
  token_estimate: number
  preview_text: string
  persisted: boolean
  priority_rule: string
}

function getApiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').trim()
  return raw.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')
}

async function parseErrorMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => '')
  if (!text) return `HTTP ${res.status}`
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string }; detail?: string }
    if (parsed.error?.message) return parsed.error.message
    if (typeof parsed.detail === 'string') return parsed.detail
  } catch {
    // fallback to raw text
  }
  return text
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
    const msg = await parseErrorMessage(res)
    if (res.status === 409) {
      throw new ApiConflictError(msg)
    }
    throw new Error(msg)
  }
  return (await res.json()) as T
}

export async function listWritingSkillsApi(
  slotOrParams?:
    | WritingSkillSlot
    | { slot?: WritingSkillSlot; tag?: string; q?: string }
): Promise<WritingSkillSummary[]> {
  const sp = new URLSearchParams()
  if (typeof slotOrParams === 'string') {
    sp.set('slot', slotOrParams)
  } else if (slotOrParams) {
    if (slotOrParams.slot) sp.set('slot', slotOrParams.slot)
    if (slotOrParams.tag?.trim()) sp.set('tag', slotOrParams.tag.trim())
    if (slotOrParams.q?.trim()) sp.set('q', slotOrParams.q.trim())
  }
  const qs = sp.toString() ? `?${sp.toString()}` : ''
  return apiJson<WritingSkillSummary[]>(`${getApiOrigin()}/api/v1/skills${qs}`)
}

export async function createWritingSkillInlineApi(payload: {
  name: string
  slot: WritingSkillSlot
  content: string
  description?: string
  tags?: string[]
  style_metrics?: StyleMetricsTarget | null
}): Promise<WritingSkillSummary> {
  return apiJson<WritingSkillSummary>(`${getApiOrigin()}/api/v1/skills/create`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function uploadWritingSkillApi(params: {
  file: File
  slot?: WritingSkillSlot | ''
  name?: string
}): Promise<WritingSkillSummary> {
  const form = new FormData()
  form.append('file', params.file)
  if (params.slot) form.append('slot', params.slot)
  if (params.name?.trim()) form.append('name', params.name.trim())

  const res = await fetch(`${getApiOrigin()}/api/v1/skills/upload`, {
    method: 'POST',
    headers: {
      'X-Workspace-ID': DEFAULT_WORKSPACE_ID,
    },
    body: form,
  })
  if (!res.ok) {
    const msg = await parseErrorMessage(res)
    throw new Error(msg)
  }
  return (await res.json()) as WritingSkillSummary
}

export async function updateWritingSkillApi(
  skillId: string,
  version: number,
  payload: {
    name?: string
    slot?: WritingSkillSlot
    description?: string
    tags?: string[]
    style_metrics?: StyleMetricsTarget | null
  }
): Promise<WritingSkillSummary> {
  return apiJson<WritingSkillSummary>(
    `${getApiOrigin()}/api/v1/skills/${encodeURIComponent(skillId)}`,
    {
      method: 'PATCH',
      headers: { 'If-Match': String(version) },
      body: JSON.stringify(payload),
    }
  )
}

export async function deleteWritingSkillApi(
  skillId: string
): Promise<{ skill_id: string; deleted: boolean; detached_books: number }> {
  return apiJson(
    `${getApiOrigin()}/api/v1/skills/${encodeURIComponent(skillId)}`,
    { method: 'DELETE' }
  )
}

export async function getBookWritingSkillsApi(
  bookId: string
): Promise<BookSkillSlotsResponse> {
  return apiJson<BookSkillSlotsResponse>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/skills`
  )
}

export async function updateBookWritingSkillsApi(
  bookId: string,
  bookVersion: number,
  payload: Partial<Record<WritingSkillSlot, string | null>>
): Promise<BookSkillSlotsResponse> {
  return apiJson<BookSkillSlotsResponse>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/skills`,
    {
      method: 'PUT',
      headers: { 'If-Match': String(bookVersion) },
      body: JSON.stringify(payload),
    }
  )
}

export async function previewWritingSkillApi(
  bookId: string,
  payload: {
    skill_id: string
    slot: WritingSkillSlot
    scene_prompt?: string
    chapter_num?: number
  }
): Promise<SkillPreviewResponse> {
  return apiJson<SkillPreviewResponse>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/skills/preview`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  )
}

export interface CreateSkillFromDeconstructCardsPayload {
  name: string
  slot?: WritingSkillSlot
  description?: string
  kit_id?: string | null
  sample_scope?: 'opening_only' | 'long_arc'
  sample_chapter_count?: number
  known_names?: string[]
  tags?: string[]
  cards: Array<{
    id: string
    category: string
    title: string
    pattern: string
    evidence_chapters: number[]
    confidence_scope: string
    suggested_slot: string
    style_metrics?: StyleMetricsTarget | null
  }>
}

export async function createSkillFromDeconstructCardsApi(
  payload: CreateSkillFromDeconstructCardsPayload
): Promise<WritingSkillSummary> {
  return apiJson<WritingSkillSummary>(
    `${getApiOrigin()}/api/v1/skills/from-deconstruct-cards`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  )
}

export interface DeconstructPackImportResponse {
  source: string
  filename: string
  benchmark_title: string
  sample_chapters: number
  sample_scope: 'opening_only' | 'long_arc'
  sample_scope_label: string
  card_counts: Partial<Record<
    'style_fingerprint' | 'opening_formula' | 'suspense_hooks' | 'character_frames' | 'payoff_beats',
    number
  >>
  asset_cards: Array<{
    id: string
    category: 'style_fingerprint' | 'opening_formula' | 'suspense_hooks' | 'character_frames' | 'payoff_beats'
    title: string
    pattern: string
    evidence_chapters: number[]
    confidence_scope: 'opening_only' | 'long_arc'
    suggested_slot: 'outline_rhythm' | 'prose_dialogue' | 'deslop_polish'
    style_metrics?: StyleMetricsTarget | null
  }>
  pack_stats: {
    chapter_card_files: number
    story_arc_index_count: number
    story_arc_md_files: number
    volume_outline_files: number
    has_novel_outline: boolean
    has_state_json: boolean
    skipped_binary_count: number
    uncompressed_bytes: number
  }
  warnings: string[]
}

export async function importDeconstructPackApi(
  file: File
): Promise<DeconstructPackImportResponse> {
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`${getApiOrigin()}/api/v1/deconstruct/import-pack`, {
    method: 'POST',
    headers: {
      'X-Workspace-ID': DEFAULT_WORKSPACE_ID,
    },
    body: form,
  })
  if (!res.ok) {
    const msg = await parseErrorMessage(res)
    throw new Error(msg)
  }
  return (await res.json()) as DeconstructPackImportResponse
}
