import { useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  Radar,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react'
import {
  generateBlueprint,
  getPrewritingKit,
  regenerateMarketIdeas,
  type BlueprintGenerateExtra,
  type BookBlueprint,
  type CandidateConcept,
  type MarketInsights,
  type PrewritingKitSummary,
} from '@/api/prewriting'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

interface MarketRadarDirectPanelProps {
  kits: PrewritingKitSummary[]
  selectedRadarKitId: string
  onSelectRadarKitId: (id: string) => void
  generating: boolean
  setGenerating: (v: boolean) => void
  onGenerated: (res: {
    kit_id: string
    blueprint: BookBlueprint
    extra: BlueprintGenerateExtra
  }) => void
}

export function MarketRadarDirectPanel({
  kits,
  selectedRadarKitId,
  onSelectRadarKitId,
  generating,
  setGenerating,
  onGenerated,
}: MarketRadarDirectPanelProps) {
  const showToast = useStudioStore((s) => s.showToast)

  const [loadingKit, setLoadingKit] = useState(false)
  const [insights, setInsights] = useState<MarketInsights | null>(null)
  const [selectedIndex, setSelectedIndex] = useState(0)

  const [useFocusCombo, setUseFocusCombo] = useState(false)
  const [focusCombo, setFocusCombo] = useState('')
  const [regenerating, setRegenerating] = useState(false)

  // 可编辑定制区
  const [editTitle, setEditTitle] = useState('')
  const [editGenre, setEditGenre] = useState('')
  const [editGoldenFinger, setEditGoldenFinger] = useState('')
  const [editOpeningHook, setEditOpeningHook] = useState('')
  const [editLogline, setEditLogline] = useState('')
  const [editTags, setEditTags] = useState('')
  const [checkedPainIndices, setCheckedPainIndices] = useState<number[]>([])

  // 仅保留真实扫榜档案（排除 spark_card 等 0 样本的非雷达记录）
  const radarKits = useMemo(
    () =>
      kits.filter(
        (k) =>
          k.items_count > 0 &&
          k.mode !== 'spark_card' &&
          k.mode !== 'single_deconstruct'
      ),
    [kits]
  )

  // 自动选中最新一条有效雷达档案
  useEffect(() => {
    if (radarKits.length === 0) {
      if (selectedRadarKitId) onSelectRadarKitId('')
      return
    }
    if (!radarKits.some((k) => k.kit_id === selectedRadarKitId)) {
      onSelectRadarKitId(radarKits[0].kit_id)
    }
  }, [radarKits, selectedRadarKitId, onSelectRadarKitId])

  const syncFormFromConcept = (concept: CandidateConcept | undefined) => {
    if (!concept) return
    setEditTitle(concept.title)
    setEditGenre(concept.genre)
    setEditGoldenFinger(concept.golden_finger)
    setEditOpeningHook(concept.opening_hook)
    setEditLogline(concept.logline)
    setEditTags(concept.tags.join(', '))
  }

  useEffect(() => {
    if (!selectedRadarKitId) {
      setInsights(null)
      return
    }
    let cancelled = false
    setLoadingKit(true)
    void getPrewritingKit(selectedRadarKitId)
      .then((detail) => {
        if (cancelled) return
        const mi = detail.market_insights ?? null
        setInsights(mi)
        setSelectedIndex(0)
        setCheckedPainIndices(mi?.reader_pain_points?.length ? [0] : [])
        syncFormFromConcept(mi?.candidate_concepts?.[0])
      })
      .catch(() => {
        if (!cancelled) setInsights(null)
      })
      .finally(() => {
        if (!cancelled) setLoadingKit(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedRadarKitId])

  const comboOptions = useMemo(() => {
    if (!insights) return []
    const opts: string[] = []
    for (const tr of insights.hot_tracks) {
      const cleaned = tr.track.replace(/^微创新组合\s*\d*\s*[:：]\s*/, '').trim()
      if (cleaned.includes('+') || cleaned.includes('×')) {
        opts.push(cleaned.replace(/×/g, '+'))
      } else if (tr.tag_combinations.length >= 2) {
        opts.push(`${tr.tag_combinations[0]} + ${tr.tag_combinations[1]}`)
      }
    }
    return Array.from(new Set(opts))
  }, [insights])

  const effectiveCombo =
    focusCombo && comboOptions.includes(focusCombo) ? focusCombo : comboOptions[0] ?? ''

  const concepts = insights?.candidate_concepts ?? []
  const painPoints = insights?.reader_pain_points ?? []
  const hasSelectedConcept = Boolean(selectedRadarKitId && concepts[selectedIndex])

  const handleSelectConcept = (idx: number) => {
    setSelectedIndex(idx)
    syncFormFromConcept(concepts[idx])
  }

  const handleRegenerateIdeas = async () => {
    if (!selectedRadarKitId) return
    setRegenerating(true)
    try {
      const res = await regenerateMarketIdeas(selectedRadarKitId, {
        focus_combo: useFocusCombo && effectiveCombo ? effectiveCombo : undefined,
        exclude_titles: concepts.map((c) => c.title).filter(Boolean),
        avoid_tropes: ['词条', '审计'],
      })
      setInsights((prev) =>
        prev ? { ...prev, candidate_concepts: res.candidate_concepts } : res.market_insights
      )
      setSelectedIndex(0)
      syncFormFromConcept(res.candidate_concepts[0])
      showToast('已刷新该档案的 3 组差异化备选脑洞', 'success')
    } catch (err) {
      showToast(`换一批失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setRegenerating(false)
    }
  }

  const togglePainConstraint = (idx: number) => {
    setCheckedPainIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
    )
  }

  const handleRunDirectBlueprint = async () => {
    if (!selectedRadarKitId) {
      showToast('请先选择一份选题雷达扫榜档案', 'warning')
      return
    }
    setGenerating(true)
    try {
      const tags = editTags
        .split(/[,，、\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
      const extraConstraints = checkedPainIndices
        .map((i) => painPoints[i])
        .filter(Boolean)
        .map((pp) => `避坑「${pp.avoid_trap}」；强化「${pp.emotional_payoff}」`)

      const res = await generateBlueprint({
        mode: 'market_radar',
        kit_id: selectedRadarKitId,
        payload: {
          candidate_index: selectedIndex,
          title: editTitle.trim() || undefined,
          genre: editGenre.trim() || undefined,
          tags,
          logline: editLogline.trim() || undefined,
          golden_finger: editGoldenFinger.trim() || undefined,
          opening_hook: editOpeningHook.trim() || undefined,
          focus_combo: useFocusCombo && effectiveCombo ? effectiveCombo : undefined,
          extra_constraints: extraConstraints,
        },
      })
      onGenerated(res)
      showToast('已按定制脑洞与读者痛点约束生成完整 BookBlueprint', 'success')
    } catch (err) {
      showToast(`市场雷达直推失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setGenerating(false)
    }
  }

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">
            市场雷达直推蓝图（选档案 → 挑脑洞 → 定制参数）
          </h3>
          <p className="text-[11px] text-muted-foreground">
            展开扫榜档案全部 3 组差异化脑洞，支持换一批、自由改写金手指/钩子，并将读者痛点勾选写入硬约束
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Button
            id="btn-run-market-direct"
            variant="teal"
            size="sm"
            disabled={generating || !hasSelectedConcept}
            title={
              !selectedRadarKitId
                ? '请先在「选题雷达」导入真实扫榜档案'
                : !hasSelectedConcept
                  ? '请先在第 2 步生成并选中一个备选脑洞'
                  : '基于当前定制参数生成完整蓝图'
            }
            onClick={() => void handleRunDirectBlueprint()}
          >
            <Radar className="h-3.5 w-3.5" />
            {generating ? '正在生成蓝图…' : '按当前定制生成完整蓝图'}
          </Button>
          {!hasSelectedConcept && (
            <span className="text-[10.5px] text-amber-700">
              {!selectedRadarKitId
                ? '需先导入有效扫榜档案（样本数 > 0）'
                : '请先在第 2 步选中或生成备选脑洞'}
            </span>
          )}
        </div>
      </div>

      {/* 第 1 步：选档案 */}
      <div>
        <div className="text-[11px] font-semibold text-stone-800">
          第 1 步 · 选择工作区有效扫榜档案（共 {radarKits.length} 份）
        </div>
        {radarKits.length === 0 ? (
          <div className="mt-2 rounded-lg border border-dashed border-amber-300 bg-amber-50/50 p-5 text-center text-xs text-amber-900">
            当前工作区暂无有效扫榜档案（已自动过滤 0 样本的非雷达记录）。请先前往「选题雷达」Tab 导入榜单 JSON 或粘贴榜单文本。
          </div>
        ) : (
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {radarKits.map((kit) => (
              <button
                key={kit.kit_id}
                type="button"
                onClick={() => onSelectRadarKitId(kit.kit_id)}
                className={cn(
                  'rounded-lg border p-2.5 text-left transition-all',
                  selectedRadarKitId === kit.kit_id
                    ? 'border-teal-600 bg-teal-50/70 shadow-sm'
                    : 'border-border bg-background/60 hover:border-teal-300'
                )}
              >
                <div className="line-clamp-1 text-xs font-semibold text-stone-900">
                  {kit.title}
                </div>
                <div className="mt-0.5 text-[10.5px] text-muted-foreground">
                  {kit.source_platform} · {kit.items_count} 条样本 · {kit.captured_at}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 第 2 步：展开 3 组脑洞可选可换 */}
      {selectedRadarKitId && (
        <div className="space-y-2.5 border-t pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] font-semibold text-stone-800">
              第 2 步 · 挑选备选脑洞（3 组不同金手指机制维度）
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {comboOptions.length > 0 && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-stone-700">
                  <input
                    type="checkbox"
                    checked={useFocusCombo}
                    onChange={(e) => setUseFocusCombo(e.target.checked)}
                    className="h-3.5 w-3.5 accent-teal-700"
                  />
                  <span>贴合微创新组合</span>
                  <select
                    value={effectiveCombo}
                    disabled={!useFocusCombo}
                    onChange={(e) => setFocusCombo(e.target.value)}
                    className="rounded border border-input bg-background px-1.5 py-0.5 text-[10.5px] disabled:opacity-50"
                  >
                    {comboOptions.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={regenerating || loadingKit}
                onClick={() => void handleRegenerateIdeas()}
                className="h-7 text-[11px]"
              >
                <RefreshCw className={cn('h-3 w-3', regenerating && 'animate-spin')} />
                换一批脑洞
              </Button>
            </div>
          </div>

          {loadingKit ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              正在加载档案洞察与候选脑洞…
            </div>
          ) : concepts.length === 0 ? (
            <div className="rounded-lg border border-dashed p-5 text-center text-xs text-muted-foreground">
              该档案暂未包含市场脑洞分析，请点击「换一批脑洞」即时生成，或切换到由「选题雷达」创建的扫榜档案。
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-3">
              {concepts.map((c, idx) => {
                const active = selectedIndex === idx
                return (
                  <button
                    key={`${c.id}-${idx}`}
                    type="button"
                    onClick={() => handleSelectConcept(idx)}
                    className={cn(
                      'flex flex-col justify-between rounded-xl border p-3 text-left transition-all',
                      active
                        ? 'border-teal-600 bg-teal-50/70 shadow-sm ring-2 ring-teal-500/30'
                        : 'border-border bg-background/70 hover:border-teal-300'
                    )}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1.5">
                        <Badge variant="amber" className="text-[9.5px]">
                          <Sparkles className="h-2.5 w-2.5" />
                          {c.mechanism_label || `机制方案 #${idx + 1}`}
                        </Badge>
                        {active && <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" />}
                      </div>
                      <h4 className="mt-1.5 font-serif text-xs font-bold text-stone-900">
                        《{c.title}》
                      </h4>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-stone-600">
                        {c.logline}
                      </p>
                      <p className="mt-1.5 rounded bg-card/80 px-2 py-1 text-[10.5px] text-teal-900">
                        金手指：{c.golden_finger}
                      </p>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {c.tags.slice(0, 4).map((t) => (
                        <span
                          key={t}
                          className="rounded bg-card px-1.5 py-0.5 text-[9.5px] text-stone-600 ring-1 ring-border"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* 第 3 步：推蓝图前可编辑定制 + 读者痛点勾选 */}
      {selectedRadarKitId && concepts.length > 0 && (
        <div className="space-y-3 border-t pt-3">
          <div className="text-[11px] font-semibold text-stone-800">
            第 3 步 · 推蓝图前微调定制（所改字段将直接覆写生成的 BookBlueprint）
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="text-[11px] font-medium text-stone-700">书名</label>
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-700">赛道类型</label>
              <input
                type="text"
                value={editGenre}
                onChange={(e) => setEditGenre(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-700">标签（逗号分隔）</label>
              <input
                type="text"
                value={editTags}
                onChange={(e) => setEditTags(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="text-[11px] font-medium text-stone-700">核心金手指设定</label>
              <textarea
                rows={2}
                value={editGoldenFinger}
                onChange={(e) => setEditGoldenFinger(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background p-2 text-xs text-stone-800"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-700">开篇黄金三章钩子</label>
              <textarea
                rows={2}
                value={editOpeningHook}
                onChange={(e) => setEditOpeningHook(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background p-2 text-xs text-stone-800"
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-medium text-stone-700">核心一句话卖点 / 简介主干</label>
            <input
              type="text"
              value={editLogline}
              onChange={(e) => setEditLogline(e.target.value)}
              className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
            />
          </div>

          {painPoints.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-950">
                <ShieldAlert className="h-3.5 w-3.5 text-amber-700" />
                勾选要写入蓝图硬约束的「读者痛点 / 避坑红线」：
              </div>
              <div className="mt-2 space-y-1.5">
                {painPoints.map((pp, idx) => {
                  const checked = checkedPainIndices.includes(idx)
                  return (
                    <label
                      key={idx}
                      className={cn(
                        'flex cursor-pointer items-start gap-2 rounded-md border p-2 text-[11px] transition-colors',
                        checked ? 'border-teal-500 bg-card' : 'border-transparent bg-background/60'
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePainConstraint(idx)}
                        className="mt-0.5 h-3.5 w-3.5 accent-teal-700"
                      />
                      <div className="space-y-0.5">
                        <div className="font-medium text-stone-900">痛点：{pp.pain_point}</div>
                        <div className="text-teal-900">爽感兑现：{pp.emotional_payoff}</div>
                        <div className="text-rose-800">严禁踩坑：{pp.avoid_trap}</div>
                      </div>
                    </label>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
