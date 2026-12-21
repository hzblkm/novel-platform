import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Dice5,
  History,
  Pin,
  PinOff,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from 'lucide-react'
import {
  defaultSparkDimensionsForChannel,
  drawSparkCards,
  generateBlueprint,
  SPARK_DIMENSION_OPTIONS,
  type BlueprintGenerateExtra,
  type BookBlueprint,
  type SparkCardItem,
  type SparkDimensionKey,
} from '@/api/prewriting'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

interface SparkHistoryRound {
  round: number
  timestamp: string
  channel: string
  genre: string
  dimensions: SparkDimensionKey[]
  grids: Partial<Record<SparkDimensionKey, SparkCardItem[]>>
}

interface SparkCardPanelProps {
  activeKitId: string | null
  generating: boolean
  setGenerating: (v: boolean) => void
  onGenerated: (res: {
    kit_id: string
    blueprint: BookBlueprint
    extra: BlueprintGenerateExtra
  }) => void
}

const CONFLICT_PAIRS: Array<{ a: RegExp; b: RegExp; tip: string }> = [
  {
    a: /(古风|皇朝|朝堂|宗门|宫斗|宅斗|仙侠|边军|剑修)/,
    b: /(星舰|轨道城|星际|AI|机甲|赛博)/,
    tip: '古风/仙侠设定与星际科幻元素跨度较大，建议锁定其中一方后重抽另一方，或在融合时明确「双穿/纪元遗迹」桥接逻辑。',
  },
  {
    a: /(规则怪谈|克系|诡异|惊悚|末日)/,
    b: /(轻松治愈|搞笑|日常|甜宠)/,
    tip: '高危怪谈惊悚基调与轻松治愈氛围存在反差冲突，建议确认是否刻意走“反差轻喜”路线。',
  },
]

function serializeCardForBackend(card: SparkCardItem): Record<string, unknown> {
  if (card.raw && Object.keys(card.raw).length > 0) {
    return {
      ...card.raw,
      id: card.id,
      index: card.index,
      title: card.title,
      tags: card.tags,
    }
  }
  return {
    id: card.id,
    index: card.index ?? 0,
    title: card.title,
    name: card.subtitle?.split('·')[0]?.trim() || card.title,
    tagline: card.subtitle || card.title,
    detail: card.description,
    persona: card.description,
    motivation: card.description,
    initial_crisis: card.subtitle || card.description,
    mechanism: card.description,
    cost_or_limit: card.subtitle || '每次调用需付出明确代价或冷却窗口',
    growth_path: '初阶破局 → 中阶协同 → 终局改写规则',
    premise: card.description,
    stakes: card.subtitle || card.description,
    first_arc_goal: card.description,
    threat: card.description,
    leverage_over_protagonist: card.subtitle || card.description,
    dynamic: card.description,
    tension_source: card.subtitle || card.description,
    arc: card.subtitle || '防备试探 → 绝境并肩',
    beat_pattern: card.description,
    payoff_frequency: card.subtitle || '每 3 章一次完整闭环',
    tags: card.tags,
  }
}

export function SparkCardPanel({
  activeKitId,
  generating,
  setGenerating,
  onGenerated,
}: SparkCardPanelProps) {
  const showToast = useStudioStore((s) => s.showToast)

  const [sparkChannel, setSparkChannel] = useState('男频')
  const [sparkGenre, setSparkGenre] = useState('民俗仙侠 / 玄幻脑洞')
  const [sparkTags, setSparkTags] = useState('杀伐果断, 信息差博弈, 悬疑反转')
  const [sparkDrawSeed, setSparkDrawSeed] = useState(1)

  const [enabledDims, setEnabledDims] = useState<SparkDimensionKey[]>(() =>
    defaultSparkDimensionsForChannel('男频')
  )
  const [customDimsTouched, setCustomDimsTouched] = useState(false)
  const [activeDim, setActiveDim] = useState<SparkDimensionKey>('world')

  const [grids, setGrids] = useState<Partial<Record<SparkDimensionKey, SparkCardItem[]>>>({})
  const [selectedByDim, setSelectedByDim] = useState<Partial<Record<SparkDimensionKey, number>>>({})
  const [lockedByDim, setLockedByDim] = useState<Partial<Record<SparkDimensionKey, Record<number, SparkCardItem>>>>({})

  const [drawing, setDrawing] = useState(false)
  const [history, setHistory] = useState<SparkHistoryRound[]>([])
  const [showHistory, setShowHistory] = useState(false)

  const hasDrawn = (grids.world?.length ?? 0) > 0

  const totalLockedCount = useMemo(
    () =>
      Object.values(lockedByDim).reduce(
        (sum, rec) => sum + (rec ? Object.keys(rec).length : 0),
        0
      ),
    [lockedByDim]
  )

  const handleChannelChange = (nextChannel: string) => {
    setSparkChannel(nextChannel)
    if (!customDimsTouched) {
      const nextDims = defaultSparkDimensionsForChannel(nextChannel)
      setEnabledDims(nextDims)
      if (!nextDims.includes(activeDim)) {
        setActiveDim(nextDims[0])
      }
    }
  }

  const toggleDimension = (dimKey: SparkDimensionKey) => {
    const opt = SPARK_DIMENSION_OPTIONS.find((d) => d.key === dimKey)
    if (opt?.required) return
    setCustomDimsTouched(true)
    setEnabledDims((prev) => {
      if (prev.includes(dimKey)) {
        const next = prev.filter((k) => k !== dimKey)
        if (activeDim === dimKey) setActiveDim('world')
        return next
      }
      if (prev.length >= 6) {
        showToast('单次抽卡最多同时启用 6 个维度', 'warning')
        return prev
      }
      const nextSet = new Set([...prev, dimKey])
      return SPARK_DIMENSION_OPTIONS.map((o) => o.key).filter((k) => nextSet.has(k))
    })
  }

  const handleToggleLockCard = (dim: SparkDimensionKey, idx: number, card: SparkCardItem) => {
    setLockedByDim((prev) => {
      const dimLocks = { ...(prev[dim] ?? {}) }
      if (dimLocks[idx]) {
        delete dimLocks[idx]
      } else {
        dimLocks[idx] = { ...card, index: idx, locked: true }
      }
      return { ...prev, [dim]: dimLocks }
    })
  }

  const handleDrawCards = async () => {
    setDrawing(true)
    try {
      const tags = sparkTags
        .split(/[,，、\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
      const nextSeed = hasDrawn ? sparkDrawSeed + 1 : sparkDrawSeed
      setSparkDrawSeed(nextSeed)

      const lockedPayload: Partial<Record<SparkDimensionKey, SparkCardItem[]>> = {}
      for (const dim of enabledDims) {
        const dimLocks = lockedByDim[dim]
        if (dimLocks && Object.keys(dimLocks).length > 0) {
          lockedPayload[dim] = Object.entries(dimLocks).map(([k, v]) => ({
            ...v,
            index: Number(k),
            locked: true,
          }))
        }
      }

      const res = await drawSparkCards({
        channel: sparkChannel,
        genre: sparkGenre,
        tags,
        seed: nextSeed,
        dimensions: enabledDims,
        locked: lockedPayload,
      })

      setGrids(res.grids)
      setSelectedByDim((prev) => {
        const next: Partial<Record<SparkDimensionKey, number>> = {}
        for (const dim of res.dimensions) {
          const dimLocks = lockedByDim[dim]
          if (dimLocks && Object.keys(dimLocks).length > 0) {
            const firstLockedIdx = Number(Object.keys(dimLocks)[0])
            next[dim] = firstLockedIdx
          } else if (prev[dim] != null && (res.grids[dim]?.length ?? 0) > (prev[dim] as number)) {
            next[dim] = prev[dim]
          } else {
            next[dim] = 0
          }
        }
        return next
      })
      setHistory((prev) => [
        {
          round: nextSeed,
          timestamp: new Date().toTimeString().slice(0, 8),
          channel: sparkChannel,
          genre: sparkGenre,
          dimensions: res.dimensions,
          grids: res.grids,
        },
        ...prev,
      ].slice(0, 5))

      showToast(
        totalLockedCount > 0
          ? `已保留 ${totalLockedCount} 张锁定锚卡，局部刷新其余候选卡（不落库）`
          : `已按「${sparkChannel} · ${sparkGenre}」生成 ${res.dimensions.length} 维 × 9 格灵感卡牌`,
        'success'
      )
    } catch (err) {
      showToast(`抽卡失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setDrawing(false)
    }
  }

  const handleRestoreFromHistory = (dim: SparkDimensionKey, card: SparkCardItem) => {
    const targetIdx = selectedByDim[dim] ?? 0
    setGrids((prev) => {
      const list = [...(prev[dim] ?? [])]
      if (list.length === 0) return prev
      list[targetIdx] = { ...card, index: targetIdx, locked: true }
      return { ...prev, [dim]: list }
    })
    setLockedByDim((prev) => ({
      ...prev,
      [dim]: { ...(prev[dim] ?? {}), [targetIdx]: { ...card, index: targetIdx, locked: true } },
    }))
    setActiveDim(dim)
    showToast(`已从历史取回「${card.title}」并锁定在当前位置`, 'success')
  }

  const handleSynthesizeBlueprint = async () => {
    if (!hasDrawn) {
      showToast('请先抽取九宫格灵感卡牌后再合成蓝图', 'warning')
      return
    }
    setGenerating(true)
    try {
      const tags = sparkTags
        .split(/[,，、\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)

      const sparkGridsPayload: Record<string, Array<Record<string, unknown>>> = {
        world_cards: (grids.world ?? []).map(serializeCardForBackend),
        protagonist_cards: (grids.protagonist ?? []).map(serializeCardForBackend),
        golden_finger_cards: (grids.golden_finger ?? []).map(serializeCardForBackend),
      }
      const extraGridsPayload: Record<string, Array<Record<string, unknown>>> = {}
      for (const dim of ['conflict', 'nemesis', 'relationship', 'rhythm'] as const) {
        if (enabledDims.includes(dim) && (grids[dim]?.length ?? 0) > 0) {
          extraGridsPayload[`${dim}_cards`] = (grids[dim] ?? []).map(serializeCardForBackend)
        }
      }
      const selections: Record<string, number> = {}
      for (const dim of enabledDims) {
        selections[dim] = selectedByDim[dim] ?? 0
      }

      const res = await generateBlueprint({
        mode: 'spark_card',
        kit_id: activeKitId ?? undefined,
        payload: {
          channel: sparkChannel,
          genre: sparkGenre,
          tags,
          seed: sparkDrawSeed,
          dimensions: enabledDims,
          spark_grids: sparkGridsPayload,
          extra_grids: extraGridsPayload,
          selections,
          world_index: selections.world ?? 0,
          protagonist_index: selections.protagonist ?? 0,
          golden_finger_index: selections.golden_finger ?? 0,
          finalize: true,
        },
      })
      onGenerated(res)
      showToast('已根据所选多维卡牌组合合成完整立项蓝图并写入灵感池', 'success')
    } catch (err) {
      showToast(`合成蓝图失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setGenerating(false)
    }
  }

  const selectedCards = useMemo(() => {
    const out: Partial<Record<SparkDimensionKey, SparkCardItem>> = {}
    for (const dim of enabledDims) {
      const list = grids[dim]
      const idx = selectedByDim[dim] ?? 0
      if (list && list[idx]) out[dim] = list[idx]
    }
    return out
  }, [enabledDims, grids, selectedByDim])

  // 组合兼容度评估
  const compatibility = useMemo(() => {
    const picked = Object.values(selectedCards).filter((c): c is SparkCardItem => Boolean(c))
    if (picked.length < 2) {
      return { level: 'high' as const, note: '抽卡并选择各维度卡牌后，将实时评估组合自洽度。' }
    }
    const combinedText = picked
      .map((c) => `${c.title} ${c.subtitle ?? ''} ${c.description} ${c.tags.join(' ')}`)
      .join(' ')
    for (const rule of CONFLICT_PAIRS) {
      if (rule.a.test(combinedText) && rule.b.test(combinedText)) {
        return { level: 'warn' as const, note: rule.tip }
      }
    }
    const allTags = picked.flatMap((c) => c.tags)
    const uniqueCount = new Set(allTags).size
    const overlapRatio = allTags.length > 0 ? (allTags.length - uniqueCount) / allTags.length : 0
    return overlapRatio >= 0.15
      ? { level: 'high' as const, note: '各维度气质高度呼应，冲突与底牌可顺畅闭环。' }
      : { level: 'medium' as const, note: '跨维度反差组合，具备微创新潜力，建议在合成后重点检查苏格拉底体检。' }
  }, [selectedCards])

  const liveLoglinePreview = useMemo(() => {
    const w = selectedCards.world
    const p = selectedCards.protagonist
    const g = selectedCards.golden_finger
    const c = selectedCards.conflict
    const n = selectedCards.nemesis
    const r = selectedCards.relationship
    if (!w && !p && !g) return ''
    const parts: string[] = []
    if (w) parts.push(`在「${w.title}」的舞台下`)
    if (p) parts.push(`身为「${p.title}」的主角`)
    if (c) parts.push(`卷入「${c.title}」死局`)
    if (g) parts.push(`凭「${g.title}」破局反杀`)
    if (n) parts.push(`直面宿敌「${n.title}」`)
    if (r) parts.push(`并在「${r.title}」的极限拉扯中掀翻棋盘`)
    return `${parts.join('，')}。`
  }, [selectedCards])

  const activeList = grids[activeDim] ?? []
  const activeSelectedIdx = selectedByDim[activeDim] ?? 0
  const activeDimLocks = lockedByDim[activeDim] ?? {}
  const activeDimIndex = enabledDims.indexOf(activeDim)

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">
            灵感火花九宫格抽卡向导（多维碰撞 × 锚卡锁定重抽）
          </h3>
          <p className="text-[11px] text-muted-foreground">
            按频道自动推荐核心冲突与宿敌/关系张力维度；锁定心仪锚卡后「重新抽卡」仅局部刷新且不污染灵感池
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {totalLockedCount > 0 && (
            <Badge variant="amber" className="gap-1 text-[10px]">
              <Pin className="h-3 w-3" />
              已锁定 {totalLockedCount} 张锚卡
            </Badge>
          )}
          {history.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowHistory((v) => !v)}
              className="text-xs"
            >
              <History className="h-3.5 w-3.5" />
              抽卡历史 ({history.length})
            </Button>
          )}
          {hasDrawn && (
            <>
              <Button
                id="btn-spark-draw-cards"
                variant="outline"
                size="sm"
                disabled={drawing || generating}
                onClick={() => void handleDrawCards()}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', drawing && 'animate-spin')} />
                重新抽卡
              </Button>
              <Button
                id="btn-spark-synthesize"
                variant="teal"
                size="sm"
                disabled={generating || drawing}
                onClick={() => void handleSynthesizeBlueprint()}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {generating ? '正在合成蓝图…' : '合成最终蓝图与简介'}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* 频道 / 类型 / 标签输入 */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className="text-[11px] font-medium text-stone-700">频道</label>
          <select
            value={sparkChannel}
            onChange={(e) => handleChannelChange(e.target.value)}
            className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
          >
            <option value="男频">男频（默认含核心冲突 + 宿敌）</option>
            <option value="女频">女频（默认含核心冲突 + 关系张力）</option>
            <option value="全年龄/脑洞">全年龄 / 脑洞</option>
          </select>
        </div>
        <div>
          <label className="text-[11px] font-medium text-stone-700">核心类型</label>
          <input
            type="text"
            value={sparkGenre}
            onChange={(e) => setSparkGenre(e.target.value)}
            className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
          />
        </div>
        <div>
          <label className="text-[11px] font-medium text-stone-700">偏好标签（逗号分隔）</label>
          <input
            type="text"
            value={sparkTags}
            onChange={(e) => setSparkTags(e.target.value)}
            className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
          />
        </div>
      </div>

      {/* 维度开关条 */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/35 px-3 py-2">
        <span className="text-[11px] font-medium text-stone-700">启用维度（3–6 维）：</span>
        {SPARK_DIMENSION_OPTIONS.map((opt) => {
          const enabled = enabledDims.includes(opt.key)
          return (
            <button
              key={opt.key}
              type="button"
              disabled={opt.required}
              title={opt.desc}
              onClick={() => toggleDimension(opt.key)}
              className={cn(
                'rounded-full px-2.5 py-0.5 text-[10.5px] font-medium transition-colors',
                enabled
                  ? 'bg-teal-700 text-white'
                  : 'border border-border bg-card text-stone-600 hover:border-teal-400',
                opt.required && 'cursor-default opacity-90'
              )}
            >
              {opt.label}
              {opt.required ? ' · 必选' : enabled ? ' ✓' : ' +'}
            </button>
          )
        })}
      </div>

      {/* 抽卡历史回看面板 */}
      {showHistory && history.length > 0 && (
        <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-900">
              最近 {history.length} 轮抽卡历史（点击任意卡片可取回并锁定到当前面板）
            </span>
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="text-[11px] text-muted-foreground hover:text-stone-900"
            >
              收起
            </button>
          </div>
          <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
            {history.map((h) => (
              <div key={`${h.round}-${h.timestamp}`} className="rounded-lg border bg-card p-2.5">
                <div className="text-[10.5px] font-medium text-stone-700">
                  第 {h.round} 轮 · {h.timestamp} · {h.channel} / {h.genre}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {(h.grids[activeDim] ?? []).slice(0, 6).map((card) => (
                    <button
                      key={`${h.round}-${card.id}`}
                      type="button"
                      onClick={() => handleRestoreFromHistory(activeDim, card)}
                      className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-[10.5px] text-stone-700 hover:border-teal-500 hover:bg-teal-50"
                    >
                      <RotateCcw className="h-2.5 w-2.5 text-teal-700" />
                      <span>{card.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 主体：左 8 列动态维度步骤条 + 九宫格；右 4 列实时组合预览与兼容度 */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="space-y-3 xl:col-span-8">
          {/* 动态维度步骤条 */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background/70 px-3 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {enabledDims.map((dimKey, stepIdx) => {
                const opt = SPARK_DIMENSION_OPTIONS.find((d) => d.key === dimKey)
                const pickedCard = selectedCards[dimKey]
                const lockCnt = Object.keys(lockedByDim[dimKey] ?? {}).length
                return (
                  <button
                    key={dimKey}
                    type="button"
                    onClick={() => setActiveDim(dimKey)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                      activeDim === dimKey
                        ? 'bg-stone-900 text-stone-50'
                        : pickedCard
                          ? 'bg-teal-50 text-teal-900 ring-1 ring-teal-200'
                          : 'text-muted-foreground hover:bg-muted'
                    )}
                  >
                    <span>
                      {stepIdx + 1}. {opt?.label ?? dimKey}
                    </span>
                    {lockCnt > 0 && <Pin className="h-2.5 w-2.5 text-amber-500" />}
                    {pickedCard && (
                      <span className="max-w-[76px] truncate rounded bg-white/15 px-1 text-[9.5px]">
                        {pickedCard.title}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
            {activeList.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const randIdx = Math.floor(Math.random() * activeList.length)
                  setSelectedByDim((prev) => ({ ...prev, [activeDim]: randIdx }))
                }}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 hover:underline"
              >
                <Dice5 className="h-3.5 w-3.5" />
                随机手气
              </button>
            )}
          </div>

          {/* 3×3 九宫格 */}
          {activeList.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-background/50 p-8 text-center">
              <Dice5 className="mx-auto h-7 w-7 text-stone-400" />
              <p className="mt-2 text-xs font-medium text-stone-700">
                点击「开启九宫格抽卡」，生成当前 {enabledDims.length} 个维度的 {enabledDims.length * 9} 张高概念灵感卡
              </p>
              <Button
                variant="teal"
                size="sm"
                className="mt-3"
                disabled={drawing}
                onClick={() => void handleDrawCards()}
              >
                <Sparkles className="h-3.5 w-3.5" />
                立即抽卡
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {activeList.slice(0, 9).map((card, idx) => {
                const isSelected = activeSelectedIdx === idx
                const isLocked = Boolean(activeDimLocks[idx])
                return (
                  <div
                    key={`${activeDim}-${card.id}-${idx}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedByDim((prev) => ({ ...prev, [activeDim]: idx }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setSelectedByDim((prev) => ({ ...prev, [activeDim]: idx }))
                      }
                    }}
                    className={cn(
                      'flex cursor-pointer flex-col justify-between rounded-xl border p-3 text-left transition-all',
                      isSelected
                        ? 'border-teal-600 bg-teal-50/70 shadow-sm ring-2 ring-teal-500/30'
                        : isLocked
                          ? 'border-amber-400 bg-amber-50/45'
                          : 'border-border bg-background/70 hover:border-teal-300'
                    )}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-1.5">
                        <span className="line-clamp-1 font-mono text-[10px] text-muted-foreground">
                          #{idx + 1} {card.subtitle || ''}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            aria-label={isLocked ? '取消锁定该卡片' : '锁定该卡片作为锚点'}
                            title={isLocked ? '取消锁定' : '锁定为锚卡（重抽不覆盖）'}
                            onClick={(e) => {
                              e.stopPropagation()
                              handleToggleLockCard(activeDim, idx, card)
                            }}
                            className={cn(
                              'rounded p-0.5 transition-colors',
                              isLocked
                                ? 'bg-amber-200/80 text-amber-900'
                                : 'text-stone-400 hover:bg-muted hover:text-stone-800'
                            )}
                          >
                            {isLocked ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
                          </button>
                          {isSelected && <CheckCircle2 className="h-3.5 w-3.5 text-teal-700" />}
                        </div>
                      </div>
                      <h4 className="mt-1 font-serif text-xs font-bold text-stone-900">
                        {card.title}
                      </h4>
                      <p className="mt-1 line-clamp-3 text-[11px] leading-relaxed text-stone-600">
                        {card.description}
                      </p>
                    </div>
                    {card.tags.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {card.tags.slice(0, 3).map((t) => (
                          <span
                            key={t}
                            className="rounded bg-card px-1.5 py-0.5 text-[9.5px] text-stone-600 ring-1 ring-border"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {activeList.length > 0 && (
            <div className="flex items-center justify-between">
              <Button
                variant="outline"
                size="sm"
                disabled={activeDimIndex <= 0}
                onClick={() => {
                  if (activeDimIndex > 0) setActiveDim(enabledDims[activeDimIndex - 1])
                }}
              >
                上一维度
              </Button>
              {activeDimIndex < enabledDims.length - 1 ? (
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => setActiveDim(enabledDims[activeDimIndex + 1])}
                >
                  下一维度：
                  {SPARK_DIMENSION_OPTIONS.find((d) => d.key === enabledDims[activeDimIndex + 1])?.label}
                </Button>
              ) : (
                <Button
                  variant="teal"
                  size="sm"
                  disabled={generating}
                  onClick={() => void handleSynthesizeBlueprint()}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  按已选 {enabledDims.length} 维卡牌合成蓝图
                </Button>
              )}
            </div>
          )}
        </div>

        {/* 右侧：实时组合预览与兼容度 */}
        <aside className="flex flex-col justify-between space-y-3 rounded-xl border bg-background/70 p-3.5 xl:col-span-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-xs font-semibold text-stone-900">当前多维组合预览</span>
              <Badge
                variant={
                  compatibility.level === 'warn'
                    ? 'amber'
                    : compatibility.level === 'high'
                      ? 'teal'
                      : 'outline'
                }
                className="text-[10px]"
              >
                {compatibility.level === 'warn'
                  ? '存在题材冲突'
                  : compatibility.level === 'high'
                    ? '高度自洽'
                    : '跨界微创新'}
              </Badge>
            </div>

            <div className="space-y-1.5">
              {enabledDims.map((dimKey) => {
                const opt = SPARK_DIMENSION_OPTIONS.find((d) => d.key === dimKey)
                const card = selectedCards[dimKey]
                const isLocked = card && Boolean(lockedByDim[dimKey]?.[selectedByDim[dimKey] ?? 0])
                return (
                  <button
                    key={dimKey}
                    type="button"
                    onClick={() => setActiveDim(dimKey)}
                    className={cn(
                      'w-full rounded-lg border px-2.5 py-2 text-left transition-colors',
                      activeDim === dimKey ? 'border-teal-500 bg-teal-50/50' : 'bg-card hover:border-teal-300'
                    )}
                  >
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                      <span>{opt?.label}</span>
                      {isLocked && (
                        <span className="inline-flex items-center gap-0.5 text-amber-700">
                          <Pin className="h-2.5 w-2.5" /> 已锁定
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-xs font-semibold text-stone-900">
                      {card ? card.title : '待抽卡选择'}
                    </div>
                  </button>
                )
              })}
            </div>

            {liveLoglinePreview && (
              <div className="rounded-lg border border-teal-200/80 bg-teal-50/50 p-2.5">
                <div className="text-[10px] font-semibold text-teal-900">一句话故事预览</div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-stone-800">
                  {liveLoglinePreview}
                </p>
              </div>
            )}

            <div
              className={cn(
                'rounded-lg border p-2.5 text-[11px] leading-relaxed',
                compatibility.level === 'warn'
                  ? 'border-amber-300 bg-amber-50/75 text-amber-950'
                  : 'border-border bg-card text-stone-700'
              )}
            >
              <div className="flex items-center gap-1 font-semibold">
                {compatibility.level === 'warn' ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-700" />
                )}
                <span>兼容度诊断</span>
              </div>
              <p className="mt-1">{compatibility.note}</p>
            </div>
          </div>

          <p className="text-[10px] leading-relaxed text-muted-foreground">
            提示：先锁定 1 张最有感觉的卡（如金手指或核心冲突），再点击「重新抽卡」，实网模式下大模型将围绕锁定锚卡生成高兼容性组合。
          </p>
        </aside>
      </div>
    </section>
  )
}
