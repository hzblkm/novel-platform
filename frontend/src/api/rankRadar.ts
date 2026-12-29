import { DEFAULT_WORKSPACE_ID, IS_MOCK_MODE } from '@/services/workflowClient'

export type TemplateFreshnessStatus = 'fresh' | 'cooling' | 'needs_calibration'

export interface TemplateFreshnessInfo {
  status: TemplateFreshnessStatus
  label: string
  delta_pct: number | null
  snapshot_date: string | null
  category_avg_reading: number | null
  matched_category: string | null
}

export interface RankSnapshotCategoryStat {
  book_count: number
  avg_reading: number
  top1_reading: number
}

export interface RankSnapshotSummary {
  filename: string
  source: string
  snapshot_date: string
  channel: string
  saved_at: string
  total_count: number
  deduped_count: number
  categories: Record<string, RankSnapshotCategoryStat>
}

export interface LatestRankSnapshotResponse {
  has_snapshot: boolean
  snapshot: RankSnapshotSummary | null
  freshness: Record<string, TemplateFreshnessInfo>
}

function getApiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').trim()
  return raw.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')
}

export function getExtensionZipDownloadUrl(): string {
  return `${getApiOrigin()}/api/v1/plugins/rank-radar/extension-zip`
}

export async function fetchLatestRankSnapshot(): Promise<LatestRankSnapshotResponse> {
  if (IS_MOCK_MODE) {
    return {
      has_snapshot: false,
      snapshot: null,
      freshness: {},
    }
  }
  const res = await fetch(`${getApiOrigin()}/api/v1/plugins/rank-snapshots/latest`, {
    headers: {
      'X-Workspace-ID': DEFAULT_WORKSPACE_ID,
    },
  })
  if (!res.ok) {
    throw new Error(`获取榜单快照失败（HTTP ${res.status}）`)
  }
  return (await res.json()) as LatestRankSnapshotResponse
}

export async function importRankSnapshotFile(file: File): Promise<RankSnapshotSummary> {
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`${getApiOrigin()}/api/v1/plugins/rank-snapshots/import`, {
    method: 'POST',
    headers: {
      'X-Workspace-ID': DEFAULT_WORKSPACE_ID,
    },
    body: form,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg =
      (data && typeof data === 'object' && 'error' in data && (data as { error?: { message?: string } }).error?.message) ||
      `导入快照失败（HTTP ${res.status}）`
    throw new Error(msg)
  }
  return data as RankSnapshotSummary
}
