import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Anchor,
  ArrowDown,
  ArrowUp,
  BookMarked,
  CheckCircle2,
  ChevronRight,
  Flame,
  GitBranch,
  GripVertical,
  Layers,
  Link2,
  ListTree,
  Play,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import {
  batchDeleteOutlineChapters,
  batchGenerateVolumeBeats,
  calibrateOutlineBySnapshots,
  deleteOutlineChapter,
  extendOutlineChapters,
  generateBookOutlineL1,
  generateVolumesL2,
  getOutlineTree,
  renderBeatsToOutlineText,
  runOutlineCheckpoint,
  switchBookBranchMode,
  updateChapterBeats,
  type BranchMode,
  type CalibrateOutlineResponse,
  type ChapterBeat,
  type CheckpointReportResponse,
  type OutlineBookModule,
  type OutlineChapterL3,
  type OutlineTreeResponse,
  type SwitchBranchResponse,
} from '@/api/prewriting'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { IS_MOCK_MODE } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

type ActiveNode =
  | { level: 'L1' }
  | { level: 'L2'; volumeNum?: number }
  | { level: 'L3'; chapterNum: number }

const ROLE_BADGE_MAP: Record<string, { variant: 'teal' | 'amber' | 'danger' | 'outline' | 'secondary' }> = {
  protagonist: { variant: 'teal' },
  ally: { variant: 'secondary' },
  stage_antagonist: { variant: 'amber' },
  final_boss: { variant: 'danger' },
  mentor: { variant: 'outline' },
}

export function OutlineStudioDrawer() {
  const isOpen = useStudioStore((s) => s.isOutlineDrawerOpen)
  const closeDrawer = useStudioStore((s) => s.closeOutlineDrawer)
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const worldBible = useStudioStore((s) => s.worldBible)
  const studioVolumes = useStudioStore((s) => s.volumes)
  const activeBranchMode = useStudioStore((s) => s.activeBranchMode)
  const setActiveBranchMode = useStudioStore((s) => s.setActiveBranchMode)
  const injectBeatsToWaitConfirm = useStudioStore((s) => s.injectBeatsToWaitConfirm)
  const showToast = useStudioStore((s) => s.showToast)

  const [tree, setTree] = useState<OutlineTreeResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [activeNode, setActiveNode] = useState<ActiveNode>({ level: 'L1' })

  // 操作态与横幅反馈
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [branchNotice, setBranchNotice] = useState<SwitchBranchResponse | null>(null)
  const [calibrateNotice, setCalibrateNotice] = useState<CalibrateOutlineResponse | null>(null)
  const [checkpointNotice, setCheckpointNotice] = useState<CheckpointReportResponse | null>(null)

  // L1 本地可编辑 Markdown 缓存
  const [l1MainlineDraft, setL1MainlineDraft] = useState('')
  const [l1PowerDraft, setL1PowerDraft] = useState('')

  // L2 生成参数
  const [volumeCountInput, setVolumeCountInput] = useState(3)
  const [chaptersPerVolInput, setChaptersPerVolInput] = useState(30)

  // L3 节拍编辑与拖拽状态
  const [editingBeats, setEditingBeats] = useState<ChapterBeat[]>([])
  const [editingTitle, setEditingTitle] = useState('')
  const [beatsDirty, setBeatsDirty] = useState(false)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)

  const loadTree = async () => {
    if (!activeBookId) return
    setLoading(true)
    try {
      const data = await getOutlineTree(activeBookId)
      setTree(data)
      setActiveBranchMode(data.branch_mode)
      setL1MainlineDraft(data.book_outline.mainline_md)
      setL1PowerDraft(data.book_outline.power_system_md)
    } catch (err) {
      showToast(
        `加载三级大纲树失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!isOpen || !activeBookId) return
    setBranchNotice(null)
    setCalibrateNotice(null)
    void loadTree()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeBookId])

  const selectedChapter = useMemo<OutlineChapterL3 | null>(() => {
    if (!tree || activeNode.level !== 'L3') return null
    return tree.chapters.find((c) => c.chapter_num === activeNode.chapterNum) ?? null
  }, [tree, activeNode])

  useEffect(() => {
    if (selectedChapter) {
      setEditingBeats(selectedChapter.beats.map((b) => ({ ...b })))
      setEditingTitle(selectedChapter.title)
      setBeatsDirty(false)
    }
  }, [selectedChapter])

  // 判断 A 分支是否已锚定黄金三章
  const hasGoldChaptersContent = useMemo(() => {
    const anchored = tree?.book_outline.anchored_gold_chapters ?? []
    if (anchored.length > 0) return true
    const studioChapters = studioVolumes.flatMap((v) => v.chapters)
    const studioHasGold = studioChapters.some(
      (c) => c.number <= 3 && (c.word_count > 0 || c.content.trim().length > 0)
    )
    const treeHasGold = (tree?.chapters ?? []).some(
      (c) => c.chapter_num <= 3 && (c.is_published || (c.word_count ?? 0) > 0)
    )
    return studioHasGold || treeHasGold
  }, [tree, studioVolumes])

  if (!isOpen) return null

  const currentBranchMode: BranchMode = tree?.branch_mode ?? activeBranchMode

  const handleSwitchBranch = async () => {
    if (!activeBookId) return
    const nextMode: BranchMode =
      currentBranchMode === 'A_gold_first' ? 'B_outline_first' : 'A_gold_first'
    setBusyAction('switch_branch')
    try {
      const res = await switchBookBranchMode(activeBookId, { branch_mode: nextMode })
      setActiveBranchMode(res.branch_mode)
      setBranchNotice(res)
      await loadTree()
      showToast(
        `已切换至 ${res.branch_mode === 'A_gold_first' ? 'A · 黄金三章先行' : 'B · 三级大纲骨架先行'}`,
        res.dirty_snapshots > 0 || res.alignment_warnings.length > 0 ? 'warning' : 'success'
      )
    } catch (err) {
      showToast(
        `切换分支失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusyAction(null)
    }
  }

  const handleCalibrate = async () => {
    if (!activeBookId) return
    setBusyAction('calibrate')
    try {
      const res = await calibrateOutlineBySnapshots(activeBookId, {
        from_chapter: 1,
        max_chapters: 15,
      })
      setCalibrateNotice(res)
      await loadTree()
      showToast(
        `滚动校准完成：已校准 ${res.calibrated_chapters_count} 个未发布章，关联 ${res.active_open_loops_linked} 条活跃伏笔`,
        'success'
      )
    } catch (err) {
      showToast(
        `滚动校准失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusyAction(null)
    }
  }

  const handleExtendOutline = async () => {
    if (!activeBookId) return
    setBusyAction('extend_outline')
    try {
      const res = await extendOutlineChapters(activeBookId, { batch_size: 10 })
      await loadTree()
      showToast(res.summary, 'success')
    } catch (err) {
      showToast(
        `续生下一批细纲失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusyAction(null)
    }
  }

  const [batchCleanOpen, setBatchCleanOpen] = useState(false)
  const [cleanRangeStart, setCleanRangeStart] = useState('')
  const [cleanRangeEnd, setCleanRangeEnd] = useState('')

  const draftChapterCount = useMemo(() => {
    return (tree?.chapters ?? []).filter(
      (c) => !(c.is_published || c.status === 'published' || (c.word_count ?? 0) > 0)
    ).length
  }, [tree])

  const handleDeleteSingleDraft = async (ch: OutlineChapterL3) => {
    if (!activeBookId) return
    if (ch.is_published || ch.status === 'published' || (ch.word_count ?? 0) > 0) return
    if (!window.confirm(`确认删除第 ${ch.chapter_num} 章「${ch.title}」的待撰写章纲？此操作不可撤销。`)) {
      return
    }
    setBusyAction(`del_${ch.chapter_num}`)
    try {
      await deleteOutlineChapter(activeBookId, ch.chapter_num)
      if (activeNode.level === 'L3' && activeNode.chapterNum === ch.chapter_num) {
        setActiveNode({ level: 'L1' })
      }
      await loadTree()
      showToast(`已删除第 ${ch.chapter_num} 章待撰写章纲`, 'success')
    } catch (err) {
      showToast(
        `删除章纲失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusyAction(null)
    }
  }

  const handleBatchCleanDrafts = async (mode: 'all' | 'range') => {
    if (!activeBookId) return
    const payload: { range_start?: number; range_end?: number } = {}
    if (mode === 'range') {
      const s = Number.parseInt(cleanRangeStart, 10)
      const e = Number.parseInt(cleanRangeEnd, 10)
      if (!Number.isFinite(s) || !Number.isFinite(e) || s <= 0 || e <= 0) {
        showToast('请输入有效的起止章号（如 11 到 20）', 'warning')
        return
      }
      payload.range_start = Math.min(s, e)
      payload.range_end = Math.max(s, e)
    }
    const label =
      mode === 'all'
        ? `全部待撰写章纲（约 ${draftChapterCount} 章）`
        : `第 ${payload.range_start}–${payload.range_end} 章内的待撰写章纲`
    if (!window.confirm(`确认批量删除${label}？已发布或有正文的章节会自动跳过并保留。`)) {
      return
    }
    setBusyAction('batch_clean')
    try {
      const res = await batchDeleteOutlineChapters(activeBookId, payload)
      setBatchCleanOpen(false)
      setCleanRangeStart('')
      setCleanRangeEnd('')
      if (
        activeNode.level === 'L3' &&
        res.deleted_chapters.includes(activeNode.chapterNum)
      ) {
        setActiveNode({ level: 'L1' })
      }
      await loadTree()
      const skipHint =
        res.skipped_published.length > 0
          ? `（已保护跳过 ${res.skipped_published.length} 章已发布/有正文内容）`
          : ''
      showToast(`已清理 ${res.deleted_count} 章待撰写章纲${skipHint}`, 'success')
    } catch (err) {
      showToast(
        `批量清理失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusyAction(null)
    }
  }

  const handleRunCheckpoint = async () => {
    if (!activeBookId) return
    setBusyAction('checkpoint')
    try {
      const res = await runOutlineCheckpoint(activeBookId, { window_size: 10 })
      setCheckpointNotice(res)
      await loadTree()
      showToast(
        `阶段体检完成（健康分 ${res.health_score}/100，超期伏笔 ${res.overdue_loops.length} 条）`,
        res.pacing_warnings.length > 0 ? 'warning' : 'success'
      )
    } catch (err) {
      showToast(
        `宏观体检失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusyAction(null)
    }
  }
  const handleRefreshL1 = async (module: OutlineBookModule) => {
    if (!activeBookId) return
    setBusyAction(`l1_${module}`)
    try {
      const updated = await generateBookOutlineL1(activeBookId, {
        module,
        premise: worldBible.synopsis,
        target_chapters: Math.max(100, Math.round(worldBible.targetWords / 3000)),
      })
      setTree(updated)
      setL1MainlineDraft(updated.book_outline.mainline_md)
      setL1PowerDraft(updated.book_outline.power_system_md)
      showToast(`已完成 L1 总纲模块「${module}」刷新`, 'success')
    } catch (err) {
      showToast(
        `刷新 L1 总纲失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusyAction(null)
    }
  }

  const handleGenerateVolumes = async () => {
    if (!activeBookId) return
    setBusyAction('l2_volumes')
    try {
      const updated = await generateVolumesL2(activeBookId, {
        volume_count: volumeCountInput,
        chapters_per_volume: chaptersPerVolInput,
        premise: worldBible.synopsis,
      })
      setTree(updated)
      showToast(`已生成/刷新 ${updated.volumes.length} 卷 L2 分卷卷纲`, 'success')
    } catch (err) {
      showToast(
        `生成分卷卷纲失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusyAction(null)
    }
  }

  const handleBatchGenerateBeats = async (volNum: number, chapterCount: number) => {
    if (!activeBookId) return
    setBusyAction(`beats_v${volNum}_${chapterCount}`)
    try {
      const updated = await batchGenerateVolumeBeats(activeBookId, volNum, {
        chapter_count: chapterCount,
      })
      setTree(updated)
      const volChapters = updated.chapters.filter((c) => c.volume_num === volNum)
      if (volChapters.length > 0) {
        setActiveNode({
          level: 'L3',
          chapterNum: volChapters[volChapters.length - 1].chapter_num,
        })
      }
      showToast(
        `已为第 ${volNum} 卷批量生成 ${chapterCount} 章 L3 精细章纲与节拍卡片`,
        'success'
      )
    } catch (err) {
      showToast(
        `批量生成节拍失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusyAction(null)
    }
  }

  // L3 拖拽与上下移动
  const reorderBeats = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || toIdx >= editingBeats.length) return
    const next = [...editingBeats]
    const [moved] = next.splice(fromIdx, 1)
    next.splice(toIdx, 0, moved)
    setEditingBeats(next.map((b, i) => ({ ...b, order: i + 1 })))
    setBeatsDirty(true)
  }

  const updateBeatField = (
    idx: number,
    patch: Partial<Pick<ChapterBeat, 'title' | 'summary' | 'word_budget' | 'emotional_turn' | 'hook_note'>>
  ) => {
    setEditingBeats((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    )
    setBeatsDirty(true)
  }

  const addBeatCard = () => {
    const nextOrder = editingBeats.length + 1
    setEditingBeats((prev) => [
      ...prev,
      {
        beat_id: `beat_new_${Date.now().toString(36)}`,
        order: nextOrder,
        title: `新节拍 ${nextOrder}`,
        summary: '补充本段冲突推进、人物动作与情绪转折…',
        word_budget: 600,
      },
    ])
    setBeatsDirty(true)
  }

  const removeBeatCard = (idx: number) => {
    if (editingBeats.length <= 1) return
    setEditingBeats((prev) =>
      prev.filter((_, i) => i !== idx).map((b, i) => ({ ...b, order: i + 1 }))
    )
    setBeatsDirty(true)
  }

  const handleSaveBeats = async (silent = false): Promise<OutlineChapterL3 | null> => {
    if (!activeBookId || !selectedChapter) return null
    setBusyAction('save_beats')
    try {
      const saved = await updateChapterBeats(activeBookId, selectedChapter.chapter_num, {
        title: editingTitle.trim() || selectedChapter.title,
        beats: editingBeats.map((b, idx) => ({ ...b, order: idx + 1 })),
      })
      setTree((prev) =>
        prev
          ? {
              ...prev,
              chapters: prev.chapters.map((c) =>
                c.chapter_num === selectedChapter.chapter_num
                  ? { ...c, title: saved.title, beats: saved.beats }
                  : c
              ),
            }
          : prev
      )
      setBeatsDirty(false)
      if (!silent) {
        showToast(`第 ${selectedChapter.chapter_num} 章 ${saved.beats.length} 条节拍已保存`, 'success')
      }
      return { ...selectedChapter, title: saved.title, beats: saved.beats }
    } catch (err) {
      showToast(
        `保存节拍失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
      return null
    } finally {
      setBusyAction(null)
    }
  }

  const handlePushToWaitConfirm = async (startLiveWorkflow = false) => {
    if (!selectedChapter) return
    let latestChapter: OutlineChapterL3 = {
      ...selectedChapter,
      title: editingTitle.trim() || selectedChapter.title,
      beats: editingBeats.map((b, idx) => ({ ...b, order: idx + 1 })),
    }
    if (beatsDirty) {
      const saved = await handleSaveBeats(true)
      if (saved) latestChapter = saved
    }
    const rendered = renderBeatsToOutlineText(latestChapter)
    await injectBeatsToWaitConfirm(latestChapter.chapter_num, rendered, {
      startLiveWorkflow,
      chapterTitle: latestChapter.title,
    })
  }

  const totalBeatWords = editingBeats.reduce((sum, b) => sum + (Number(b.word_budget) || 0), 0)

  return (
    <div
      id="outline-studio-drawer"
      className="fixed inset-0 z-50 flex justify-end bg-stone-950/45 backdrop-blur-[2px]"
      onClick={closeDrawer}
    >
      <div
        className="flex h-full w-full max-w-[1320px] flex-col overflow-hidden border-l bg-background shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部控制条 */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b bg-card px-5 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-stone-900 text-stone-50">
              <ListTree className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-serif text-sm font-bold text-stone-900">
                  三级重型大纲树与节拍工坊 · 《{tree?.title || worldBible.title}》
                </h2>
                <Badge
                  id="outline-branch-badge"
                  variant={currentBranchMode === 'A_gold_first' ? 'amber' : 'teal'}
                  className="font-mono text-[10px]"
                >
                  {currentBranchMode === 'A_gold_first'
                    ? 'A · 黄金三章先行'
                    : 'B · 三级大纲骨架先行'}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground">
                L1 宏观总纲与生态人物树 → L2 分卷卷纲与计划伏笔 → L3 精细章纲与可拖拽节拍卡片
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              id="btn-switch-branch-mode"
              variant="outline"
              size="sm"
              disabled={busyAction !== null || !activeBookId}
              onClick={() => void handleSwitchBranch()}
            >
              <GitBranch className="h-3.5 w-3.5 text-amber-600" />
              {busyAction === 'switch_branch'
                ? '正在切换分支…'
                : currentBranchMode === 'A_gold_first'
                  ? '切换至 B · 大纲先行'
                  : '切换至 A · 黄金三章'}
            </Button>

            <Button
              id="btn-extend-outline-batch"
              variant="outline"
              size="sm"
              disabled={busyAction !== null || !activeBookId}
              onClick={() => void handleExtendOutline()}
              title="基于最新 15 维账本与活跃伏笔滚动续生下一批 10 章带 scene_type 的 L3 细纲"
            >
              <Plus className="h-3.5 w-3.5" />
              {busyAction === 'extend_outline' ? '续生中…' : '续生下一批 (+10章)'}
            </Button>

            <Button
              id="btn-batch-clean-drafts"
              variant="outline"
              size="sm"
              disabled={busyAction !== null || !activeBookId || draftChapterCount === 0}
              onClick={() => setBatchCleanOpen((v) => !v)}
              title="按范围或一键清理未发布、无正文的待撰写 L3 章纲（已发布正文受保护）"
            >
              <Trash2 className="h-3.5 w-3.5 text-rose-600" />
              批量清理待撰写 ({draftChapterCount})
            </Button>

            <Button
              id="btn-outline-checkpoint"
              variant="outline"
              size="sm"
              disabled={busyAction !== null || !activeBookId}
              onClick={() => void handleRunCheckpoint()}
              title="每 10 章 / 卷末宏观体检：核查长期未闭合伏笔、近 10 章场面分布并生成阶段卷摘要"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {busyAction === 'checkpoint' ? '体检中…' : '阶段宏观体检'}
            </Button>

            <Button
              id="btn-calibrate-outline"
              variant="teal"
              size="sm"
              disabled={busyAction !== null || !activeBookId}
              onClick={() => void handleCalibrate()}
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', busyAction === 'calibrate' && 'animate-spin')}
              />
              按最新快照滚动校准后续章纲
            </Button>

            <Button variant="ghost" size="icon" onClick={closeDrawer} aria-label="关闭三级大纲抽屉">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {batchCleanOpen && (
          <div
            id="panel-batch-clean-drafts"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-rose-50/80 px-5 py-2 text-[11.5px] text-rose-950"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">批量清理待撰写 L3 章纲：</span>
              <span>第</span>
              <input
                type="number"
                min={1}
                placeholder="11"
                value={cleanRangeStart}
                onChange={(e) => setCleanRangeStart(e.target.value)}
                className="h-7 w-16 rounded border border-rose-300 bg-white px-2 text-center font-mono text-xs"
              />
              <span>至</span>
              <input
                type="number"
                min={1}
                placeholder="20"
                value={cleanRangeEnd}
                onChange={(e) => setCleanRangeEnd(e.target.value)}
                className="h-7 w-16 rounded border border-rose-300 bg-white px-2 text-center font-mono text-xs"
              />
              <span>章</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 border-rose-300 bg-white text-rose-700 hover:bg-rose-100"
                disabled={busyAction !== null}
                onClick={() => void handleBatchCleanDrafts('range')}
              >
                清理该范围待撰写
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="h-7"
                disabled={busyAction !== null || draftChapterCount === 0}
                onClick={() => void handleBatchCleanDrafts('all')}
              >
                一键清空全部待撰写 ({draftChapterCount})
              </Button>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7"
              onClick={() => setBatchCleanOpen(false)}
            >
              取消
            </Button>
          </div>
        )}

        {/* 分支切换预警横幅 & 滚动校准反馈横幅 & Checkpoint 宏观体检报告 */}
        {(branchNotice || calibrateNotice || checkpointNotice) && (
          <div className="shrink-0 space-y-2 border-b bg-card/80 px-5 py-2.5">
            {checkpointNotice && (
              <div
                id="outline-checkpoint-banner"
                className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-stone-300 bg-stone-50/90 px-3 py-2 text-xs text-stone-900"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 font-semibold">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                    <span>
                      第 {checkpointNotice.volume_num} 卷宏观体检（截至第 {checkpointNotice.latest_chapter_num} 章）
                    </span>
                    <Badge
                      variant={checkpointNotice.health_score >= 80 ? 'teal' : 'amber'}
                      className="font-mono text-[10px]"
                    >
                      健康分 {checkpointNotice.health_score}/100
                    </Badge>
                    <Badge
                      variant={checkpointNotice.overdue_loops.length > 0 ? 'danger' : 'muted'}
                      className="font-mono text-[10px]"
                    >
                      超10章未闭合伏笔 {checkpointNotice.overdue_loops.length} 条
                    </Badge>
                    {Object.entries(checkpointNotice.scene_distribution).map(([k, v]) => (
                      <Badge key={k} variant="outline" className="text-[10px]">
                        {k}:{v}
                      </Badge>
                    ))}
                  </div>
                  <p className="text-[11px] leading-relaxed text-stone-700">
                    {checkpointNotice.stage_summary}
                  </p>
                  {checkpointNotice.pacing_warnings.map((w, idx) => (
                    <div key={idx} className="text-[11px] text-amber-900">
                      • {w}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setCheckpointNotice(null)}
                  className="rounded p-0.5 opacity-60 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            {branchNotice && (
              <div
                id="branch-switch-banner"
                className={cn(
                  'flex flex-wrap items-start justify-between gap-2 rounded-lg border px-3 py-2 text-xs',
                  branchNotice.dirty_snapshots > 0 || branchNotice.alignment_warnings.length > 0
                    ? 'border-amber-300 bg-amber-50/90 text-amber-950'
                    : 'border-teal-300 bg-teal-50/80 text-teal-950'
                )}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>
                      分支已切换：{branchNotice.previous_branch_mode} → {branchNotice.branch_mode}
                      （v{branchNotice.version}）
                    </span>
                    {branchNotice.dirty_snapshots > 0 && (
                      <Badge variant="danger" className="text-[10px]">
                        脏快照预警：{branchNotice.dirty_snapshots} 处需校准
                      </Badge>
                    )}
                    {branchNotice.anchored_gold_chapters.length > 0 && (
                      <Badge variant="teal" className="text-[10px]">
                        已锚定黄金章：第 {branchNotice.anchored_gold_chapters.join('、')} 章
                      </Badge>
                    )}
                  </div>
                  {branchNotice.alignment_warnings.map((w, idx) => (
                    <div key={idx} className="text-[11px] leading-relaxed">
                      • {w}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setBranchNotice(null)}
                  className="rounded p-0.5 opacity-60 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {calibrateNotice && (
              <div
                id="outline-calibrate-banner"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-300 bg-teal-50/85 px-3 py-2 text-xs text-teal-950"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                  <span className="font-medium">{calibrateNotice.summary}</span>
                  <Badge variant="teal" className="font-mono text-[10px]">
                    已校准 {calibrateNotice.calibrated_chapters_count} 章
                  </Badge>
                  <Badge variant="amber" className="font-mono text-[10px]">
                    关联活跃伏笔 {calibrateNotice.active_open_loops_linked} 条
                  </Badge>
                </div>
                <button
                  type="button"
                  onClick={() => setCalibrateNotice(null)}
                  className="rounded p-0.5 opacity-60 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* 主体：左侧树形目录 + 右侧精细工作区 */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* 左侧三级树形目录 */}
          <aside className="flex w-[276px] shrink-0 flex-col border-r bg-card/80">
            <div className="flex items-center justify-between border-b px-3.5 py-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                三级大纲目录树
              </span>
              <button
                type="button"
                onClick={() => void loadTree()}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <RefreshCw className={cn('h-3 w-3', loading && 'animate-spin')} />
                同步
              </button>
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              {/* L1 节点 */}
              <button
                id="tree-node-l1"
                type="button"
                onClick={() => setActiveNode({ level: 'L1' })}
                className={cn(
                  'flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition-all',
                  activeNode.level === 'L1'
                    ? 'border-stone-900 bg-stone-900 text-stone-50 shadow-sm'
                    : 'border-border bg-card text-stone-800 hover:border-teal-400'
                )}
              >
                <div className="flex items-center gap-2">
                  <BookMarked className="h-4 w-4 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold">L1 · 全书总纲与人物树</div>
                    <div
                      className={cn(
                        'text-[10px]',
                        activeNode.level === 'L1' ? 'text-stone-300' : 'text-muted-foreground'
                      )}
                    >
                      {tree?.character_tree.characters.length ?? 0} 位角色 ·{' '}
                      {tree?.character_tree.faction_bonds.length ?? 0} 条羁绊
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
              </button>

              {/* L2 节点 */}
              <button
                id="tree-node-l2"
                type="button"
                onClick={() => setActiveNode({ level: 'L2' })}
                className={cn(
                  'flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition-all',
                  activeNode.level === 'L2'
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-border bg-card text-stone-800 hover:border-teal-400'
                )}
              >
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold">L2 · 分卷卷纲与计划伏笔</div>
                    <div
                      className={cn(
                        'text-[10px]',
                        activeNode.level === 'L2' ? 'text-teal-100' : 'text-muted-foreground'
                      )}
                    >
                      共 {tree?.volumes.length ?? 0} 卷规划
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
              </button>

              {/* 分卷及下属 L3 章节列表 */}
              <div className="pt-1 space-y-3">
                {(tree?.volumes ?? []).map((vol) => {
                  const volChapters = (tree?.chapters ?? []).filter(
                    (c) => c.volume_num === vol.volume_num
                  )
                  return (
                    <div key={vol.volume_num} className="space-y-1">
                      <button
                        type="button"
                        onClick={() =>
                          setActiveNode({ level: 'L2', volumeNum: vol.volume_num })
                        }
                        className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] font-semibold text-stone-700 hover:bg-muted"
                      >
                        <span className="truncate">{vol.title}</span>
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                          Ch.{vol.chapter_start}-{vol.chapter_end}
                        </span>
                      </button>

                      <div className="space-y-1 pl-2">
                        {volChapters.length === 0 ? (
                          <div className="rounded border border-dashed px-2.5 py-1.5 text-[10.5px] text-muted-foreground">
                            暂无 L3 节拍，前往 L2 批量生成
                          </div>
                        ) : (
                          volChapters.map((ch) => {
                            const isSelected =
                              activeNode.level === 'L3' &&
                              activeNode.chapterNum === ch.chapter_num
                            const isDraftDeletable = !(
                              ch.is_published ||
                              ch.status === 'published' ||
                              (ch.word_count ?? 0) > 0
                            )
                            return (
                              <div
                                key={ch.chapter_num}
                                className={cn(
                                  'group flex w-full items-center justify-between gap-1 rounded-md border px-2 py-1.5 transition-colors',
                                  isSelected
                                    ? 'border-amber-500 bg-amber-50/90 text-stone-950 shadow-sm'
                                    : 'border-transparent bg-background/70 text-stone-700 hover:border-border hover:bg-card'
                                )}
                              >
                                <button
                                  id={`tree-node-ch-${ch.chapter_num}`}
                                  type="button"
                                  onClick={() =>
                                    setActiveNode({ level: 'L3', chapterNum: ch.chapter_num })
                                  }
                                  className="min-w-0 flex-1 text-left"
                                >
                                  <div className="truncate text-[11.5px] font-medium">
                                    第{ch.chapter_num}章 · {ch.title}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                                    <span>
                                      {ch.beats.length} 节拍 ·{' '}
                                      {ch.is_published || ch.status === 'published'
                                        ? '已发布'
                                        : ch.status === 'writing'
                                          ? '写作中'
                                          : '待撰写'}
                                    </span>
                                    {ch.scene_type && (
                                      <Badge
                                        variant={
                                          ch.scene_type === '爽点兑现'
                                            ? 'teal'
                                            : ch.scene_type === '压迫蓄力'
                                              ? 'danger'
                                              : ch.scene_type === '信息差反转'
                                                ? 'amber'
                                                : 'secondary'
                                        }
                                        className="px-1 py-0 text-[9px]"
                                      >
                                        {ch.scene_type}
                                      </Badge>
                                    )}
                                  </div>
                                </button>
                                <div className="flex shrink-0 items-center gap-1">
                                  {isDraftDeletable && (
                                    <button
                                      id={`btn-delete-draft-ch-${ch.chapter_num}`}
                                      type="button"
                                      title={`删除第 ${ch.chapter_num} 章待撰写章纲`}
                                      disabled={busyAction !== null}
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        void handleDeleteSingleDraft(ch)
                                      }}
                                      className="rounded p-1 text-stone-400 opacity-0 transition-opacity hover:bg-rose-100 hover:text-rose-700 group-hover:opacity-100 focus:opacity-100"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  )}
                                  <Badge
                                    variant={
                                      ch.is_published || ch.status === 'published'
                                        ? 'teal'
                                        : 'muted'
                                    }
                                    className="shrink-0 font-mono text-[9.5px]"
                                  >
                                    L3
                                  </Badge>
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
            </div>
          </aside>

          {/* 右侧精细工作区 */}
          <main className="min-h-0 flex-1 overflow-y-auto p-5">
            {loading && !tree ? (
              <div className="rounded-xl border border-dashed bg-card p-10 text-center text-xs text-muted-foreground">
                正在读取三级重型大纲树…
              </div>
            ) : !tree ? (
              <div className="rounded-xl border border-dashed bg-card p-10 text-center text-xs text-muted-foreground">
                当前未选中有效作品，请先从书架选择或立项建书。
              </div>
            ) : (
              <>
                {/* ==================== L1 全书总纲视图 ==================== */}
                {activeNode.level === 'L1' && (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-stone-900">
                          L1 全书宏观总纲与生态人物树
                        </h3>
                        {currentBranchMode === 'A_gold_first' && hasGoldChaptersContent && (
                          <Badge
                            id="badge-anchored-gold-three"
                            variant="amber"
                            className="text-[10.5px]"
                          >
                            <Anchor className="h-3 w-3" />
                            已自动锚定黄金三章
                          </Badge>
                        )}
                      </div>

                      {/* 局部刷新按钮组 */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            { mod: 'all', label: '全量生成' },
                            { mod: 'mainline', label: '刷新主线' },
                            { mod: 'power_system', label: '刷新战力路线' },
                            { mod: 'character_tree', label: '刷新人物树' },
                            { mod: 'faction_bonds', label: '刷新羁绊线' },
                          ] as { mod: OutlineBookModule; label: string }[]
                        ).map(({ mod, label }) => (
                          <Button
                            key={mod}
                            id={`btn-l1-refresh-${mod}`}
                            variant={mod === 'all' ? 'teal' : 'outline'}
                            size="sm"
                            disabled={busyAction !== null}
                            onClick={() => void handleRefreshL1(mod)}
                          >
                            <RefreshCw
                              className={cn(
                                'h-3 w-3',
                                busyAction === `l1_${mod}` && 'animate-spin'
                              )}
                            />
                            {label}
                          </Button>
                        ))}
                      </div>
                    </div>

                    {/* 宏观主线 + 战力体系 Markdown 编辑双栏 */}
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      <div className="rounded-xl border bg-card p-4 shadow-sm">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-stone-900">
                            宏观剧情主线（Markdown）
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {tree.book_outline.updated_at || '已同步'}
                          </span>
                        </div>
                        <textarea
                          value={l1MainlineDraft}
                          onChange={(e) => setL1MainlineDraft(e.target.value)}
                          rows={10}
                          className="mt-2.5 w-full rounded-md border border-input bg-background p-3 text-xs leading-relaxed text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                        />
                      </div>

                      <div className="rounded-xl border bg-card p-4 shadow-sm">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-stone-900">
                            战力体系与升级代价路线（Markdown）
                          </span>
                          <Badge variant="muted" className="text-[10px]">
                            防后期崩盘红线
                          </Badge>
                        </div>
                        <textarea
                          value={l1PowerDraft}
                          onChange={(e) => setL1PowerDraft(e.target.value)}
                          rows={10}
                          className="mt-2.5 w-full rounded-md border border-input bg-background p-3 text-xs leading-relaxed text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                        />
                      </div>
                    </div>

                    {/* 生态人物树卡片列表 */}
                    <section className="rounded-xl border bg-card p-4 shadow-sm">
                      <div className="flex items-center gap-2 text-xs font-semibold text-stone-900">
                        <Users className="h-4 w-4 text-teal-700" />
                        生态人物树（主角 / 核心配角 / 阶段反派 / 终极 Boss）
                      </div>
                      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                        {tree.character_tree.characters.map((ch) => {
                          const badgeMeta = ROLE_BADGE_MAP[ch.role] ?? { variant: 'outline' as const }
                          return (
                            <div
                              key={ch.id}
                              className="rounded-lg border bg-background/70 p-3 text-[11.5px]"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-serif text-sm font-bold text-stone-900">
                                  {ch.name}
                                </span>
                                <Badge variant={badgeMeta.variant} className="text-[10px]">
                                  {ch.role_label}
                                </Badge>
                              </div>
                              <div className="mt-1 text-stone-600">{ch.identity}</div>
                              <div className="mt-2 space-y-1 text-[11px] leading-relaxed">
                                <div>
                                  <span className="font-semibold text-stone-800">核心欲望：</span>
                                  <span className="text-stone-700">{ch.core_desire}</span>
                                </div>
                                <div>
                                  <span className="font-semibold text-amber-900">秘密/缺陷：</span>
                                  <span className="text-stone-700">{ch.secret_or_flaw}</span>
                                </div>
                                <div>
                                  <span className="font-semibold text-teal-800">成长弧线：</span>
                                  <span className="text-stone-700">{ch.arc_summary}</span>
                                </div>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </section>

                    {/* 情感 / 阵营羁绊线 */}
                    <section className="rounded-xl border bg-card p-4 shadow-sm">
                      <div className="flex items-center gap-2 text-xs font-semibold text-stone-900">
                        <Link2 className="h-4 w-4 text-amber-600" />
                        情感与阵营羁绊线（{tree.character_tree.faction_bonds.length} 条）
                      </div>
                      <div className="mt-3 space-y-2.5">
                        {tree.character_tree.faction_bonds.map((bond) => (
                          <div
                            key={bond.id}
                            className="rounded-lg border bg-background/70 p-3 text-[11.5px]"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-stone-900">{bond.source}</span>
                              <span className="text-muted-foreground">⟷</span>
                              <span className="font-semibold text-stone-900">{bond.target}</span>
                              <Badge variant="amber" className="text-[10px]">
                                {bond.bond_type}
                              </Badge>
                            </div>
                            <p className="mt-1.5 text-[11px] text-stone-700">
                              <span className="font-semibold text-stone-800">核心张力：</span>
                              {bond.tension}
                            </p>
                            <p className="mt-0.5 text-[11px] text-teal-900">
                              <span className="font-semibold">演进轨迹：</span>
                              {bond.evolution}
                            </p>
                          </div>
                        ))}
                      </div>
                    </section>
                  </div>
                )}

                {/* ==================== L2 分卷卷纲视图 ==================== */}
                {activeNode.level === 'L2' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-sm">
                      <div>
                        <h3 className="text-sm font-bold text-stone-900">
                          L2 分卷卷纲规划与批量节拍孵化
                        </h3>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          规划每卷核心矛盾、大高潮与计划伏笔；注意：此处{' '}
                          <code className="rounded bg-muted px-1 font-mono text-[10px]">
                            planned_loops
                          </code>{' '}
                          仅作大纲规划，与左栏已写事实表{' '}
                          <code className="rounded bg-muted px-1 font-mono text-[10px]">
                            open_loops
                          </code>{' '}
                          严格隔离。
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1 text-[11px] text-stone-700">
                          卷数
                          <input
                            type="number"
                            min={1}
                            max={10}
                            value={volumeCountInput}
                            onChange={(e) => setVolumeCountInput(Number(e.target.value) || 3)}
                            className="w-14 rounded border border-input bg-background px-2 py-1 font-mono text-xs"
                          />
                        </label>
                        <label className="flex items-center gap-1 text-[11px] text-stone-700">
                          每卷章数
                          <input
                            type="number"
                            min={10}
                            max={100}
                            step={5}
                            value={chaptersPerVolInput}
                            onChange={(e) => setChaptersPerVolInput(Number(e.target.value) || 30)}
                            className="w-16 rounded border border-input bg-background px-2 py-1 font-mono text-xs"
                          />
                        </label>
                        <Button
                          id="btn-generate-volumes-l2"
                          variant="teal"
                          size="sm"
                          disabled={busyAction !== null}
                          onClick={() => void handleGenerateVolumes()}
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          {busyAction === 'l2_volumes' ? '正在生成分卷…' : '生成/刷新分卷卷纲'}
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-3.5">
                      {tree.volumes.map((vol) => {
                        const existingChCount = tree.chapters.filter(
                          (c) => c.volume_num === vol.volume_num
                        ).length
                        return (
                          <div
                            key={vol.volume_num}
                            className={cn(
                              'rounded-xl border bg-card p-4 shadow-sm transition-all',
                              activeNode.volumeNum === vol.volume_num &&
                                'border-teal-600 ring-1 ring-teal-500/30'
                            )}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge variant="default" className="font-mono text-[10px]">
                                    VOL.{vol.volume_num}
                                  </Badge>
                                  <h4 className="font-serif text-sm font-bold text-stone-900">
                                    {vol.title}
                                  </h4>
                                  <Badge variant="outline" className="font-mono text-[10px]">
                                    第 {vol.chapter_start} – {vol.chapter_end} 章
                                  </Badge>
                                  <span className="text-[11px] text-muted-foreground">
                                    已有 {existingChCount} 章 L3 节拍
                                  </span>
                                </div>
                              </div>

                              {/* 批量生成 5-10 章节拍按钮 */}
                              <div className="flex items-center gap-1.5">
                                <Button
                                  id={`btn-batch-beats-v${vol.volume_num}-5`}
                                  variant="outline"
                                  size="sm"
                                  disabled={busyAction !== null}
                                  onClick={() => void handleBatchGenerateBeats(vol.volume_num, 5)}
                                >
                                  <Flame className="h-3.5 w-3.5 text-amber-600" />
                                  {busyAction === `beats_v${vol.volume_num}_5`
                                    ? '生成中…'
                                    : '批量生成 5 章节拍'}
                                </Button>
                                <Button
                                  id={`btn-batch-beats-v${vol.volume_num}-10`}
                                  variant="teal"
                                  size="sm"
                                  disabled={busyAction !== null}
                                  onClick={() => void handleBatchGenerateBeats(vol.volume_num, 10)}
                                >
                                  <Sparkles className="h-3.5 w-3.5" />
                                  {busyAction === `beats_v${vol.volume_num}_10`
                                    ? '生成中…'
                                    : '批量生成 10 章节拍'}
                                </Button>
                              </div>
                            </div>

                            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                              <div className="rounded-lg border bg-background/70 p-3 text-xs leading-relaxed">
                                <div className="font-semibold text-stone-900">本卷核心矛盾</div>
                                <p className="mt-1 text-stone-700">{vol.core_conflict}</p>
                              </div>
                              <div className="rounded-lg border bg-amber-50/50 p-3 text-xs leading-relaxed">
                                <div className="font-semibold text-amber-950">本卷大高潮设计</div>
                                <p className="mt-1 text-stone-800">{vol.climax_design}</p>
                              </div>
                            </div>

                            {/* planned_loops 计划伏笔标签芯片 */}
                            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                              <span className="rounded bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-600">
                                计划伏笔 · 与 open_loops 事实表隔离
                              </span>
                              {vol.planned_loops.map((lp, idx) => (
                                <Badge key={idx} variant="outline" className="text-[10.5px]">
                                  {lp}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* ==================== L3 精细章纲与拖拽节拍编辑器 ==================== */}
                {activeNode.level === 'L3' && selectedChapter && (
                  <div className="space-y-4">
                    {/* 顶部章节标题与核心推入操作栏 */}
                    <div className="rounded-xl border bg-card p-4 shadow-sm space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="amber" className="font-mono text-[10px]">
                              L3 · 第 {selectedChapter.chapter_num} 章
                            </Badge>
                            <Badge variant="outline" className="font-mono text-[10px]">
                              共 {editingBeats.length} 节拍 · 预算 {totalBeatWords} 字
                            </Badge>
                            {beatsDirty && (
                              <Badge variant="danger" className="text-[10px]">
                                未保存修改
                              </Badge>
                            )}
                          </div>
                          <input
                            type="text"
                            value={editingTitle}
                            onChange={(e) => {
                              setEditingTitle(e.target.value)
                              setBeatsDirty(true)
                            }}
                            className="mt-2 w-full rounded-md border border-input bg-background px-2.5 py-1.5 font-serif text-sm font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            id="btn-save-chapter-beats"
                            variant="outline"
                            size="sm"
                            disabled={busyAction !== null || !beatsDirty}
                            onClick={() => void handleSaveBeats(false)}
                          >
                            <Save className="h-3.5 w-3.5" />
                            {busyAction === 'save_beats' ? '保存中…' : '保存节拍调整'}
                          </Button>
                          <Button
                            id="btn-push-beats-wait-confirm"
                            variant="teal"
                            size="sm"
                            disabled={busyAction !== null}
                            onClick={() => void handlePushToWaitConfirm(false)}
                          >
                            <Play className="h-3.5 w-3.5 fill-current" />
                            推入三栏编辑器 wait_confirm 微调并写正文
                          </Button>
                          {!IS_MOCK_MODE && (
                            <Button
                              variant="amber"
                              size="sm"
                              disabled={busyAction !== null}
                              onClick={() => void handlePushToWaitConfirm(true)}
                              title="直接触发后端工作流读取 chapters.beats 自动进入 wait_confirm"
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              直启后端工作流
                            </Button>
                          )}
                        </div>
                      </div>

                      {/* 精细章纲摘要 */}
                      <div className="rounded-lg border bg-background/70 p-3">
                        <div className="text-[11px] font-semibold text-stone-800">
                          精细章纲摘要（1000–1200 字结构化骨架）
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-stone-700">
                          {selectedChapter.chapter_summary || '本章尚无摘要，可直接编辑下方结构化节拍卡片。'}
                        </p>
                      </div>
                    </div>

                    {/* 可拖拽节拍卡片列表 */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-stone-900">
                          结构化节拍卡片（支持拖拽排序或点击上下箭头调序）
                        </span>
                        <Button variant="outline" size="sm" onClick={addBeatCard}>
                          <Plus className="h-3.5 w-3.5" />
                          新增节拍
                        </Button>
                      </div>

                      {editingBeats.map((beat, idx) => (
                        <div
                          key={beat.beat_id}
                          draggable
                          onDragStart={() => setDragIndex(idx)}
                          onDragOver={(e) => {
                            e.preventDefault()
                            setDragOverIndex(idx)
                          }}
                          onDragLeave={() => {
                            if (dragOverIndex === idx) setDragOverIndex(null)
                          }}
                          onDrop={(e) => {
                            e.preventDefault()
                            if (dragIndex !== null && dragIndex !== idx) {
                              reorderBeats(dragIndex, idx)
                            }
                            setDragIndex(null)
                            setDragOverIndex(null)
                          }}
                          onDragEnd={() => {
                            setDragIndex(null)
                            setDragOverIndex(null)
                          }}
                          className={cn(
                            'rounded-xl border bg-card p-3.5 shadow-sm transition-all',
                            dragIndex === idx && 'opacity-50',
                            dragOverIndex === idx && dragIndex !== idx
                              ? 'border-teal-600 ring-2 ring-teal-500/35'
                              : 'border-border hover:border-stone-300'
                          )}
                        >
                          <div className="flex items-start gap-2.5">
                            {/* 拖拽手柄 */}
                            <div
                              className="mt-1.5 cursor-grab text-stone-400 hover:text-stone-700 active:cursor-grabbing"
                              title="按住拖拽排序"
                            >
                              <GripVertical className="h-4 w-4" />
                            </div>

                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="default" className="font-mono text-[10px]">
                                  Beat {idx + 1}
                                </Badge>
                                <input
                                  type="text"
                                  value={beat.title}
                                  onChange={(e) =>
                                    updateBeatField(idx, { title: e.target.value })
                                  }
                                  className="min-w-[180px] flex-1 rounded border border-input bg-background px-2 py-1 text-xs font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                                />
                                <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                                  字数预算
                                  <input
                                    type="number"
                                    min={100}
                                    max={3000}
                                    step={50}
                                    value={beat.word_budget}
                                    onChange={(e) =>
                                      updateBeatField(idx, {
                                        word_budget: Math.max(100, Number(e.target.value) || 500),
                                      })
                                    }
                                    className="w-16 rounded border border-input bg-background px-1.5 py-0.5 font-mono text-xs text-stone-900"
                                  />
                                </label>
                              </div>

                              <textarea
                                value={beat.summary}
                                onChange={(e) =>
                                  updateBeatField(idx, { summary: e.target.value })
                                }
                                rows={2}
                                className="w-full rounded border border-input bg-background p-2 text-xs leading-relaxed text-stone-700 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                              />

                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <input
                                  type="text"
                                  value={beat.emotional_turn ?? ''}
                                  onChange={(e) =>
                                    updateBeatField(idx, { emotional_turn: e.target.value })
                                  }
                                  placeholder="可选：情绪转折（如：压抑 → 绝地反杀）"
                                  className="rounded border border-input bg-background/70 px-2 py-1 text-[11px] text-stone-700"
                                />
                                <input
                                  type="text"
                                  value={beat.hook_note ?? ''}
                                  onChange={(e) =>
                                    updateBeatField(idx, { hook_note: e.target.value })
                                  }
                                  placeholder="可选：钩子 / 伏笔回收备注"
                                  className="rounded border border-input bg-background/70 px-2 py-1 text-[11px] text-stone-700"
                                />
                              </div>
                            </div>

                            {/* 上移 / 下移 / 删除操作 */}
                            <div className="flex shrink-0 flex-col gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6"
                                disabled={idx === 0}
                                onClick={() => reorderBeats(idx, idx - 1)}
                                title="上移节拍"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6"
                                disabled={idx === editingBeats.length - 1}
                                onClick={() => reorderBeats(idx, idx + 1)}
                                title="下移节拍"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6 text-red-600 hover:bg-red-50 hover:text-red-700"
                                disabled={editingBeats.length <= 1}
                                onClick={() => removeBeatCard(idx)}
                                title="删除节拍"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </main>
        </div>
      </div>
    </div>
  )
}
