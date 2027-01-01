import { useEffect, useRef } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Info,
  RotateCcw,
  TerminalSquare,
  Trash2,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { useWorkbenchStore } from '@/store/useWorkbenchStore'
import { cn } from '@/lib/utils'

export function WorkflowLogDrawer() {
  const isOpen = useWorkbenchStore((s) => s.logDrawerOpen)
  const setOpen = useWorkbenchStore((s) => s.setLogDrawerOpen)
  const logs = useWorkbenchStore((s) => s.workflowLogs)
  const clearLogs = useWorkbenchStore((s) => s.clearWorkflowLogs)

  const workflowStep = useStudioStore((s) => s.workflowStep)
  const workflowLabel = useStudioStore((s) => s.workflowLabel)
  const workflowProgress = useStudioStore((s) => s.workflowProgress)
  const workflowId = useStudioStore((s) => s.workflowId)
  const workflowCheckpoint = useStudioStore((s) => s.workflowCheckpoint)
  const retryFailedWorkflow = useStudioStore((s) => s.retryFailedWorkflow)

  const listEndRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (isOpen) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [isOpen, logs.length])

  if (!isOpen) return null

  return (
    <section
      id="workflow-log-drawer"
      aria-label="工作流运行日志抽屉"
      className="flex h-[210px] shrink-0 flex-col border-t bg-card shadow-[0_-6px_24px_rgba(0,0,0,0.06)]"
    >
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b bg-muted/40 px-3">
        <div className="flex min-w-0 items-center gap-2">
          <TerminalSquare className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="text-xs font-semibold text-foreground">工作流运行日志</span>
          <span className="truncate font-mono text-[10.5px] text-muted-foreground">
            {workflowId ? `wf: ${workflowId.slice(0, 8)}…` : '当前空闲'} · {workflowProgress}%
          </span>
          <span className="hidden truncate text-[11px] text-muted-foreground sm:inline">
            · {workflowLabel}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {workflowStep === 'error' && workflowCheckpoint && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={retryFailedWorkflow}
              className="h-6 border-destructive/40 px-2 text-[10.5px] text-destructive hover:bg-destructive/10"
            >
              <RotateCcw className="h-3 w-3" />
              断点重试
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={clearLogs}
            className="h-6 px-2 text-[10.5px] text-muted-foreground hover:text-foreground"
            title="清空日志"
          >
            <Trash2 className="h-3 w-3" />
            清空
          </Button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="收起日志抽屉"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 font-mono text-[11px]">
        {logs.length === 0 ? (
          <div className="flex h-full items-center justify-center text-muted-foreground">
            暂无工作流运行记录
          </div>
        ) : (
          <div className="space-y-1">
            {logs.map((item) => {
              const Icon =
                item.level === 'success'
                  ? CheckCircle2
                  : item.level === 'error' || item.level === 'warning'
                    ? AlertCircle
                    : Info
              return (
                <div
                  key={item.id}
                  className={cn(
                    'flex items-start gap-2 rounded px-2 py-1 leading-snug',
                    item.level === 'error'
                      ? 'bg-destructive/10 text-destructive'
                      : item.level === 'warning'
                        ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300'
                        : item.level === 'success'
                          ? 'bg-teal-500/10 text-teal-800 dark:text-teal-300'
                          : 'text-foreground/85 hover:bg-muted/50'
                  )}
                >
                  <span className="shrink-0 text-[10px] opacity-60">{item.timestamp}</span>
                  <Icon className="mt-0.5 h-3 w-3 shrink-0" />
                  <span className="shrink-0 rounded bg-muted px-1 py-0 text-[10px] text-muted-foreground">
                    {item.step}
                  </span>
                  <span className="min-w-0 flex-1 break-words">{item.message}</span>
                  {typeof item.progress === 'number' && (
                    <span className="shrink-0 text-[10px] opacity-65">{item.progress}%</span>
                  )}
                </div>
              )
            })}
            <div ref={listEndRef} />
          </div>
        )}
      </div>
    </section>
  )
}
