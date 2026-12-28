import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  ArrowRight,
  CheckSquare,
  Layers,
  Sparkles,
  Square,
} from 'lucide-react'
import type {
  DeconstructAssetCard,
  DeconstructCardCategory,
  DeconstructCardCounts,
  DeconstructSampleScope,
} from '@/api/prewriting'
import {
  createSkillFromDeconstructCardsApi,
  WRITING_SKILL_SLOTS,
  type WritingSkillSlot,
} from '@/api/skills'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { IS_MOCK_MODE } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

const CATEGORY_META: Array<{
  key: DeconstructCardCategory
  shortLabel: string
  fullLabel: string
  pillTone: string
}> = [
  {
    key: 'style_fingerprint',
    shortLabel: '文风',
    fullLabel: '文风指纹',
    pillTone: 'border-teal-300 bg-teal-50 text-teal-900',
  },
  {
    key: 'opening_formula',
    shortLabel: '开篇公式',
    fullLabel: '开篇公式',
    pillTone: 'border-amber-300 bg-amber-50 text-amber-900',
  },
  {
    key: 'suspense_hooks',
    shortLabel: '悬念',
    fullLabel: '悬念与断章钩子',
    pillTone: 'border-rose-300 bg-rose-50 text-rose-900',
  },
  {
    key: 'character_frames',
    shortLabel: '角色框架',
    fullLabel: '角色框架与关系张力',
    pillTone: 'border-sky-300 bg-sky-50 text-sky-900',
  },
  {
    key: 'payoff_beats',
    shortLabel: '嗨点',
    fullLabel: '嗨点/爽点节奏节拍',
    pillTone: 'border-violet-300 bg-violet-50 text-violet-900',
  },
]

const CATEGORY_LABEL_MAP: Record<DeconstructCardCategory, string> = Object.fromEntries(
  CATEGORY_META.map((m) => [m.key, m.fullLabel])
) as Record<DeconstructCardCategory, string>

const SLOT_SHORT_MAP: Record<WritingSkillSlot, string> = {
  outline_rhythm: '章纲节奏',
  prose_dialogue: '文风与对话',
  deslop_polish: '去 AI 味精修',
}

interface DeconstructCardsPanelProps {
  kitId: string | null
  benchmarkTitle: string
  cards: DeconstructAssetCard[]
  cardCounts?: DeconstructCardCounts
  sampleScope?: DeconstructSampleScope
  sampleScopeLabel?: string
  sampleChapterCount?: number
  onSelectedCardsChange?: (cards: DeconstructAssetCard[]) => void
}

function formatMetricsPill(metrics?: DeconstructAssetCard['style_metrics']): string {
  if (!metrics) return ''
  const parts: string[] = []
  if (metrics.dialogue_ratio_range) {
    const [lo, hi] = metrics.dialogue_ratio_range
    parts.push(`对话 ${Math.round(lo * 100)}–${Math.round(hi * 100)}%`)
  }
  if (metrics.avg_sentence_len_range) {
    const [lo, hi] = metrics.avg_sentence_len_range
    parts.push(`均句 ${lo}–${hi}字`)
  }
  return parts.join(' · ')
}

export function DeconstructCardsPanel({
  kitId,
  benchmarkTitle,
  cards,
  cardCounts,
  sampleScope = 'opening_only',
  sampleScopeLabel,
  sampleChapterCount,
  onSelectedCardsChange,
}: DeconstructCardsPanelProps) {
  const showToast = useStudioStore((s) => s.showToast)
  const openAssetsTab = useStudioStore((s) => s.openAssetsTab)
  const queryClient = useQueryClient()

  const [categoryFilter, setCategoryFilter] = useState<DeconstructCardCategory | 'all'>('all')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [skillName, setSkillName] = useState(`${benchmarkTitle || '拆书样本'} · 节奏 Skill`)
  const [targetSlot, setTargetSlot] = useState<WritingSkillSlot>('outline_rhythm')
  const [submitting, setSubmitting] = useState(false)
  const [createdSkillName, setCreatedSkillName] = useState<string | null>(null)

  useEffect(() => {
    setSkillName(`${benchmarkTitle || '拆书样本'} · 拆书 Skill`)
  }, [benchmarkTitle])

  useEffect(() => {
    // Reset selection when a brand-new deconstruct result arrives
    setSelectedIds(new Set())
    setCreatedSkillName(null)
    onSelectedCardsChange?.([])
  }, [kitId, cards.length])

  const counts = useMemo(() => {
    const base: Record<DeconstructCardCategory, number> = {
      style_fingerprint: 0,
      opening_formula: 0,
      suspense_hooks: 0,
      character_frames: 0,
      payoff_beats: 0,
    }
    for (const c of cards) {
      if (c.category in base) base[c.category] += 1
    }
    if (cardCounts) {
      for (const m of CATEGORY_META) {
        if (typeof cardCounts[m.key] === 'number') {
          base[m.key] = cardCounts[m.key] as number
        }
      }
    }
    return base
  }, [cards, cardCounts])

  const filteredCards = useMemo(() => {
    if (categoryFilter === 'all') return cards
    return cards.filter((c) => c.category === categoryFilter)
  }, [cards, categoryFilter])

  const selectedCards = useMemo(
    () => cards.filter((c) => selectedIds.has(c.id)),
    [cards, selectedIds]
  )

  useEffect(() => {
    onSelectedCardsChange?.(selectedCards)
    if (selectedCards.length > 0) {
      const freq: Record<WritingSkillSlot, number> = {
        outline_rhythm: 0,
        prose_dialogue: 0,
        deslop_polish: 0,
      }
      for (const c of selectedCards) {
        if (c.suggested_slot in freq) freq[c.suggested_slot] += 1
      }
      const winner = (Object.entries(freq).sort((a, b) => b[1] - a[1])[0]?.[0] ??
        'outline_rhythm') as WritingSkillSlot
      setTargetSlot(winner)
    }
  }, [selectedCards])

  const toggleCard = (cardId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(cardId)) next.delete(cardId)
      else next.add(cardId)
      return next
    })
  }

  const selectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      for (const c of filteredCards) next.add(c.id)
      return next
    })
  }

  const clearSelection = () => {
    setSelectedIds(new Set())
  }

  const handleSaveAsSkill = async () => {
    if (selectedCards.length === 0) {
      showToast('请先勾选至少 1 张拆书卡片', 'warning')
      return
    }
    if (!skillName.trim()) {
      showToast('请填写要沉淀的 Writing Skill 名称', 'warning')
      return
    }
    if (IS_MOCK_MODE) {
      setCreatedSkillName(skillName.trim())
      showToast(
        `[MOCK] 已模拟沉淀「${skillName.trim()}」至槽位「${SLOT_SHORT_MAP[targetSlot]}」，切至 LIVE 模式可落库`,
        'success'
      )
      return
    }

    setSubmitting(true)
    try {
      const created = await createSkillFromDeconstructCardsApi({
        name: skillName.trim(),
        slot: targetSlot,
        kit_id: kitId,
        sample_scope: sampleScope,
        sample_chapter_count: sampleChapterCount,
        known_names: benchmarkTitle ? [benchmarkTitle] : [],
        tags: sampleScope === 'long_arc' ? ['长线样本', '外部拆书'] : ['开书层'],
        cards: selectedCards.map((c) => ({
          id: c.id,
          category: c.category,
          title: c.title,
          pattern: c.pattern,
          evidence_chapters: c.evidence_chapters,
          confidence_scope: c.confidence_scope,
          suggested_slot: c.suggested_slot,
          style_metrics: c.style_metrics ?? null,
        })),
      })
      setCreatedSkillName(created.name)
      await queryClient.invalidateQueries({ queryKey: ['writing-skills'] })
      showToast(
        `已沉淀 Writing Skill「${created.name}」（槽位：${created.slot_label}）`,
        'success'
      )
    } catch (err) {
      showToast(
        `沉淀 Writing Skill 失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setSubmitting(false)
    }
  }

  if (!cards.length) return null

  const scopeBadgeText =
    sampleScopeLabel ||
    (sampleScope === 'long_arc'
      ? `覆盖 ${sampleChapterCount ?? '>30'} 章 · 长线样本`
      : `前 ${sampleChapterCount ?? '≤30'} 章 · 仅开书层参考（非长线结论）`)

  return (
    <div
      id="deconstruct-asset-cards-panel"
      className="space-y-3 rounded-lg border border-stone-200 bg-background/80 p-3"
    >
      {/* 顶部标题 + 双频样本边界标签 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 text-teal-700" />
          <span className="text-xs font-semibold text-stone-900">
            定量拆书卡片（共 {cards.length} 张 · 已去人名化）
          </span>
        </div>
        <Badge
          variant={sampleScope === 'opening_only' ? 'amber' : 'teal'}
          className="text-[10px]"
        >
          <AlertCircle className="mr-1 h-3 w-3" />
          {scopeBadgeText}
        </Badge>
      </div>

      {/* 5 组计数胶囊筛选 + 快捷选择 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={cn(
              'rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition-colors',
              categoryFilter === 'all'
                ? 'border-stone-800 bg-stone-900 text-stone-50'
                : 'border-border bg-card text-stone-700 hover:bg-muted'
            )}
          >
            全部 ×{cards.length}
          </button>
          {CATEGORY_META.map((meta) => (
            <button
              key={meta.key}
              id={`btn-deconstruct-filter-${meta.key}`}
              type="button"
              onClick={() => setCategoryFilter(meta.key)}
              className={cn(
                'rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition-colors',
                categoryFilter === meta.key
                  ? cn(meta.pillTone, 'ring-1 ring-stone-400/50')
                  : 'border-border bg-card text-stone-600 hover:bg-muted'
              )}
            >
              {meta.shortLabel} ×{counts[meta.key]}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-[10.5px]">
          <button
            type="button"
            onClick={selectAllVisible}
            className="font-medium text-teal-700 hover:underline"
          >
            全选当前
          </button>
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={clearSelection}
              className="text-muted-foreground hover:text-stone-900"
            >
              清空（{selectedIds.size}）
            </button>
          )}
        </div>
      </div>

      {/* 卡片网格 */}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {filteredCards.map((card) => {
          const checked = selectedIds.has(card.id)
          const metricsPill = formatMetricsPill(card.style_metrics)
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => toggleCard(card.id)}
              className={cn(
                'flex flex-col items-start gap-1.5 rounded-lg border p-2.5 text-left transition-all',
                checked
                  ? 'border-teal-500 bg-teal-50/50 ring-1 ring-teal-500/30'
                  : 'border-border bg-card hover:border-stone-300'
              )}
            >
              <div className="flex w-full items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  {checked ? (
                    <CheckSquare className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                  ) : (
                    <Square className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                  )}
                  <span className="truncate text-[11.5px] font-semibold text-stone-900">
                    {card.title}
                  </span>
                </div>
                <Badge variant="muted" className="shrink-0 text-[9.5px]">
                  {CATEGORY_LABEL_MAP[card.category] ?? card.category}
                </Badge>
              </div>

              <p className="pl-5 text-[11px] leading-relaxed text-stone-700">
                {card.pattern}
              </p>

              <div className="flex w-full flex-wrap items-center gap-1.5 pl-5 pt-0.5">
                <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[9.5px] text-stone-600">
                  建议槽位：{SLOT_SHORT_MAP[card.suggested_slot] ?? card.suggested_slot}
                </span>
                {card.evidence_chapters.length > 0 && (
                  <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[9.5px] text-stone-600">
                    第 {card.evidence_chapters.slice(0, 5).join('/')}
                    {card.evidence_chapters.length > 5 ? '…' : ''} 章
                  </span>
                )}
                {metricsPill && (
                  <span className="rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 font-mono text-[9.5px] text-teal-800">
                    {metricsPill}
                  </span>
                )}
              </div>
            </button>
          )
        })}
      </div>

      {/* 勾选后底部操作条 */}
      {selectedCards.length > 0 && (
        <div
          id="deconstruct-cards-action-bar"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-300 bg-teal-50/80 px-3 py-2"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-teal-950">
              已选 {selectedCards.length} 张卡
            </span>
            <input
              type="text"
              value={skillName}
              onChange={(e) => setSkillName(e.target.value)}
              placeholder="输入 Skill 名称"
              className="h-7 w-48 rounded-md border border-teal-300 bg-white px-2 text-[11px] text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
            />
            <select
              value={targetSlot}
              onChange={(e) => setTargetSlot(e.target.value as WritingSkillSlot)}
              className="h-7 rounded-md border border-teal-300 bg-white px-2 text-[11px] text-stone-800"
            >
              {WRITING_SKILL_SLOTS.map((s) => (
                <option key={s.id} value={s.id}>
                  槽位：{s.label}
                </option>
              ))}
            </select>
          </div>

          <Button
            id="btn-cards-to-writing-skill"
            type="button"
            variant="teal"
            size="sm"
            disabled={submitting}
            onClick={() => void handleSaveAsSkill()}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {submitting ? '正在沉淀…' : '沉淀为 Writing Skill'}
          </Button>
        </div>
      )}

      {/* 沉淀成功后直达 Skill 库 */}
      {createdSkillName && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-[11px] text-emerald-950">
          <span>
            已成功沉淀 <strong>「{createdSkillName}」</strong> 到当前工作区 Skill 库，可前往查看或挂载到书籍槽位。
          </span>
          <Button
            id="btn-jump-to-skill-library"
            type="button"
            variant="outline"
            size="sm"
            className="h-7 border-emerald-300 bg-white text-[11px] text-emerald-900 hover:bg-emerald-100"
            onClick={() => openAssetsTab('skills')}
          >
            前往资产库 → Skill 库
            <ArrowRight className="h-3 w-3" />
          </Button>
        </div>
      )}
    </div>
  )
}
