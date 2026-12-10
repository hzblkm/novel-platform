import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ListChecks,
  Play,
  Sparkles,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'

export function OutlineConfirmCard() {
  const workflowStep = useStudioStore((s) => s.workflowStep)
  const outlineText = useStudioStore((s) => s.outlineText)
  const outlineWaitMessage = useStudioStore((s) => s.outlineWaitMessage)
  const isOutlineConfirmed = useStudioStore((s) => s.isOutlineConfirmed)
  const setOutlineText = useStudioStore((s) => s.setOutlineText)
  const confirmOutlineAndDraft = useStudioStore((s) => s.confirmOutlineAndDraft)

  const [collapsedAfterConfirm, setCollapsedAfterConfirm] = useState(false)

  useEffect(() => {
    setCollapsedAfterConfirm(isOutlineConfirmed)
  }, [isOutlineConfirmed])

  const isWaitingConfirm = workflowStep === 'wait_confirm'
  const isStreamingOutline = workflowStep === 'outline_generation'
  const hasOutline = outlineText.length > 0 || isStreamingOutline

  if (!hasOutline && workflowStep === 'idle') {
    return (
      <div className="rounded-lg border border-dashed border-border bg-background/60 p-3.5">
        <div className="flex items-center gap-2 text-xs font-medium text-stone-700">
          <ListChecks className="h-4 w-4 text-stone-500" />
          细纲人工确认卡（Human-in-the-Loop）
        </div>
        <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
          点击中栏底部「生成本章」后，系统会先流式推演本章细纲并在{' '}
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10px]">
            wait_confirm
          </code>{' '}
          节点挂起，供你微调剧情节拍后再生成正文。
        </p>
      </div>
    )
  }

  return (
    <div
      id="outline-confirm-card"
      className={`rounded-lg border bg-card transition-all ${
        isWaitingConfirm
          ? 'border-amber-400 shadow-sm ring-1 ring-amber-300/60'
          : 'border-border'
      }`}
    >
      {/* 卡片头部 */}
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Sparkles
            className={`h-3.5 w-3.5 ${
              isWaitingConfirm ? 'text-amber-600' : 'text-stone-600'
            }`}
          />
          <span className="text-xs font-semibold text-stone-900">
            本章细纲确认
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isStreamingOutline && (
            <Badge variant="secondary" className="text-[10px]">
              <span className="streaming-dot h-1.5 w-1.5 rounded-full bg-stone-600" />
              outline_delta 推送中
            </Badge>
          )}
          {isWaitingConfirm && (
            <Badge variant="amber" className="text-[10px]">
              wait_confirm · 待确认
            </Badge>
          )}
          {isOutlineConfirmed && (
            <>
              <Badge variant="teal" className="text-[10px]">
                <CheckCircle2 className="h-3 w-3" />
                已确认
              </Badge>
              <button
                type="button"
                onClick={() => setCollapsedAfterConfirm((v) => !v)}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="展开或折叠细纲"
              >
                {collapsedAfterConfirm ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5" />
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* 卡片主体 */}
      {!(isOutlineConfirmed && collapsedAfterConfirm) && (
        <div className="p-3">
          {isWaitingConfirm && outlineWaitMessage && (
            <p className="mb-2 rounded-md bg-amber-50/90 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-900">
              {outlineWaitMessage}
            </p>
          )}

          {isWaitingConfirm ? (
            <textarea
              id="outline-editor-textarea"
              value={outlineText}
              onChange={(e) => setOutlineText(e.target.value)}
              rows={8}
              className="w-full resize-y rounded-md border border-input bg-background p-2.5 text-[11.5px] leading-relaxed text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
            />
          ) : (
            <div className="max-h-[168px] overflow-y-auto whitespace-pre-wrap rounded-md bg-background/70 p-2.5 text-[11.5px] leading-relaxed text-stone-700">
              {outlineText || '正在检索上下文记忆…'}
              {isStreamingOutline && (
                <span className="streaming-dot ml-0.5 inline-block h-3 w-1.5 bg-stone-700 align-middle" />
              )}
            </div>
          )}

          {isWaitingConfirm && (
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-muted-foreground">
                可直接编辑上述细纲节点
              </span>
              <Button
                id="btn-confirm-outline"
                size="sm"
                onClick={confirmOutlineAndDraft}
                className="h-8 px-3 text-xs"
              >
                <Play className="h-3 w-3 fill-current" />
                确认生成正文
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
