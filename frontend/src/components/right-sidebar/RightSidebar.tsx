import { AlertCircle } from 'lucide-react'
import { Separator } from '@/components/ui/separator'
import { useStudioStore } from '@/store/useStudioStore'
import type { WorkflowStep } from '@/types/studio'
import { cn } from '@/lib/utils'
import { OutlineConfirmCard } from './OutlineConfirmCard'
import { SidecarReviewPanel } from './SidecarReviewPanel'

const PIPELINE_STEPS: { key: WorkflowStep; label: string }[] = [
  { key: 'context_retrieval', label: '检索' },
  { key: 'outline_generation', label: '细纲' },
  { key: 'wait_confirm', label: '确认' },
  { key: 'drafting', label: '正文' },
  { key: 'sidecar_review', label: '审校' },
]

const STEP_ORDER: Record<WorkflowStep, number> = {
  idle: -1,
  context_retrieval: 0,
  outline_generation: 1,
  wait_confirm: 2,
  drafting: 3,
  sidecar_review: 4,
  completed: 5,
  error: -1,
}

export function RightSidebar() {
  const workflowStep = useStudioStore((s) => s.workflowStep)
  const workflowLabel = useStudioStore((s) => s.workflowLabel)
  const workflowProgress = useStudioStore((s) => s.workflowProgress)
  const lastError = useStudioStore((s) => s.lastError)

  const currentIdx = STEP_ORDER[workflowStep]

  return (
    <aside className="flex w-[348px] shrink-0 flex-col overflow-hidden border-l bg-card xl:w-[376px]">
      {/* 工作流状态机进度条 */}
      <div className="shrink-0 border-b px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            写作工作流 & 旁路审校
          </span>
          <span className="font-mono text-[10px] text-muted-foreground">
            {workflowProgress}%
          </span>
        </div>

        {/* 5 步状态胶囊 */}
        <div className="mt-2 grid grid-cols-5 gap-1">
          {PIPELINE_STEPS.map((st, idx) => {
            const done = currentIdx > idx || workflowStep === 'completed'
            const active = currentIdx === idx
            return (
              <div
                key={st.key}
                className={cn(
                  'rounded px-1.5 py-1 text-center text-[10.5px] font-medium transition-colors',
                  done
                    ? 'bg-teal-700/15 text-teal-900'
                    : active
                      ? st.key === 'wait_confirm'
                        ? 'bg-amber-500 text-white'
                        : 'bg-stone-900 text-stone-50'
                      : 'bg-muted text-muted-foreground'
                )}
              >
                {st.label}
              </div>
            )
          })}
        </div>

        <p className="mt-1.5 truncate text-[11px] text-muted-foreground">
          {workflowLabel}
        </p>

        {lastError && (
          <div className="mt-2 flex items-start gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{lastError}</span>
          </div>
        )}
      </div>

      {/* 主体：细纲人工确认卡片 + 旁路门禁/去AI味列表 */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3">
        <div className="shrink-0">
          <OutlineConfirmCard />
        </div>
        <Separator />
        <SidecarReviewPanel />
      </div>
    </aside>
  )
}
