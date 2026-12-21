import { useState } from 'react'
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flame,
  Layers,
  ListChecks,
  RefreshCw,
  SkipForward,
  Sparkles,
} from 'lucide-react'
import {
  createGuidedSessionApi,
  instantiateGuidedSessionApi,
  patchGuidedStepApi,
  regenerateGuidedStepApi,
  type GuidedSessionResponse,
  type GuidedStepState,
} from '@/api/guidedPrewriting'
import type { BranchMode } from '@/api/prewriting'
import type { PlatformTarget } from '@/api/trendProfile'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

const GROUPS = [
  { num: 1, title: '组 1 · 定卖相与世界观（步骤 1–2）', steps: [1, 2] },
  { num: 2, title: '组 2 · 搭人物与冲突网（步骤 3–6）', steps: [3, 4, 5, 6] },
  { num: 3, title: '组 3 · 排大纲与锁契约（步骤 7–9）', steps: [7, 8, 9] },
]

export function GuidedModePanel() {
  const registerInstantiatedBook = useStudioStore((s) => s.registerInstantiatedBook)
  const showToast = useStudioStore((s) => s.showToast)

  const [title, setTitle] = useState('')
  const [idea, setIdea] = useState('')
  const [platformTarget, setPlatformTarget] = useState<PlatformTarget>('fanqie')
  const [branchMode, setBranchMode] = useState<BranchMode>('B_outline_first')
  const [session, setSession] = useState<GuidedSessionResponse | null>(null)
  const [openGroups, setOpenGroups] = useState<Record<number, boolean>>({ 1: true, 2: true, 3: true })
  const [busySteps, setBusySteps] = useState<Record<number, boolean>>({})
  const [failedSteps, setFailedSteps] = useState<Record<number, string>>({})
  const [runningGroup, setRunningGroup] = useState<number | null>(null)
  const [instantiating, setInstantiating] = useState(false)
  const [editingStep, setEditingStep] = useState<number | null>(null)
  const [editDraft, setEditDraft] = useState('')

  const handleInitSession = async () => {
    setBusySteps({ 0: true })
    try {
      const res = await createGuidedSessionApi({
        title: title.trim() || undefined,
        idea: idea.trim() || undefined,
        platform_target: platformTarget,
      })
      setSession(res)
      setFailedSteps({})
      showToast('已创建 3 组 9 步引导会话，可按组顺序生成初稿', 'success')
    } catch (err) {
      showToast(`创建引导会话失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setBusySteps({})
    }
  }

  const runSingleStep = async (stepNum: number) => {
    if (!session) return
    setBusySteps((prev) => ({ ...prev, [stepNum]: true }))
    setFailedSteps((prev) => {
      const next = { ...prev }
      delete next[stepNum]
      return next
    })
    try {
      const updated = await regenerateGuidedStepApi(session.session_id, stepNum)
      setSession(updated)
    } catch (err) {
      const msg = err instanceof Error ? err.message : '单步生成失败'
      setFailedSteps((prev) => ({ ...prev, [stepNum]: msg }))
      showToast(`第 ${stepNum} 步生成失败：${msg}（可点击该步单独重试）`, 'warning')
    } finally {
      setBusySteps((prev) => ({ ...prev, [stepNum]: false }))
    }
  }

  // 防坑点 1：前端按步号逐个串行调用单步生成接口，避免 3–4 次 LLM 堆在一个请求里超时
  const handleGenerateGroupSerial = async (groupNum: number) => {
    if (!session || runningGroup !== null) return
    const groupDef = GROUPS.find((g) => g.num === groupNum)
    if (!groupDef) return
    setRunningGroup(groupNum)
    setOpenGroups((prev) => ({ ...prev, [groupNum]: true }))
    try {
      for (const sNum of groupDef.steps) {
        const cur = session.steps.find((st) => st.step_num === sNum)
        if (cur?.status === 'skipped') continue
        await runSingleStep(sNum)
      }
      showToast(`已完成「${groupDef.title}」本组初稿生成`, 'success')
    } finally {
      setRunningGroup(null)
    }
  }

  const handleSkipStep = async (step: GuidedStepState) => {
    if (!session || !step.optional) return
    try {
      const updated = await patchGuidedStepApi(session.session_id, step.step_num, {
        skip: step.status !== 'skipped',
      })
      setSession(updated)
    } catch (err) {
      showToast(`操作失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    }
  }

  const handleSaveStepEdit = async (stepNum: number) => {
    if (!session) return
    try {
      const parsed = JSON.parse(editDraft) as Record<string, unknown>
      const updated = await patchGuidedStepApi(session.session_id, stepNum, {
        content: parsed,
      })
      setSession(updated)
      setEditingStep(null)
      showToast(`已保存第 ${stepNum} 步人工修改`, 'success')
    } catch (err) {
      showToast(
        `保存失败（请确认 JSON 格式合法）：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    }
  }

  const handleInstantiateBook = async () => {
    if (!session) return
    setInstantiating(true)
    try {
      const res = await instantiateGuidedSessionApi(session.session_id, {
        branch_mode: branchMode,
        title_override: title.trim() || session.title,
      })
      // 防坑点 3：复用 registerInstantiatedBook 彻底清空旧书编辑器内容与审校态
      await registerInstantiatedBook({
        bookId: res.book_id,
        title: res.title,
        branchMode: res.branch_mode,
        blueprint: res.blueprint,
        openOutlineAfter: res.branch_mode === 'B_outline_first',
        trendProfileId: res.trend_profile_id,
        trendProfileVersion: res.trend_profile_version,
      })
      showToast(
        `已建书《${res.title}》：写入 ${res.volumes_created} 卷 / ${res.chapters_seeded} 章细纲与初始 15 维账本`,
        'success'
      )
    } catch (err) {
      showToast(`引导建书失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setInstantiating(false)
    }
  }

  const doneCount = session
    ? session.steps.filter((s) => s.status !== 'empty').length
    : 0

  return (
    <section
      id="guided-mode-panel"
      className="space-y-4 rounded-xl border bg-card p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-stone-900">
              引导模式 · 3 大组 × 9 步结构化搭大纲
            </h3>
            <Badge variant="teal" className="text-[10px]">
              逐个串行生成 · 直落世界观 / 大纲树 / 15维账本
            </Badge>
          </div>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            3 次点击按组生成初稿，单步支持独立编辑、重跑与跳过可选步（第 6 步），建书一次性同步三级大纲底座
          </p>
        </div>
        {session && (
          <Badge variant="amber" className="font-mono text-[10.5px]">
            已完成 {doneCount} / 9 步
          </Badge>
        )}
      </div>

      {!session ? (
        <div className="space-y-3 rounded-xl border bg-background/60 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <label className="text-[11px] font-medium text-stone-700">书名</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例：城防夜班的规则破局者"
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
              初始灵感 / 设定方向（可选）
            </label>
            <textarea
              rows={2}
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
              placeholder="填一句话方向即可，随后按 3 大组逐一生成结构化设定"
              className="mt-1 w-full rounded-md border border-input bg-card p-2.5 text-xs"
            />
          </div>

          <div className="flex justify-end">
            <Button
              id="btn-init-guided-session"
              variant="teal"
              size="sm"
              disabled={Boolean(busySteps[0])}
              onClick={() => void handleInitSession()}
            >
              <ListChecks className="h-3.5 w-3.5" />
              开启 3 组 9 步引导向导
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {GROUPS.map((grp) => {
            const grpSteps = session.steps.filter((s) => s.group_num === grp.num)
            const grpDone = grpSteps.filter((s) => s.status !== 'empty').length
            const expanded = Boolean(openGroups[grp.num])
            return (
              <div key={grp.num} className="overflow-hidden rounded-xl border bg-background/50">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-card px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenGroups((prev) => ({ ...prev, [grp.num]: !expanded }))
                    }
                    className="flex items-center gap-2 text-left text-xs font-semibold text-stone-900"
                  >
                    {expanded ? (
                      <ChevronUp className="h-4 w-4 text-stone-500" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-stone-500" />
                    )}
                    <span>{grp.title}</span>
                    <Badge variant={grpDone === grpSteps.length ? 'teal' : 'muted'} className="text-[10px]">
                      {grpDone}/{grpSteps.length}
                    </Badge>
                  </button>
                  <Button
                    id={`btn-guided-gen-group-${grp.num}`}
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={runningGroup !== null}
                    onClick={() => void handleGenerateGroupSerial(grp.num)}
                  >
                    <Sparkles className={cn('h-3.5 w-3.5 text-teal-700', runningGroup === grp.num && 'animate-pulse')} />
                    {runningGroup === grp.num ? '串行生成中…' : '本组 AI 一键生成初稿'}
                  </Button>
                </div>

                {expanded && (
                  <div className="grid grid-cols-1 gap-2.5 border-t p-3 md:grid-cols-2">
                    {grpSteps.map((step) => {
                      const isBusy = Boolean(busySteps[step.step_num])
                      const errMsg = failedSteps[step.step_num]
                      return (
                        <div
                          key={step.step_num}
                          className={cn(
                            'rounded-lg border bg-card p-3 transition-colors',
                            step.status === 'skipped'
                              ? 'opacity-60'
                              : errMsg
                                ? 'border-rose-300'
                                : step.status !== 'empty'
                                  ? 'border-teal-300/80'
                                  : 'border-border'
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-[10.5px] font-bold text-teal-800">
                                  #{step.step_num}
                                </span>
                                <span className="text-xs font-semibold text-stone-900">
                                  {step.title}
                                </span>
                                {step.optional && (
                                  <Badge variant="muted" className="text-[9.5px]">
                                    可选
                                  </Badge>
                                )}
                                {step.status !== 'empty' && (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-700" />
                                )}
                              </div>
                              <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                                {step.description}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              {step.optional && (
                                <button
                                  type="button"
                                  onClick={() => void handleSkipStep(step)}
                                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-stone-600 hover:bg-muted"
                                >
                                  <SkipForward className="h-3 w-3" />
                                  {step.status === 'skipped' ? '取消跳过' : '跳过'}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void runSingleStep(step.step_num)}
                                className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-medium text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                              >
                                <RefreshCw className={cn('h-2.5 w-2.5', isBusy && 'animate-spin')} />
                                {isBusy ? '生成中' : errMsg ? '重试' : '生成'}
                              </button>
                            </div>
                          </div>

                          {errMsg && (
                            <p className="mt-1.5 rounded bg-rose-50 px-2 py-1 text-[10.5px] text-rose-700">
                              {errMsg}
                            </p>
                          )}

                          {step.status !== 'empty' && step.status !== 'skipped' && (
                            editingStep === step.step_num ? (
                              <div className="mt-2 space-y-1.5">
                                <textarea
                                  rows={5}
                                  value={editDraft}
                                  onChange={(e) => setEditDraft(e.target.value)}
                                  className="w-full rounded border bg-background p-2 font-mono text-[10.5px]"
                                />
                                <div className="flex justify-end gap-1.5">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setEditingStep(null)}
                                  >
                                    取消
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="teal"
                                    size="sm"
                                    onClick={() => void handleSaveStepEdit(step.step_num)}
                                  >
                                    保存
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <div className="mt-2">
                                <pre className="max-h-24 overflow-y-auto whitespace-pre-wrap rounded bg-background/70 p-2 font-sans text-[10.5px] text-stone-700">
                                  {JSON.stringify(step.content, null, 2)}
                                </pre>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingStep(step.step_num)
                                    setEditDraft(JSON.stringify(step.content, null, 2))
                                  }}
                                  className="mt-1 text-[10.5px] font-medium text-teal-700 hover:underline"
                                >
                                  编辑本步内容
                                </button>
                              </div>
                            )
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-300/80 bg-teal-50/40 px-4 py-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBranchMode('A_gold_first')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium',
                  branchMode === 'A_gold_first'
                    ? 'border-amber-500 bg-amber-50 text-amber-900'
                    : 'border-border bg-card text-stone-600'
                )}
              >
                <Flame className="h-3 w-3 text-amber-600" />
                A · 黄金三章直写
              </button>
              <button
                type="button"
                onClick={() => setBranchMode('B_outline_first')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium',
                  branchMode === 'B_outline_first'
                    ? 'border-teal-600 bg-teal-50 text-teal-900'
                    : 'border-border bg-card text-stone-600'
                )}
              >
                <Layers className="h-3 w-3 text-teal-700" />
                B · 先展开三级大纲
              </button>
            </div>
            <Button
              id="btn-guided-instantiate"
              variant="teal"
              size="lg"
              disabled={instantiating || runningGroup !== null}
              onClick={() => void handleInstantiateBook()}
            >
              <Sparkles className="h-4 w-4" />
              {instantiating ? '正在落库底座…' : '确认建书并写入大纲树 / 15维账本 →'}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
