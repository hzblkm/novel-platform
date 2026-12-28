import { DEFAULT_WORKSPACE_ID, IS_MOCK_MODE } from '@/services/workflowClient'
import type { BookBlueprint, DeconstructAssetCard } from '@/api/prewriting'
import type { PlatformTarget } from '@/api/trendProfile'

export type TemplateSourceType =
  | 'radar_verified'
  | 'deconstruct_verified'
  | 'classic_proven'

export interface BookTemplateSummary {
  id: string
  workspace_id: string | null
  created_by: string | null
  version: number
  name: string
  platform_target: PlatformTarget | 'custom'
  subgenre: string
  source_type: TemplateSourceType
  evidence_meta: {
    summary: string
    source_platform?: string
    board_name?: string
    sample_date?: string
    sample_count?: number
    avg_read?: number
    top1_read?: number
    rank_note?: string
    source_kit_id?: string | null
    source_title?: string
  }
  verified_at: string
  is_evergreen: boolean
  needs_refresh: boolean
  structure_skeleton: {
    core_promise?: string
    golden_three_chapters?: Array<{
      chapter_num: number
      title: string
      must_hit: string
      hook: string
    }>
    climax_cycle_30?: string
    golden_finger_paradigm?: string
    golden_finger_limits?: string
    antagonist_ladder?: string[]
    tags?: string[]
  }
  default_profile_preset: string
  default_profile_overrides: Record<string, unknown>
  status: 'draft' | 'published' | 'archived'
}

export interface TemplateFromKitRequest {
  name: string
  platform_target: PlatformTarget
  subgenre: string
  source_type: TemplateSourceType
  evidence_summary: string
  is_evergreen?: boolean
  default_profile_preset?: string
  selected_cards?: DeconstructAssetCard[]
}

export interface TemplateToKitResponse {
  kit_id: string
  template_id: string
  source_mode: string
  platform_target: PlatformTarget | 'custom'
  blueprint: BookBlueprint
}

function getApiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').trim()
  return raw.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')
}

async function tplFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${getApiOrigin()}${path}`, {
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

const MOCK_TEMPLATES: BookTemplateSummary[] = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    workspace_id: null,
    created_by: null,
    version: 1,
    name: '番茄快节奏 · 压迫-破局-立威三步模型',
    platform_target: 'fanqie',
    subgenre: '快节奏强冲突通用骨架',
    source_type: 'classic_proven',
    evidence_meta: {
      summary: '常青经典三拍开篇结构：300字内压迫入局、首章亮出破局机制、前三章完成首次越级立威兑现。',
      sample_date: '2026-12-17',
      sample_count: 0,
    },
    verified_at: '2026-12-17T00:00:00+00:00',
    is_evergreen: true,
    needs_refresh: false,
    structure_skeleton: {
      core_promise: '开局即压迫，用机制优势与信息差在3章内连打两记响亮反击。',
      tags: ['快节奏', '强冲突', '常青骨架'],
      golden_finger_paradigm: '强可视化、低理解门槛的机制型优势',
      golden_finger_limits: '每次越级调用必须付出资源或冷却窗口',
    },
    default_profile_preset: 'fanqie_gaowu_v1',
    default_profile_overrides: {},
    status: 'published',
  },
  {
    id: '10000000-0000-4000-8000-000000000101',
    workspace_id: null,
    created_by: null,
    version: 1,
    name: '都市高武 · 概念/机制外挂流',
    platform_target: 'fanqie',
    subgenre: '都市高武 · 概念/机制外挂',
    source_type: 'radar_verified',
    evidence_meta: {
      summary: '2026-12-17 番茄男频新书榜实测（553本）：都市高武均读 18.02 万、榜一 81.1 万。',
      source_platform: 'fanqie',
      sample_date: '2026-12-17',
      sample_count: 553,
      avg_read: 180182,
      top1_read: 810648,
    },
    verified_at: '2026-12-17T00:00:00+00:00',
    is_evergreen: false,
    needs_refresh: false,
    structure_skeleton: {
      core_promise: '底层武考生手握概念级规则外挂，越级秒杀伪天才。',
      tags: ['都市高武', '概念外挂', '真实榜单'],
      golden_finger_paradigm: '规则判定、动作预读、因果抵消等概念级机制',
      golden_finger_limits: '每次扭曲概念消耗体能/精神阈值',
    },
    default_profile_preset: 'fanqie_gaowu_v1',
    default_profile_overrides: {},
    status: 'published',
  },
]

export async function listBookTemplates(params?: {
  platform_target?: string
  source_type?: string
}): Promise<BookTemplateSummary[]> {
  if (IS_MOCK_MODE) {
    return MOCK_TEMPLATES.filter((t) => {
      if (params?.platform_target && t.platform_target !== params.platform_target) return false
      if (params?.source_type && t.source_type !== params.source_type) return false
      return true
    })
  }
  const q = new URLSearchParams()
  if (params?.platform_target) q.set('platform_target', params.platform_target)
  if (params?.source_type) q.set('source_type', params.source_type)
  const suffix = q.toString() ? `?${q.toString()}` : ''
  return tplFetch<BookTemplateSummary[]>(`/api/v1/templates${suffix}`)
}

export async function createTemplateFromKit(
  kitId: string,
  req: TemplateFromKitRequest
): Promise<BookTemplateSummary> {
  if (IS_MOCK_MODE) {
    const created: BookTemplateSummary = {
      id: `tpl_${Date.now().toString(36)}`,
      workspace_id: DEFAULT_WORKSPACE_ID,
      created_by: DEFAULT_WORKSPACE_ID,
      version: 1,
      name: req.name,
      platform_target: req.platform_target,
      subgenre: req.subgenre,
      source_type: req.source_type,
      evidence_meta: { summary: req.evidence_summary, source_kit_id: kitId },
      verified_at: new Date().toISOString(),
      is_evergreen: Boolean(req.is_evergreen),
      needs_refresh: false,
      structure_skeleton: { core_promise: req.evidence_summary, tags: [req.subgenre] },
      default_profile_preset: req.default_profile_preset ?? 'fanqie_gaowu_v1',
      default_profile_overrides: {},
      status: 'published',
    }
    MOCK_TEMPLATES.unshift(created)
    return created
  }
  return tplFetch<BookTemplateSummary>(
    `/api/v1/templates/from-kit/${encodeURIComponent(kitId)}`,
    {
      method: 'POST',
      body: JSON.stringify(req),
    }
  )
}

export async function convertTemplateToKit(
  templateId: string,
  req?: {
    title_override?: string
    core_hook_override?: string
    golden_finger_override?: string
    platform_target_override?: PlatformTarget
  }
): Promise<TemplateToKitResponse> {
  if (IS_MOCK_MODE) {
    const tpl = MOCK_TEMPLATES.find((t) => t.id === templateId) ?? MOCK_TEMPLATES[0]
    return {
      kit_id: `kit_tpl_${Date.now().toString(36)}`,
      template_id: tpl.id,
      source_mode: 'spark_card',
      platform_target: req?.platform_target_override ?? tpl.platform_target,
      blueprint: {
        title: req?.title_override?.trim() || `${tpl.name} · 新作`,
        genre: tpl.subgenre,
        tags: tpl.structure_skeleton.tags ?? [tpl.subgenre],
        target_words: 1000000,
        golden_blurb: req?.core_hook_override || tpl.structure_skeleton.core_promise || tpl.name,
        logline: req?.core_hook_override || tpl.structure_skeleton.core_promise || tpl.name,
        core_selling_points: [tpl.structure_skeleton.core_promise || tpl.evidence_meta.summary],
        protagonist: {
          name: '待命名主角',
          identity: '开局承压的破局者',
          personality: '清醒果决',
          golden_finger:
            req?.golden_finger_override ||
            tpl.structure_skeleton.golden_finger_paradigm ||
            '概念机制优势',
          core_motivation: '破局逆转',
        },
        world_setting: tpl.evidence_meta.summary,
        hard_constraints: [
          {
            id: 'hc_tpl_1',
            category: '力量体系',
            title: '金手指代价边界',
            rule: tpl.structure_skeleton.golden_finger_limits || '需付出明确代价',
            strictness: 'hard',
          },
        ],
      },
    }
  }
  return tplFetch<TemplateToKitResponse>(
    `/api/v1/templates/${encodeURIComponent(templateId)}/to-kit`,
    {
      method: 'POST',
      body: JSON.stringify(req ?? {}),
    }
  )
}
