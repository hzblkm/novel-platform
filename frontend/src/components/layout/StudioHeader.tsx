import { useEffect, useRef, useState } from 'react'
import {
  AlertOctagon,
  BookOpen,
  BookOpenCheck,
  ChevronDown,
  Download,
  FileCode2,
  FileText,
  History,
  KeyRound,
  Radio,
  ZapOff,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { IS_MOCK_MODE } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'

export function StudioHeader() {
  const workflowStep = useStudioStore((s) => s.workflowStep)
  const factSnapshot = useStudioStore((s) => s.factSnapshot)
  const byokConfig = useStudioStore((s) => s.byokConfig)
  const worldBible = useStudioStore((s) => s.worldBible)
  const openByokModal = useStudioStore((s) => s.openByokModal)
  const openBookSwitcher = useStudioStore((s) => s.openBookSwitcher)
  const openWorldBible = useStudioStore((s) => s.openWorldBible)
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
        <span className="hidden text-border sm:inline">/</span>

        {/* 书架切换入口 */}
        <button
          id="btn-open-bookshelf"
          type="button"
          onClick={openBookSwitcher}
          title="打开书架：切换作品或新建作品"
          className="inline-flex max-w-[190px] items-center gap-1 rounded-md px-2 py-1 font-serif text-sm font-medium text-stone-900 transition-colors hover:bg-muted"
        >
          <span className="truncate">《{worldBible.title}》</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </button>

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

        {!factSnapshot.is_dirty && (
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
