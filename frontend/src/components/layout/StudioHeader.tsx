import { BookOpen, History, Radio } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { WORKSPACE_META } from '@/mocks/mockData'
import { IS_MOCK_MODE } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'

export function StudioHeader() {
  const workflowStep = useStudioStore((s) => s.workflowStep)
  const factSnapshot = useStudioStore((s) => s.factSnapshot)
  const simulateHistoricalChapterEdit = useStudioStore(
    (s) => s.simulateHistoricalChapterEdit
  )

  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b bg-card px-4">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-stone-900 text-stone-50">
            <BookOpen className="h-4 w-4" />
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold tracking-tight text-stone-900">
                墨衡 Novel Studio
              </span>
              <span className="text-border">/</span>
              <span className="font-serif text-sm font-medium text-stone-800">
                《{WORKSPACE_META.book_title}》
              </span>
            </div>
          </div>
        </div>

        <Badge variant="muted" className="hidden sm:inline-flex">
          {WORKSPACE_META.genre}
        </Badge>
      </div>

      <div className="flex items-center gap-2">
        {!factSnapshot.is_dirty && (
          <Button
            id="btn-simulate-history-edit"
            variant="outline"
            size="sm"
            onClick={() => simulateHistoricalChapterEdit('ch_41')}
            title="模拟改写第41章，验证后续快照 is_dirty=true 预警横幅"
          >
            <History className="h-3.5 w-3.5 text-amber-600" />
            模拟改写第41章
          </Button>
        )}

        <Badge
          variant={IS_MOCK_MODE ? 'teal' : 'outline'}
          className="font-mono text-[10.5px]"
        >
          <Radio className="h-3 w-3" />
          {IS_MOCK_MODE ? 'VITE_USE_MOCK=true' : 'LIVE API'}
        </Badge>

        <Badge variant="outline" className="hidden font-mono text-[10.5px] md:inline-flex">
          step: {workflowStep}
        </Badge>
      </div>
    </header>
  )
}
