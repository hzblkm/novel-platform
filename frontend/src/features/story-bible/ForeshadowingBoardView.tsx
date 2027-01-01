import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  GitBranch,
  Pin,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react'
import {
  createStoryBibleOpenLoop,
  fetchStoryBible,
  patchStoryBibleOpenLoop,
  updateStoryBibleLoopArchivePin,
  type StoryBibleLoopItem,
} from '@/api/storyBible'
import { ApiConflictError } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'

type ColumnId = 'open' | 'triggered' | 'resolved' | 'abandoned_archived'

const COLUMNS: Array<{ id: ColumnId; title: string; subtitle: string; badgeClass: string }> = [
  {
    id: 'open',
    title: '埋设中',
    subtitle: 'open · 待推进/回收',
    badgeClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
  {
    id: 'triggered',
    title: '已触发',
    subtitle: 'triggered · 线索发酵中',
    badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  {
    id: 'resolved',
    title: '已回收',
    subtitle: 'resolved · 闭环完成',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  {
    id: 'abandoned_archived',
    title: '已废弃与归档',
    subtitle: 'abandoned / archived',
    badgeClass: 'bg-muted text-muted-foreground',
  },
]

export function ForeshadowingBoardView() {
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const books = useStudioStore((s) => s.books)
  const selectChapter = useStudioStore((s) => s.selectChapter)
  const queryClient = useQueryClient()

  const [showCreate, setShowCreate] = useState(false)
  const [newCode, setNewCode] = useState('')
  const [newTitle, setNewTitle] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newStatus, setNewStatus] = useState<'open' | 'triggered' | 'resolved' | 'abandoned'>('open')
  const [newOpenedChapter, setNewOpenedChapter] = useState<string>('')
  const [creating, setCreating] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text })
    window.setTimeout(() => setToast(null), 3200)
  }

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['story-bible', activeBookId],
    queryFn: () => fetchStoryBible(activeBookId),
    enabled: Boolean(activeBookId),
  })

  const activeBook = useMemo(
    () => books.find((b) => b.id === activeBookId),
    [books, activeBookId]
  )

  const currentChapterNum = useMemo(() => {
    const chNums: number[] = []
    if (data?.latest_snapshot?.chapter_num) chNums.push(data.latest_snapshot.chapter_num)
    if (activeBook) {
      for (const vol of activeBook.volumes) {
        for (const ch of vol.chapters) chNums.push(ch.number)
      }
    }
    return chNums.length > 0 ? Math.max(...chNums) : 1
  }, [activeBook, data])

  const grouped = useMemo<Record<ColumnId, StoryBibleLoopItem[]>>(() => {
    const buckets: Record<ColumnId, StoryBibleLoopItem[]> = {
      open: [],
      triggered: [],
      resolved: [],
      abandoned_archived: [],
    }
    for (const lp of data?.open_loops ?? []) {
      if (lp.archived || lp.status === 'abandoned') {
        buckets.abandoned_archived.push(lp)
      } else if (lp.status === 'triggered') {
        buckets.triggered.push(lp)
      } else if (lp.status === 'resolved') {
        buckets.resolved.push(lp)
      } else {
        buckets.open.push(lp)
      }
    }
    for (const key of Object.keys(buckets) as ColumnId[]) {
      buckets[key].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
        return (a.opened_chapter ?? 0) - (b.opened_chapter ?? 0)
      })
    }
    return buckets
  }, [data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['story-bible', activeBookId] })
  }

  const jumpToChapter = (chapterNum: number | null) => {
    if (!chapterNum || !activeBook) return
    for (const vol of activeBook.volumes) {
      const found = vol.chapters.find((c) => c.number === chapterNum)
      if (found) {
        selectChapter(found.id)
        showToast('ok', `已切换至第 ${chapterNum} 章「${found.title}」`)
        return
      }
    }
    showToast('err', `当前书籍中未找到第 ${chapterNum} 章`)
  }

  const handleStatusChange = async (
    lp: StoryBibleLoopItem,
    nextStatus: 'open' | 'triggered' | 'resolved' | 'abandoned'
  ) => {
    setBusyId(lp.id)
    try {
      await patchStoryBibleOpenLoop(
        activeBookId,
        lp.id,
        {
          status: nextStatus,
          closed_chapter: nextStatus === 'resolved' ? currentChapterNum : null,
        },
        lp.version
      )
      showToast('ok', `伏笔「${lp.code}」状态已更新为 ${nextStatus}`)
      invalidate()
    } catch (err) {
      if (err instanceof ApiConflictError) {
        showToast('err', '伏笔版本冲突（409），正在刷新…')
        invalidate()
      } else {
        showToast('err', err instanceof Error ? err.message : '状态更新失败')
      }
    } finally {
      setBusyId(null)
    }
  }

  const handleArchivePin = async (
    lp: StoryBibleLoopItem,
    payload: { archived?: boolean; pinned?: boolean }
  ) => {
    setBusyId(lp.id)
    try {
      await updateStoryBibleLoopArchivePin(activeBookId, lp.id, lp.version, payload)
      if (payload.pinned) showToast('ok', `已置顶调回「${lp.code}」`)
      else if (payload.archived) showToast('ok', `已归档「${lp.code}」`)
      else showToast('ok', `已更新「${lp.code}」`)
      invalidate()
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '操作失败')
    } finally {
      setBusyId(null)
    }
  }

  const handleCreateLoop = async () => {
    const title = newTitle.trim()
    if (!title) {
      showToast('err', '请输入伏笔标题')
      return
    }
    setCreating(true)
    try {
      const opened = newOpenedChapter.trim() ? Number(newOpenedChapter) : currentChapterNum
      await createStoryBibleOpenLoop(activeBookId, {
        code: newCode.trim() || undefined,
        title,
        description: newDesc.trim(),
        status: newStatus,
        opened_chapter: Number.isFinite(opened) && opened > 0 ? opened : currentChapterNum,
      })
      showToast('ok', `已新建伏笔「${title}」`)
      setShowCreate(false)
      setNewCode('')
      setNewTitle('')
      setNewDesc('')
      setNewStatus('open')
      setNewOpenedChapter('')
      invalidate()
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '创建伏笔失败')
    } finally {
      setCreating(false)
    }
  }

  if (!activeBookId) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-sm text-muted-foreground">
        请先选择或创建一本书籍。
      </div>
    )
  }

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-background text-foreground">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-6 py-4">
        <div>
          <div className="flex items-center gap-2">
            <GitBranch className="h-5 w-5 text-primary" />
            <h1 className="text-lg font-semibold tracking-tight">伏笔看板</h1>
            <span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">
              当前进度：第 {currentChapterNum} 章 · 共 {data?.open_loops.length ?? 0} 条伏笔
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            埋设跨度超过 30 章未回收将自动触发琥珀预警；支持快捷流转、置顶调回与点击章节直达。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            刷新
          </button>
          <button
            type="button"
            onClick={() => {
              setNewOpenedChapter(String(currentChapterNum))
              setShowCreate(true)
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            新建伏笔
          </button>
        </div>
      </div>

      {/* Kanban Board */}
      <div className="flex-1 overflow-x-auto overflow-y-hidden p-5">
        {isLoading ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            正在加载伏笔看板…
          </div>
        ) : isError ? (
          <div className="rounded-lg border border-destructive/40 bg-card p-4 text-xs text-destructive">
            加载失败：{error instanceof Error ? error.message : '未知错误'}
          </div>
        ) : (
          <div className="grid h-full min-w-[980px] grid-cols-4 gap-4">
            {COLUMNS.map((col) => {
              const items = grouped[col.id]
              return (
                <div
                  key={col.id}
                  className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card/60"
                >
                  <div className="flex items-center justify-between border-b border-border bg-card px-3.5 py-2.5">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-xs font-semibold text-foreground">{col.title}</h2>
                        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${col.badgeClass}`}>
                          {items.length}
                        </span>
                      </div>
                      <p className="text-[10px] text-muted-foreground">{col.subtitle}</p>
                    </div>
                  </div>

                  <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
                    {items.length === 0 ? (
                      <div className="rounded-md border border-dashed border-border p-4 text-center text-[11px] text-muted-foreground">
                        暂无条目
                      </div>
                    ) : (
                      items.map((lp) => {
                        const opened = lp.opened_chapter ?? 1
                        const span = Math.max(0, currentChapterNum - opened)
                        const isOverdue =
                          !lp.archived &&
                          (lp.status === 'open' || lp.status === 'triggered') &&
                          span > 30

                        return (
                          <div
                            key={lp.id}
                            className={`rounded-md border bg-card p-3 shadow-sm transition-colors ${
                              isOverdue
                                ? 'border-amber-500/60 bg-amber-500/5'
                                : 'border-border'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-secondary-foreground">
                                  {lp.code}
                                </span>
                                {lp.pinned && (
                                  <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-300">
                                    <Pin className="h-2.5 w-2.5" /> 置顶
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busyId === lp.id}
                                  title={lp.pinned ? '取消置顶' : '置顶调回'}
                                  onClick={() =>
                                    handleArchivePin(lp, { pinned: !lp.pinned, archived: false })
                                  }
                                  className={`rounded p-1 hover:bg-accent ${
                                    lp.pinned ? 'text-amber-600' : 'text-muted-foreground'
                                  }`}
                                >
                                  <Pin className="h-3 w-3" />
                                </button>
                                {!lp.archived && (
                                  <button
                                    type="button"
                                    disabled={busyId === lp.id}
                                    title="归档"
                                    onClick={() => handleArchivePin(lp, { archived: true })}
                                    className="rounded p-1 text-muted-foreground hover:bg-accent"
                                  >
                                    <Archive className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <h3 className="mt-2 text-xs font-semibold text-foreground">
                              {lp.title}
                            </h3>
                            {lp.description && (
                              <p className="mt-1 line-clamp-3 text-[11px] leading-relaxed text-muted-foreground">
                                {lp.description}
                              </p>
                            )}

                            {isOverdue && (
                              <div className="mt-2 flex items-center gap-1 rounded bg-amber-500/15 px-2 py-1 text-[10px] font-medium text-amber-800 dark:text-amber-300">
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                已埋设 {span} 章未回收（&gt;30章预警）
                              </div>
                            )}

                            {/* Chapter link & quick status transition */}
                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2">
                              <button
                                type="button"
                                onClick={() => jumpToChapter(lp.opened_chapter)}
                                className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                              >
                                第 {opened} 章
                                {lp.closed_chapter ? ` → ${lp.closed_chapter} 章` : ''}
                                <ArrowRight className="h-2.5 w-2.5" />
                              </button>

                              <select
                                disabled={busyId === lp.id}
                                value={lp.status}
                                onChange={(e) =>
                                  handleStatusChange(
                                    lp,
                                    e.target.value as 'open' | 'triggered' | 'resolved' | 'abandoned'
                                  )
                                }
                                className="rounded border border-input bg-background px-1.5 py-0.5 text-[10px] text-foreground"
                              >
                                <option value="open">埋设中</option>
                                <option value="triggered">已触发</option>
                                <option value="resolved">已回收</option>
                                <option value="abandoned">已废弃</option>
                              </select>
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Create Loop Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-lg border border-border bg-card p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">新建伏笔</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded p-1 text-muted-foreground hover:bg-accent"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs text-muted-foreground">编号（可选，自动生成）</label>
                  <input
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder="LOOP-004"
                    className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted-foreground">埋设章节</label>
                  <input
                    type="number"
                    min={1}
                    value={newOpenedChapter}
                    onChange={(e) => setNewOpenedChapter(e.target.value)}
                    className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">伏笔标题 *</label>
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="例如：残碑缺字的真相"
                  className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">初始状态</label>
                <select
                  value={newStatus}
                  onChange={(e) =>
                    setNewStatus(e.target.value as 'open' | 'triggered' | 'resolved' | 'abandoned')
                  }
                  className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
                >
                  <option value="open">埋设中 (open)</option>
                  <option value="triggered">已触发 (triggered)</option>
                  <option value="resolved">已回收 (resolved)</option>
                  <option value="abandoned">已废弃 (abandoned)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">详情与回收提示</label>
                <textarea
                  rows={3}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="记录埋设线索、关联角色与计划回收节点…"
                  className="w-full resize-none rounded border border-input bg-background px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded border border-border px-3 py-1.5 text-xs hover:bg-accent"
              >
                取消
              </button>
              <button
                type="button"
                disabled={creating}
                onClick={handleCreateLoop}
                className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {creating ? '创建中…' : '创建伏笔'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 rounded-md border px-4 py-2 text-xs font-medium shadow-md ${
            toast.kind === 'ok'
              ? 'border-emerald-500/40 bg-card text-emerald-700 dark:text-emerald-300'
              : 'border-destructive/40 bg-card text-destructive'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  )
}
