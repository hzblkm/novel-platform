import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  BarChart3,
  BookOpenCheck,
  Bookmark,
  Download,
  FileCode2,
  FileSearch,
  FileText,
  FolderKanban,
  GitFork,
  HelpCircle,
  History,
  Home,
  LayoutList,
  Palette,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
  Wand2,
  X,
  Zap,
} from 'lucide-react'
import {
  dispatchDraftToExtension,
  isPublisherExtensionReady,
  preparePublishDrafts,
} from '@/api/publisher'
import { GuideMapDrawer } from '@/components/layout/GuideMapDrawer'
import { Button } from '@/components/ui/button'
import { RankSyncInstallModal } from '@/features/prewriting/RankSyncInstallModal'
import { useStudioStore } from '@/store/useStudioStore'
import {
  type WorkbenchTabKind,
  useWorkbenchStore,
} from '@/store/useWorkbenchStore'
import { cn } from '@/lib/utils'

function getTabIcon(kind: WorkbenchTabKind) {
  switch (kind) {
    case 'home':
      return Home
    case 'chapter':
      return FileText
    case 'world_bible':
      return BookOpenCheck
    case 'characters':
      return Users
    case 'relations':
      return GitFork
    case 'factions':
      return ShieldAlert
    case 'outline':
      return LayoutList
    case 'foreshadowing':
      return Bookmark
    case 'style_lab':
      return Palette
    case 'prewriting':
      return Zap
    case 'assets':
      return FolderKanban
    case 'story_status':
      return Activity
    case 'chapter_polish':
      return Wand2
    case 'chapter_analyze':
      return FileSearch
    case 'settings':
      return Settings
    default:
      return BarChart3
  }
}

export function WorkspaceTabBar() {
  const tabs = useWorkbenchStore((s) => s.tabs)
  const activeTabId = useWorkbenchStore((s) => s.activeTabId)
  const setActiveTab = useWorkbenchStore((s) => s.setActiveTab)
  const closeTab = useWorkbenchStore((s) => s.closeTab)

  const worldBible = useStudioStore((s) => s.worldBible)
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const volumes = useStudioStore((s) => s.volumes)
  const activeChapterId = useStudioStore((s) => s.activeChapterId)
  const factSnapshot = useStudioStore((s) => s.factSnapshot)
  const openBookSwitcher = useStudioStore((s) => s.openBookSwitcher)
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
  const [guideOpen, setGuideOpen] = useState(false)

  const exportRef = useRef<HTMLDivElement | null>(null)
  const historyRef = useRef<HTMLDivElement | null>(null)

  const allChapters = volumes.flatMap((v) => v.chapters)
  const activeChapter = allChapters.find((c) => c.id === activeChapterId)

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
    <header
      id="workspace-tab-bar"
      className="workbench-tabbar-surface flex h-10 shrink-0 items-center justify-between gap-2 border-b px-2"
    >
      {/* 左侧：可滚动的多标签页签 */}
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1">
        {tabs.map((tab) => {
          const Icon = getTabIcon(tab.kind)
          const active = tab.id === activeTabId
          const closable = tab.closable !== false && !tab.pinned
          return (
            <div
              key={tab.id}
              id={`workbench-tab-${tab.id}`}
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'group flex h-7 max-w-[200px] shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-[11.5px] transition-colors select-none',
                active
                  ? 'workbench-nav-active font-medium shadow-sm'
                  : 'border-transparent bg-transparent text-muted-foreground hover:bg-muted/80 hover:text-foreground'
              )}
              title={tab.title}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{tab.title}</span>
              {closable && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    closeTab(tab.id)
                  }}
                  aria-label={`关闭 ${tab.title}`}
                  className="ml-0.5 rounded p-0.5 opacity-55 transition-opacity hover:bg-black/10 hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )
        })}
      </div>

      {/* 右侧：当前书名徽章 + 高频书内工具 */}
      <div className="flex shrink-0 items-center gap-1 border-l border-border/70 pl-2">
        {activeBookId && (
          <button
            type="button"
            onClick={openBookSwitcher}
            className="hidden max-w-[140px] items-center gap-1 rounded-md border border-border/70 bg-card/70 px-2 py-0.5 font-serif text-[11px] font-medium text-foreground transition-colors hover:border-primary/40 xl:inline-flex"
            title="切换作品"
          >
            <span className="truncate">《{worldBible.title}》</span>
          </button>
        )}

        {/* 改写历史章 */}
        <div ref={historyRef} className="relative">
          <Button
            id="btn-simulate-history-edit"
            variant="ghost"
            size="sm"
            onClick={openHistoryPanel}
            title="改写历史章节（触发后续快照 is_dirty=true 标脏与向量重算）"
            className="h-7 px-2 text-[11px] text-foreground/80"
          >
            <History className="h-3.5 w-3.5 text-amber-600" />
            <span className="hidden 2xl:inline">改写历史章</span>
          </Button>
          {historyMenuOpen && (
            <div
              id="history-rewrite-popover"
              className="absolute right-0 top-8 z-50 w-80 rounded-lg border bg-card p-3 shadow-xl"
            >
              <div className="text-xs font-semibold text-foreground">
                改写历史章（触发快照标脏保护）
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                修改已发布历史章节后，系统将异步重算本章{' '}
                <code className="rounded bg-muted px-1 font-mono text-[10px]">lore_chunks</code>{' '}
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
                    className="mt-2.5 block text-[11px] font-medium text-foreground/85"
                  >
                    选择目标章节
                  </label>
                  <select
                    id="select-history-chapter"
                    value={selectedHistoryChapterId}
                    onChange={(e) => setSelectedHistoryChapterId(e.target.value)}
                    className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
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
                      确认改写
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* 推送番茄草稿箱 */}
        <Button
          id="btn-push-chapter-draft"
          variant="ghost"
          size="sm"
          disabled={pushingDraft || !activeChapter}
          onClick={() => void handlePushCurrentChapterDraft()}
          title="推送当前章节到番茄作家草稿箱"
          className="h-7 px-2 text-[11px] text-foreground/80"
        >
          <Send className="h-3.5 w-3.5 text-teal-700" />
          <span className="hidden lg:inline">{pushingDraft ? '推送中…' : '推送草稿'}</span>
        </Button>

        {/* 发布前预审 */}
        <Button
          id="btn-open-batch-audit"
          variant="ghost"
          size="sm"
          onClick={() => {
            setExportMenuOpen(false)
            setHistoryMenuOpen(false)
            openBatchAudit()
          }}
          title="发布前批次去 AI 味、文风偏离预审与清洗导出"
          className="h-7 px-2 text-[11px] text-foreground/80"
        >
          <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
          <span className="hidden md:inline">预审</span>
        </Button>

        {/* 导出 MD/TXT */}
        <div ref={exportRef} className="relative">
          <Button
            id="btn-export-book"
            variant="ghost"
            size="sm"
            onClick={() => setExportMenuOpen((v) => !v)}
            title="导出全书 Markdown / TXT"
            className="h-7 px-2 text-[11px] text-foreground/80"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">导出</span>
          </Button>
          {exportMenuOpen && (
            <div
              id="export-book-menu"
              className="absolute right-0 top-8 z-50 w-44 rounded-lg border bg-card p-1 shadow-xl"
            >
              <button
                id="btn-export-md"
                type="button"
                onClick={() => {
                  exportFullBook('md')
                  setExportMenuOpen(false)
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-muted"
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
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-muted"
              >
                <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                导出纯文本 (.txt)
              </button>
            </div>
          )}
        </div>

        {/* 创作地图 ? */}
        <Button
          id="btn-open-guide-map"
          variant="ghost"
          size="icon"
          onClick={() => setGuideOpen(true)}
          title="打开墨衡 4 步创作地图"
          aria-label="打开创作地图"
          className="h-7 w-7 text-muted-foreground hover:text-foreground"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </Button>
      </div>

      <RankSyncInstallModal
        isOpen={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        mode="publisher"
      />
      <GuideMapDrawer open={guideOpen} onClose={() => setGuideOpen(false)} />
    </header>
  )
}
