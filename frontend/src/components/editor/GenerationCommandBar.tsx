import { Sparkles, Square, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'

const WORD_TARGETS = [2000, 3000, 4000]

export function GenerationCommandBar() {
  const instruction = useStudioStore((s) => s.instruction)
  const setInstruction = useStudioStore((s) => s.setInstruction)
  const targetWordCount = useStudioStore((s) => s.targetWordCount)
  const setTargetWordCount = useStudioStore((s) => s.setTargetWordCount)
  const workflowStep = useStudioStore((s) => s.workflowStep)
  const startGenerateChapter = useStudioStore((s) => s.startGenerateChapter)
  const cancelGeneration = useStudioStore((s) => s.cancelGeneration)

  const isRunning =
    workflowStep === 'context_retrieval' ||
    workflowStep === 'outline_generation' ||
    workflowStep === 'wait_confirm' ||
    workflowStep === 'drafting' ||
    workflowStep === 'sidecar_review'

  return (
    <div className="shrink-0 border-t bg-card px-4 py-3">
      <div className="mx-auto flex max-w-[760px] flex-col gap-2">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <input
              id="chapter-instruction-input"
              type="text"
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isRunning) {
                  startGenerateChapter()
                }
              }}
              placeholder="输入本章写作指令（如：承接第41章毒箭伤势，在石洞深处回收第12章青铜铃伏笔…）"
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>

          {/* 目标字数快选 */}
          <div className="hidden items-center rounded-md border bg-background p-0.5 sm:flex">
            {WORD_TARGETS.map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => setTargetWordCount(num)}
                className={`rounded px-2 py-1 font-mono text-[11px] transition-colors ${
                  targetWordCount === num
                    ? 'bg-secondary font-medium text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {num / 1000}k字
              </button>
            ))}
          </div>

          {isRunning ? (
            <Button
              id="btn-cancel-generation"
              variant="outline"
              size="lg"
              onClick={cancelGeneration}
              className="shrink-0 border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              停止生成
            </Button>
          ) : (
            <Button
              id="btn-generate-chapter"
              size="lg"
              onClick={startGenerateChapter}
              className="shrink-0 px-4"
            >
              {workflowStep === 'completed' ? (
                <>
                  <RotateCcw className="h-3.5 w-3.5" />
                  重新生成本章
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  生成本章
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
