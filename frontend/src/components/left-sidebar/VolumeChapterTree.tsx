import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  FileEdit,
  FileText,
  History,
  PenLine,
  Plus,
} from 'lucide-react'
import {
  getBookArchiveApi,
  toggleVolumeArchiveApi,
} from '@/api/archive'
import { IS_MOCK_MODE } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

export function VolumeChapterTree() {
  const volumes = useStudioStore((s) => s.volumes)
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const activeChapterId = useStudioStore((s) => s.activeChapterId)
  const selectChapter = useStudioStore((s) => s.selectChapter)
  const createNextChapter = useStudioStore((s) => s.createNextChapter)
  const renameChapter = useStudioStore((s) => s.renameChapter)
  const showToast = useStudioStore((s) => s.showToast)
  const simulateHistoricalChapterEdit = useStudioStore(
    (s) => s.simulateHistoricalChapterEdit
  )
  const queryClient = useQueryClient()

  const { data: archiveState } = useQuery({
    queryKey: ['book-archive', activeBookId],
    queryFn: () => getBookArchiveApi(activeBookId),
    enabled: !IS_MOCK_MODE && Boolean(activeBookId),
  })

  const [collapsedVols, setCollapsedVols] = useState<Record<string, boolean>>({})
  const [busyVolId, setBusyVolId] = useState<string | null>(null)
  const [editingChapterId, setEditingChapterId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')

  const findArchiveMeta = (volId: string, volOrder: number) =>
    archiveState?.volumes.find((v) => v.id === volId || v.volume_num === volOrder)

  const handleToggleArchive = async (
    volMeta: { id: string; title: string; version: number; archived: boolean }
  ) => {
    if (!activeBookId) return
    setBusyVolId(volMeta.id)
    try {
      const nextArchived = !volMeta.archived
      await toggleVolumeArchiveApi(
        activeBookId,
        volMeta.id,
        volMeta.version,
        nextArchived
      )
      await queryClient.invalidateQueries({
        queryKey: ['book-archive', activeBookId],
      })
      showToast(
        nextArchived
          ? `已归档《${volMeta.title}》：默认不再注入写手与 RAG（locked 核心卡始终保留）`
          : `已取消归档《${volMeta.title}》：已恢复参与上下文与 RAG 检索`,
        'success'
      )
    } catch (err) {
      showToast(
        `切换归档状态失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusyVolId(null)
    }
  }

  const toggleVolume = (volId: string, currentCollapsed: boolean) => {
    setCollapsedVols((prev) => ({ ...prev, [volId]: !currentCollapsed }))
  }

  const formatChapterLabel = (num: number, title: string) => {
    const t = (title || '').trim()
    if (!t || t === `第${num}章` || t === `第 ${num} 章`) {
      return `第${num}章`
    }
    const stripped = t.replace(new RegExp(`^第\\s*${num}\\s*章[\\s·:：\\-—]*`), '').trim()
    return stripped ? `第${num}章 ${stripped}` : `第${num}章`
  }

  const startRename = (chapterId: string, num: number, currentTitle: string) => {
    const stripped = (currentTitle || '')
      .trim()
      .replace(new RegExp(`^第\\s*${num}\\s*章[\\s·:：\\-—]*`), '')
      .trim()
    setEditingChapterId(chapterId)
    setEditingTitle(stripped || currentTitle || '')
  }

  const commitRename = (chapterId: string) => {
    const next = editingTitle.trim()
    setEditingChapterId(null)
    if (next) {
      void renameChapter(chapterId, next)
    }
  }

  return (
    <div className="flex flex-col border-b bg-card">
      <div className="flex items-center justify-between px-3.5 py-2.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          卷 / 章目录
        </span>
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] text-muted-foreground">
            {volumes.reduce((sum, v) => sum + v.chapters.length, 0)} 章
          </span>
          <button
            id="btn-create-next-chapter"
            type="button"
            onClick={() => void createNextChapter()}
            title="新建下一章"
            className="inline-flex items-center gap-0.5 rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-medium text-stone-700 hover:bg-stone-200"
          >
            <Plus className="h-2.5 w-2.5" />
            新章
          </button>
        </div>
      </div>

      <div className="max-h-[210px] overflow-y-auto px-2 pb-2.5">
        {volumes.every((v) => v.chapters.length === 0) ? (
          <div className="mx-1 rounded-lg border border-dashed border-stone-300 bg-background/60 p-3 text-center">
            <p className="text-[11px] text-muted-foreground">
              当前作品暂无章节，先创建第 1 章即可开始写作。
            </p>
            <button
              id="btn-empty-create-chapter-1"
              type="button"
              onClick={() => void createNextChapter()}
              className="mt-2 inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-teal-800"
            >
              <Plus className="h-3 w-3" />
              创建第 1 章
            </button>
          </div>
        ) : (
          volumes.map((vol) => {
          const archiveMeta = findArchiveMeta(vol.id, vol.order)
          const isArchived = Boolean(archiveMeta?.archived)
          // Archived volumes default to collapsed unless the author explicitly expands them.
          const isCollapsed =
            collapsedVols[vol.id] !== undefined
              ? Boolean(collapsedVols[vol.id])
              : isArchived
          return (
            <div key={vol.id} className="mb-1">
              <div className="group flex items-center justify-between gap-1 rounded-md px-1.5 py-1 hover:bg-muted/80">
                <button
                  type="button"
                  onClick={() => toggleVolume(vol.id, isCollapsed)}
                  className={cn(
                    'flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-medium',
                    isArchived ? 'text-stone-400' : 'text-stone-700'
                  )}
                >
                  {isCollapsed ? (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <span className="truncate">{vol.title}</span>
                  {isArchived && (
                    <span className="shrink-0 rounded bg-stone-200 px-1 py-0.5 text-[9.5px] font-medium text-stone-600">
                      已归档
                    </span>
                  )}
                </button>
                {archiveMeta && (
                  <button
                    id={`btn-toggle-archive-vol-${archiveMeta.volume_num}`}
                    type="button"
                    disabled={busyVolId === archiveMeta.id}
                    onClick={(e) => {
                      e.stopPropagation()
                      void handleToggleArchive(archiveMeta)
                    }}
                    title={
                      isArchived
                        ? '取消归档该卷（恢复默认上下文/RAG注入）'
                        : '归档该卷（默认不再注入写手与 RAG，数据完整保留）'
                    }
                    className="inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-stone-500 opacity-0 transition-opacity hover:bg-stone-200/80 hover:text-stone-900 group-hover:opacity-100 focus:opacity-100"
                  >
                    {isArchived ? (
                      <>
                        <ArchiveRestore className="h-3 w-3" />
                        取消归档
                      </>
                    ) : (
                      <>
                        <Archive className="h-3 w-3" />
                        归档
                      </>
                    )}
                  </button>
                )}
              </div>

              {!isCollapsed && (
                <div className="mt-0.5 space-y-0.5 pl-3">
                  {vol.chapters.map((ch) => {
                    const isActive = ch.id === activeChapterId
                    return (
                      <div
                        key={ch.id}
                        className={cn(
                          'group flex items-center justify-between gap-1 rounded-md px-2 py-1.5 text-xs transition-colors',
                          isActive
                            ? 'bg-stone-900 text-stone-50'
                            : 'text-stone-700 hover:bg-muted/80'
                        )}
                      >
                        {editingChapterId === ch.id ? (
                          <div className="flex min-w-0 flex-1 items-center gap-1">
                            <span className="shrink-0 text-[11px] opacity-75">
                              第{ch.number}章
                            </span>
                            <input
                              type="text"
                              value={editingTitle}
                              autoFocus
                              onChange={(e) => setEditingTitle(e.target.value)}
                              onBlur={() => commitRename(ch.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  commitRename(ch.id)
                                } else if (e.key === 'Escape') {
                                  setEditingChapterId(null)
                                }
                              }}
                              onClick={(e) => e.stopPropagation()}
                              className="h-5 min-w-0 flex-1 rounded border border-teal-500 bg-white px-1.5 text-xs text-stone-900 focus:outline-none"
                              placeholder="输入4-8字章名"
                            />
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => selectChapter(ch.id)}
                            onDoubleClick={(e) => {
                              e.stopPropagation()
                              startRename(ch.id, ch.number, ch.title)
                            }}
                            title="单击切换章节，双击内联改名"
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          >
                            {ch.status === 'writing' ? (
                              <PenLine
                                className={cn(
                                  'h-3.5 w-3.5 shrink-0',
                                  isActive ? 'text-amber-300' : 'text-amber-600'
                                )}
                              />
                            ) : (
                              <FileText
                                className={cn(
                                  'h-3.5 w-3.5 shrink-0',
                                  isActive ? 'text-stone-300' : 'text-stone-400'
                                )}
                              />
                            )}
                            <span className="truncate">
                              {formatChapterLabel(ch.number, ch.title)}
                            </span>
                            {ch.is_dirty && (
                              <span
                                title="前文已修订，本章快照待校对"
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                              />
                            )}
                          </button>
                        )}

                        <div className="flex shrink-0 items-center gap-1">
                          {ch.status === 'published' && (
                            <button
                              type="button"
                              title="模拟改写已发布历史章节（将后续快照 is_dirty 置为 true）"
                              onClick={(e) => {
                                e.stopPropagation()
                                simulateHistoricalChapterEdit(ch.id)
                              }}
                              className={cn(
                                'hidden items-center gap-0.5 rounded px-1 py-0.5 text-[10px] transition-colors group-hover:inline-flex',
                                isActive
                                  ? 'bg-stone-700 text-amber-200 hover:bg-stone-600'
                                  : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                              )}
                            >
                              <History className="h-2.5 w-2.5" />
                              改写
                            </button>
                          )}
                          <span
                            className={cn(
                              'font-mono text-[10px]',
                              isActive ? 'text-stone-300' : 'text-muted-foreground'
                            )}
                          >
                            {ch.status === 'writing' && ch.word_count === 0 ? (
                              <FileEdit className="inline h-3 w-3 text-amber-400" />
                            ) : (
                              `${(ch.word_count / 1000).toFixed(1)}k`
                            )}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })
        )}
      </div>
    </div>
  )
}
