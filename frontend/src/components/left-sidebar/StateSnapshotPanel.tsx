import { useState } from 'react'
import {
  AlertTriangle,
  ArchiveX,
  Bookmark,
  Check,
  CheckCircle2,
  Database,
  FolderOpen,
  Pencil,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useStudioStore } from '@/store/useStudioStore'
import type { SnapshotDimensionItem } from '@/types/studio'
import { cn } from '@/lib/utils'
import { LoreImportPanel } from './LoreImportPanel'

const GROUP_META: Record<SnapshotDimensionItem['group'], string> = {
  scene: '场景与承接 (01–05)',
  character: '角色与持有物 (06–10)',
  world: '阵营与世界红线 (11–15)',
}

export function StateSnapshotPanel() {
  const factSnapshot = useStudioStore((s) => s.factSnapshot)
  const openLoops = useStudioStore((s) => s.openLoops)
  const loreDocuments = useStudioStore((s) => s.loreDocuments)
  const reconcileFactSnapshot = useStudioStore((s) => s.reconcileFactSnapshot)
  const resyncActiveChapterSnapshot = useStudioStore((s) => s.resyncActiveChapterSnapshot)
  const isResyncingSnapshot = useStudioStore((s) => s.isResyncingSnapshot)
  const updateSnapshotDimension = useStudioStore((s) => s.updateSnapshotDimension)
  const updateOpenLoopItem = useStudioStore((s) => s.updateOpenLoopItem)

  const [editingDimKey, setEditingDimKey] = useState<string | null>(null)
  const [editingDimValue, setEditingDimValue] = useState('')

  const [editingLoopId, setEditingLoopId] = useState<string | null>(null)
  const [editingLoopSummary, setEditingLoopSummary] = useState('')
  const [editingLoopHint, setEditingLoopHint] = useState('')

  const activeLoopsCount = openLoops.filter(
    (l) => l.status === 'open' || l.status === 'triggered'
  ).length

  const groupedDimensions = (['scene', 'character', 'world'] as const).map(
    (group) => ({
      group,
      title: GROUP_META[group],
      items: factSnapshot.dimensions.filter((d) => d.group === group),
    })
  )

  const startEditDim = (dim: SnapshotDimensionItem) => {
    setEditingDimKey(dim.key)
    setEditingDimValue(dim.value)
  }

  const saveEditDim = () => {
    if (editingDimKey && editingDimValue.trim()) {
      updateSnapshotDimension(editingDimKey, editingDimValue)
    }
    setEditingDimKey(null)
  }

  const startEditLoop = (loop: (typeof openLoops)[number]) => {
    setEditingLoopId(loop.id)
    setEditingLoopSummary(loop.summary)
    setEditingLoopHint(loop.target_hint)
  }

  const saveEditLoop = () => {
    if (editingLoopId && editingLoopSummary.trim()) {
      updateOpenLoopItem(editingLoopId, {
        summary: editingLoopSummary,
        target_hint: editingLoopHint,
      })
    }
    setEditingLoopId(null)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-card">
      {/* 历史改写保护：is_dirty=true 醒目黄色预警横幅 */}
      {factSnapshot.is_dirty && (
        <div
          id="dirty-snapshot-banner"
          role="alert"
          className="mx-3 mt-3 shrink-0 rounded-lg border border-amber-400/90 bg-amber-50 px-3 py-2.5 shadow-sm"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-amber-950">
                  前文已改，需校对快照
                </p>
                <span className="rounded bg-amber-200/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-900">
                  is_dirty=true
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-amber-900/90">
                {factSnapshot.dirty_reason ??
                  '前序已发布章节发生修改，本章 15 维状态快照可能已滞后，请先校对同步。'}
              </p>
              <div className="mt-2 flex items-center justify-between">
                <span className="font-mono text-[10px] text-amber-700">
                  Snapshot v{factSnapshot.version}
                </span>
                <Button
                  id="btn-reconcile-snapshot"
                  variant="amber"
                  size="sm"
                  onClick={reconcileFactSnapshot}
                  className="h-6 px-2 text-[11px]"
                >
                  <RefreshCw className="h-3 w-3" />
                  校对并同步快照
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 15维状态快照 / 未闭合伏笔 / 参考设定资料库 Tabs */}
      <Tabs defaultValue="snapshot" className="flex min-h-0 flex-1 flex-col px-3 pt-3">
        <TabsList className="grid w-full shrink-0 grid-cols-3">
          <TabsTrigger value="snapshot" className="px-1.5 text-[11px]">
            <Database className="h-3 w-3" />
            15维快照
          </TabsTrigger>
          <TabsTrigger value="loops" className="px-1.5 text-[11px]">
            <Bookmark className="h-3 w-3" />
            伏笔
            <span className="rounded bg-stone-200/80 px-1 font-mono text-[10px] text-stone-700">
              {activeLoopsCount}
            </span>
          </TabsTrigger>
          <TabsTrigger
            id="tab-lore-library"
            value="lore"
            className="px-1.5 text-[11px]"
          >
            <FolderOpen className="h-3 w-3" />
            资料库
            <span className="rounded bg-stone-200/80 px-1 font-mono text-[10px] text-stone-700">
              {loreDocuments.length}
            </span>
          </TabsTrigger>
        </TabsList>

        <TabsContent
          value="snapshot"
          className="mt-2.5 flex-1 overflow-y-auto pb-4 pr-0.5"
        >
          <div className="mb-2 flex items-center justify-between gap-1.5 px-0.5">
            <span className="text-[11px] text-muted-foreground">
              第 {factSnapshot.chapter_number} 章事实锚点
            </span>
            <div className="flex items-center gap-1.5">
              <button
                id="btn-resync-snapshot-from-prose"
                type="button"
                disabled={isResyncingSnapshot}
                onClick={() => void resyncActiveChapterSnapshot()}
                title="按当前最新正文重新提取 15 维快照并重建本章 RAG 向量切片"
                className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-stone-700 hover:bg-muted disabled:opacity-50"
              >
                <RefreshCw className={cn('h-2.5 w-2.5', isResyncingSnapshot && 'animate-spin')} />
                {isResyncingSnapshot ? '重同步中…' : '按正文重同步'}
              </button>
              {factSnapshot.is_dirty ? (
                <Badge variant="amber">待校对</Badge>
              ) : (
                <Badge variant="teal">
                  <CheckCircle2 className="h-3 w-3" />
                  v{factSnapshot.version}
                </Badge>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {groupedDimensions.map((section) => (
              <div key={section.group}>
                <div className="mb-1.5 px-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {section.title}
                </div>
                <div className="space-y-1.5">
                  {section.items.map((dim) => {
                    const isEditing = editingDimKey === dim.key
                    return (
                      <div
                        key={dim.key}
                        className="group rounded-md border border-border/70 bg-background/70 px-2.5 py-2 transition-colors hover:border-stone-300"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-medium text-muted-foreground">
                            {dim.label}
                          </span>
                          {!isEditing && (
                            <button
                              id={`btn-edit-dim-${dim.key}`}
                              type="button"
                              onClick={() => startEditDim(dim)}
                              title="内联微调该状态维度（触发 patchSnapshot）"
                              className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100 focus:opacity-100"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          )}
                        </div>

                        {isEditing ? (
                          <div className="mt-1 space-y-1.5">
                            <textarea
                              id={`input-dim-${dim.key}`}
                              value={editingDimValue}
                              onChange={(e) => setEditingDimValue(e.target.value)}
                              rows={2}
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                                  saveEditDim()
                                } else if (e.key === 'Escape') {
                                  setEditingDimKey(null)
                                }
                              }}
                              className="w-full resize-none rounded border border-input bg-card px-2 py-1 text-[11.5px] leading-snug text-stone-900 focus:outline-none focus:ring-2 focus:ring-ring/40"
                            />
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-[10.5px]"
                                onClick={() => setEditingDimKey(null)}
                              >
                                <X className="h-3 w-3" />
                                取消
                              </Button>
                              <Button
                                id={`btn-save-dim-${dim.key}`}
                                type="button"
                                variant="teal"
                                size="sm"
                                className="h-6 px-2 text-[10.5px]"
                                onClick={saveEditDim}
                              >
                                <Check className="h-3 w-3" />
                                保存
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="mt-0.5 text-[11.5px] leading-snug text-stone-800">
                            {dim.value}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </TabsContent>

        <TabsContent
          value="loops"
          className="mt-2.5 flex-1 overflow-y-auto pb-4 pr-0.5"
        >
          <div className="space-y-2">
            {openLoops.map((loop) => {
              const distance = Math.max(
                1,
                factSnapshot.chapter_number - loop.planted_chapter
              )
              const isResolved = loop.status === 'resolved'
              const isAbandoned = loop.status === 'abandoned'
              const isClosed = isResolved || isAbandoned
              const isEditing = editingLoopId === loop.id

              return (
                <div
                  key={loop.id}
                  id={`open-loop-card-${loop.id}`}
                  className={cn(
                    'rounded-lg border p-2.5 transition-all',
                    isResolved
                      ? 'border-teal-200/90 bg-teal-50/40'
                      : isAbandoned
                        ? 'border-border/60 bg-muted/50 opacity-75'
                        : 'border-border/80 bg-background/80'
                  )}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-mono text-[10px] font-semibold text-stone-600">
                      {loop.id}
                    </span>
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      <Badge variant="muted" className="font-mono text-[10px]">
                        第{loop.planted_chapter}章 · 跨{distance}章
                      </Badge>
                      {isResolved && (
                        <Badge variant="teal" className="text-[10px]">
                          已回收
                        </Badge>
                      )}
                      {isAbandoned && (
                        <Badge variant="muted" className="text-[10px]">
                          已废弃
                        </Badge>
                      )}
                      {!isClosed && loop.urgency === 'high' && (
                        <Badge variant="amber" className="text-[10px]">
                          本章呼应
                        </Badge>
                      )}
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="mt-2 space-y-1.5">
                      <textarea
                        value={editingLoopSummary}
                        onChange={(e) => setEditingLoopSummary(e.target.value)}
                        rows={3}
                        className="w-full resize-none rounded border border-input bg-card px-2 py-1 text-[11.5px] leading-relaxed text-stone-900 focus:outline-none focus:ring-2 focus:ring-ring/40"
                      />
                      <input
                        type="text"
                        value={editingLoopHint}
                        onChange={(e) => setEditingLoopHint(e.target.value)}
                        placeholder="回收提示"
                        className="h-7 w-full rounded border border-input bg-card px-2 text-[11px] text-stone-800 focus:outline-none focus:ring-2 focus:ring-ring/40"
                      />
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-[10.5px]"
                          onClick={() => setEditingLoopId(null)}
                        >
                          取消
                        </Button>
                        <Button
                          type="button"
                          variant="teal"
                          size="sm"
                          className="h-6 px-2 text-[10.5px]"
                          onClick={saveEditLoop}
                        >
                          <Check className="h-3 w-3" />
                          保存修改
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p
                        className={cn(
                          'mt-1.5 text-[11.5px] leading-relaxed text-stone-800',
                          isAbandoned && 'line-through text-muted-foreground'
                        )}
                      >
                        {loop.summary}
                      </p>
                      <p className="mt-1.5 border-t border-border/60 pt-1.5 text-[10.5px] text-teal-800">
                        {isResolved && loop.closed_chapter
                          ? `已于第 ${loop.closed_chapter} 章完成闭环回收`
                          : `回收提示：${loop.target_hint}`}
                      </p>

                      {/* 手动校对与状态标记操作栏 */}
                      <div className="mt-2 flex flex-wrap items-center justify-end gap-1 border-t border-border/50 pt-2">
                        <button
                          type="button"
                          onClick={() => startEditLoop(loop)}
                          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10.5px] text-stone-600 hover:bg-muted hover:text-stone-900"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                          微调
                        </button>

                        {!isClosed ? (
                          <>
                            <button
                              id={`btn-resolve-${loop.id}`}
                              type="button"
                              onClick={() =>
                                updateOpenLoopItem(loop.id, { status: 'resolved' })
                              }
                              className="inline-flex items-center gap-0.5 rounded bg-teal-50 px-1.5 py-0.5 text-[10.5px] font-medium text-teal-800 hover:bg-teal-100"
                            >
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              标记已回收
                            </button>
                            <button
                              id={`btn-abandon-${loop.id}`}
                              type="button"
                              onClick={() =>
                                updateOpenLoopItem(loop.id, { status: 'abandoned' })
                              }
                              className="inline-flex items-center gap-0.5 rounded bg-stone-100 px-1.5 py-0.5 text-[10.5px] text-stone-600 hover:bg-stone-200 hover:text-stone-900"
                            >
                              <ArchiveX className="h-2.5 w-2.5" />
                              标记已废弃
                            </button>
                          </>
                        ) : (
                          <button
                            id={`btn-reopen-${loop.id}`}
                            type="button"
                            onClick={() =>
                              updateOpenLoopItem(loop.id, { status: 'open' })
                            }
                            className="inline-flex items-center gap-0.5 rounded bg-stone-100 px-1.5 py-0.5 text-[10.5px] text-stone-700 hover:bg-stone-200"
                          >
                            <RotateCcw className="h-2.5 w-2.5" />
                            重新追踪
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </TabsContent>

        <TabsContent
          value="lore"
          className="mt-2.5 flex-1 overflow-y-auto pb-4 pr-0.5"
        >
          <LoreImportPanel />
        </TabsContent>
      </Tabs>
    </div>
  )
}
