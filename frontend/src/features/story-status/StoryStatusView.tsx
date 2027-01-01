import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  ScrollText,
  ShieldAlert,
  Timer,
} from 'lucide-react'
import {
  fetchStoryStatusApi,
  type StoryStatusPayload,
} from '@/api/chapterTools'
import { useStudioStore } from '@/store/useStudioStore'

type StatusTab = 'timeline' | 'secrets' | 'oaths' | 'snapshots'

export function StoryStatusView() {
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const factSnapshot = useStudioStore((s) => s.factSnapshot)
  const openLoops = useStudioStore((s) => s.openLoops)
  const isResyncingSnapshot = useStudioStore((s) => s.isResyncingSnapshot)
  const reconcileFactSnapshot = useStudioStore((s) => s.reconcileFactSnapshot)
  const resyncActiveChapterSnapshot = useStudioStore((s) => s.resyncActiveChapterSnapshot)
  const showToast = useStudioStore((s) => s.showToast)

  const [tab, setTab] = useState<StatusTab>('timeline')
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<StoryStatusPayload | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const loadStatus = useCallback(async () => {
    if (!activeBookId) return
    setLoading(true)
    setErrorMsg(null)
    try {
      const payload = await fetchStoryStatusApi(activeBookId, {
        factSnapshot,
        openLoops,
      })
      setData(payload)
    } catch (err) {
      const msg = err instanceof Error ? err.message : '加载故事状态失败'
      setErrorMsg(msg)
    } finally {
      setLoading(false)
    }
  }, [activeBookId, factSnapshot, openLoops])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  const openLoopCount = useMemo(
    () => openLoops.filter((l) => l.status === 'open' || l.status === 'triggered').length,
    [openLoops]
  )

  const handleReconcile = () => {
    reconcileFactSnapshot()
    showToast('已触发快照校对同步', 'success')
    void loadStatus()
  }

  const handleResync = async () => {
    await resyncActiveChapterSnapshot()
    void loadStatus()
  }

  const dirtyCount = data?.dirty_count ?? (factSnapshot?.is_dirty ? 1 : 0)
  const oathAndDeadlineCount =
    (data?.oath_constraints.length ?? 0) + (data?.deadline_constraints.length ?? 0)

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background text-foreground">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border bg-card px-6 py-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ScrollText className="h-4 w-4 text-primary" />
            <h1 className="text-base font-semibold tracking-tight">故事状态总览</h1>
            {data && (
              <span className="rounded-md bg-secondary px-2 py-0.5 text-[10px] font-medium text-secondary-foreground">
                数据源：{data.source}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            汇总全书剧情时间线、秘密信息差、契约誓言倒计时与 15 维快照健康度巡检。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleReconcile}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary px-3 py-1.5 text-xs font-medium text-secondary-foreground hover:bg-muted"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            校对同步快照
          </button>
          <button
            type="button"
            disabled={isResyncingSnapshot}
            onClick={handleResync}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {isResyncingSnapshot ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            按正文重同步
          </button>
        </div>
      </div>

      {/* Main */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        {errorMsg && (
          <div className="mb-4 flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Health summary cards */}
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="text-xs text-muted-foreground">最新快照</div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-xl font-bold">
                第 {data?.latest_chapter_num || factSnapshot?.chapter_number || 0} 章
              </span>
              <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
                v{data?.latest_version || factSnapshot?.version || 1}
              </span>
            </div>
          </div>

          <div
            className={`rounded-xl border p-4 ${
              dirtyCount > 0
                ? 'border-destructive/50 bg-destructive/10'
                : 'border-border bg-card'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>脏快照预警</span>
              {dirtyCount > 0 && <ShieldAlert className="h-3.5 w-3.5 text-destructive" />}
            </div>
            <div
              className={`mt-1.5 text-xl font-bold ${
                dirtyCount > 0 ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {dirtyCount} 章
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <div className="text-xs text-muted-foreground">未闭合伏笔</div>
            <div className="mt-1.5 text-xl font-bold">{openLoopCount} 条</div>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <div className="text-xs text-muted-foreground">活跃誓言与倒计时</div>
            <div className="mt-1.5 text-xl font-bold">{oathAndDeadlineCount} 项</div>
          </div>
        </div>

        {/* Dirty alert banner */}
        {dirtyCount > 0 && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                检测到 <strong>{dirtyCount}</strong> 章快照处于{' '}
                <code className="font-mono font-semibold">is_dirty=true</code>{' '}
                待校对状态，建议先校对同步或按正文重同步，避免后续章节连续性偏离。
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleReconcile}
                className="rounded border border-destructive/40 bg-background/70 px-2.5 py-1 hover:bg-background"
              >
                一键校对
              </button>
              <button
                type="button"
                disabled={isResyncingSnapshot}
                onClick={handleResync}
                className="rounded bg-destructive px-2.5 py-1 text-destructive-foreground hover:opacity-90 disabled:opacity-50"
              >
                按正文重同步
              </button>
            </div>
          </div>
        )}

        {/* Section Tabs */}
        <div className="rounded-xl border border-border bg-card">
          <div className="flex flex-wrap border-b border-border px-2">
            {(
              [
                { id: 'timeline', label: `剧情时间线 (${data?.timeline.length ?? 0})` },
                { id: 'secrets', label: `秘密与信息差 (${data?.secret_states.length ?? 0})` },
                { id: 'oaths', label: `誓言与倒计时 (${oathAndDeadlineCount})` },
                { id: 'snapshots', label: `全书快照巡检 (${data?.snapshots.length ?? 0})` },
              ] as Array<{ id: StatusTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`border-b-2 px-3.5 py-2.5 text-xs font-medium transition ${
                  tab === t.id
                    ? 'border-primary text-primary'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="p-5">
            {loading ? (
              <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                正在读取故事状态...
              </div>
            ) : tab === 'timeline' ? (
              !data || data.timeline.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  暂无时间线节点记录，生成章节并抽取快照后将自动串联。
                </p>
              ) : (
                <div className="relative space-y-4 border-l-2 border-border pl-5">
                  {data.timeline.map((item, idx) => (
                    <div key={`${item.chapter_num}-${idx}`} className="relative">
                      <span className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-card bg-primary" />
                      <div className="rounded-lg border border-border bg-background/60 p-3">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded bg-primary/10 px-2 py-0.5 font-semibold text-primary">
                            第 {item.chapter_num} 章
                          </span>
                          <span className="font-medium text-foreground">{item.period}</span>
                          {item.elapsed && (
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <Clock className="h-3 w-3" />
                              {item.elapsed}
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-foreground/90">
                          {item.event}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : tab === 'secrets' ? (
              !data || data.secret_states.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  暂无秘密与信息差记录。
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {data.secret_states.map((sec) => {
                    const revealed = sec.status === 'revealed'
                    return (
                      <div
                        key={sec.id}
                        className="rounded-lg border border-border bg-background/60 p-4 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-foreground">{sec.secret}</span>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              revealed
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-secondary text-secondary-foreground'
                            }`}
                          >
                            {revealed ? (
                              <>
                                <Eye className="h-3 w-3" /> 已揭露
                              </>
                            ) : (
                              <>
                                <EyeOff className="h-3 w-3" /> 隐藏
                              </>
                            )}
                          </span>
                        </div>
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          <span className="text-muted-foreground">知情角色：</span>
                          {sec.known_by.length === 0 ? (
                            <span className="text-muted-foreground">暂无</span>
                          ) : (
                            sec.known_by.map((name) => (
                              <span
                                key={name}
                                className="rounded-full border border-border bg-card px-2 py-0.5 text-[11px]"
                              >
                                {name}
                              </span>
                            ))
                          )}
                        </div>
                        {sec.method && (
                          <p className="mt-2 text-muted-foreground">揭露方式：{sec.method}</p>
                        )}
                      </div>
                    )
                  })}
                </div>
              )
            ) : tab === 'oaths' ? (
              oathAndDeadlineCount === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  暂无活跃契约誓言或倒计时约束。
                </p>
              ) : (
                <div className="space-y-4">
                  {data && data.oath_constraints.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold text-foreground">契约誓言</h3>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        {data.oath_constraints.map((oath) => (
                          <div
                            key={oath.id}
                            className="rounded-lg border border-border bg-background/60 p-4 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-foreground">{oath.title}</span>
                              <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                                {oath.status}
                              </span>
                            </div>
                            {oath.parties.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {oath.parties.map((p) => (
                                  <span
                                    key={p}
                                    className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px]"
                                  >
                                    {p}
                                  </span>
                                ))}
                              </div>
                            )}
                            {oath.conditions && (
                              <p className="mt-2 text-foreground/90">条件：{oath.conditions}</p>
                            )}
                            {oath.consequence && (
                              <p className="mt-1 text-destructive">违背代价：{oath.consequence}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {data && data.deadline_constraints.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold text-foreground">倒计时预警</h3>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        {data.deadline_constraints.map((dl) => (
                          <div
                            key={dl.id}
                            className={`rounded-lg border p-4 text-xs ${
                              dl.overdue
                                ? 'border-destructive/50 bg-destructive/10'
                                : 'border-border bg-background/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                                <Timer
                                  className={`h-3.5 w-3.5 ${
                                    dl.overdue ? 'text-destructive' : 'text-primary'
                                  }`}
                                />
                                {dl.title}
                              </span>
                              <span
                                className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                                  dl.overdue
                                    ? 'bg-destructive text-destructive-foreground'
                                    : 'bg-secondary text-secondary-foreground'
                                }`}
                              >
                                {dl.overdue ? '已超期' : dl.due_at || dl.status}
                              </span>
                            </div>
                            {dl.trigger && (
                              <p className="mt-2 text-foreground/90">触发条件：{dl.trigger}</p>
                            )}
                            {dl.due_at && (
                              <p className="mt-1 text-muted-foreground">截止节点：{dl.due_at}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            ) : !data || data.snapshots.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">暂无快照记录。</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-2 pr-4 font-medium">章节</th>
                      <th className="py-2 pr-4 font-medium">快照版本</th>
                      <th className="py-2 pr-4 font-medium">状态</th>
                      <th className="py-2 font-medium">备注 / 原因</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {data.snapshots.map((snap) => (
                      <tr key={snap.chapter_num}>
                        <td className="py-2.5 pr-4 font-medium">第 {snap.chapter_num} 章</td>
                        <td className="py-2.5 pr-4 font-mono">v{snap.version}</td>
                        <td className="py-2.5 pr-4">
                          {snap.is_dirty ? (
                            <span className="inline-flex items-center gap-1 rounded bg-destructive/15 px-2 py-0.5 text-[10px] font-medium text-destructive">
                              <AlertTriangle className="h-3 w-3" /> 待校对 (dirty)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" /> 正常
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 text-muted-foreground">
                          {snap.dirty_reason || (snap.is_dirty ? '历史章节已变更' : '—')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
