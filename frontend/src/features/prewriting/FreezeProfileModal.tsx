import { useEffect, useState } from 'react'
import {
  BookOpen,
  CheckCircle2,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import type { BlueprintGenerateExtra, BookBlueprint } from '@/api/prewriting'
import {
  freezeKitToProfile,
  getKitProfileDraft,
  type ChapterRhythm,
  type GoldenChapterBeat,
  type PlatformTarget,
  type PremiseContract,
  type TrendProfileDraftResponse,
  type TrendProfileSummary,
} from '@/api/trendProfile'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

interface FreezeProfileModalProps {
  open: boolean
  kitId: string | null
  blueprint: BookBlueprint | null
  extra?: BlueprintGenerateExtra
  initialPlatform?: PlatformTarget
  onClose: () => void
  onFrozen: (profile: TrendProfileSummary) => void
}

function sourceBadgeLabel(tag: string | undefined): { label: string; variant: 'teal' | 'amber' | 'muted' } {
  if (!tag) return { label: '默认模板', variant: 'muted' }
  if (tag.startsWith('kit:')) return { label: '上游拆书/工坊自动预填', variant: 'teal' }
  if (tag.startsWith('kit+')) return { label: '拆书提炼 + 缺省预设补齐', variant: 'amber' }
  return { label: '平台预设兜底', variant: 'muted' }
}

export function FreezeProfileModal({
  open,
  kitId,
  blueprint,
  extra,
  initialPlatform = 'fanqie',
  onClose,
  onFrozen,
}: FreezeProfileModalProps) {
  const showToast = useStudioStore((s) => s.showToast)

  const [platformTarget, setPlatformTarget] = useState<PlatformTarget>(initialPlatform)
  const [loadingDraft, setLoadingDraft] = useState(false)
  const [submitting, setSubmitting] = useState(false)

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

  const [newTaboo, setNewTaboo] = useState('')
  const [newBannedPhrase, setNewBannedPhrase] = useState('')

  useEffect(() => {
    if (open) {
      setPlatformTarget(initialPlatform)
    }
  }, [open, initialPlatform])

  useEffect(() => {
    if (!open || !kitId) return
    let cancelled = false
    setLoadingDraft(true)
    void getKitProfileDraft(
      kitId,
      { platform_target: platformTarget },
      blueprint
        ? {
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
        : undefined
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
      })
      .catch((err) => {
        if (cancelled) return
        showToast(
          `加载契约预填草稿失败：${err instanceof Error ? err.message : '未知错误'}`,
          'warning'
        )
      })
      .finally(() => {
        if (!cancelled) setLoadingDraft(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, kitId, platformTarget, blueprint, extra, showToast])

  if (!open || !kitId) return null

  const handleAddTaboo = () => {
    const val = newTaboo.trim()
    if (!val) return
    if (premise.hard_taboos.includes(val)) {
      setNewTaboo('')
      return
    }
    setPremise((prev) => ({
      ...prev,
      hard_taboos: [...prev.hard_taboos, val].slice(0, 8),
    }))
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

  const handleConfirmFreeze = async () => {
    if (!premise.subgenre.trim() || !premise.core_hook.trim()) {
      showToast('细分赛道与核心卖点/开篇钩子不能为空', 'warning')
      return
    }
    if (bannedTop.length > 15) {
      showToast('banned_phrases_top 最多允许 15 条禁用词', 'warning')
      return
    }
    const cleanSamples = toneSamples.map((s) => s.trim()).filter(Boolean)
    if (cleanSamples.length < 1 || cleanSamples.length > 2) {
      showToast('语感范文锚点需保留 1 至 2 段', 'warning')
      return
    }
    if (cleanSamples.some((s) => s.length < 20)) {
      showToast('每段语感范文锚点至少需 20 字以有效锚定文风', 'warning')
      return
    }

    setSubmitting(true)
    try {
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
          tone_anchor_samples: cleanSamples,
        },
        banned_phrases_top: bannedTop,
        tone_anchor_samples: cleanSamples,
      })
      showToast(`已人工拍板冻结风向契约《${frozen.name}》(v${frozen.version})`, 'success')
      onFrozen(frozen)
      onClose()
    } catch (err) {
      showToast(
        `冻结风向契约失败：${err instanceof Error ? err.message : '未知错误'}`,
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
    <div
      id="freeze-profile-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-stone-900">
                冻结为 TrendStyleProfile · 人工审定与微调（HITL）
              </h2>
              <p className="text-[11px] text-muted-foreground">
                已自动从上游拆书/立项档案预填核心梗、前三章节拍与语感范文切片（缺失项由平台预设补齐），确认后固化为不可变版本快照。
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="关闭冻结窗口">
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* 主体 */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {loadingDraft ? (
            <div className="rounded-xl border border-dashed bg-background/60 p-8 text-center text-xs text-muted-foreground">
              正在从立项档案推导并预填 TrendStyleProfile 草稿…
            </div>
          ) : (
            <>
              {/* 平台模式切换与契约名 */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="sm:col-span-7">
                  <label className="text-[11px] font-medium text-stone-700">
                    契约名称（版本化标识）
                  </label>
                  <input
                    id="input-freeze-profile-name"
                    type="text"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    className="mt-1 w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="text-[11px] font-medium text-stone-700">
                    平台基线模板（切换可重推缺失项预设）
                  </label>
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    {[
                      { id: 'fanqie' as const, label: '番茄留存契约' },
                      { id: 'qidian' as const, label: '起点长篇契约' },
                    ].map((plat) => (
                      <button
                        key={plat.id}
                        type="button"
                        onClick={() => setPlatformTarget(plat.id)}
                        className={cn(
                          'flex items-center justify-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors',
                          platformTarget === plat.id
                            ? 'border-teal-600 bg-teal-50 text-teal-900'
                            : 'border-input bg-background text-stone-700 hover:bg-muted'
                        )}
                      >
                        {platformTarget === plat.id && <CheckCircle2 className="h-3.5 w-3.5" />}
                        {plat.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 1. Premise Contract */}
              <section className="rounded-xl border bg-background/60 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                    <BookOpen className="h-3.5 w-3.5 text-teal-700" />
                    premise_contract（核心前提 · 注入大纲阶段）
                  </div>
                  <Badge variant={premiseBadge.variant} className="text-[10px]">
                    {premiseBadge.label}
                  </Badge>
                </div>

                <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="text-[10.5px] font-medium text-stone-700">细分赛道 (subgenre)</label>
                    <input
                      type="text"
                      value={premise.subgenre}
                      onChange={(e) => setPremise({ ...premise, subgenre: e.target.value })}
                      className="mt-1 w-full rounded-md border border-input bg-card px-2.5 py-1 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                    />
                  </div>
                  <div>
                    <label className="text-[10.5px] font-medium text-stone-700">
                      反套路与代价反转 (anti_trope_twist)
                    </label>
                    <input
                      type="text"
                      value={premise.anti_trope_twist}
                      onChange={(e) => setPremise({ ...premise, anti_trope_twist: e.target.value })}
                      className="mt-1 w-full rounded-md border border-input bg-card px-2.5 py-1 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                    />
                  </div>
                </div>

                <div className="mt-2.5">
                  <label className="text-[10.5px] font-medium text-stone-700">
                    核心梗与开篇必中卖点 (core_hook)
                  </label>
                  <textarea
                    rows={2}
                    value={premise.core_hook}
                    onChange={(e) => setPremise({ ...premise, core_hook: e.target.value })}
                    className="mt-1 w-full rounded-md border border-input bg-card px-2.5 py-1.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                  />
                </div>

                <div className="mt-2.5">
                  <label className="text-[10.5px] font-medium text-stone-700">
                    赛道硬禁忌 (hard_taboos · {premise.hard_taboos.length}/8)
                  </label>
                  <div className="mt-1.5 space-y-1">
                    {premise.hard_taboos.map((taboo, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-2 rounded border bg-card px-2.5 py-1 text-[11px] text-stone-800"
                      >
                        <span className="truncate">{taboo}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setPremise((prev) => ({
                              ...prev,
                              hard_taboos: prev.hard_taboos.filter((_, i) => i !== idx),
                            }))
                          }
                          className="shrink-0 text-stone-400 hover:text-red-600"
                          aria-label="删除硬禁忌"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="mt-1.5 flex gap-1.5">
                    <input
                      type="text"
                      value={newTaboo}
                      placeholder="新增赛道禁忌条目…"
                      onChange={(e) => setNewTaboo(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          handleAddTaboo()
                        }
                      }}
                      className="flex-1 rounded-md border border-input bg-card px-2.5 py-1 text-[11px]"
                    />
                    <Button type="button" variant="outline" size="sm" onClick={handleAddTaboo}>
                      <Plus className="h-3 w-3" />
                      添加
                    </Button>
                  </div>
                </div>
              </section>

              {/* 2. Golden 3 Chapters */}
              <section className="rounded-xl border bg-background/60 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                    <CheckCircle2 className="h-3.5 w-3.5 text-amber-600" />
                    golden_3_chapters（前 3 章节点节拍 · 注入细纲阶段）
                  </div>
                  <div className="flex items-center gap-2">
                    {rhythm && (
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {rhythm.word_count_min}-{rhythm.word_count_max}字 · 对话≥
                        {Math.round(rhythm.min_dialogue_ratio * 100)}% · 段均≤
                        {rhythm.max_avg_paragraph_chars}字
                      </span>
                    )}
                    <Badge variant={goldenBadge.variant} className="text-[10px]">
                      {goldenBadge.label}
                    </Badge>
                  </div>
                </div>

                <div className="mt-2.5 space-y-2">
                  {golden3.map((beat, idx) => (
                    <div
                      key={beat.chapter_num}
                      className="grid grid-cols-1 gap-2 rounded-lg border bg-card p-2.5 sm:grid-cols-12"
                    >
                      <div className="flex items-center sm:col-span-2">
                        <Badge variant="amber" className="font-mono text-[10.5px]">
                          第 {beat.chapter_num} 章
                        </Badge>
                      </div>
                      <div className="sm:col-span-6">
                        <label className="text-[10px] text-muted-foreground">必中核心事件 (must_hit)</label>
                        <input
                          type="text"
                          value={beat.must_hit}
                          onChange={(e) => {
                            const val = e.target.value
                            setGolden3((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, must_hit: val } : item))
                            )
                          }}
                          className="mt-0.5 w-full rounded border border-input bg-background px-2 py-1 text-[11px]"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <label className="text-[10px] text-muted-foreground">章末钩子类型 (hook_type)</label>
                        <input
                          type="text"
                          value={beat.hook_type}
                          onChange={(e) => {
                            const val = e.target.value
                            setGolden3((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, hook_type: val } : item))
                            )
                          }}
                          className="mt-0.5 w-full rounded border border-input bg-background px-2 py-1 text-[11px]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* 3. Style Lexicon: banned_phrases_top (<=15) & tone_anchor_samples (1-2) */}
              <section className="rounded-xl border bg-background/60 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                    <Wand2 className="h-3.5 w-3.5 text-teal-700" />
                    style_lexicon（去 AI 味硬禁词 &amp; 语感范文 · 注入正文阶段）
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge
                      variant={bannedTop.length >= 15 ? 'amber' : 'muted'}
                      className="font-mono text-[10px]"
                    >
                      禁用词 {bannedTop.length} / 15 条上限
                    </Badge>
                    <Badge variant={toneBadge.variant} className="text-[10px]">
                      {toneBadge.label}
                    </Badge>
                  </div>
                </div>

                {/* banned_phrases_top chips */}
                <div className="mt-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {bannedTop.map((phrase) => (
                      <span
                        key={phrase}
                        className="inline-flex items-center gap-1 rounded-full border border-stone-300 bg-card px-2.5 py-0.5 text-[11px] text-stone-800"
                      >
                        {phrase}
                        <button
                          type="button"
                          onClick={() =>
                            setBannedTop((prev) => prev.filter((item) => item !== phrase))
                          }
                          className="text-stone-400 hover:text-red-600"
                          aria-label={`移除禁用词 ${phrase}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="mt-2 flex gap-1.5">
                    <input
                      type="text"
                      value={newBannedPhrase}
                      disabled={bannedTop.length >= 15}
                      placeholder={
                        bannedTop.length >= 15
                          ? '已达 15 条硬上限（防白熊效应），删除旧词条后可新增'
                          : '添加高频 AI 味禁用词（按回车新增）…'
                      }
                      onChange={(e) => setNewBannedPhrase(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          handleAddBanned()
                        }
                      }}
                      className="flex-1 rounded-md border border-input bg-card px-2.5 py-1 text-[11px] disabled:opacity-60"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={bannedTop.length >= 15}
                      onClick={handleAddBanned}
                    >
                      <Plus className="h-3 w-3" />
                      新增禁词
                    </Button>
                  </div>
                </div>

                {/* tone_anchor_samples (1-2 paragraphs) */}
                <div className="mt-3 space-y-2 border-t border-border/70 pt-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-stone-800">
                      语感范文锚点 (tone_anchor_samples · 1–2 段，每段 ≥20 字)
                    </span>
                    {toneSamples.length < 2 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setToneSamples((prev) => [
                            ...prev,
                            '夜雨砸在铁门上发出急促闷响，主角攥紧铜牌没有废话，直接推门跨入暗巷。',
                          ])
                        }
                      >
                        <Plus className="h-3 w-3" />
                        增加第 2 段范文
                      </Button>
                    )}
                  </div>
                  {toneSamples.map((sample, idx) => (
                    <div key={idx} className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                        <span>
                          范文 #{idx + 1}（当前 {sample.trim().length} 字）
                        </span>
                        {toneSamples.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setToneSamples((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-red-600 hover:underline"
                          >
                            删除此段
                          </button>
                        )}
                      </div>
                      <textarea
                        rows={3}
                        value={sample}
                        onChange={(e) => {
                          const val = e.target.value
                          setToneSamples((prev) =>
                            prev.map((s, i) => (i === idx ? val : s))
                          )
                        }}
                        className="w-full rounded-md border border-input bg-card p-2.5 font-serif text-xs leading-relaxed text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                      />
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>

        {/* 底部按钮 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-background/70 px-5 py-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <ShieldAlert className="h-3.5 w-3.5 text-teal-700" />
            冻结后严格遵守 <strong className="text-stone-800">ledger &gt; profile</strong> 冲突裁决红线
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose} disabled={submitting}>
              取消
            </Button>
            <Button
              id="btn-confirm-freeze-profile"
              variant="teal"
              size="sm"
              disabled={loadingDraft || submitting}
              onClick={() => void handleConfirmFreeze()}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {submitting ? '正在固化入库…' : '确认并冻结为版本化契约'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
