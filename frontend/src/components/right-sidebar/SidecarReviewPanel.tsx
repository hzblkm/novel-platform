import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Check,
  CheckCheck,
  Crosshair,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wand2,
  X,
} from 'lucide-react'
import {
  acceptPendingConfirmationApi,
  listPendingConfirmationsApi,
  rejectPendingConfirmationApi,
  type PendingConfirmationItem,
} from '@/api/pending'
import { IS_MOCK_MODE } from '@/services/workflowClient'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

const CONFLICT_TYPE_LABELS: Record<string, string> = {
  timeline_regression: '时间倒流',
  counter_regression: '计数回退',
  state_conflict: '状态冲突',
  locked_violation: '锁定冲突',
  knowledge_leak: '越权知情',
}

const CATEGORY_LABELS: Record<string, string> = {
  hard_constraint: '硬约束',
  open_loops: '远距离伏笔',
  state_continuity: '状态连续性',
  semantic_consistency: '语义一致性',
}

const PATCH_ELIGIBLE_RULES = new Set([
  'timeline_regression',
  'counter_regression',
  'state_conflict',
  'knowledge_leak',
])

export function SidecarReviewPanel() {
  const gateWarnings = useStudioStore((s) => s.gateWarnings)
  const deslopDiffs = useStudioStore((s) => s.deslopDiffs)
  const activeIssueId = useStudioStore((s) => s.activeIssueId)
  const isStreamingDraft = useStudioStore((s) => s.isStreamingDraft)
  const adoptDeslopDiff = useStudioStore((s) => s.adoptDeslopDiff)
  const dismissDeslopDiff = useStudioStore((s) => s.dismissDeslopDiff)
  const dismissGateWarning = useStudioStore((s) => s.dismissGateWarning)
  const exemptGateWarningAsHardRule = useStudioStore(
    (s) => s.exemptGateWarningAsHardRule
  )
  const focusIssueInEditor = useStudioStore((s) => s.focusIssueInEditor)
  const volumes = useStudioStore((s) => s.volumes)
  const activeChapterId = useStudioStore((s) => s.activeChapterId)
  const isStyleRewriting = useStudioStore((s) => s.isStyleRewriting)
  const styleRewriteActiveChapter = useStudioStore((s) => s.styleRewriteActiveChapter)
  const chapterReview = useStudioStore((s) => s.chapterReview)
  const isReviewingChapter = useStudioStore((s) => s.isReviewingChapter)
  const isPatchingWarningId = useStudioStore((s) => s.isPatchingWarningId)
  const rerunActiveChapterReview = useStudioStore((s) => s.rerunActiveChapterReview)
  const generatePatchForWarning = useStudioStore((s) => s.generatePatchForWarning)

  const activeBookId = useStudioStore((s) => s.activeBookId)
  const pendingRefreshTick = useStudioStore((s) => s.pendingRefreshTick)
  const refreshActiveBook = useStudioStore((s) => s.refreshActiveBook)
  const selectChapter = useStudioStore((s) => s.selectChapter)
  const replaceSnippetInEditor = useStudioStore((s) => s.replaceSnippetInEditor)
  const showToast = useStudioStore((s) => s.showToast)
  const queryClient = useQueryClient()

  const activeChapter = volumes
    .flatMap((v) => v.chapters)
    .find((ch) => ch.id === activeChapterId)

  const [filter, setFilter] = useState<'all' | 'gate' | 'deslop' | 'pending'>('all')
  const [busyPendingId, setBusyPendingId] = useState<string | null>(null)

  const { data: pendingConfirmations = [] } = useQuery<PendingConfirmationItem[]>({
    queryKey: ['pending-confirmations', activeBookId],
    queryFn: () => listPendingConfirmationsApi(activeBookId, 'pending'),
    enabled: !IS_MOCK_MODE && Boolean(activeBookId),
    refetchInterval: 15_000,
  })

  useEffect(() => {
    if (!IS_MOCK_MODE && activeBookId && pendingRefreshTick > 0) {
      void queryClient.invalidateQueries({
        queryKey: ['pending-confirmations', activeBookId],
      })
    }
  }, [activeBookId, pendingRefreshTick, queryClient])

  const handleLocatePending = (item: PendingConfirmationItem) => {
    const targetChapter = volumes
      .flatMap((v) => v.chapters)
      .find((ch) => ch.number === item.chapter_num)
    if (targetChapter && targetChapter.id !== activeChapterId) {
      selectChapter(targetChapter.id)
      window.setTimeout(() => {
        focusIssueInEditor(Math.max(0, item.paragraph_index), item.id)
      }, 120)
      return
    }
    focusIssueInEditor(Math.max(0, item.paragraph_index), item.id)
  }

  const handleAcceptPending = async (item: PendingConfirmationItem) => {
    if (!activeBookId) return
    setBusyPendingId(item.id)
    try {
      const res = await acceptPendingConfirmationApi(
        activeBookId,
        item.id,
        item.version,
        { mode: 'auto', apply_patch: false }
      )
      await queryClient.invalidateQueries({
        queryKey: ['pending-confirmations', activeBookId],
      })
      if (res.ledger_updated) {
        await refreshActiveBook(activeBookId, item.chapter_num)
        showToast('已确认覆盖锁定实体并更新账本快照', 'success')
      } else if (res.patch && res.patch.replacement.trim()) {
        const applied =
          activeChapter?.number === item.chapter_num &&
          replaceSnippetInEditor(
            res.patch.match_text,
            res.patch.replacement,
            res.patch.paragraph_index
          )
        showToast(
          applied
            ? '已接受冲突并无抖动应用局部修订 Patch'
            : `已接受并生成局部 Patch：${res.patch.replacement}`,
          'success'
        )
      } else {
        showToast('已标记接受；未自动生成安全替换文本，请手工微调正文', 'info')
      }
    } catch (err) {
      showToast(
        `接受待确认项失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusyPendingId(null)
    }
  }

  const handleRejectPending = async (item: PendingConfirmationItem) => {
    if (!activeBookId) return
    setBusyPendingId(item.id)
    try {
      await rejectPendingConfirmationApi(activeBookId, item.id, item.version)
      await queryClient.invalidateQueries({
        queryKey: ['pending-confirmations', activeBookId],
      })
      showToast('已拒绝并关闭该待确认项（账本真值保持不变）', 'info')
    } catch (err) {
      showToast(
        `拒绝待确认项失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusyPendingId(null)
    }
  }

  const pendingWarnings = gateWarnings.filter((w) => w.status === 'pending')
  const pendingDiffs = deslopDiffs.filter((d) => d.status === 'pending')

  // 当用户在编辑器中点击某个高亮片段时，自动把右侧对应卡片滚动进视野
  useEffect(() => {
    if (!activeIssueId) return
    const el = document.getElementById(`sidecar-card-${activeIssueId}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [activeIssueId])

  const showWarnings = filter === 'all' || filter === 'gate'
  const showDeslop = filter === 'all' || filter === 'deslop'
  const showPending = filter === 'all' || filter === 'pending'
  const totalCount =
    gateWarnings.length + deslopDiffs.length + pendingConfirmations.length

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* 旁路审校过滤栏 + 重新审校按钮 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 pb-2">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={cn(
              'rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
              filter === 'all'
                ? 'bg-stone-900 text-stone-50'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            全部 ({pendingWarnings.length + pendingDiffs.length + pendingConfirmations.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('gate')}
            className={cn(
              'rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
              filter === 'gate'
                ? 'bg-amber-600 text-white'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            门禁预警 ({pendingWarnings.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('deslop')}
            className={cn(
              'rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
              filter === 'deslop'
                ? 'bg-teal-700 text-white'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            去 AI 味 ({pendingDiffs.length})
          </button>
          <button
            id="btn-filter-pending-confirmations"
            type="button"
            onClick={() => setFilter('pending')}
            className={cn(
              'rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
              filter === 'pending'
                ? 'bg-rose-700 text-white'
                : pendingConfirmations.length > 0
                  ? 'bg-rose-50 text-rose-800 hover:bg-rose-100'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            待确认 ({pendingConfirmations.length})
          </button>
        </div>

        <Button
          id="btn-rerun-chapter-review"
          type="button"
          variant="outline"
          size="sm"
          disabled={isReviewingChapter || !activeChapter}
          onClick={() => void rerunActiveChapterReview()}
          className="h-7 shrink-0 px-2 text-[10.5px]"
          title="对当前章节正文重新执行确定性规则门禁、禁用词库与去 AI 味扫描"
        >
          <RefreshCw className={cn('h-3 w-3', isReviewingChapter && 'animate-spin')} />
          {isReviewingChapter ? '审校中…' : '重新审校本章'}
        </Button>
      </div>

      {/* 卡片流 */}
      <div className="flex-1 space-y-2.5 overflow-y-auto pb-4 pr-0.5">
        {/* 审校状态与实测质量指标卡 */}
        {chapterReview && (
          <div
            id="card-review-summary-metrics"
            className={cn(
              'rounded-lg border p-2.5 text-[11px]',
              chapterReview.status === 'unreviewed'
                ? 'border-stone-200 bg-background/70 text-stone-700'
                : chapterReview.sidecar_status === 'error'
                  ? 'border-rose-300 bg-rose-50/70 text-rose-900'
                  : pendingWarnings.length + pendingDiffs.length > 0
                    ? 'border-amber-300 bg-amber-50/50 text-amber-950'
                    : 'border-teal-300 bg-teal-50/60 text-teal-950'
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">
                {chapterReview.status === 'unreviewed'
                  ? '本章尚未审校'
                  : chapterReview.sidecar_status === 'error'
                    ? '审校异常失败'
                    : pendingWarnings.length + pendingDiffs.length > 0
                      ? `审校完成 · 发现 ${pendingWarnings.length + pendingDiffs.length} 项提示`
                      : '审校已通过 · 0 项问题'}
              </span>
              {chapterReview.sidecar_elapsed_ms > 0 && (
                <span className="font-mono text-[10px] opacity-80">
                  耗时 {(chapterReview.sidecar_elapsed_ms / 1000).toFixed(1)}s
                </span>
              )}
            </div>
            {chapterReview.profile_style_metrics && (
              <div className="mt-2 grid grid-cols-4 gap-1.5 text-center font-mono text-[10px]">
                <div className="rounded bg-card/90 px-1 py-1 ring-1 ring-border/70">
                  <div className="font-semibold text-stone-900">
                    {chapterReview.profile_style_metrics.char_count}
                  </div>
                  <div className="text-[9.5px] text-muted-foreground">字数</div>
                </div>
                <div className="rounded bg-card/90 px-1 py-1 ring-1 ring-border/70">
                  <div className="font-semibold text-stone-900">
                    {Math.round(chapterReview.profile_style_metrics.dialogue_ratio * 100)}%
                  </div>
                  <div className="text-[9.5px] text-muted-foreground">对话比</div>
                </div>
                <div className="rounded bg-card/90 px-1 py-1 ring-1 ring-border/70">
                  <div className="font-semibold text-stone-900">
                    {Math.round(chapterReview.profile_style_metrics.avg_paragraph_chars)}
                  </div>
                  <div className="text-[9.5px] text-muted-foreground">段均字</div>
                </div>
                <div className="rounded bg-card/90 px-1 py-1 ring-1 ring-border/70">
                  <div
                    className={cn(
                      'font-semibold',
                      chapterReview.profile_style_metrics.banned_hit_count > 0
                        ? 'text-rose-700'
                        : 'text-teal-700'
                    )}
                  >
                    {chapterReview.profile_style_metrics.banned_hit_count}
                  </div>
                  <div className="text-[9.5px] text-muted-foreground">禁词命中</div>
                </div>
              </div>
            )}
            {chapterReview.style_drift_report && (
              <div
                id="card-style-drift-status"
                className={cn(
                  'mt-2 rounded border px-2 py-1.5 text-[10.5px]',
                  chapterReview.style_drift_report.status === 'ok'
                    ? 'border-teal-300 bg-teal-50/80 text-teal-950'
                    : 'border-amber-300 bg-amber-50/80 text-amber-950'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">
                    {chapterReview.style_drift_report.status === 'ok'
                      ? '量化文风达标'
                      : `量化文风偏离（${chapterReview.style_drift_report.warnings.length} 项）`}
                  </span>
                  <span className="truncate font-mono text-[9.5px] opacity-80">
                    {chapterReview.style_drift_report.source}
                  </span>
                </div>
                {chapterReview.style_drift_report.checks.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {chapterReview.style_drift_report.checks.map((chk) => {
                      const fmtVal =
                        chk.metric === 'dialogue_ratio'
                          ? `${Math.round(chk.actual * 100)}%`
                          : `${chk.actual}`
                      const fmtRange =
                        chk.metric === 'dialogue_ratio'
                          ? `${Math.round(chk.target_range[0] * 100)}–${Math.round(chk.target_range[1] * 100)}%`
                          : `${chk.target_range[0]}–${chk.target_range[1]}`
                      return (
                        <span
                          key={chk.metric}
                          className={cn(
                            'rounded px-1.5 py-0.5 font-mono text-[9.5px] ring-1',
                            chk.passed
                              ? 'bg-emerald-50 text-emerald-900 ring-emerald-200'
                              : 'bg-amber-100 text-amber-950 ring-amber-300'
                          )}
                        >
                          {chk.label} {fmtVal} ({fmtRange})
                        </span>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {/* style_dirty 定向去 AI 味风格润色警告横幅 */}
        {activeChapter?.style_dirty && (
          <div
            id="card-style-dirty-alert"
            className="rounded-lg border border-amber-400/80 bg-amber-50/80 p-3 shadow-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <Badge variant="amber" className="text-[10px]">
                <Wand2 className="h-3 w-3" />
                style_dirty · 文风待润色
              </Badge>
              {activeChapter.applied_profile_version != null && (
                <span className="font-mono text-[10px] text-amber-900">
                  生成契约 v{activeChapter.applied_profile_version}
                </span>
              )}
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-amber-950">
              {activeChapter.style_dirty_reason ||
                '文风词库或去 AI 味规则已更新，建议执行 Ledger-Invariant 风格润色。'}
            </p>
            <div className="mt-2 flex justify-end">
              <Button
                id="btn-style-rewrite-chapter"
                type="button"
                variant="teal"
                size="sm"
                disabled={isStyleRewriting}
                onClick={() => void styleRewriteActiveChapter()}
              >
                <Wand2 className="h-3 w-3" />
                {isStyleRewriting ? '账本不变润色中…' : '去 AI 味风格润色（账本不变）'}
              </Button>
            </div>
          </div>
        )}

        {totalCount === 0 && !activeChapter?.style_dirty && (
          <div className="rounded-lg border border-dashed border-border bg-background/60 px-3.5 py-6 text-center">
            <ShieldAlert className="mx-auto h-5 w-5 text-stone-400" />
            <p className="mt-2 text-xs font-medium text-stone-700">
              {isStreamingDraft
                ? '旁路审校正在后台并发运行…'
                : '尚无旁路门禁或去 AI 味建议'}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              确认细纲开始流式写作后，
              <code className="mx-0.5 rounded bg-muted px-1 font-mono text-[10px]">
                gate_warning
              </code>
              与
              <code className="mx-0.5 rounded bg-muted px-1 font-mono text-[10px]">
                deslop_diff
              </code>
              会按段落并发推送，不阻塞正文输出。
            </p>
          </div>
        )}

        {/* 待确认冲突队列卡片 */}
        {filter === 'pending' && pendingConfirmations.length === 0 && (
          <div className="rounded-lg border border-dashed border-border bg-background/60 px-3.5 py-6 text-center">
            <ShieldCheck className="mx-auto h-5 w-5 text-teal-600" />
            <p className="mt-2 text-xs font-medium text-stone-700">
              当前没有待确认冲突
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              连续性硬冲突与锁定卡保护告警会持久化在此，作者拍板前不会静默改写账本。
            </p>
          </div>
        )}

        {showPending &&
          pendingConfirmations.map((item) => {
            const typeLabel = CONFLICT_TYPE_LABELS[item.conflict_type] ?? item.conflict_type
            const truthSummary =
              typeof item.ledger_truth?.summary === 'string'
                ? item.ledger_truth.summary
                : ''
            const isBusy = busyPendingId === item.id
            return (
              <div
                key={item.id}
                id={`sidecar-card-${item.id}`}
                className="rounded-lg border border-rose-300/90 bg-rose-50/40 p-3 transition-all hover:border-rose-400"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={item.severity === 'error' ? 'danger' : 'amber'} className="text-[10px]">
                    待确认 · {typeLabel}
                  </Badge>
                  <Badge variant="muted" className="font-mono text-[10px]">
                    第 {item.chapter_num} 章
                  </Badge>
                  {item.ledger_path && (
                    <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[9.5px] text-stone-600 ring-1 ring-border">
                      {item.ledger_path}
                    </span>
                  )}
                </div>

                <p className="mt-1.5 text-[11.5px] font-medium leading-relaxed text-stone-900">
                  {item.message || typeLabel}
                </p>

                {item.excerpt_hit && (
                  <div className="mt-1.5 rounded border-l-2 border-rose-500 bg-white/85 px-2 py-1 font-serif text-[11.5px] leading-relaxed text-stone-700">
                    <span>{item.excerpt_before}</span>
                    <mark className="mx-0.5 rounded bg-rose-100 px-0.5 text-rose-900 underline decoration-dashed decoration-rose-500">
                      {item.excerpt_hit}
                    </mark>
                    <span>{item.excerpt_after}</span>
                  </div>
                )}

                {truthSummary && (
                  <p className="mt-1 text-[10.5px] leading-relaxed text-rose-900/90">
                    账本真值：{truthSummary}
                  </p>
                )}

                <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleLocatePending(item)}
                  >
                    <Crosshair className="h-3 w-3" />
                    定位
                  </Button>
                  <Button
                    type="button"
                    variant="teal"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => void handleAcceptPending(item)}
                  >
                    <Check className="h-3 w-3" />
                    {isBusy ? '处理中…' : '接受'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => void handleRejectPending(item)}
                  >
                    <X className="h-3 w-3" />
                    拒绝
                  </Button>
                </div>
              </div>
            )
          })}

        {/* gate_warning 卡片 */}
        {showWarnings &&
          gateWarnings.map((warning) => {
            const isActive = activeIssueId === warning.id
            const isDismissed = warning.status === 'dismissed'
            return (
              <div
                key={warning.id}
                id={`sidecar-card-${warning.id}`}
                onClick={() =>
                  !isDismissed &&
                  focusIssueInEditor(warning.paragraph_index, warning.id)
                }
                className={cn(
                  'rounded-lg border p-3 transition-all',
                  isDismissed
                    ? 'border-border/60 bg-muted/40 opacity-60'
                    : isActive
                      ? 'cursor-pointer border-amber-500 bg-amber-50/70 shadow-sm ring-1 ring-amber-400/50'
                      : 'cursor-pointer border-amber-300/80 bg-card hover:border-amber-400'
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant={warning.severity === 'error' ? 'danger' : 'amber'}
                      className="text-[10px]"
                    >
                      <AlertTriangle className="h-3 w-3" />
                      gate_warning
                    </Badge>
                    <Badge variant="muted" className="text-[10px]">
                      {CATEGORY_LABELS[warning.category] ?? warning.category}
                    </Badge>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {warning.paragraph_index >= 0
                        ? `第 ${warning.paragraph_index + 1} 段`
                        : '全章级'}
                    </span>
                  </div>
                </div>

                <h4 className="mt-2 text-xs font-semibold text-stone-900">
                  {warning.title}
                </h4>

                {warning.excerpt.trim() && (
                  <div className="mt-1.5 rounded border-l-2 border-amber-500 bg-amber-50/80 px-2 py-1 font-serif text-[11.5px] text-stone-800">
                    “{warning.excerpt}”
                  </div>
                )}

                <p className="mt-1.5 text-[11px] leading-relaxed text-stone-600">
                  {warning.reason}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-amber-900">
                  修正建议：{warning.suggestion}
                </p>

                <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5">
                  {isDismissed ? (
                    <span className="text-[11px] text-muted-foreground">已忽略 / 已豁免</span>
                  ) : (
                    <>
                      {PATCH_ELIGIBLE_RULES.has(warning.rule_code ?? warning.title) &&
                        Boolean((warning.match_text ?? warning.excerpt).trim()) && (
                          <Button
                            id={`btn-patch-gate-${warning.id}`}
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isPatchingWarningId === warning.id}
                            onClick={(e) => {
                              e.stopPropagation()
                              void generatePatchForWarning(warning.id)
                            }}
                            title="仅发送冲突段前后各 2 句与一条账本真值，生成最小局部替换 Patch"
                          >
                            <Wand2 className="h-3 w-3" />
                            {isPatchingWarningId === warning.id ? '生成中…' : '生成局部 Patch'}
                          </Button>
                        )}
                      <Button
                        id={`btn-exempt-gate-${warning.id}`}
                        type="button"
                        variant="teal"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation()
                          exemptGateWarningAsHardRule(warning.id)
                        }}
                        title="豁免此门禁并将刻意设定沉淀至世界观硬约束，免疫后续同类误报"
                      >
                        <ShieldCheck className="h-3 w-3" />
                        标记为刻意设定（豁免并沉淀规则）
                      </Button>
                      {(warning.paragraph_index >= 0 || warning.excerpt.trim()) && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            focusIssueInEditor(warning.paragraph_index, warning.id)
                          }}
                        >
                          <Crosshair className="h-3 w-3" />
                          定位段落
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation()
                          dismissGateWarning(warning.id)
                        }}
                      >
                        <X className="h-3 w-3" />
                        忽略
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )
          })}

        {/* deslop_diff 卡片 */}
        {showDeslop &&
          deslopDiffs.map((diff) => {
            const isActive = activeIssueId === diff.id
            const isAdopted = diff.status === 'adopted'
            const isDismissed = diff.status === 'dismissed'
            const isPending = diff.status === 'pending'

            return (
              <div
                key={diff.id}
                id={`sidecar-card-${diff.id}`}
                onClick={() =>
                  isPending && focusIssueInEditor(diff.paragraph_index, diff.id)
                }
                className={cn(
                  'rounded-lg border p-3 transition-all',
                  isAdopted
                    ? 'border-teal-200 bg-teal-50/40'
                    : isDismissed
                      ? 'border-border/60 bg-muted/40 opacity-60'
                      : isActive
                        ? 'cursor-pointer border-teal-600 bg-teal-50/40 shadow-sm ring-1 ring-teal-500/40'
                        : 'cursor-pointer border-border bg-card hover:border-teal-400'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="teal" className="text-[10px]">
                      <Wand2 className="h-3 w-3" />
                      deslop_diff
                    </Badge>
                    <Badge variant="amber" className="text-[10px]">
                      {diff.slop_type}
                    </Badge>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      第 {diff.paragraph_index + 1} 段
                    </span>
                  </div>
                  {isAdopted && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700">
                      <CheckCheck className="h-3.5 w-3.5" />
                      已采纳
                    </span>
                  )}
                </div>

                {/* 原文 -> 建议替换 Diff 视图 */}
                {(() => {
                  const canAdopt = Boolean(
                    diff.suggested_text && diff.suggested_text.trim().length >= 2
                  )
                  return (
                    <>
                      <div className="mt-2 space-y-1.5 font-serif text-[11.5px] leading-relaxed">
                        <div className="rounded bg-red-50/80 px-2 py-1.5 text-red-900/90 line-through decoration-red-400">
                          {diff.original_text}
                        </div>
                        {canAdopt ? (
                          <div className="rounded bg-teal-50/90 px-2 py-1.5 text-teal-950">
                            {diff.suggested_text}
                          </div>
                        ) : (
                          <div className="rounded bg-stone-100/90 px-2 py-1 text-[10.5px] text-stone-500">
                            仅规则标黄提示（未生成替代句），请点击「定位」后手工微调
                          </div>
                        )}
                      </div>

                      <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                        {diff.reason}
                      </p>

                      {isPending && (
                        <div className="mt-2.5 flex items-center justify-between gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation()
                              dismissDeslopDiff(diff.id)
                            }}
                          >
                            <X className="h-3 w-3" />
                            忽略
                          </Button>
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation()
                                focusIssueInEditor(diff.paragraph_index, diff.id)
                              }}
                            >
                              <Crosshair className="h-3 w-3" />
                              定位
                            </Button>
                            <Button
                              id={`btn-adopt-${diff.id}`}
                              type="button"
                              variant="teal"
                              size="sm"
                              disabled={!canAdopt}
                              title={
                                canAdopt
                                  ? '无抖动替换为建议表述'
                                  : '无有效替代文本，已禁用一键替换防止误删正文'
                              }
                              onClick={(e) => {
                                e.stopPropagation()
                                adoptDeslopDiff(diff.id)
                              }}
                            >
                              <Check className="h-3 w-3" />
                              一键采纳替换
                            </Button>
                          </div>
                        </div>
                      )}
                    </>
                  )
                })()}

                {isDismissed && (
                  <div className="mt-2 text-right text-[11px] text-muted-foreground">
                    已忽略该建议
                  </div>
                )}
              </div>
            )
          })}
      </div>
    </div>
  )
}
