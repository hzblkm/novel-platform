import { useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Loader2,
  LocateFixed,
  Sparkles,
  Stethoscope,
} from 'lucide-react'
import {
  analyzeChapterApi,
  type ChapterAnalyzeResponse,
} from '@/api/chapterTools'
import { useStudioStore } from '@/store/useStudioStore'
import type { ChapterItem } from '@/types/studio'

type AnalyzeTab = 'suggestions' | 'gates' | 'deslop' | 'style'

const DIMENSION_LABELS: Array<{
  key: keyof ChapterAnalyzeResponse['dimensions']
  label: string
}> = [
  { key: 'pacing', label: '节奏推进' },
  { key: 'hook_strength', label: '钩子强度' },
  { key: 'conflict_tension', label: '冲突张力' },
  { key: 'character_consistency', label: '人物一致性' },
  { key: 'prose_quality', label: '文笔质量' },
]

function findActiveChapter(
  volumes: ReturnType<typeof useStudioStore.getState>['volumes'],
  activeChapterId: string
): ChapterItem | undefined {
  for (const vol of volumes) {
    const found = vol.chapters.find((c) => c.id === activeChapterId)
    if (found) return found
  }
  return volumes[0]?.chapters[0]
}

function scoreColorClass(score: number): string {
  if (score >= 82) return 'text-emerald-600 dark:text-emerald-400'
  if (score >= 65) return 'text-amber-600 dark:text-amber-400'
  return 'text-destructive'
}

export function ChapterAnalyzeView() {
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const volumes = useStudioStore((s) => s.volumes)
  const activeChapterId = useStudioStore((s) => s.activeChapterId)
  const chapterModelProfileId = useStudioStore((s) => s.chapterModelProfileId)
  const chapterReview = useStudioStore((s) => s.chapterReview)
  const gateWarnings = useStudioStore((s) => s.gateWarnings)
  const deslopDiffs = useStudioStore((s) => s.deslopDiffs)
  const rerunActiveChapterReview = useStudioStore((s) => s.rerunActiveChapterReview)
  const focusIssueInEditor = useStudioStore((s) => s.focusIssueInEditor)
  const showToast = useStudioStore((s) => s.showToast)

  const activeChapter = useMemo(
    () => findActiveChapter(volumes, activeChapterId),
    [volumes, activeChapterId]
  )

  const [activeTab, setActiveTab] = useState<AnalyzeTab>('suggestions')
  const [isRunning, setIsRunning] = useState(false)
  const [report, setReport] = useState<ChapterAnalyzeResponse | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleRunDiagnosis = async () => {
    if (!activeChapter || !activeBookId) return
    setIsRunning(true)
    setErrorMsg(null)
    try {
      const [, analyzeRes] = await Promise.all([
        rerunActiveChapterReview(),
        analyzeChapterApi(activeBookId, activeChapter.number, {
          model_profile_id: chapterModelProfileId,
          chapterTitle: activeChapter.title,
          content: activeChapter.content,
        }),
      ])
      setReport(analyzeRes)
      showToast(
        `第 ${activeChapter.number} 章全面诊断完成（${analyzeRes.overall_score} 分）`,
        'success'
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : '诊断运行失败'
      setErrorMsg(msg)
      showToast(msg, 'warning')
    } finally {
      setIsRunning(false)
    }
  }

  const handleJumpToParagraph = (paragraphIndex: number, issueId: string) => {
    focusIssueInEditor(paragraphIndex, issueId)
    showToast(`已定位至第 ${paragraphIndex + 1} 段`, 'info')
  }

  if (!activeChapter) {
    return (
      <div className="flex h-full items-center justify-center bg-background p-8 text-sm text-muted-foreground">
        暂无选中章节，请先选择一章后再执行诊断。
      </div>
    )
  }

  const overallScore = report?.overall_score ?? 0
  const ringCircumference = 2 * Math.PI * 38
  const ringOffset = ringCircumference * (1 - Math.max(0, Math.min(100, overallScore)) / 100)
  const styleMetrics = chapterReview?.profile_style_metrics
  const styleDrift = chapterReview?.style_drift_report
  const reviewDeslopHits = chapterReview?.deslop_hits ?? []

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background text-foreground">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border bg-card px-6 py-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Stethoscope className="h-4 w-4 text-primary" />
            <h1 className="text-base font-semibold tracking-tight">
              分析当前章节 · 第 {activeChapter.number} 章 {activeChapter.title}
            </h1>
            {report && (
              <span
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                  report.analysis_mode === 'llm'
                    ? 'bg-primary/15 text-primary'
                    : 'bg-secondary text-secondary-foreground'
                }`}
              >
                {report.analysis_mode === 'llm' ? 'LLM 深度分析' : '规则引擎诊断'}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            并行刷新 Layer-1 门禁、连续性冲突、跨章重复度与 5 维质量评分，支持点击问题直达正文段落。
          </p>
        </div>

        <button
          type="button"
          disabled={isRunning}
          onClick={handleRunDiagnosis}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-xs font-medium text-primary-foreground shadow-sm transition hover:opacity-90 disabled:opacity-50"
        >
          {isRunning ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Activity className="h-3.5 w-3.5" />
          )}
          运行全面诊断
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        {errorMsg && (
          <div className="mb-4 flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {!report ? (
          <div className="flex min-h-[280px] flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 p-10 text-center">
            <BarChart3 className="mb-3 h-8 w-8 text-muted-foreground/60" />
            <p className="text-sm font-medium">尚未生成本章诊断报告</p>
            <p className="mt-1 max-w-md text-xs text-muted-foreground">
              点击右上角「运行全面诊断」，系统将一次完成 5 维质量评分、门禁连续性扫描与去 AI 味/文风偏离检测。
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Top summary score + 5 dimensions */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="flex items-center gap-5 rounded-xl border border-border bg-card p-5 lg:col-span-4">
                <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
                  <svg className="h-24 w-24 -rotate-90" viewBox="0 0 96 96">
                    <circle
                      cx="48"
                      cy="48"
                      r="38"
                      stroke="currentColor"
                      strokeWidth="8"
                      fill="transparent"
                      className="text-muted"
                    />
                    <circle
                      cx="48"
                      cy="48"
                      r="38"
                      stroke="currentColor"
                      strokeWidth="8"
                      fill="transparent"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                      className="text-primary transition-all duration-500"
                    />
                  </svg>
                  <div className="absolute flex flex-col items-center">
                    <span className={`text-2xl font-bold ${scoreColorClass(overallScore)}`}>
                      {overallScore}
                    </span>
                    <span className="text-[10px] text-muted-foreground">综合分</span>
                  </div>
                </div>
                <div className="min-w-0 space-y-1.5">
                  <div className="text-xs font-medium text-foreground">诊断总评</div>
                  <p className="text-xs leading-relaxed text-muted-foreground">{report.summary}</p>
                  <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-muted-foreground">
                    <span>{report.word_count} 字</span>
                    <span>·</span>
                    <span>{report.metrics.paragraph_count} 段</span>
                    <span>·</span>
                    <span>对话 {(report.metrics.dialogue_ratio * 100).toFixed(1)}%</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-card p-5 lg:col-span-8">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">5 维质量评估</span>
                  <span className="text-[11px] text-muted-foreground">
                    段均 {report.metrics.avg_paragraph_chars} 字 · 套话命中{' '}
                    {report.metrics.deslop_hit_count} 处
                  </span>
                </div>
                <div className="space-y-2.5">
                  {DIMENSION_LABELS.map(({ key, label }) => {
                    const val = report.dimensions[key]
                    return (
                      <div key={key} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">{label}</span>
                          <span className={`font-semibold ${scoreColorClass(val)}`}>{val}</span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary transition-all duration-500"
                            style={{ width: `${Math.max(0, Math.min(100, val))}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* Detail tabs */}
            <div className="rounded-xl border border-border bg-card">
              <div className="flex flex-wrap border-b border-border px-2">
                {(
                  [
                    { id: 'suggestions', label: `亮点与改进建议 (${report.highlights.length + report.issues.length})` },
                    { id: 'gates', label: `门禁与连续性告警 (${gateWarnings.length})` },
                    { id: 'deslop', label: `去 AI 味与重复度 (${reviewDeslopHits.length + deslopDiffs.length})` },
                    { id: 'style', label: '量化文风偏离指标' },
                  ] as Array<{ id: AnalyzeTab; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`border-b-2 px-3.5 py-2.5 text-xs font-medium transition ${
                      activeTab === tab.id
                        ? 'border-primary text-primary'
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="p-4">
                {activeTab === 'suggestions' && (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <Sparkles className="h-3.5 w-3.5 text-primary" />
                        本章亮点
                      </div>
                      {report.highlights.length === 0 ? (
                        <p className="text-xs text-muted-foreground">暂无显著亮点记录。</p>
                      ) : (
                        report.highlights.map((hl, idx) => (
                          <div
                            key={idx}
                            className="flex items-start gap-2 rounded-md border border-border/70 bg-muted/40 p-2.5 text-xs"
                          >
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            <span>{hl}</span>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                        改进建议
                      </div>
                      {report.issues.length === 0 ? (
                        <p className="text-xs text-muted-foreground">当前未发现明显问题。</p>
                      ) : (
                        report.issues.map((issue, idx) => (
                          <div
                            key={idx}
                            className="rounded-md border border-border bg-background/60 p-3 text-xs"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                    issue.severity === 'high'
                                      ? 'bg-destructive/15 text-destructive'
                                      : issue.severity === 'medium'
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                      : 'bg-muted text-muted-foreground'
                                  }`}
                                >
                                  {issue.severity}
                                </span>
                                <span className="font-medium text-foreground">
                                  {issue.category}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  handleJumpToParagraph(issue.paragraph_index, `analyze-${idx}`)
                                }
                                className="inline-flex shrink-0 items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                <LocateFixed className="h-3 w-3" />
                                P{issue.paragraph_index + 1}
                              </button>
                            </div>
                            <p className="mt-1.5 text-foreground">{issue.message}</p>
                            {issue.suggestion && (
                              <p className="mt-1 text-muted-foreground">建议：{issue.suggestion}</p>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'gates' && (
                  <div className="space-y-2">
                    {gateWarnings.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        当前章节暂无未处理的门禁或连续性告警。
                      </p>
                    ) : (
                      gateWarnings.map((w) => (
                        <div
                          key={w.id}
                          className="flex items-start justify-between gap-3 rounded-md border border-border bg-background/60 p-3 text-xs"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                {w.category}
                              </span>
                              <span className="font-medium text-foreground">{w.title}</span>
                            </div>
                            <p className="text-muted-foreground">{w.reason}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleJumpToParagraph(w.paragraph_index, w.id)}
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-border px-2 py-1 text-[11px] hover:bg-muted"
                          >
                            <LocateFixed className="h-3 w-3" />
                            定位 P{w.paragraph_index + 1}
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {activeTab === 'deslop' && (
                  <div className="space-y-2">
                    {reviewDeslopHits.length === 0 && deslopDiffs.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        未检测到去 AI 味套话或跨章复读命中。
                      </p>
                    ) : (
                      <>
                        {reviewDeslopHits.map((rawHit, idx) => {
                          const hitRule = String(rawHit.rule ?? 'deslop')
                          const hitMessage = String(rawHit.message ?? '')
                          const hitSnippet = rawHit.snippet ? String(rawHit.snippet) : ''
                          const hitParaIdx = Number(rawHit.paragraph_index ?? 0) || 0
                          return (
                            <div
                              key={`hit-${idx}`}
                              className="flex items-start justify-between gap-3 rounded-md border border-border bg-background/60 p-3 text-xs"
                            >
                              <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                  <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-secondary-foreground">
                                    {hitRule}
                                  </span>
                                  <span className="text-foreground">{hitMessage}</span>
                                </div>
                                {hitSnippet && (
                                  <p className="text-muted-foreground">片段：{hitSnippet}</p>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  handleJumpToParagraph(hitParaIdx, `deslop-hit-${idx}`)
                                }
                                className="inline-flex shrink-0 items-center gap-1 rounded border border-border px-2 py-1 text-[11px] hover:bg-muted"
                              >
                                <LocateFixed className="h-3 w-3" />
                                P{hitParaIdx + 1}
                              </button>
                            </div>
                          )
                        })}
                        {deslopDiffs.map((d) => (
                          <div
                            key={d.id}
                            className="flex items-start justify-between gap-3 rounded-md border border-border bg-background/60 p-3 text-xs"
                          >
                            <div className="space-y-1">
                              <div className="font-medium text-foreground">{d.reason}</div>
                              <p className="text-muted-foreground">原文：{d.original_text}</p>
                              <p className="text-primary">建议：{d.suggested_text}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleJumpToParagraph(d.paragraph_index, d.id)}
                              className="inline-flex shrink-0 items-center gap-1 rounded border border-border px-2 py-1 text-[11px] hover:bg-muted"
                            >
                              <LocateFixed className="h-3 w-3" />
                              P{d.paragraph_index + 1}
                            </button>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                )}

                {activeTab === 'style' && (
                  <div className="space-y-3 text-xs">
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-md border border-border bg-background/60 p-3">
                        <div className="text-muted-foreground">段落数</div>
                        <div className="mt-1 text-base font-semibold">
                          {styleMetrics?.paragraph_count ?? report.metrics.paragraph_count}
                        </div>
                      </div>
                      <div className="rounded-md border border-border bg-background/60 p-3">
                        <div className="text-muted-foreground">段均字数</div>
                        <div className="mt-1 text-base font-semibold">
                          {styleMetrics?.avg_paragraph_chars ?? report.metrics.avg_paragraph_chars}
                        </div>
                      </div>
                      <div className="rounded-md border border-border bg-background/60 p-3">
                        <div className="text-muted-foreground">对话占比</div>
                        <div className="mt-1 text-base font-semibold">
                          {(
                            (styleMetrics?.dialogue_ratio ?? report.metrics.dialogue_ratio) * 100
                          ).toFixed(1)}
                          %
                        </div>
                      </div>
                      <div className="rounded-md border border-border bg-background/60 p-3">
                        <div className="text-muted-foreground">禁用词命中</div>
                        <div className="mt-1 text-base font-semibold">
                          {styleMetrics?.banned_hit_count ?? report.metrics.deslop_hit_count}
                        </div>
                      </div>
                    </div>

                    {styleDrift?.warnings && styleDrift.warnings.length > 0 ? (
                      <div className="space-y-1.5">
                        <div className="font-medium text-foreground">文风偏离提醒</div>
                        {styleDrift.warnings.map((w, idx) => (
                          <div
                            key={idx}
                            className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-amber-800 dark:text-amber-200"
                          >
                            {typeof w === 'string'
                              ? w
                              : String(
                                  (w as Record<string, unknown>).message ||
                                    JSON.stringify(w)
                                )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="rounded-md border border-border bg-muted/40 p-3 text-muted-foreground">
                        当前章节未检测到显著量化文风偏离。
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
