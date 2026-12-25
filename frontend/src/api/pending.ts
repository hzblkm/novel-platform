import {
  ApiConflictError,
  DEFAULT_WORKSPACE_ID,
} from '@/services/workflowClient'

function getApiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').trim()
  return raw.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')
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

export interface PendingConfirmationItem {
  id: string
  workspace_id: string
  book_id: string
  chapter_num: number
  source: string
  conflict_type: string
  ledger_path: string
  ledger_truth: Record<string, unknown>
  paragraph_index: number
  excerpt_before: string
  excerpt_hit: string
  excerpt_after: string
  message: string
  severity: 'error' | 'warning'
  status: 'pending' | 'accepted' | 'rejected'
  workflow_id: string | null
  locked_entity: string | null
  resolution_note: string
  resolved_by: string | null
  resolved_at: string | null
  version: number
  created_by: string
  created_at: string
  updated_at: string
}

export interface PendingAcceptResponse {
  item: PendingConfirmationItem
  patch: {
    paragraph_index: number
    match_text: string
    replacement: string
    reason: string
    rule_code: string
  } | null
  chapter_applied: boolean
  chapter_version: number | null
  ledger_updated: boolean
  snapshot_version: number | null
}

export interface WorkflowRollbackResponse {
  book_id: string
  workflow_id: string
  chapter_num: number
  chapter_version: number
  chapter_title: string
  chapter_content: string
  word_count: number
  status: string
  ledger_rolled_back: boolean
  snapshot_version: number | null
  rejected_pending_count: number
}

export interface EntityLockEntry {
  locked: boolean
  locked_at?: string | null
  locked_by?: string | null
  label?: string
  dimension?: string
  rule?: string
}

export interface EntityLocksListResponse {
  book_id: string
  book_version: number
  locked_entities: Record<string, EntityLockEntry>
}

export interface EntityLockResponse {
  book_id: string
  entity_id: string
  locked: boolean
  locked_at: string | null
  version: number
}

export async function listPendingConfirmationsApi(
  bookId: string,
  status: 'pending' | 'accepted' | 'rejected' | 'all' = 'pending'
): Promise<PendingConfirmationItem[]> {
  return apiJson<PendingConfirmationItem[]>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/pending-confirmations?status=${encodeURIComponent(status)}`
  )
}

export async function acceptPendingConfirmationApi(
  bookId: string,
  pendingId: string,
  version: number,
  body: { mode?: 'auto' | 'patch' | 'ledger_only'; apply_patch?: boolean; note?: string } = {}
): Promise<PendingAcceptResponse> {
  return apiJson<PendingAcceptResponse>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/pending-confirmations/${encodeURIComponent(pendingId)}/accept`,
    {
      method: 'POST',
      headers: { 'If-Match': String(version) },
      body: JSON.stringify(body),
    }
  )
}

export async function rejectPendingConfirmationApi(
  bookId: string,
  pendingId: string,
  version: number,
  note = ''
): Promise<PendingConfirmationItem> {
  return apiJson<PendingConfirmationItem>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/pending-confirmations/${encodeURIComponent(pendingId)}/reject`,
    {
      method: 'POST',
      headers: { 'If-Match': String(version) },
      body: JSON.stringify({ note }),
    }
  )
}

export async function rollbackWorkflowApi(
  bookId: string,
  workflowId: string,
  chapterVersion: number
): Promise<WorkflowRollbackResponse> {
  return apiJson<WorkflowRollbackResponse>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/workflows/${encodeURIComponent(workflowId)}/rollback`,
    {
      method: 'POST',
      headers: { 'If-Match': String(chapterVersion) },
    }
  )
}

export async function getBookEntityLocksApi(
  bookId: string
): Promise<EntityLocksListResponse> {
  return apiJson<EntityLocksListResponse>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/entities/locks`
  )
}

export async function toggleEntityLockApi(
  bookId: string,
  entityId: string,
  bookVersion: number,
  payload: { locked: boolean; label?: string; dimension?: string }
): Promise<EntityLockResponse> {
  return apiJson<EntityLockResponse>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/entities/${encodeURIComponent(entityId)}`,
    {
      method: 'PATCH',
      headers: { 'If-Match': String(bookVersion) },
      body: JSON.stringify(payload),
    }
  )
}
