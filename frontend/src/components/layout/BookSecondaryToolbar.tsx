import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookOpenCheck,
  ChevronDown,
  Download,
  FileCode2,
  FileText,
  History,
  ListTree,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import {
  dispatchDraftToExtension,
  isPublisherExtensionReady,
  preparePublishDrafts,
} from '@/api/publisher'
import { RankSyncInstallModal } from '@/features/prewriting/RankSyncInstallModal'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { IS_MOCK_MODE } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'

export function BookSecondaryToolbar() {
  const factSnapshot = useStudioStore((s) => s.factSnapshot)
  const worldBible = useStudioStore((s) => s.worldBible)
  const activeBranchMode = useStudioStore((s) => s.activeBranchMode)
  const activeTrendProfile = useStudioStore((s) => s.activeTrendProfile)
  const books = useStudioStore((s) => s.books)
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const volumes = useStudioStore((s) => s.volumes)
  const activeChapterId = useStudioStore((s) => s.activeChapterId)
  const openOutlineDrawer = useStudioStore((s) => s.openOutlineDrawer)
  const openBookSwitcher = useStudioStore((s) => s.openBookSwitcher)
  const openWorldBible = useStudioStore((s) => s.openWorldBible)
  const openTitleBlurb = useStudioStore((s) => s.openTitleBlurb)
  const openBatchAudit = useStudioStore((s) => s.openBatchAudit)
  const exportFullBook = useStudioStore((s) => s.exportFullBook)
  const simulateHistoricalChapterEdit = useStudioStore(
    (s) => s.simulateHistoricalChapterEdit
  )
  const showToast = useStudioStore((s) => s.showToast)

  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [historyMenuOpen, setHistoryMenuOpen] = useState(false)
  const [selectedHistoryChapterId, setSelectedHistoryChapterId] = useState('')
  const [pushingDraft, setPushingDraft] = useState(false)
  const [installModalOpen, setInstallModalOpen] = useState(false)
  const exportRef = useRef<HTMLDivElement | null>(null)
  const historyRef = useRef<HTMLDivElement | null>(null)

  const allChapters = volumes.flatMap((v) => v.chapters)

  useEffect(() => {
    if (!exportMenuOpen && !historyMenuOpen) return
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node
      if (exportMenuOpen && exportRef.current && !exportRef.current.contains(target)) {
        setExportMenuOpen(false)
      }
      if (historyMenuOpen && historyRef.current && !historyRef.current.contains(target)) {
        setHistoryMenuOpen(false)
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportMenuOpen(false)
        setHistoryMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', handleOutside)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('mousedown', handleOutside)
      window.removeEventListener('keydown', handleKey)
    }
  }, [exportMenuOpen, historyMenuOpen])

  const openHistoryPanel = () => {
    if (!historyMenuOpen) {
      const fallback =
        allChapters.find((c) => c.id === activeChapterId) ??
        allChapters.find((c) => c.status === 'published') ??
        allChapters[0]
      setSelectedHistoryChapterId(fallback?.id ?? '')
    }
    setExportMenuOpen(false)
    setHistoryMenuOpen((v) => !v)
  }

  const activeBook = books.find((b) => b.id === activeBookId)
  const activeChapter = allChapters.find((c) => c.id === activeChapterId)
  const hasOpenBook = IS_MOCK_MODE || Boolean(activeBookId)
  if (!hasOpenBook) return null

  const handlePushCurrentChapterDraft = async () => {
    if (!isPublisherExtensionReady()) {
      setInstallModalOpen(true)
      return
    }
    if (!activeBookId || !activeChapter) {
      showToast('请先选择要推送的章节', 'warning')
      return
    }
    setPushingDraft(true)
    try {
      const prepared = await preparePublishDrafts({
        platform: 'fanqie',
        book_id: activeBookId,
        book_title: worldBible.title,
        chapter_numbers: [activeChapter.number],
      })
      dispatchDraftToExtension(prepared)
      const warnSuffix =
        prepared.warnings.length > 0 ? `（提醒：${prepared.warnings[0]}）` : ''
      showToast(
        `已准备第 ${activeChapter.number} 章草稿（${prepared.total_words} 字），正在打开番茄作家后台${warnSuffix}`,
        prepared.warnings.length > 0 ? 'warning' : 'success'
      )
    } catch (err) {
      showToast(
        `推送草稿失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setPushingDraft(false)
    }
  }

  return (
    <div
      id="book-secondary-toolbar"
      className="flex h-10 shrink-0 items-center justify-between gap-2 border-b bg-card/90 px-4"
    >
      {/* 左侧：← 书架 / 《书名》 / 黄金三章 / 契约标签 */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          id="btn-open-bookshelf"
          type="button"
          onClick={openBookSwitcher}
          title="打开书架：切换作品或新建作品"
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-stone-600 transition-colors hover:bg-muted hover:text-stone-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>书架</span>
        </button>

        <span className="text-border">/</span>

        <button
          type="button"
          onClick={openBookSwitcher}
          title="切换当前打开的作品"
          className="inline-flex max-w-[200px] items-center gap-1 rounded-md px-1.5 py-0.5 font-serif text-sm font-medium text-stone-900 transition-colors hover:bg-muted"
        >
          <span className="truncate">《{worldBible.title}》</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </button>

        <Badge
          variant={activeBranchMode === 'A_gold_first' ? 'amber' : 'teal'}
          className="hidden shrink-0 font-mono text-[10px] sm:inline-flex"
          title="当前作品开发分支，点击「三级大纲树」可随时切换并检查对齐"
        >
          {activeBranchMode === 'A_gold_first' ? 'A · 黄金三章' : 'B · 大纲骨架'}
        </Badge>

        {(activeTrendProfile || activeBook?.trend_profile_id) && (
          <Badge
            id="badge-active-trend-profile"
            variant="outline"
            className="hidden shrink-0 border-teal-300 bg-teal-50/70 font-mono text-[10px] text-teal-900 md:inline-flex"
            title={`策略契约 ${activeTrendProfile?.name ?? 'TrendStyleProfile'}（冲突裁决原则：15维事实账本 ledger > profile）`}
          >
            {activeTrendProfile?.platform_target === 'qidian' ? '起点契约' : '番茄契约'} v
            {activeTrendProfile?.version ?? activeBook?.trend_profile_version ?? 1}
          </Badge>
        )}
      </div>

      {/* 右侧：书内弹窗工具 */}
      <div className="flex shrink-0 items-center gap-1">
        <Button
          id="btn-open-outline-studio"
          variant="ghost"
          size="sm"
          onClick={openOutlineDrawer}
          title="打开三级重型大纲树（L1 总纲 / L2 分卷 / L3 精细章纲节拍）"
          className="h-7 px-2 text-[11.5px] text-stone-700"
        >
          <ListTree className="h-3.5 w-3.5 text-amber-600" />
          <span className="hidden md:inline">三级大纲树</span>
        </Button>

        <Button
          id="btn-open-world-bible"
          variant="ghost"
          size="sm"
          onClick={openWorldBible}
          title="编辑作品世界观圣经与核心硬约束"
          className="h-7 px-2 text-[11.5px] text-stone-700"
        >
          <BookOpenCheck className="h-3.5 w-3.5 text-teal-700" />
          <span className="hidden md:inline">世界观圣经</span>
          <span className="rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">
            {worldBible.hardConstraints.length}
          </span>
        </Button>

        <Button
          id="btn-open-title-blurb"
          variant="ghost"
          size="sm"
          onClick={openTitleBlurb}
          title="商业书名 + 简介生成器（一次返回 10 个书名 + 3 版简介）"
          className="h-7 px-2 text-[11.5px] text-stone-700"
        >
          <Sparkles className="h-3.5 w-3.5 text-amber-600" />
          <span className="hidden lg:inline">书名简介</span>
        </Button>

        <div ref={historyRef} className="relative">
          <Button
            id="btn-simulate-history-edit"
            variant="ghost"
            size="sm"
            onClick={openHistoryPanel}
            title="选择历史章节执行改写，验证后续快照 is_dirty=true 标脏与向量重算"
            className="h-7 px-2 text-[11.5px] text-stone-700"
          >
            <History className="h-3.5 w-3.5 text-amber-600" />
            <span className="hidden xl:inline">改写历史章</span>
          </Button>
          {historyMenuOpen && (
            <div
              id="history-rewrite-popover"
              className="absolute right-0 top-8 z-40 w-80 rounded-lg border bg-card p-3 shadow-lg"
            >
              <div className="text-xs font-semibold text-stone-900">
                改写历史章（触发快照标脏保护）
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                修改已发布历史章节后，系统将异步重算本章{' '}
                <code className="rounded bg-muted px-1 font-mono text-[10px]">
                  lore_chunks
                </code>{' '}
                并将后续{' '}
                <code className="rounded bg-muted px-1 font-mono text-[10px]">
                  fact_snapshots.is_dirty
                </code>{' '}
                置为 true。
              </p>

              {factSnapshot.is_dirty && (
                <div className="mt-2 rounded-md border border-amber-300 bg-amber-50/80 px-2.5 py-1.5 text-[11px] text-amber-900">
                  当前已存在待校对的脏快照标记，仍可继续选择目标章节触发改写保护。
                </div>
              )}

              {allChapters.length === 0 ? (
                <div className="mt-2.5 rounded-md border border-dashed px-2.5 py-3 text-center text-[11px] text-muted-foreground">
                  当前作品暂无章节可改写
                </div>
              ) : (
                <>
                  <label
                    htmlFor="select-history-chapter"
                    className="mt-2.5 block text-[11px] font-medium text-stone-700"
                  >
                    选择目标章节
                  </label>
                  <select
                    id="select-history-chapter"
                    value={selectedHistoryChapterId}
                    onChange={(e) => setSelectedHistoryChapterId(e.target.value)}
                    className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-stone-900"
                  >
                    {allChapters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        第 {ch.number} 章 · {ch.title || '未命名'}（v{ch.version}）
                      </option>
                    ))}
                  </select>
                  <div className="mt-3 flex items-center justify-end gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => setHistoryMenuOpen(false)}
                    >
                      取消
                    </Button>
                    <Button
                      id="btn-confirm-history-rewrite"
                      type="button"
                      variant="teal"
                      size="sm"
                      className="h-7 px-2.5 text-[11px]"
                      onClick={() => {
                        simulateHistoricalChapterEdit(selectedHistoryChapterId)
                        setHistoryMenuOpen(false)
                      }}
                    >
                      <History className="h-3 w-3" />
                      确认改写该章
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <Button
          id="btn-push-chapter-draft"
          variant="ghost"
          size="sm"
          disabled={pushingDraft || !activeChapter}
          onClick={() => void handlePushCurrentChapterDraft()}
          title="将当前选中章节清洗格式并推送到番茄作家草稿箱（仅填充，绝不自动发布）"
          className="h-7 px-2 text-[11.5px] text-stone-700"
        >
          <Send className="h-3.5 w-3.5 text-teal-700" />
          <span className="hidden lg:inline">{pushingDraft ? '推送中…' : '推送草稿箱'}</span>
        </Button>

        <Button
          id="btn-open-batch-audit"
          variant="ghost"
          size="sm"
          onClick={() => {
            setExportMenuOpen(false)
            setHistoryMenuOpen(false)
            openBatchAudit()
          }}
          title="发布前批次去 AI 味、文风偏离预审、双栏对照与一键导出清洗后 TXT"
          className="h-7 px-2 text-[11.5px] text-stone-700"
        >
          <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
          <span className="hidden md:inline">发布前预审</span>
        </Button>

        <div ref={exportRef} className="relative">
          <Button
            id="btn-export-book"
            variant="ghost"
            size="sm"
            onClick={() => setExportMenuOpen((v) => !v)}
            title="导出全书 Markdown / TXT"
            className="h-7 px-2 text-[11.5px] text-stone-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">导出全书</span>
          </Button>
          {exportMenuOpen && (
            <div
              id="export-book-menu"
              className="absolute right-0 top-8 z-40 w-44 rounded-lg border bg-card p-1 shadow-lg"
            >
              <button
                id="btn-export-md"
                type="button"
                onClick={() => {
                  exportFullBook('md')
                  setExportMenuOpen(false)
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-stone-800 hover:bg-muted"
              >
                <FileCode2 className="h-3.5 w-3.5 text-teal-700" />
                导出 Markdown (.md)
              </button>
              <button
                id="btn-export-txt"
                type="button"
                onClick={() => {
                  exportFullBook('txt')
                  setExportMenuOpen(false)
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-stone-800 hover:bg-muted"
              >
                <FileText className="h-3.5 w-3.5 text-stone-600" />
                导出纯文本 (.txt)
              </button>
            </div>
          )}
        </div>
      </div>
      <RankSyncInstallModal
        isOpen={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        mode="publisher"
      />
    </div>
  )
}
