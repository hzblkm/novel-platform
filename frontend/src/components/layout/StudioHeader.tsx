import {
  AlertOctagon,
  BookOpen,
  History,
  KeyRound,
  Radio,
  ZapOff,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { WORKSPACE_META } from '@/mocks/mockData'
import { IS_MOCK_MODE } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'

export function StudioHeader() {
  const workflowStep = useStudioStore((s) => s.workflowStep)
  const factSnapshot = useStudioStore((s) => s.factSnapshot)
  const byokConfig = useStudioStore((s) => s.byokConfig)
  const openByokModal = useStudioStore((s) => s.openByokModal)
  const simulateHistoricalChapterEdit = useStudioStore(
    (s) => s.simulateHistoricalChapterEdit
  )
  const triggerMock409Conflict = useStudioStore((s) => s.triggerMock409Conflict)
  const triggerMockWorkflowFailure = useStudioStore(
    (s) => s.triggerMockWorkflowFailure
  )

  const shortModel = byokConfig.model.split('/').pop() ?? byokConfig.model

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b bg-card px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-stone-900 text-stone-50">
            <BookOpen className="h-4 w-4" />
          </div>
          <div className="flex items-center gap-2 truncate">
            <span className="text-sm font-semibold tracking-tight text-stone-900">
              墨衡 Novel Studio
            </span>
            <span className="text-border">/</span>
            <span className="truncate font-serif text-sm font-medium text-stone-800">
              《{WORKSPACE_META.book_title}》
            </span>
          </div>
        </div>

        <Badge variant="muted" className="hidden xl:inline-flex">
          {WORKSPACE_META.genre}
        </Badge>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {/* Mock 异常与协作调试快捷触发栏 */}
        {IS_MOCK_MODE && (
          <div className="hidden items-center gap-1 rounded-md border border-dashed border-stone-300 bg-background/80 px-1.5 py-0.5 lg:flex">
            <span className="px-1 font-mono text-[10px] text-muted-foreground">
              Mock调试
            </span>
            <button
              id="btn-simulate-409"
              type="button"
              onClick={triggerMock409Conflict}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-amber-800 transition-colors hover:bg-amber-100"
              title="触发 HTTP 409 乐观锁版本冲突弹窗"
            >
              <AlertOctagon className="h-3 w-3 text-amber-600" />
              模拟 409 冲突
            </button>
            <span className="text-border">|</span>
            <button
              id="btn-simulate-workflow-error"
              type="button"
              onClick={triggerMockWorkflowFailure}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-red-700 transition-colors hover:bg-red-100"
              title="模拟工作流在 drafting 阶段失败中断，验证 retryWorkflow 断点续传"
            >
              <ZapOff className="h-3 w-3 text-red-600" />
              模拟工作流中断
            </button>
          </div>
        )}

        {!factSnapshot.is_dirty && (
          <Button
            id="btn-simulate-history-edit"
            variant="outline"
            size="sm"
            onClick={() => simulateHistoricalChapterEdit('ch_41')}
            title="模拟改写第41章，验证后续快照 is_dirty=true 预警横幅"
          >
            <History className="h-3.5 w-3.5 text-amber-600" />
            <span className="hidden sm:inline">改写第41章</span>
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
          <span className="hidden font-mono text-[10px] text-muted-foreground md:inline">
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
          className="hidden font-mono text-[10.5px] xl:inline-flex"
        >
          step: {workflowStep}
        </Badge>
      </div>
    </header>
  )
}
