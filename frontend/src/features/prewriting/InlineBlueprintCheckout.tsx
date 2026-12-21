import { useEffect, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flame,
  Layers,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import {
  instantiateBookFromKit,
  type BlueprintGenerateExtra,
  type BookBlueprint,
  type BranchMode,
} from '@/api/prewriting'
import {
  freezeKitToProfile,
  getKitProfileDraft,
  type ChapterRhythm,
  type GoldenChapterBeat,
  type PlatformTarget,
  type PremiseContract,
  type TrendProfileDraftResponse,
} from '@/api/trendProfile'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

interface InlineBlueprintCheckoutProps {
  kitId: string | null
  blueprint: BookBlueprint
  extra?: BlueprintGenerateExtra
  defaultPlatform?: PlatformTarget
}

function sourceBadgeLabel(tag: string | undefined): {
  label: string
  variant: 'teal' | 'amber' | 'muted'
} {
  if (!tag) return { label: '默认模板', variant: 'muted' }
  if (tag.startsWith('kit:')) return { label: '拆书/工坊自动预填', variant: 'teal' }
  if (tag.startsWith('kit+')) return { label: '拆书提炼 + 预设补齐', variant: 'amber' }
  return { label: '平台预设兜底', variant: 'muted' }
}

export function InlineBlueprintCheckout({
  kitId,
  blueprint,
  extra,
  defaultPlatform = 'fanqie',
}: InlineBlueprintCheckoutProps) {
  const registerInstantiatedBook = useStudioStore((s) => s.registerInstantiatedBook)
  const showToast = useStudioStore((s) => s.showToast)

  const [titleOverride, setTitleOverride] = useState(blueprint.title)
  const [branchMode, setBranchMode] = useState<BranchMode>('A_gold_first')
  const [platformTarget, setPlatformTarget] = useState<PlatformTarget>(defaultPlatform)
  const [profileExpanded, setProfileExpanded] = useState(false)
  const [loadingDraft, setLoadingDraft] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  // TrendStyleProfile 可编辑态
  const [profileName, setProfileName] = useState('')
  const [presetKey, setPresetKey] = useState('fanqie_gaowu_v1')
  const [fieldSources, setFieldSources] = useState<Record<string, string>>({})
  const [premise, setPremise] = useState<PremiseContract>({
    subgenre: '',
    core_hook: '',
    anti_trope_twist: '',
    hard_taboos: [],
  })
  const [golden3, setGolden3] = useState<GoldenChapterBeat[]>([])
  const [rhythm, setRhythm] = useState<ChapterRhythm | null>(null)
  const [bannedTop, setBannedTop] = useState<string[]>([])
  const [fullLexRef, setFullLexRef] = useState('builtin:zh_webnovel_ai_slop_v1')
  const [toneSamples, setToneSamples] = useState<string[]>([])
  const [draftLoadedFor, setDraftLoadedFor] = useState<string>('')
  const [newTaboo, setNewTaboo] = useState('')
  const [newBannedPhrase, setNewBannedPhrase] = useState('')

  useEffect(() => {
    setTitleOverride(blueprint.title)
  }, [blueprint.title])

  // 自动拉取并预填 TrendStyleProfile 草稿
  useEffect(() => {
    if (!kitId) return
    const cacheKey = `${kitId}:${platformTarget}:${blueprint.title}`
    if (draftLoadedFor === cacheKey) return
    let cancelled = false
    setLoadingDraft(true)
    void getKitProfileDraft(
      kitId,
      { platform_target: platformTarget },
      {
        title: blueprint.title,
        genre: blueprint.genre,
        logline: blueprint.logline,
        opening_three_chapters: blueprint.opening_three_chapters,
        hard_constraints: blueprint.hard_constraints,
        opening_and_pacing_spec_md:
          extra?.opening_and_pacing_spec_md ?? blueprint.opening_and_pacing_spec_md,
        dialogue_ratio:
          extra?.style_fingerprint?.dialogue_ratio ??
          blueprint.custom_style_profile?.dialogue_ratio,
        avg_sentence_length:
          extra?.style_fingerprint?.avg_sentence_length ??
          blueprint.custom_style_profile?.avg_sentence_length,
      }
    )
      .then((draft: TrendProfileDraftResponse) => {
        if (cancelled) return
        setProfileName(draft.name)
        setPresetKey(draft.preset_key)
        setFieldSources(draft.field_sources ?? {})
        setPremise(structuredClone(draft.premise_contract))
        setGolden3(structuredClone(draft.pacing_contract.golden_3_chapters))
        setRhythm(structuredClone(draft.pacing_contract.chapter_rhythm))
        setBannedTop([...draft.style_lexicon.banned_phrases_top])
        setFullLexRef(draft.style_lexicon.banned_phrases_full_ref)
        setToneSamples([...draft.style_lexicon.tone_anchor_samples])
        setDraftLoadedFor(cacheKey)
      })
      .catch(() => {
        // 保持可降级直接建书
      })
      .finally(() => {
        if (!cancelled) setLoadingDraft(false)
      })
    return () => {
      cancelled = true
    }
  }, [kitId, platformTarget, blueprint, extra, draftLoadedFor])

  const handleAddTaboo = () => {
    const val = newTaboo.trim()
    if (!val || premise.hard_taboos.includes(val)) return
    setPremise((prev) => ({ ...prev, hard_taboos: [...prev.hard_taboos, val].slice(0, 8) }))
    setNewTaboo('')
  }

  const handleAddBanned = () => {
    const val = newBannedPhrase.trim()
    if (!val) return
    if (bannedTop.length >= 15) {
      showToast('高频禁用词黑名单最多保留 15 条（防止 Prompt 白熊效应）', 'warning')
      return
    }
    if (!bannedTop.includes(val)) {
      setBannedTop((prev) => [...prev, val])
    }
    setNewBannedPhrase('')
  }

  // 唯一主按钮：一步串行完成「冻结 Profile → 建书绑定 → 自动进入写作台」
  const handleOneClickCreateBook = async () => {
    const resolvedKitId = kitId || `kit_${Date.now().toString(36)}`
    if (bannedTop.length > 15) {
      showToast('禁用词最多允许 15 条', 'warning')
      setProfileExpanded(true)
      return
    }
    const cleanSamples = toneSamples.map((s) => s.trim()).filter(Boolean)
    if (profileExpanded && cleanSamples.length > 0 && cleanSamples.some((s) => s.length < 20)) {
      showToast('每段语感范文锚点至少需 20 字', 'warning')
      return
    }

    setSubmitting(true)
    try {
      let frozenProfileId: string | undefined
      if (kitId && premise.subgenre.trim() && premise.core_hook.trim()) {
        const frozen = await freezeKitToProfile(kitId, {
          platform_target: platformTarget,
          preset_key: presetKey,
          name: profileName.trim() || undefined,
          premise_contract: {
            subgenre: premise.subgenre.trim(),
            core_hook: premise.core_hook.trim(),
            anti_trope_twist: premise.anti_trope_twist.trim(),
            hard_taboos: premise.hard_taboos,
          },
          pacing_contract: rhythm
            ? {
                golden_3_chapters: golden3,
                chapter_rhythm: rhythm,
              }
            : undefined,
          golden_3_chapters: golden3,
          style_lexicon: {
            banned_phrases_top: bannedTop,
            banned_phrases_full_ref: fullLexRef,
            tone_anchor_samples: cleanSamples.length >= 1 ? cleanSamples : toneSamples,
          },
          banned_phrases_top: bannedTop,
          tone_anchor_samples: cleanSamples.length >= 1 ? cleanSamples : toneSamples,
        })
        frozenProfileId = frozen.profile_id
      }

      const finalTitle = titleOverride.trim() || blueprint.title
      const instRes = await instantiateBookFromKit(
        resolvedKitId,
        {
          branch_mode: branchMode,
          title_override: finalTitle,
          trend_profile_id: frozenProfileId,
          platform_target: frozenProfileId ? undefined : platformTarget,
        },
        { ...blueprint, title: finalTitle }
      )

      await registerInstantiatedBook({
        bookId: instRes.book_id,
        title: instRes.title,
        branchMode: instRes.branch_mode,
        blueprint: { ...blueprint, title: instRes.title },
        openOutlineAfter: instRes.branch_mode === 'B_outline_first',
        trendProfileId: instRes.trend_profile_id ?? frozenProfileId ?? null,
        trendProfileVersion: instRes.trend_profile_version ?? 1,
      })
      showToast(`已固化风向契约并创建新书《${instRes.title}》，进入写作台`, 'success')
    } catch (err) {
      showToast(
        `建书收口失败：${err instanceof Error ? err.message : '请检查后端服务'}`,
        'warning'
      )
    } finally {
      setSubmitting(false)
    }
  }

  const premiseBadge = sourceBadgeLabel(fieldSources.premise_contract)
  const goldenBadge = sourceBadgeLabel(fieldSources.golden_3_chapters)
  const toneBadge = sourceBadgeLabel(fieldSources.tone_anchor_samples)

  return (
    <section
      id="blueprint-result-card"
      className="rounded-xl border-2 border-teal-600/30 bg-card p-5 shadow-md"
    >
      {/* 蓝图摘要头部 */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="teal">② 蓝图就绪 · 一站收口建书</Badge>
            <Badge variant="outline">{blueprint.genre}</Badge>
            {blueprint.tags.slice(0, 5).map((tag) => (
              <Badge key={tag} variant="muted" className="text-[10px]">
                #{tag}
              </Badge>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="font-serif text-xs text-muted-foreground">书名：</span>
            <input
              id="input-inline-book-title"
              type="text"
              value={titleOverride}
              onChange={(e) => setTitleOverride(e.target.value)}
              className="w-full max-w-md rounded-md border border-input bg-background px-2.5 py-1 font-serif text-base font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
            />
          </div>
          <p className="mt-1.5 text-xs text-stone-600">{blueprint.logline}</p>
        </div>

        {/* 平台与分支快选 */}
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-1.5 rounded-lg border bg-background p-1">
            {[
              { id: 'fanqie' as const, label: '番茄留存' },
              { id: 'qidian' as const, label: '起点长篇' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPlatformTarget(p.id)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                  platformTarget === p.id
                    ? 'bg-teal-700 text-white'
                    : 'text-stone-600 hover:bg-muted'
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setBranchMode('A_gold_first')}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium',
                branchMode === 'A_gold_first'
                  ? 'border-amber-500 bg-amber-50 text-amber-900'
                  : 'border-border bg-background text-stone-600'
              )}
            >
              <Flame className="h-3 w-3 text-amber-600" />
              A · 黄金三章
            </button>
            <button
              type="button"
              onClick={() => setBranchMode('B_outline_first')}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium',
                branchMode === 'B_outline_first'
                  ? 'border-teal-600 bg-teal-50 text-teal-900'
                  : 'border-border bg-background text-stone-600'
              )}
            >
              <Layers className="h-3 w-3 text-teal-700" />
              B · 大纲骨架
            </button>
          </div>
        </div>
      </div>

      {/* 核心设定概览 */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-7">
          <div className="rounded-lg border bg-background/70 p-3">
            <div className="text-[11px] font-semibold text-stone-800">黄金简介</div>
            <p className="mt-1 whitespace-pre-line font-serif text-xs leading-relaxed text-stone-800">
              {blueprint.golden_blurb}
            </p>
          </div>
          <div className="rounded-lg border bg-background/70 p-3">
            <div className="text-[11px] font-semibold text-stone-800">核心卖点与世界观</div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-stone-700">
              {blueprint.world_setting}
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-stone-700">
              {blueprint.core_selling_points.map((pt, idx) => (
                <li key={idx}>{pt}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="space-y-3 lg:col-span-5">
          <div className="rounded-lg border bg-background/70 p-3 text-[11.5px]">
            <div className="flex items-center gap-1.5 font-semibold text-stone-900">
              <Layers className="h-3.5 w-3.5 text-teal-700" />
              主角与金手指档案
            </div>
            <div className="mt-1.5 space-y-1 text-stone-700">
              <div>
                <span className="font-semibold">主角：</span>
                {blueprint.protagonist.name} · {blueprint.protagonist.identity}
              </div>
              <div>
                <span className="font-semibold">金手指：</span>
                {blueprint.protagonist.golden_finger}
              </div>
            </div>
          </div>

          <div className="rounded-lg border bg-background/70 p-3">
            <div className="flex items-center justify-between text-[11.5px] font-semibold text-stone-900">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-amber-600" />
                初始硬约束 ({blueprint.hard_constraints.length})
              </span>
              <span className="text-[10px] font-normal text-muted-foreground">
                建书自动写入 WorldBible
              </span>
            </div>
            <div className="mt-2 max-h-32 space-y-1.5 overflow-y-auto">
              {blueprint.hard_constraints.map((hc, idx) => (
                <div
                  key={hc.id ?? idx}
                  className="rounded border bg-card px-2.5 py-1.5 text-[11px]"
                >
                  <div className="flex items-center gap-1.5 font-semibold text-stone-900">
                    <Badge variant="amber" className="text-[9.5px]">
                      {hc.category}
                    </Badge>
                    <span>{hc.title}</span>
                  </div>
                  <p className="mt-0.5 text-stone-600">{hc.rule}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 可折叠的 TrendStyleProfile 编辑区（默认预填好，点开可微调） */}
      <div className="mt-4 overflow-hidden rounded-xl border border-teal-200/80 bg-teal-50/30">
        <button
          id="btn-toggle-inline-profile"
          type="button"
          onClick={() => setProfileExpanded((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors hover:bg-teal-50/70"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="h-4 w-4 text-teal-700" />
            <span className="text-xs font-semibold text-stone-900">
              风向与文风设置（TrendStyleProfile · 已自动预填，点开可微调）
            </span>
            <Badge variant={premiseBadge.variant} className="text-[10px]">
              {loadingDraft ? '正在预填…' : premiseBadge.label}
            </Badge>
            <span className="font-mono text-[10px] text-muted-foreground">
              禁用词 {bannedTop.length}/15 · 范文 {toneSamples.length} 段 · ledger &gt; profile
            </span>
          </div>
          {profileExpanded ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-stone-500" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-stone-500" />
          )}
        </button>

        {profileExpanded && (
          <div className="space-y-4 border-t border-teal-200/70 bg-card p-4">
            {/* Premise */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                  <BookOpen className="h-3.5 w-3.5 text-teal-700" />
                  核心前提 (premise_contract)
                </span>
                <Badge variant={premiseBadge.variant} className="text-[10px]">
                  {premiseBadge.label}
                </Badge>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={premise.subgenre}
                  placeholder="细分赛道"
                  onChange={(e) => setPremise({ ...premise, subgenre: e.target.value })}
                  className="rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={premise.anti_trope_twist}
                  placeholder="反套路与代价反转"
                  onChange={(e) =>
                    setPremise({ ...premise, anti_trope_twist: e.target.value })
                  }
                  className="rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
                />
              </div>
              <textarea
                rows={2}
                value={premise.core_hook}
                placeholder="核心梗与开篇必中卖点"
                onChange={(e) => setPremise({ ...premise, core_hook: e.target.value })}
                className="w-full rounded-md border border-input bg-background p-2 text-xs"
              />
              <div className="flex flex-wrap gap-1.5">
                {premise.hard_taboos.map((taboo, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 rounded-full border bg-background px-2 py-0.5 text-[10.5px]"
                  >
                    {taboo}
                    <button
                      type="button"
                      onClick={() =>
                        setPremise((prev) => ({
                          ...prev,
                          hard_taboos: prev.hard_taboos.filter((_, i) => i !== idx),
                        }))
                      }
                      aria-label="删除硬禁忌"
                      className="text-stone-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newTaboo}
                  onChange={(e) => setNewTaboo(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleAddTaboo()
                    }
                  }}
                  placeholder="新增硬禁忌…"
                  className="flex-1 rounded-md border border-input bg-background px-2.5 py-1 text-[11px]"
                />
                <Button type="button" variant="outline" size="sm" onClick={handleAddTaboo}>
                  <Plus className="h-3 w-3" />
                  添加
                </Button>
              </div>
            </div>

            {/* Golden 3 chapters */}
            <div className="space-y-2 border-t pt-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                  <CheckCircle2 className="h-3.5 w-3.5 text-amber-600" />
                  黄金三章节拍 (golden_3_chapters)
                </span>
                <Badge variant={goldenBadge.variant} className="text-[10px]">
                  {goldenBadge.label}
                </Badge>
              </div>
              <div className="space-y-1.5">
                {golden3.map((beat, idx) => (
                  <div
                    key={beat.chapter_num}
                    className="grid grid-cols-1 gap-2 rounded-lg border bg-background/60 p-2 sm:grid-cols-12"
                  >
                    <div className="flex items-center sm:col-span-2">
                      <Badge variant="amber" className="font-mono text-[10px]">
                        第 {beat.chapter_num} 章
                      </Badge>
                    </div>
                    <input
                      type="text"
                      value={beat.must_hit}
                      onChange={(e) => {
                        const val = e.target.value
                        setGolden3((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, must_hit: val } : item))
                        )
                      }}
                      className="rounded border border-input bg-card px-2 py-1 text-[11px] sm:col-span-6"
                    />
                    <input
                      type="text"
                      value={beat.hook_type}
                      onChange={(e) => {
                        const val = e.target.value
                        setGolden3((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, hook_type: val } : item))
                        )
                      }}
                      className="rounded border border-input bg-card px-2 py-1 text-[11px] sm:col-span-4"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Style Lexicon */}
            <div className="space-y-2 border-t pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                  <Wand2 className="h-3.5 w-3.5 text-teal-700" />
                  高频去 AI 味禁用词 ({bannedTop.length}/15) &amp; 语感范文
                </span>
                <Badge variant={toneBadge.variant} className="text-[10px]">
                  {toneBadge.label}
                </Badge>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {bannedTop.map((phrase) => (
                  <span
                    key={phrase}
                    className="inline-flex items-center gap-1 rounded-full border border-stone-300 bg-background px-2 py-0.5 text-[10.5px]"
                  >
                    {phrase}
                    <button
                      type="button"
                      onClick={() =>
                        setBannedTop((prev) => prev.filter((item) => item !== phrase))
                      }
                      aria-label={`移除禁用词 ${phrase}`}
                      className="text-stone-400 hover:text-rose-600"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newBannedPhrase}
                  disabled={bannedTop.length >= 15}
                  onChange={(e) => setNewBannedPhrase(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleAddBanned()
                    }
                  }}
                  placeholder={
                    bannedTop.length >= 15 ? '已达 15 条上限' : '新增高频禁用词…'
                  }
                  className="flex-1 rounded-md border border-input bg-background px-2.5 py-1 text-[11px] disabled:opacity-60"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={bannedTop.length >= 15}
                  onClick={handleAddBanned}
                >
                  <Plus className="h-3 w-3" />
                  新增
                </Button>
              </div>
              {toneSamples.map((sample, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>语感范文 #{idx + 1}（{sample.trim().length} 字，≥20 字）</span>
                  </div>
                  <textarea
                    rows={2}
                    value={sample}
                    onChange={(e) => {
                      const val = e.target.value
                      setToneSamples((prev) =>
                        prev.map((s, i) => (i === idx ? val : s))
                      )
                    }}
                    className="w-full rounded-md border border-input bg-background p-2 font-serif text-xs leading-relaxed"
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 底部唯一固定醒目主按钮 */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-3.5">
        <span className="text-[11px] text-muted-foreground">
          点击一次自动完成：固化 TrendStyleProfile → 创建新书并同步硬约束/向量库 → 进入写作台
        </span>
        <Button
          id="btn-one-click-create-book"
          variant="teal"
          size="lg"
          disabled={submitting}
          onClick={() => void handleOneClickCreateBook()}
          className="px-6 font-semibold shadow-md"
        >
          <Sparkles className="h-4 w-4" />
          {submitting ? '正在固化设定并建书…' : '确认设定并创建新书 → 进入写作台'}
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </section>
  )
}
