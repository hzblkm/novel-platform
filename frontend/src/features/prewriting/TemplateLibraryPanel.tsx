import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  BookMarked,
  Radar,
  RefreshCw,
} from 'lucide-react'
import {
  convertTemplateToKit,
  listBookTemplates,
  type BookTemplateSummary,
  type TemplateSourceType,
} from '@/api/templates'
import {
  fetchLatestRankSnapshot,
  type LatestRankSnapshotResponse,
  type TemplateFreshnessStatus,
} from '@/api/rankRadar'
import type { BookBlueprint } from '@/api/prewriting'
import { RankSyncInstallModal } from '@/features/prewriting/RankSyncInstallModal'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

interface TemplateLibraryPanelProps {
  onApplyTemplate: (kitId: string, blueprint: BookBlueprint) => void
}

const SOURCE_LABELS: Record<TemplateSourceType, { label: string; variant: 'teal' | 'amber' | 'outline' }> = {
  radar_verified: { label: '真实榜单', variant: 'teal' },
  deconstruct_verified: { label: '拆书沉淀', variant: 'amber' },
  classic_proven: { label: '常青骨架', variant: 'outline' },
}

const FRESHNESS_BADGE_STYLES: Record<
  TemplateFreshnessStatus,
  { label: string; className: string }
> = {
  fresh: {
    label: '当季实证',
    className: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
  },
  cooling: {
    label: '赛道降温',
    className: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200',
  },
  needs_calibration: {
    label: '预设待校准',
    className: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
  },
}

const FANQIE_RANK_SYNC_URL = 'https://fanqienovel.com/rank#moheng_sync=1'

export function TemplateLibraryPanel({ onApplyTemplate }: TemplateLibraryPanelProps) {
  const showToast = useStudioStore((s) => s.showToast)

  const [templates, setTemplates] = useState<BookTemplateSummary[]>([])
  const [rankSnapshotState, setRankSnapshotState] = useState<LatestRankSnapshotResponse | null>(null)
  const [platformFilter, setPlatformFilter] = useState<string>('')
  const [sourceFilter, setSourceFilter] = useState<string>('')
  const [loading, setLoading] = useState(false)
  const [applyingId, setApplyingId] = useState<string | null>(null)
  const [extensionReady, setExtensionReady] = useState<boolean>(
    () => typeof document !== 'undefined' && Boolean(document.documentElement.dataset.mohengRankSync)
  )
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false)

  const detectExtension = useCallback(() => {
    if (typeof document !== 'undefined' && document.documentElement.dataset.mohengRankSync) {
      setExtensionReady(true)
      return
    }
    setExtensionReady(false)
    if (typeof window !== 'undefined') {
      window.postMessage({ type: 'MOHENG_RANK_SYNC_PING' }, '*')
    }
  }, [])

  const fetchList = useCallback(async () => {
    setLoading(true)
    try {
      const [rows, latest] = await Promise.all([
        listBookTemplates({
          platform_target: platformFilter || undefined,
          source_type: sourceFilter || undefined,
        }),
        fetchLatestRankSnapshot().catch(() => null),
      ])
      setTemplates(rows)
      if (latest) setRankSnapshotState(latest)
    } catch (err) {
      showToast(`加载模板库失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setLoading(false)
    }
  }, [platformFilter, sourceFilter, showToast])

  useEffect(() => {
    void fetchList()
  }, [fetchList])

  useEffect(() => {
    detectExtension()
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'MOHENG_RANK_SYNC_PONG') {
        setExtensionReady(true)
      }
    }
    const handleFocus = () => {
      detectExtension()
      void fetchList()
    }
    window.addEventListener('message', handleMessage)
    window.addEventListener('focus', handleFocus)
    return () => {
      window.removeEventListener('message', handleMessage)
      window.removeEventListener('focus', handleFocus)
    }
  }, [detectExtension, fetchList])

  const handleRankSyncClick = () => {
    if (extensionReady) {
      window.open(FANQIE_RANK_SYNC_URL, '_blank', 'noopener,noreferrer')
      showToast(
        '已打开番茄榜单页，请在右上角悬浮条点击『一键采集并推送到墨衡』，完成后切回本页将自动刷新',
        'info'
      )
      return
    }
    setIsInstallModalOpen(true)
  }

  const handleUseTemplate = async (tpl: BookTemplateSummary) => {
    setApplyingId(tpl.id)
    try {
      // 防坑点 2：纯 DB/JSON 映射零 LLM 秒开 InlineBlueprintCheckout
      const res = await convertTemplateToKit(tpl.id)
      onApplyTemplate(res.kit_id, res.blueprint)
      showToast(`已载入实证模板「${tpl.name}」，微调后即可一键开书`, 'success')
    } catch (err) {
      showToast(`套用模板失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setApplyingId(null)
    }
  }

  return (
    <section
      id="template-library-panel"
      className="space-y-4 rounded-xl border bg-card p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <BookMarked className="h-4 w-4 text-teal-700" />
            <h3 className="text-sm font-semibold text-stone-900">
              实证模板库（零 AI 臆造 · 附数据/拆书依据）
            </h3>
            <Badge variant="muted" className="font-mono text-[10px]">
              共 {templates.length} 套
            </Badge>
          </div>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            每套模板均绑定真实榜单统计、拆书样本或常青经典骨架，点击即秒开设定核对与一键建书
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value)}
            className="rounded-md border border-input bg-background px-2.5 py-1 text-xs"
          >
            <option value="">全部平台</option>
            <option value="fanqie">番茄留存</option>
            <option value="qidian">起点长篇</option>
          </select>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="rounded-md border border-input bg-background px-2.5 py-1 text-xs"
          >
            <option value="">全部来源</option>
            <option value="radar_verified">真实榜单</option>
            <option value="deconstruct_verified">拆书沉淀</option>
            <option value="classic_proven">常青骨架</option>
          </select>
          <Button
            id="btn-fanqie-rank-sync"
            type="button"
            variant={extensionReady ? 'outline' : 'secondary'}
            size="sm"
            className={cn(
              'gap-1.5',
              extensionReady && 'border-emerald-300 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100'
            )}
            onClick={handleRankSyncClick}
          >
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                extensionReady ? 'bg-emerald-500' : 'bg-stone-400'
              )}
            />
            <Radar className="h-3.5 w-3.5" />
            {extensionReady ? '采集番茄榜单（插件就绪）' : '采集番茄榜单（配置插件）'}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => void fetchList()}>
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>

      {rankSnapshotState?.has_snapshot && rankSnapshotState.snapshot && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200/70 bg-teal-50/50 px-3 py-1.5 text-[11px] text-teal-900">
          <span>
            最新榜单快照：<strong>{rankSnapshotState.snapshot.snapshot_date}</strong>（
            {rankSnapshotState.snapshot.source} · {rankSnapshotState.snapshot.total_count} 本）
          </span>
          <span className="font-mono text-[10px] text-teal-700">
            覆盖 {Object.keys(rankSnapshotState.snapshot.categories).length} 个分类
          </span>
        </div>
      )}

      {loading && templates.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-xs text-muted-foreground">
          正在加载实证模板库…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((tpl) => {
            const badge = SOURCE_LABELS[tpl.source_type]
            const freshness = rankSnapshotState?.freshness?.[tpl.id]
            const fallbackStatus: TemplateFreshnessStatus =
              tpl.source_type === 'classic_proven' && !(tpl.evidence_meta.sample_count && tpl.evidence_meta.sample_count > 0)
                ? 'needs_calibration'
                : tpl.needs_refresh
                ? 'needs_calibration'
                : 'fresh'
            const freshnessStatus = freshness?.status ?? fallbackStatus
            const freshnessStyle = FRESHNESS_BADGE_STYLES[freshnessStatus]
            const freshnessLabel = freshness?.label ?? freshnessStyle.label
            return (
              <div
                key={tpl.id}
                className="flex flex-col justify-between rounded-xl border bg-background/70 p-4 transition-all hover:border-teal-500 hover:shadow-sm"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={badge.variant} className="text-[10px]">
                        {badge.label}
                      </Badge>
                      <Badge variant="muted" className="text-[10px]">
                        {tpl.platform_target === 'qidian' ? '起点' : '番茄'}
                      </Badge>
                      <span
                        data-testid={`freshness-badge-${tpl.id}`}
                        className={cn(
                          'inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium',
                          freshnessStyle.className
                        )}
                      >
                        {freshnessLabel}
                      </span>
                      {tpl.workspace_id && (
                        <Badge variant="amber" className="text-[10px]">
                          我的沉淀
                        </Badge>
                      )}
                    </div>
                    {tpl.needs_refresh && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-700">
                        <AlertTriangle className="h-3 w-3" />
                        建议复检
                      </span>
                    )}
                  </div>

                  <h4 className="mt-2 font-serif text-sm font-bold text-stone-900">
                    {tpl.name}
                  </h4>
                  <p className="mt-1 text-[11px] leading-relaxed text-stone-600">
                    {tpl.structure_skeleton.core_promise}
                  </p>

                  <div className="mt-2.5 rounded-lg border border-teal-200/70 bg-teal-50/50 px-2.5 py-1.5 text-[10.5px] leading-relaxed text-teal-950">
                    <strong>实证依据：</strong>
                    {tpl.evidence_meta.summary}
                  </div>

                  {(tpl.structure_skeleton.tags ?? []).length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {(tpl.structure_skeleton.tags ?? []).slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="rounded bg-card px-1.5 py-0.5 text-[9.5px] text-stone-600 ring-1 ring-border"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
                  <div className="flex flex-col gap-0.5 font-mono text-[10px] text-muted-foreground">
                    <span>
                      验证：{tpl.verified_at.slice(0, 10)}
                      {tpl.is_evergreen ? ' · 常青' : ''}
                    </span>
                    {freshness?.snapshot_date && (
                      <span className={cn(freshness.status === 'cooling' && 'text-rose-600 font-semibold')}>
                        快照：{freshness.snapshot_date}
                        {freshness.delta_pct !== null
                          ? `（均读 ${freshness.delta_pct >= 0 ? '+' : ''}${freshness.delta_pct}%）`
                          : ''}
                      </span>
                    )}
                  </div>
                  <Button
                    id={`btn-use-template-${tpl.id.slice(-4)}`}
                    type="button"
                    variant="teal"
                    size="sm"
                    disabled={applyingId === tpl.id}
                    onClick={() => void handleUseTemplate(tpl)}
                  >
                    {applyingId === tpl.id ? '载入中…' : '套用此模板开书'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <RankSyncInstallModal
        isOpen={isInstallModalOpen}
        onClose={() => setIsInstallModalOpen(false)}
        onImported={() => {
          void fetchList()
        }}
      />
    </section>
  )
}
