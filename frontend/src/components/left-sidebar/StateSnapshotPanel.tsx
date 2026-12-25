import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Archive,
  ArchiveX,
  Bookmark,
  Check,
  CheckCircle2,
  Database,
  FolderOpen,
  Lock,
  Pencil,
  Pin,
  RefreshCw,
  RotateCcw,
  Unlock,
  X,
} from 'lucide-react'
import {
  getBookArchiveApi,
  updateEntityArchivePinApi,
  updateLoopArchivePinApi,
} from '@/api/archive'
import {
  getBookEntityLocksApi,
  toggleEntityLockApi,
} from '@/api/pending'
import { ApiConflictError, IS_MOCK_MODE } from '@/services/workflowClient'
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

const LOCK_TOOLTIP = '锁定后不可被归档或静默覆写，冲突仅进待确认'
const PLACEHOLDER_TOKENS = new Set([
  '暂无',
  '无',
  '待记录',
  '待补充',
  '暂无记录',
  '暂无在场角色',
  'n/a',
  'none',
])

function extractEntityTokens(rawValue: string): { tokens: string[]; hasDetails: boolean } {
  const trimmed = rawValue.trim()
  if (!trimmed || PLACEHOLDER_TOKENS.has(trimmed.toLowerCase())) {
    return { tokens: [], hasDetails: false }
  }
  const parts = trimmed
    .split(/[;；、,\n]+/)
    .map((p) => p.trim())
    .filter(Boolean)
  const seen = new Set<string>()
  const tokens: string[] = []
  let hasDetails = false
  for (const part of parts) {
    const colonIdx = part.search(/[:：（(]/)
    const id = (colonIdx >= 0 ? part.slice(0, colonIdx) : part).trim()
    if (colonIdx >= 0) {
      hasDetails = true
    }
    if (!id || id.length > 40 || PLACEHOLDER_TOKENS.has(id.toLowerCase())) continue
    if (seen.has(id)) continue
    seen.add(id)
    tokens.push(id)
  }
  return { tokens, hasDetails }
}

export function StateSnapshotPanel() {
  const factSnapshot = useStudioStore((s) => s.factSnapshot)
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const showToast = useStudioStore((s) => s.showToast)
  const queryClient = useQueryClient()
  const [showArchived, setShowArchived] = useState(false)
  const [busyArchiveKey, setBusyArchiveKey] = useState<string | null>(null)
  const [busyLockKey, setBusyLockKey] = useState<string | null>(null)
  const [latestBookVersionState, setLatestBookVersionState] = useState<{
    bookId: string
    version: number
  } | null>(null)
  const setLatestBookVersion = (version: number) => {
    if (activeBookId) {
      setLatestBookVersionState({ bookId: activeBookId, version })
    }
  }
  const latestBookVersion =
    latestBookVersionState?.bookId === activeBookId
      ? latestBookVersionState.version
      : null

  const { data: archiveState } = useQuery({
    queryKey: ['book-archive', activeBookId],
    queryFn: () => getBookArchiveApi(activeBookId),
    enabled: !IS_MOCK_MODE && Boolean(activeBookId),
  })

  const { data: entityLocksData } = useQuery({
    queryKey: ['book-entity-locks', activeBookId],
    queryFn: () => getBookEntityLocksApi(activeBookId),
    enabled: !IS_MOCK_MODE && Boolean(activeBookId),
  })

  const archivedEntityList = archiveState?.archived_entities ?? []
  const archivedEntitySet = new Set(archivedEntityList)
  const pinnedEntitySet = new Set(archiveState?.pinned_entities ?? [])
  const archivedLoopMap = new Map(
    (archiveState?.loops ?? []).map((l) => [l.code, l])
  )

  const lockedEntitiesMap = entityLocksData?.locked_entities ?? {}
  const lockedEntitySet = new Set<string>([
    ...Object.keys(lockedEntitiesMap),
    ...(archiveState?.locked_keys ?? []),
  ])
  const isEntityLocked = (entityId: string) =>
    lockedEntitySet.has(entityId) || lockedEntitySet.has(`entity:${entityId}`)

  const currentBookVersion = Math.max(
    entityLocksData?.book_version ?? 0,
    archiveState?.book_version ?? 0,
    latestBookVersion ?? 0,
    1
  )

  const lockedEntries = Object.entries(lockedEntitiesMap).filter(
    ([, meta]) => meta?.locked
  )

  const refreshBookGuards = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['book-entity-locks', activeBookId] }),
      queryClient.invalidateQueries({ queryKey: ['book-archive', activeBookId] }),
    ])
  }

  const handleToggleEntityLock = async (
    entityId: string,
    currentlyLocked: boolean,
    label?: string,
    dimension?: string
  ) => {
    if (!activeBookId) return
    if (IS_MOCK_MODE) {
      showToast('当前为本地 Mock 模式，连接后端后可持久化锁定状态', 'warning')
      return
    }
    setBusyLockKey(entityId)
    try {
      const res = await toggleEntityLockApi(
        activeBookId,
        entityId,
        currentBookVersion,
        {
          locked: !currentlyLocked,
          label: label || entityId,
          dimension,
        }
      )
      setLatestBookVersion(res.version)
      await refreshBookGuards()
      showToast(
        !currentlyLocked
          ? `已锁定「${label || entityId}」：不可被归档或静默覆写`
          : `已解锁「${label || entityId}」`,
        'success'
      )
    } catch (err) {
      if (err instanceof ApiConflictError) {
        await refreshBookGuards()
        showToast('书籍版本已更新（409），已刷新最新状态，请重试', 'warning')
      } else {
        showToast(
          `锁定切换失败：${err instanceof Error ? err.message : '未知错误'}`,
          'warning'
        )
      }
    } finally {
      setBusyLockKey(null)
    }
  }

  const handleArchiveEntity = async (entityId: string) => {
    if (!activeBookId || !archiveState) return
    if (isEntityLocked(entityId)) {
      showToast(`「${entityId}」已锁定，不可归档（请先解锁）`, 'warning')
      return
    }
    setBusyArchiveKey(`ent:${entityId}`)
    try {
      const res = await updateEntityArchivePinApi(activeBookId, entityId, currentBookVersion, {
        archived: true,
      })
      setLatestBookVersion(res.version)
      await refreshBookGuards()
      showToast(`已归档「${entityId}」（默认不注入写手）`, 'success')
    } catch (err) {
      if (err instanceof ApiConflictError) {
        await refreshBookGuards()
        showToast(
          err.message.includes('locked') || err.message.includes('锁定')
            ? `「${entityId}」已锁定，后端拒绝归档（409）`
            : '书籍版本已更新（409），已刷新最新状态，请重试',
          'warning'
        )
      } else {
        showToast(
          `归档失败：${err instanceof Error ? err.message : '未知错误'}`,
          'warning'
        )
      }
    } finally {
      setBusyArchiveKey(null)
    }
  }

  const handlePinEntity = async (entityId: string) => {
    if (!activeBookId || !archiveState) return
    setBusyArchiveKey(`ent:${entityId}`)
    try {
      const res = await updateEntityArchivePinApi(activeBookId, entityId, currentBookVersion, {
        pinned: true,
      })
      setLatestBookVersion(res.version)
      await refreshBookGuards()
      showToast(`已将「${entityId}」调回本卷参与上下文注入`, 'success')
    } catch (err) {
      if (err instanceof ApiConflictError) {
        await refreshBookGuards()
        showToast('书籍版本已更新（409），已刷新最新状态，请重试', 'warning')
      } else {
        showToast(
          `调回失败：${err instanceof Error ? err.message : '未知错误'}`,
          'warning'
        )
      }
    } finally {
      setBusyArchiveKey(null)
    }
  }

  const handlePinLoop = async (loopCode: string) => {
    if (!activeBookId) return
    const meta = archivedLoopMap.get(loopCode)
    if (!meta) return
    setBusyArchiveKey(`loop:${loopCode}`)
    try {
      await updateLoopArchivePinApi(activeBookId, meta.id, meta.version, {
        pinned: true,
      })
      await queryClient.invalidateQueries({ queryKey: ['book-archive', activeBookId] })
      showToast(`已将伏笔 ${loopCode} 调回本卷继续追踪`, 'success')
    } catch (err) {
      showToast(
        `调回失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusyArchiveKey(null)
    }
  }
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
          <div className="mb-2 space-y-1.5 px-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-[11px] text-muted-foreground">
                第 {factSnapshot.chapter_number} 章事实锚点
              </span>
              <div className="shrink-0">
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
            <div className="flex items-center justify-end gap-1.5">
              <button
                id="btn-toggle-show-archived-snapshot"
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors',
                  showArchived
                    ? 'border-stone-700 bg-stone-800 text-stone-50'
                    : 'border-border bg-background text-stone-600 hover:bg-muted'
                )}
                title="显示已归档条目并支持调回本卷"
              >
                <Archive className="h-2.5 w-2.5 shrink-0" />
                显示已归档
              </button>
              <button
                id="btn-resync-snapshot-from-prose"
                type="button"
                disabled={isResyncingSnapshot}
                onClick={() => void resyncActiveChapterSnapshot()}
                title="按当前最新正文重新提取 15 维快照并重建本章 RAG 向量切片"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-stone-700 hover:bg-muted disabled:opacity-50"
              >
                <RefreshCw className={cn('h-2.5 w-2.5 shrink-0', isResyncingSnapshot && 'animate-spin')} />
                {isResyncingSnapshot ? '重同步中…' : '按正文重同步'}
              </button>
            </div>
          </div>

          {lockedEntries.length > 0 && (
            <div
              id="locked-entities-strip"
              className="mb-2.5 rounded-md border border-amber-300/80 bg-amber-50/70 p-2"
            >
              <div className="mb-1.5 flex items-center gap-1 text-[10px] font-semibold text-amber-900">
                <Lock className="h-2.5 w-2.5 shrink-0" />
                已锁定核心卡（{lockedEntries.length}）
              </div>
              <div className="flex flex-wrap gap-1">
                {lockedEntries.map(([entityId, meta]) => {
                  const display = meta.label || entityId
                  return (
                    <button
                      key={entityId}
                      type="button"
                      disabled={busyLockKey === entityId}
                      onClick={() =>
                        void handleToggleEntityLock(
                          entityId,
                          true,
                          display,
                          meta.dimension
                        )
                      }
                      title={`${LOCK_TOOLTIP}（点击解锁）`}
                      className="inline-flex max-w-full items-center gap-1 rounded border border-amber-300 bg-white/90 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-50"
                    >
                      <Lock className="h-2.5 w-2.5 shrink-0 text-amber-600" />
                      <span className="truncate">{display}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {showArchived && archivedEntityList.length > 0 && (
            <div className="mb-2.5 rounded-md border border-dashed border-stone-300 bg-muted/40 p-2">
              <div className="mb-1.5 text-[10px] font-medium text-stone-600">
                已归档实体（默认不注入写手，{archivedEntityList.length} 项）
              </div>
              <div className="space-y-1">
                {archivedEntityList.map((entityId) => {
                  const locked = isEntityLocked(entityId)
                  return (
                    <div
                      key={entityId}
                      className="flex items-center justify-between gap-2 rounded bg-background/80 px-2 py-1 text-[11px] text-stone-500"
                    >
                      <span className="truncate line-through decoration-stone-300">
                        {entityId}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={busyLockKey === entityId}
                          onClick={() => void handleToggleEntityLock(entityId, locked, entityId)}
                          title={LOCK_TOOLTIP}
                          className={cn(
                            'inline-flex items-center gap-0.5 rounded border px-1 py-0.5 text-[10px] font-medium transition-colors disabled:opacity-50',
                            locked
                              ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                              : 'border-border bg-background text-stone-500 hover:bg-muted hover:text-stone-800'
                          )}
                        >
                          {locked ? (
                            <Lock className="h-2.5 w-2.5" />
                          ) : (
                            <Unlock className="h-2.5 w-2.5" />
                          )}
                          {locked ? '已锁' : '锁定'}
                        </button>
                        <button
                          type="button"
                          disabled={busyArchiveKey === `ent:${entityId}`}
                          onClick={() => void handlePinEntity(entityId)}
                          className="inline-flex shrink-0 items-center gap-0.5 rounded border border-teal-300 bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-800 hover:bg-teal-100"
                        >
                          <Pin className="h-2.5 w-2.5" />
                          调回本卷
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {showArchived && pinnedEntitySet.size > 0 && (
            <div className="mb-2 text-[10px] text-teal-700">
              已显式调回本卷：{Array.from(pinnedEntitySet).join('、')}
            </div>
          )}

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
                        ) : dim.key === 'present_characters' ? (
                          (() => {
                            const { tokens, hasDetails } = extractEntityTokens(dim.value)
                            if (tokens.length === 0) {
                              return (
                                <div className="mt-0.5 text-[11.5px] leading-snug text-stone-800">
                                  {dim.value}
                                </div>
                              )
                            }
                            return (
                              <div className="mt-1 space-y-1.5">
                                <div className="flex flex-wrap gap-1">
                                  {tokens.map((entityId) => {
                                    const locked = isEntityLocked(entityId)
                                    const archived = archivedEntitySet.has(entityId)
                                    const isLockBusy = busyLockKey === entityId
                                    const isArchiveBusy = busyArchiveKey === `ent:${entityId}`
                                    return (
                                      <div
                                        key={entityId}
                                        className={cn(
                                          'inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[11px] transition-colors',
                                          locked
                                            ? 'border-amber-300 bg-amber-50/80 text-amber-950'
                                            : archived
                                              ? 'border-dashed border-stone-300 bg-muted/50 text-stone-400'
                                              : 'border-border bg-card text-stone-800'
                                        )}
                                      >
                                        <span
                                          className={cn(
                                            'max-w-[120px] truncate font-medium',
                                            archived && 'line-through decoration-stone-300'
                                          )}
                                        >
                                          {entityId}
                                        </span>
                                        <button
                                          id={`btn-lock-entity-${entityId}`}
                                          type="button"
                                          disabled={isLockBusy}
                                          onClick={() =>
                                            void handleToggleEntityLock(
                                              entityId,
                                              locked,
                                              entityId,
                                              dim.key
                                            )
                                          }
                                          title={LOCK_TOOLTIP}
                                          aria-label={locked ? `解锁 ${entityId}` : `锁定 ${entityId}`}
                                          className={cn(
                                            'ml-0.5 inline-flex items-center rounded p-0.5 transition-colors disabled:opacity-50',
                                            locked
                                              ? 'text-amber-700 hover:bg-amber-200/60'
                                              : 'text-stone-400 hover:bg-muted hover:text-stone-700'
                                          )}
                                        >
                                          {locked ? (
                                            <Lock className="h-2.5 w-2.5" />
                                          ) : (
                                            <Unlock className="h-2.5 w-2.5" />
                                          )}
                                        </button>
                                        {archived ? (
                                          <button
                                            type="button"
                                            disabled={isArchiveBusy || IS_MOCK_MODE}
                                            onClick={() => void handlePinEntity(entityId)}
                                            title="已归档，点击调回本卷"
                                            aria-label={`调回 ${entityId}`}
                                            className="inline-flex items-center rounded p-0.5 text-teal-700 hover:bg-teal-100 disabled:opacity-50"
                                          >
                                            <Pin className="h-2.5 w-2.5" />
                                          </button>
                                        ) : (
                                          !IS_MOCK_MODE && (
                                            <button
                                              type="button"
                                              disabled={locked || isArchiveBusy}
                                              onClick={() => void handleArchiveEntity(entityId)}
                                              title={
                                                locked
                                                  ? '已锁定，不可归档（请先解锁）'
                                                  : '归档该实体（默认不注入写手）'
                                              }
                                              aria-label={
                                                locked
                                                  ? `${entityId} 已锁定不可归档`
                                                  : `归档 ${entityId}`
                                              }
                                              className={cn(
                                                'inline-flex items-center rounded p-0.5 transition-colors',
                                                locked
                                                  ? 'cursor-not-allowed text-stone-300'
                                                  : 'text-stone-400 hover:bg-muted hover:text-stone-700 disabled:opacity-50'
                                              )}
                                            >
                                              <Archive className="h-2.5 w-2.5" />
                                            </button>
                                          )
                                        )}
                                      </div>
                                    )
                                  })}
                                </div>
                                {hasDetails && (
                                  <div className="text-[11px] leading-snug text-stone-600">
                                    {dim.value}
                                  </div>
                                )}
                              </div>
                            )
                          })()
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
          <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
            <span className="text-[10.5px] text-muted-foreground">
              共 {openLoops.length} 条伏笔
            </span>
            <button
              id="btn-toggle-show-archived-loops"
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className={cn(
                'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors',
                showArchived
                  ? 'border-stone-700 bg-stone-800 text-stone-50'
                  : 'border-border bg-background text-stone-600 hover:bg-muted'
              )}
            >
              <Archive className="h-2.5 w-2.5" />
              显示已归档
            </button>
          </div>
          <div className="space-y-2">
            {openLoops
              .filter((loop) => {
                const meta = archivedLoopMap.get(loop.id)
                if (!meta?.archived) return true
                return showArchived
              })
              .map((loop) => {
              const distance = Math.max(
                1,
                factSnapshot.chapter_number - loop.planted_chapter
              )
              const meta = archivedLoopMap.get(loop.id)
              const isLoopArchived = Boolean(meta?.archived)
              const isLoopPinned = Boolean(meta?.pinned)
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
                    isLoopArchived
                      ? 'border-dashed border-stone-300 bg-muted/40 opacity-65'
                      : isResolved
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
                      {isLoopArchived && (
                        <>
                          <Badge variant="muted" className="text-[10px]">
                            已归档
                          </Badge>
                          <button
                            type="button"
                            disabled={busyArchiveKey === `loop:${loop.id}`}
                            onClick={() => void handlePinLoop(loop.id)}
                            className="inline-flex items-center gap-0.5 rounded border border-teal-300 bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-800 hover:bg-teal-100"
                          >
                            <Pin className="h-2.5 w-2.5" />
                            调回本卷
                          </button>
                        </>
                      )}
                      {isLoopPinned && (
                        <Badge variant="teal" className="text-[10px]">
                          <Pin className="h-2.5 w-2.5" />
                          已调回
                        </Badge>
                      )}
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
