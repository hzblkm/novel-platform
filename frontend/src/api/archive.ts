import { ApiConflictError, DEFAULT_WORKSPACE_ID } from '@/services/workflowClient'

export interface ArchiveVolumeItem {
  id: string
  volume_num: number
  title: string
  chapter_start: number
  chapter_end: number
  status: string
  archived: boolean
  archived_at: string | null
  version: number
}

export interface ArchiveLoopItem {
  id: string
  code: string
  title: string
  status: string
  opened_chapter: number | null
  closed_chapter: number | null
  archived: boolean
  pinned: boolean
  archived_at: string | null
  version: number
}

export interface BookArchiveState {
  book_id: string
  book_version: number
  volumes: ArchiveVolumeItem[]
  archived_entities: string[]
  pinned_entities: string[]
  locked_keys: string[]
  loops: ArchiveLoopItem[]
}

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
      throw new ApiConflictError(detail || '版本冲突 (HTTP 409)')
    }
    throw new Error(detail || `HTTP ${res.status}`)
  }
  return (await res.json()) as T
}

export async function getBookArchiveApi(bookId: string): Promise<BookArchiveState> {
  return apiJson<BookArchiveState>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/archive`
  )
}

export async function toggleVolumeArchiveApi(
  bookId: string,
  volumeId: string,
  version: number,
  archived: boolean
): Promise<ArchiveVolumeItem> {
  return apiJson<ArchiveVolumeItem>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/volumes/${encodeURIComponent(volumeId)}`,
    {
      method: 'PATCH',
      headers: { 'If-Match': String(version) },
      body: JSON.stringify({ archived }),
    }
  )
}

export async function updateEntityArchivePinApi(
  bookId: string,
  entityId: string,
  bookVersion: number,
  payload: { archived?: boolean; pinned?: boolean }
): Promise<{ book_id: string; entity_id: string; archived: boolean; pinned: boolean; version: number }> {
  return apiJson(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/archive/entities/${encodeURIComponent(entityId)}`,
    {
      method: 'PATCH',
      headers: { 'If-Match': String(bookVersion) },
      body: JSON.stringify(payload),
    }
  )
}

export async function updateLoopArchivePinApi(
  bookId: string,
  loopId: string,
  loopVersion: number,
  payload: { archived?: boolean; pinned?: boolean }
): Promise<{ id: string; book_id: string; code: string; archived: boolean; pinned: boolean; version: number }> {
  return apiJson(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/archive/loops/${encodeURIComponent(loopId)}`,
    {
      method: 'PATCH',
      headers: { 'If-Match': String(loopVersion) },
      body: JSON.stringify(payload),
    }
  )
}
