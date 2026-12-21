import { useEffect, useState } from 'react'
import {
  BookPlus,
  CheckCircle2,
  Flame,
  GitBranch,
  Layers,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from 'lucide-react'
import {
  instantiateBookFromKit,
  type BookBlueprint,
  type BranchMode,
} from '@/api/prewriting'
import type { PlatformTarget, TrendProfileSummary } from '@/api/trendProfile'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

interface InstantiateBookModalProps {
  open: boolean
  kitId: string | null
  blueprint: BookBlueprint | null
  frozenProfile?: TrendProfileSummary | null
  onClose: () => void
}

export function InstantiateBookModal({
  open,
  kitId,
  blueprint,
  frozenProfile,
  onClose,
}: InstantiateBookModalProps) {
  const registerInstantiatedBook = useStudioStore((s) => s.registerInstantiatedBook)
  const showToast = useStudioStore((s) => s.showToast)

  const [branchMode, setBranchMode] = useState<BranchMode>('A_gold_first')
  const [platformChoice, setPlatformChoice] = useState<PlatformTarget | 'none' | 'frozen'>('fanqie')
  const [titleOverride, setTitleOverride] = useState('')
  const [author, setAuthor] = useState('墨衡作者')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open && blueprint) {
      setTitleOverride(blueprint.title)
      setPlatformChoice(frozenProfile ? 'frozen' : 'fanqie')
    }
  }, [open, blueprint, frozenProfile])

  if (!open || !blueprint) return null

  const handleConfirmInstantiate = async () => {
    const resolvedKitId = kitId || `kit_manual_${Date.now().toString(36)}`
    setSubmitting(true)
    try {
      const res = await instantiateBookFromKit(
        resolvedKitId,
        {
          branch_mode: branchMode,
          title_override: titleOverride.trim() || blueprint.title,
          author: author.trim() || undefined,
          trend_profile_id:
            platformChoice === 'frozen' && frozenProfile ? frozenProfile.profile_id : undefined,
          platform_target:
            platformChoice === 'none' || platformChoice === 'frozen'
              ? undefined
              : platformChoice,
        },
        blueprint
      )
      await registerInstantiatedBook({
        bookId: res.book_id,
        title: res.title,
        branchMode: res.branch_mode,
        blueprint: {
          ...blueprint,
          title: res.title,
        },
        openOutlineAfter: res.branch_mode === 'B_outline_first',
        trendProfileId: res.trend_profile_id ?? null,
        trendProfileVersion: res.trend_profile_version ?? null,
      })
      onClose()
    } catch (err) {
      showToast(
        `拍板建书失败：${err instanceof Error ? err.message : '请检查后端服务'}`,
        'warning'
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      id="instantiate-book-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-stone-900 text-stone-50">
              <BookPlus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-stone-900">
                拍板建书 · 蓝图入库与开发分支选择
              </h2>
              <p className="text-[11px] text-muted-foreground">
                将当前 BookBlueprint 自动切块向量化入库（lore_chunks），同步写入世界观硬约束与专属文风指纹
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="关闭弹窗">
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* 主体 */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* 书名与作者覆写 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="text-[11px] font-medium text-stone-700">
                最终作品书名（支持拍板前微调）
              </label>
              <input
                id="input-instantiate-title"
                type="text"
                value={titleOverride}
                onChange={(e) => setTitleOverride(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-1.5 font-serif text-sm font-medium text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-700">
                作者署名
              </label>
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              />
            </div>
          </div>

          {/* 蓝图预览卡 */}
          <div className="rounded-lg border bg-background/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="teal">{blueprint.genre}</Badge>
                {blueprint.tags.slice(0, 5).map((t) => (
                  <Badge key={t} variant="muted" className="text-[10px]">
                    #{t}
                  </Badge>
                ))}
              </div>
              <span className="font-mono text-[10.5px] text-muted-foreground">
                目标 {Math.round((blueprint.target_words || 1200000) / 10000)} 万字 ·{' '}
                {blueprint.hard_constraints.length} 条硬约束
              </span>
            </div>

            <p className="mt-2.5 whitespace-pre-line font-serif text-xs leading-relaxed text-stone-800">
              {blueprint.golden_blurb || blueprint.logline}
            </p>

            <div className="mt-3 grid grid-cols-1 gap-2 border-t border-border/70 pt-2.5 sm:grid-cols-2">
              <div className="flex items-start gap-2 text-[11px] text-stone-700">
                <User className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
                <div>
                  <span className="font-semibold">主角：</span>
                  {blueprint.protagonist.name}（{blueprint.protagonist.identity}）
                </div>
              </div>
              <div className="flex items-start gap-2 text-[11px] text-stone-700">
                <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <div>
                  <span className="font-semibold">金手指：</span>
                  {blueprint.protagonist.golden_finger}
                </div>
              </div>
            </div>
          </div>

          {/* A/B 双分支清晰单选卡片 */}
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-stone-900">
              <Sparkles className="h-3.5 w-3.5 text-teal-700" />
              绑定目标平台风向与文风契约（TrendStyleProfile · ledger &gt; profile）
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {frozenProfile && (
                <button
                  id="radio-platform-frozen"
                  type="button"
                  onClick={() => setPlatformChoice('frozen')}
                  className={cn(
                    'col-span-full flex flex-col rounded-lg border p-2.5 text-left transition-all',
                    platformChoice === 'frozen'
                      ? 'border-teal-600 bg-teal-50/80 ring-2 ring-teal-500/40'
                      : 'border-border bg-card hover:border-teal-300'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-stone-900">
                      使用已冻结人工拍板契约：《{frozenProfile.name}》（推荐）
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="amber" className="font-mono text-[9.5px]">
                        {frozenProfile.platform_target} · v{frozenProfile.version}
                      </Badge>
                      {platformChoice === 'frozen' && (
                        <CheckCircle2 className="h-4 w-4 text-teal-700" />
                      )}
                    </div>
                  </div>
                  <span className="mt-1 text-[10.5px] text-stone-700">
                    核心梗：{frozenProfile.premise_contract.core_hook.slice(0, 72)} · 禁用词{' '}
                    {frozenProfile.style_lexicon.banned_phrases_top.length} 条 · 语感范文{' '}
                    {frozenProfile.style_lexicon.tone_anchor_samples.length} 段
                  </span>
                </button>
              )}
              {[
                {
                  key: 'fanqie' as const,
                  title: '番茄免费留存契约',
                  sub: 'fanqie_gaowu_v1',
                  desc: '前3章必交核心外挂、2000–2500字高频对话、章尾强制断章钩子',
                },
                {
                  key: 'qidian' as const,
                  title: '起点付费长篇契约',
                  sub: 'qidian_longform_v1',
                  desc: '2800–4000字长篇蓄势、重远距离伏笔回收与战力/动机自洽',
                },
                {
                  key: 'none' as const,
                  title: '暂不绑定契约',
                  sub: 'legacy_compatible',
                  desc: '保持既有单章流水线完全向后兼容，建书后可随时绑定',
                },
              ].map((opt) => (
                <button
                  key={opt.key}
                  id={`radio-platform-${opt.key}`}
                  type="button"
                  onClick={() => setPlatformChoice(opt.key)}
                  className={cn(
                    'flex flex-col rounded-lg border p-2.5 text-left transition-all',
                    platformChoice === opt.key
                      ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-500/40'
                      : 'border-border bg-card hover:border-teal-300'
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11.5px] font-semibold text-stone-900">
                      {opt.title}
                    </span>
                    {platformChoice === opt.key && (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                    )}
                  </div>
                  <span className="mt-0.5 font-mono text-[9.5px] text-teal-800">{opt.sub}</span>
                  <span className="mt-1 text-[10.5px] leading-snug text-stone-600">
                    {opt.desc}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-stone-900">
              <GitBranch className="h-3.5 w-3.5 text-teal-700" />
              选择创作启动分支（建书后仍可在三级大纲台随时切换对齐）
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* A 分支 */}
              <button
                id="radio-branch-a"
                type="button"
                onClick={() => setBranchMode('A_gold_first')}
                className={cn(
                  'flex flex-col rounded-xl border p-3.5 text-left transition-all',
                  branchMode === 'A_gold_first'
                    ? 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-400/35'
                    : 'border-border bg-card hover:border-amber-300'
                )}
              >
                <div className="flex items-center justify-between">
                  <Badge variant="amber" className="font-mono text-[10px]">
                    <Flame className="h-3 w-3" />
                    A_gold_first
                  </Badge>
                  {branchMode === 'A_gold_first' && (
                    <CheckCircle2 className="h-4 w-4 text-amber-600" />
                  )}
                </div>
                <h3 className="mt-2 text-xs font-bold text-stone-900">
                  A 分支 · 黄金三章打样先行
                </h3>
                <p className="mt-1 text-[11px] leading-relaxed text-stone-600">
                  直接切入三栏写作台开写第 1–3 章，快速验证开篇钩子与人设手感；待黄金三章定调后，自动反向锚定全书总纲与分卷骨架。
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1 text-[10px] text-amber-900">
                  <span className="rounded bg-amber-100/80 px-1.5 py-0.5">适合冲榜试水</span>
                  <span className="rounded bg-amber-100/80 px-1.5 py-0.5">快速打样定调</span>
                </div>
              </button>

              {/* B 分支 */}
              <button
                id="radio-branch-b"
                type="button"
                onClick={() => setBranchMode('B_outline_first')}
                className={cn(
                  'flex flex-col rounded-xl border p-3.5 text-left transition-all',
                  branchMode === 'B_outline_first'
                    ? 'border-teal-600 bg-teal-50/70 ring-2 ring-teal-500/30'
                    : 'border-border bg-card hover:border-teal-300'
                )}
              >
                <div className="flex items-center justify-between">
                  <Badge variant="teal" className="font-mono text-[10px]">
                    <Layers className="h-3 w-3" />
                    B_outline_first
                  </Badge>
                  {branchMode === 'B_outline_first' && (
                    <CheckCircle2 className="h-4 w-4 text-teal-700" />
                  )}
                </div>
                <h3 className="mt-2 text-xs font-bold text-stone-900">
                  B 分支 · 三级大纲骨架先行
                </h3>
                <p className="mt-1 text-[11px] leading-relaxed text-stone-600">
                  建书后立即打开「三级重型大纲树」，先规划 L1 全书总纲与人物树、L2 分卷与计划伏笔、L3 批量章纲节拍，再推入编辑器写正文。
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1 text-[10px] text-teal-900">
                  <span className="rounded bg-teal-100/80 px-1.5 py-0.5">百万字严密架构</span>
                  <span className="rounded bg-teal-100/80 px-1.5 py-0.5">节拍驱动写作</span>
                </div>
              </button>
            </div>
          </div>
        </div>

        {/* 底部操作条 */}
        <div className="flex items-center justify-between border-t bg-background/60 px-5 py-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
            建书将自动写入 {blueprint.hard_constraints.length} 条硬约束并建立 BGE-M3 向量索引
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose} disabled={submitting}>
              取消
            </Button>
            <Button
              id="btn-confirm-instantiate-book"
              variant={branchMode === 'B_outline_first' ? 'teal' : 'default'}
              size="sm"
              disabled={submitting}
              onClick={() => void handleConfirmInstantiate()}
            >
              <BookPlus className="h-3.5 w-3.5" />
              {submitting ? '正在建书入库…' : '确认拍板建书'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
