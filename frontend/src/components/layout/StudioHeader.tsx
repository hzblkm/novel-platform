import { useEffect, useRef, useState } from 'react'
import {
  AlertOctagon,
  BookOpen,
  BookOpenCheck,
  ChevronDown,
  Compass,
  Download,
  FileCode2,
  FileText,
  History,
  KeyRound,
  ListTree,
  PenLine,
  Radio,
  Sparkles,
  ZapOff,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { IS_MOCK_MODE } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

export function StudioHeader() {
  const workflowStep = useStudioStore((s) => s.workflowStep)
  const factSnapshot = useStudioStore((s) => s.factSnapshot)
  const byokConfig = useStudioStore((s) => s.byokConfig)
  const worldBible = useStudioStore((s) => s.worldBible)
  const activeWorkspaceView = useStudioStore((s) => s.activeWorkspaceView)
  const activeBranchMode = useStudioStore((s) => s.activeBranchMode)
  const activeTrendProfile = useStudioStore((s) => s.activeTrendProfile)
  const books = useStudioStore((s) => s.books)
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const activeBook = books.find((b) => b.id === activeBookId)
  const setActiveWorkspaceView = useStudioStore((s) => s.setActiveWorkspaceView)
  const openOutlineDrawer = useStudioStore((s) => s.openOutlineDrawer)
  const openByokModal = useStudioStore((s) => s.openByokModal)
  const openBookSwitcher = useStudioStore((s) => s.openBookSwitcher)
  const openWorldBible = useStudioStore((s) => s.openWorldBible)
  const openTitleBlurb = useStudioStore((s) => s.openTitleBlurb)
  const exportFullBook = useStudioStore((s) => s.exportFullBook)
  const simulateHistoricalChapterEdit = useStudioStore(
    (s) => s.simulateHistoricalChapterEdit
  )
  const triggerMock409Conflict = useStudioStore((s) => s.triggerMock409Conflict)
  const triggerMockWorkflowFailure = useStudioStore(
    (s) => s.triggerMockWorkflowFailure
  )

  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const exportRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!exportMenuOpen) return
    const handleOutside = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', handleOutside)
    return () => window.removeEventListener('mousedown', handleOutside)
  }, [exportMenuOpen])

  const shortModel = byokConfig.model.split('/').pop() ?? byokConfig.model

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b bg-card px-4">
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-stone-900 text-stone-50">
          <BookOpen className="h-4 w-4" />
        </div>
        <span className="hidden text-sm font-semibold tracking-tight text-stone-900 sm:inline">
          墨衡
        </span>

        {/* 模式切换胶囊：写作工作台 / 立项策划台 */}
        <div className="flex shrink-0 items-center rounded-lg border bg-muted/60 p-0.5">
          <button
            id="nav-writing-studio"
            type="button"
            onClick={() => setActiveWorkspaceView('studio')}
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors',
              activeWorkspaceView === 'studio'
                ? 'bg-card text-stone-900 shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <PenLine className="h-3 w-3 text-stone-700" />
            <span>写作工作台</span>
          </button>
          <button
            id="nav-prewriting-hub"
            type="button"
            onClick={() => setActiveWorkspaceView('prewriting')}
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors',
              activeWorkspaceView === 'prewriting'
                ? 'bg-teal-700 text-white shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Compass className="h-3 w-3" />
            <span>立项策划台</span>
          </button>
        </div>

        {activeWorkspaceView === 'prewriting' ? (
          <nav
            id="prewriting-header-steps"
            aria-label="立项进度引导"
            className="hidden items-center gap-1.5 rounded-lg border border-teal-200/70 bg-teal-50/60 px-2.5 py-1 text-[11px] font-medium text-teal-900 md:flex"
          >
            <span className="inline-flex items-center gap-1 font-semibold text-teal-950">
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-teal-700 font-mono text-[10px] text-white">
                1
              </span>
              选模式孵化蓝图
            </span>
            <span className="text-teal-400">→</span>
            <span className="inline-flex items-center gap-1 text-teal-800">
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-teal-100 font-mono text-[10px] text-teal-800 ring-1 ring-teal-300">
                2
              </span>
              核对风向与文风
            </span>
            <span className="text-teal-400">→</span>
            <span className="inline-flex items-center gap-1 text-teal-800">
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-teal-100 font-mono text-[10px] text-teal-800 ring-1 ring-teal-300">
                3
              </span>
              建书开写
            </span>
          </nav>
        ) : (
          <>
            <span className="hidden text-border sm:inline">/</span>

            {/* 书架切换入口 */}
            <button
              id="btn-open-bookshelf"
              type="button"
              onClick={openBookSwitcher}
              title="打开书架：切换作品或新建作品"
              className="inline-flex max-w-[165px] items-center gap-1 rounded-md px-2 py-1 font-serif text-sm font-medium text-stone-900 transition-colors hover:bg-muted"
            >
              <span className="truncate">《{worldBible.title}》</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </button>

            {/* 当前作品分支微标 */}
            <Badge
              variant={activeBranchMode === 'A_gold_first' ? 'amber' : 'teal'}
              className="hidden shrink-0 font-mono text-[10px] lg:inline-flex"
              title="当前作品开发分支，点击「三级大纲树」可随时切换并检查对齐"
            >
              {activeBranchMode === 'A_gold_first' ? 'A · 黄金三章' : 'B · 大纲骨架'}
            </Badge>

            {/* 绑定的风向与文风契约版本微标 */}
            {(activeTrendProfile || activeBook?.trend_profile_id) && (
              <Badge
                id="badge-active-trend-profile"
                variant="outline"
                className="hidden shrink-0 border-teal-300 bg-teal-50/70 font-mono text-[10px] text-teal-900 xl:inline-flex"
                title={`策略契约 ${activeTrendProfile?.name ?? 'TrendStyleProfile'}（冲突裁决原则：15维事实账本 ledger > profile）`}
              >
                {activeTrendProfile?.platform_target === 'qidian' ? '起点契约' : '番茄契约'} v
                {activeTrendProfile?.version ?? activeBook?.trend_profile_version ?? 1}
              </Badge>
            )}

            {/* 三级大纲树快捷入口 */}
            <Button
              id="btn-open-outline-studio"
              variant="ghost"
              size="sm"
              onClick={openOutlineDrawer}
              title="打开三级重型大纲树（L1 总纲 / L2 分卷 / L3 精细章纲节拍）"
              className="text-stone-700"
            >
              <ListTree className="h-3.5 w-3.5 text-amber-600" />
              <span className="hidden md:inline">三级大纲树</span>
            </Button>

            {/* 世界观圣经入口 */}
            <Button
              id="btn-open-world-bible"
              variant="ghost"
              size="sm"
              onClick={openWorldBible}
              title="编辑作品世界观圣经与核心硬约束"
              className="text-stone-700"
            >
              <BookOpenCheck className="h-3.5 w-3.5 text-teal-700" />
              <span className="hidden md:inline">世界观圣经</span>
              <span className="rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">
                {worldBible.hardConstraints.length}
              </span>
            </Button>

            {/* 商业书名 + 简介生成器入口 */}
            <Button
              id="btn-open-title-blurb"
              variant="ghost"
              size="sm"
              onClick={openTitleBlurb}
              title="商业书名 + 简介生成器（一次返回 10 个书名 + 3 版简介）"
              className="text-stone-700"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-600" />
              <span className="hidden lg:inline">书名简介</span>
            </Button>

            {/* 导出全书下拉 */}
            <div ref={exportRef} className="relative">
              <Button
                id="btn-export-book"
                variant="ghost"
                size="sm"
                onClick={() => setExportMenuOpen((v) => !v)}
                title="导出全书 Markdown / TXT"
                className="text-stone-700"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">导出全书</span>
              </Button>
              {exportMenuOpen && (
                <div
                  id="export-book-menu"
                  className="absolute left-0 top-9 z-40 w-44 rounded-lg border bg-card p-1 shadow-lg"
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
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {/* Mock 异常与协作调试快捷触发栏 */}
        {IS_MOCK_MODE && (
          <div className="hidden items-center gap-1 rounded-md border border-dashed border-stone-300 bg-background/80 px-1.5 py-0.5 xl:flex">
            <span className="px-1 font-mono text-[10px] text-muted-foreground">
              Mock调试
            </span>
            <button
              id="btn-simulate-409"
              type="button"
              onClick={triggerMock409Conflict}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-amber-800 transition-colors hover:bg-amber-100"
              title="触发 HTTP 409 乐观锁版本冲突弹窗"
            >
              <AlertOctagon className="h-3 w-3 text-amber-600" />
              409 冲突
            </button>
            <span className="text-border">|</span>
            <button
              id="btn-simulate-workflow-error"
              type="button"
              onClick={triggerMockWorkflowFailure}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-red-700 transition-colors hover:bg-red-100"
              title="模拟工作流在 drafting 阶段失败中断，验证 retryWorkflow 断点续传"
            >
              <ZapOff className="h-3 w-3 text-red-600" />
              工作流中断
            </button>
          </div>
        )}

        {activeWorkspaceView === 'studio' && !factSnapshot.is_dirty && (
          <Button
            id="btn-simulate-history-edit"
            variant="outline"
            size="sm"
            onClick={() => simulateHistoricalChapterEdit('ch_41')}
            title="模拟改写历史章节，验证后续快照 is_dirty=true 预警横幅"
          >
            <History className="h-3.5 w-3.5 text-amber-600" />
            <span className="hidden 2xl:inline">改写历史章</span>
          </Button>
        )}

        {/* BYOK 模型设置入口 */}
        <Button
          id="btn-open-byok"
          variant="outline"
          size="sm"
          onClick={openByokModal}
          title="配置 BYOK 生成模型与加密密钥（Embedding 固定 BGE-M3 1024 维）"
        >
          <KeyRound className="h-3.5 w-3.5 text-stone-700" />
          <span>模型设置</span>
          <span className="hidden font-mono text-[10px] text-muted-foreground 2xl:inline">
            · {shortModel}
          </span>
        </Button>

        <Badge
          variant={IS_MOCK_MODE ? 'teal' : 'outline'}
          className="font-mono text-[10.5px]"
        >
          <Radio className="h-3 w-3" />
          {IS_MOCK_MODE ? 'MOCK' : 'LIVE'}
        </Badge>

        <Badge
          variant="outline"
          className="hidden font-mono text-[10.5px] 2xl:inline-flex"
        >
          step: {workflowStep}
        </Badge>
      </div>
    </header>
  )
}
