import { useState } from 'react'
import { AlertCircle, Database, RotateCcw, Undo2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { IS_MOCK_MODE, isValidWorkflowId } from '@/services/workflowClient'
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
  const workflowCheckpoint = useStudioStore((s) => s.workflowCheckpoint)
  const retryFailedWorkflow = useStudioStore((s) => s.retryFailedWorkflow)
  const workflowId = useStudioStore((s) => s.workflowId)
  const isRollingBackWorkflow = useStudioStore((s) => s.isRollingBackWorkflow)
  const rollbackActiveWorkflow = useStudioStore((s) => s.rollbackActiveWorkflow)
  const [confirmRollbackOpen, setConfirmRollbackOpen] = useState(false)

  const canRollback =
    !IS_MOCK_MODE &&
    isValidWorkflowId(workflowId) &&
    (workflowStep === 'completed' || workflowStep === 'sidecar_review')

  const currentIdx = STEP_ORDER[workflowStep]
  const failedIdx = workflowCheckpoint
    ? STEP_ORDER[workflowCheckpoint.failedStep]
    : -1

  return (
    <aside className="flex w-[348px] shrink-0 flex-col overflow-hidden border-l bg-card xl:w-[376px]">
      {/* 工作流状态机进度条 */}
      <div className="shrink-0 border-b px-3.5 py-2.5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <span className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            写作工作流 & 旁路审校
          </span>
          <span className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums text-muted-foreground">
            {workflowProgress}%
          </span>
        </div>

        {/* 5 步状态胶囊 */}
        <div className="mt-2 grid grid-cols-5 gap-1">
          {PIPELINE_STEPS.map((st, idx) => {
            const isFailedHere = workflowStep === 'error' && failedIdx === idx
            const doneBeforeFail = workflowStep === 'error' && failedIdx > idx
            const done =
              doneBeforeFail || currentIdx > idx || workflowStep === 'completed'
            const active = currentIdx === idx
            return (
              <div
                key={st.key}
                className={cn(
                  'rounded px-1.5 py-1 text-center text-[10.5px] font-medium transition-colors',
                  isFailedHere
                    ? 'bg-red-600 text-white'
                    : done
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

        <div className="mt-1.5 flex items-center justify-between gap-2">
          <p className="truncate text-[11px] text-muted-foreground">
            {workflowLabel}
          </p>
          {canRollback && !confirmRollbackOpen && (
            <button
              id="btn-rollback-workflow"
              type="button"
              onClick={() => setConfirmRollbackOpen(true)}
              className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-rose-700 hover:bg-rose-50"
              title="按 workflow_id 快照回滚本轮正文与已落账事实快照"
            >
              <Undo2 className="h-3 w-3" />
              撤销本轮
            </button>
          )}
        </div>

        {canRollback && confirmRollbackOpen && (
          <div
            id="card-rollback-confirm"
            className="mt-2 rounded-md border border-rose-300 bg-rose-50/90 p-2 text-[10.5px] text-rose-950"
          >
            <p className="leading-relaxed">
              确认撤销本轮？<strong>将丢弃本轮 AI 稿及之后本地未单独保存的修改</strong>
              ，并同步回滚本轮已落账的事实快照与待确认项。
            </p>
            <div className="mt-2 flex items-center justify-end gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[10.5px]"
                disabled={isRollingBackWorkflow}
                onClick={() => setConfirmRollbackOpen(false)}
              >
                取消
              </Button>
              <Button
                id="btn-confirm-rollback-workflow"
                type="button"
                variant="default"
                size="sm"
                disabled={isRollingBackWorkflow}
                className="h-6 bg-rose-700 px-2 text-[10.5px] text-white hover:bg-rose-800"
                onClick={async () => {
                  const ok = await rollbackActiveWorkflow()
                  if (ok) setConfirmRollbackOpen(false)
                }}
              >
                {isRollingBackWorkflow ? '回滚中…' : '确认整轮撤销'}
              </Button>
            </div>
          </div>
        )}

        {/* 工作流中断与断点续传卡片（retryWorkflow） */}
        {workflowStep === 'error' && workflowCheckpoint ? (
          <div
            id="workflow-retry-card"
            className="mt-2.5 rounded-lg border border-red-300 bg-red-50/85 p-2.5"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-red-950">
                    工作流中断 · 可断点续传
                  </span>
                  <Badge variant="danger" className="font-mono text-[9.5px]">
                    {workflowCheckpoint.errorCode}
                  </Badge>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-red-900/90">
                  {workflowCheckpoint.errorMessage}
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-1">
                  <Database className="h-3 w-3 text-red-700" />
                  <span className="text-[10px] text-red-800">step_artifacts:</span>
                  {workflowCheckpoint.savedArtifacts.map((art) => (
                    <span
                      key={art}
                      className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[9.5px] text-stone-700 ring-1 ring-red-200"
                    >
                      {art}
                    </span>
                  ))}
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] text-red-800">
                    from_step: {workflowCheckpoint.backendStep ?? workflowCheckpoint.failedStep}
                  </span>
                  <Button
                    id="btn-retry-workflow"
                    variant="default"
                    size="sm"
                    onClick={retryFailedWorkflow}
                    className="h-7 bg-red-700 px-2.5 text-[11px] text-white hover:bg-red-800"
                  >
                    <RotateCcw className="h-3 w-3" />
                    断点续传重试 (retryWorkflow)
                  </Button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          lastError && (
            <div className="mt-2 flex items-start gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{lastError}</span>
            </div>
          )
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
