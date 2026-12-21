import { useState } from 'react'
import {
  ArrowRight,
  CheckCircle2,
  MessageSquare,
  Sparkles,
} from 'lucide-react'
import {
  answerPlanModeApi,
  drawPlanModeSparksApi,
  startPlanModeApi,
  type PlanModeResponse,
} from '@/api/guidedPrewriting'
import type { BookBlueprint } from '@/api/prewriting'
import type { PlatformTarget } from '@/api/trendProfile'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

interface PlanModePanelProps {
  onCompleted: (kitId: string, blueprint: BookBlueprint) => void
}

export function PlanModePanel({ onCompleted }: PlanModePanelProps) {
  const showToast = useStudioStore((s) => s.showToast)

  const [idea, setIdea] = useState('')
  const [titleHint, setTitleHint] = useState('')
  const [platformTarget, setPlatformTarget] = useState<PlatformTarget>('fanqie')
  const [session, setSession] = useState<PlanModeResponse | null>(null)
  const [customAnswer, setCustomAnswer] = useState('')
  const [sparks, setSparks] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingSparks, setLoadingSparks] = useState(false)

  const handleStart = async () => {
    if (!idea.trim()) {
      showToast('请先输入一句话模糊灵感', 'warning')
      return
    }
    setLoading(true)
    try {
      const res = await startPlanModeApi({
        idea: idea.trim(),
        platform_target: platformTarget,
        title_hint: titleHint.trim() || undefined,
      })
      setSession(res)
      setSparks([])
      setCustomAnswer('')
    } catch (err) {
      showToast(`启动计划模式失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setLoading(false)
    }
  }

  const handleSubmitAnswer = async (answerText: string) => {
    if (!session || !answerText.trim()) return
    setLoading(true)
    try {
      const res = await answerPlanModeApi(session.session_id, answerText.trim())
      setSession(res)
      setSparks([])
      setCustomAnswer('')
      if (res.completed && res.blueprint) {
        onCompleted(res.kit_id, res.blueprint)
        showToast('5 问编辑审稿收敛完成！请在下方核对设定并一键建书', 'success')
      }
    } catch (err) {
      showToast(`提交回答失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setLoading(false)
    }
  }

  const handleDrawSparks = async () => {
    if (!session) return
    setLoadingSparks(true)
    try {
      const res = await drawPlanModeSparksApi(session.session_id)
      setSparks(res.sparks)
    } catch (err) {
      showToast(`抽灵感卡失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setLoadingSparks(false)
    }
  }

  return (
    <section
      id="plan-mode-panel"
      className="space-y-4 rounded-xl border bg-card p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-stone-900">
              计划模式 · AI 5 问编辑审稿立项
            </h3>
            <Badge variant="teal" className="text-[10px]">
              每轮 1 题 · 3 选项 + 自由输入
            </Badge>
          </div>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            只需一句模糊想法，连续 5 轮定向追问收敛核心危机、金手指代价、爽点名场面、反派阶梯与平台调性
          </p>
        </div>
        {session && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSession(null)
              setSparks([])
              setCustomAnswer('')
            }}
          >
            重新开始 5 问
          </Button>
        )}
      </div>

      {!session ? (
        <div className="space-y-3 rounded-xl border bg-background/60 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <label className="text-[11px] font-medium text-stone-700">书名（可选）</label>
              <input
                type="text"
                value={titleHint}
                onChange={(e) => setTitleHint(e.target.value)}
                placeholder="可先留空，收敛后微调"
                className="mt-1 w-full rounded-md border border-input bg-card px-3 py-1.5 text-xs"
              />
            </div>
            <div className="sm:col-span-7">
              <label className="text-[11px] font-medium text-stone-700">目标平台</label>
              <div className="mt-1 flex gap-2">
                {[
                  { id: 'fanqie' as const, label: '番茄免费留存' },
                  { id: 'qidian' as const, label: '起点付费长篇' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPlatformTarget(p.id)}
                    className={cn(
                      'rounded-md border px-3 py-1.5 text-xs font-medium',
                      platformTarget === p.id
                        ? 'border-teal-600 bg-teal-50 text-teal-900'
                        : 'border-input bg-card text-stone-700'
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="text-[11px] font-medium text-stone-700">
              一句话模糊灵感 <span className="text-rose-600">*</span>
            </label>
            <textarea
              id="textarea-plan-idea"
              rows={3}
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
              placeholder="例：暴雨夜被赶出武馆的小透明，意外看见所有人三秒后的失误动作。"
              className="mt-1 w-full rounded-md border border-input bg-card p-3 font-serif text-xs leading-relaxed"
            />
          </div>

          <div className="flex justify-end">
            <Button
              id="btn-start-plan-mode"
              variant="teal"
              size="sm"
              disabled={loading || !idea.trim()}
              onClick={() => void handleStart()}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              {loading ? '正在开启编辑审稿…' : '开始 AI 5 问追问'}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* 进度条 */}
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4, 5].map((n) => {
              const done = session.answers.some((a) => a.step === n)
              const active = !session.completed && session.current_step === n
              return (
                <div
                  key={n}
                  className={cn(
                    'flex-1 rounded-full py-1 text-center font-mono text-[10.5px] font-medium',
                    done
                      ? 'bg-teal-700 text-white'
                      : active
                        ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-400'
                        : 'bg-muted text-muted-foreground'
                  )}
                >
                  Q{n} {done ? '✓' : ''}
                </div>
              )
            })}
          </div>

          {/* 历史问答回顾 */}
          {session.answers.length > 0 && (
            <div className="space-y-1.5 rounded-lg border bg-background/50 p-3">
              {session.answers.map((ans) => (
                <div key={ans.step} className="flex items-start gap-2 text-[11px]">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
                  <div>
                    <span className="font-semibold text-stone-800">
                      Q{ans.step} {ans.question}：
                    </span>
                    <span className="text-stone-600">{ans.answer}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* 当前追问卡片 */}
          {!session.completed && session.next_question && (
            <div className="space-y-3 rounded-xl border border-teal-300/80 bg-teal-50/35 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Badge variant="amber" className="font-mono text-[10px]">
                    第 {session.next_question.step} / 5 问 · {session.next_question.title}
                  </Badge>
                  <h4 className="mt-1.5 text-sm font-semibold text-stone-900">
                    {session.next_question.prompt}
                  </h4>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loadingSparks}
                  onClick={() => void handleDrawSparks()}
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                  {loadingSparks ? '抽卡中…' : '这题没头绪？抽 3 张灵感卡'}
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                {session.next_question.options.map((opt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={loading}
                    onClick={() => void handleSubmitAnswer(opt)}
                    className="rounded-lg border border-border bg-card p-3 text-left text-xs leading-relaxed text-stone-800 transition-all hover:border-teal-600 hover:bg-teal-50/60"
                  >
                    <span className="mb-1 block font-mono text-[10px] font-semibold text-teal-700">
                      推荐方案 {idx + 1}
                    </span>
                    {opt}
                  </button>
                ))}
              </div>

              {sparks.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50/70 p-3">
                  <div className="text-[11px] font-semibold text-amber-900">
                    灵感救急卡（点击直接使用）：
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-3">
                    {sparks.map((s, idx) => (
                      <button
                        key={idx}
                        type="button"
                        disabled={loading}
                        onClick={() => void handleSubmitAnswer(s)}
                        className="rounded-md border border-amber-200 bg-card p-2.5 text-left text-[11px] leading-relaxed text-stone-800 hover:border-amber-500"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                <input
                  type="text"
                  value={customAnswer}
                  onChange={(e) => setCustomAnswer(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && customAnswer.trim()) {
                      e.preventDefault()
                      void handleSubmitAnswer(customAnswer)
                    }
                  }}
                  placeholder="也可以直接输入你的自定义设定…"
                  className="flex-1 rounded-md border border-input bg-card px-3 py-1.5 text-xs"
                />
                <Button
                  type="button"
                  variant="teal"
                  size="sm"
                  disabled={loading || !customAnswer.trim()}
                  onClick={() => void handleSubmitAnswer(customAnswer)}
                >
                  提交并继续
                </Button>
              </div>
            </div>
          )}

          {session.completed && (
            <div className="rounded-lg border border-teal-300 bg-teal-50/70 px-4 py-3 text-xs font-medium text-teal-900">
              5 问编辑审稿已全部收敛！请在下方核对蓝图摘要与 TrendStyleProfile 后点击一键建书。
            </div>
          )}
        </div>
      )}
    </section>
  )
}
