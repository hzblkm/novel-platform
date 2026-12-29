import { DEFAULT_WORKSPACE_ID, IS_MOCK_MODE } from '@/services/workflowClient'

export interface PublisherChapterInput {
  chapter_number: number
  title: string
  content: string
  author_note?: string
}

export interface PublisherPrepareRequest {
  platform?: string
  book_id?: string
  book_title?: string
  chapter_numbers?: number[]
  chapters?: PublisherChapterInput[]
}

export interface PublisherPrepareResponse {
  draft_token: string
  platform: string
  platform_name: string
  target_url: string
  target_chapter_url?: string | null
  book_id?: string | null
  book_title?: string | null
  expires_at: string
  chapter_count: number
  total_words: number
  warnings: string[]
  chapters_preview: Array<{
    chapter_number: number
    title: string
    word_count: number
    content_preview: string
  }>
}

function getApiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').trim()
  return raw.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')
}

export function isPublisherExtensionReady(): boolean {
  if (typeof document === 'undefined') return false
  return Boolean(document.documentElement.dataset.mohengPublisher)
}

export async function preparePublishDrafts(
  req: PublisherPrepareRequest
): Promise<PublisherPrepareResponse> {
  if (IS_MOCK_MODE) {
    throw new Error('MOCK 模式下不支持推送草稿箱，请切至 LIVE 模式')
  }
  const res = await fetch(`${getApiOrigin()}/api/v1/plugins/publisher/prepare`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Workspace-ID': DEFAULT_WORKSPACE_ID,
    },
    body: JSON.stringify({
      platform: req.platform || 'fanqie',
      book_id: req.book_id,
      book_title: req.book_title,
      chapter_numbers: req.chapter_numbers,
      chapters: req.chapters,
    }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg =
      (data && typeof data === 'object' && 'error' in data && (data as { error?: { message?: string } }).error?.message) ||
      `准备草稿失败（HTTP ${res.status}）`
    throw new Error(msg)
  }
  return data as PublisherPrepareResponse
}

export function dispatchDraftToExtension(prepared: PublisherPrepareResponse): void {
  if (typeof window === 'undefined') return
  window.postMessage(
    {
      type: 'MOHENG_PUBLISH_DRAFT',
      draft_token: prepared.draft_token,
      platform: prepared.platform,
      target_url: prepared.target_url,
    },
    '*'
  )
}
