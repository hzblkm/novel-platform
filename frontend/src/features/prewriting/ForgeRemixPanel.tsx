import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Flame,
  FolderSearch,
  Plus,
  Sliders,
  Trash2,
} from 'lucide-react'
import {
  generateBlueprint,
  REMIX_ELEMENT_OPTIONS,
  type BlueprintGenerateExtra,
  type BookBlueprint,
  type CandidateConcept,
  type RemixElementKey,
  type RemixSlotPayload,
} from '@/api/prewriting'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'
import { RemixSourcePicker, type PickedRemixSource } from './RemixSourcePicker'

interface RemixSlotState {
  id: string
  candidate_id: string
  type: 'kit' | 'inline'
  source_type: 'deconstruct' | 'rank_item' | 'blueprint' | 'paste'
  kit_id?: string
  title: string
  genre: string
  tags: string[]
  summary: string
  heat_label?: string | null
  board_label?: string | null
  has_style_fingerprint: boolean
  weight: number
  elements: RemixElementKey[]
}

interface ForgeRemixPanelProps {
  activeKitId: string | null
  seedConcept?: CandidateConcept | null
  extra: BlueprintGenerateExtra
  generating: boolean
  setGenerating: (v: boolean) => void
  onGenerated: (res: {
    kit_id: string
    blueprint: BookBlueprint
    extra: BlueprintGenerateExtra
  }) => void
}

const DEFAULT_SLOTS: RemixSlotState[] = [
  {
    id: 'slot_1',
    candidate_id: 'default_1',
    type: 'inline',
    source_type: 'paste',
    title: '长生修仙：从给宗门古尸修棺开始',
    genre: '民俗仙侠',
    tags: ['民俗修仙', '冷门职业', '苟道发育'],
    summary: '冷门古职业仪轨 + 中式民俗压迫感，以工匠实操推进世界观悬念',
    board_label: '预设示例 · 可点击右侧“更换对标”从库中选择',
    has_style_fingerprint: false,
    weight: 40,
    elements: ['world', 'style'],
  },
  {
    id: 'slot_2',
    candidate_id: 'default_2',
    type: 'inline',
    source_type: 'paste',
    title: '明日密卷：我能提前剧透强敌破绽',
    genre: '都市高武',
    tags: ['信息差', '杀伐果断', '快节奏'],
    summary: '先知信息差推演 + 清晰代价边界，实现高频越级反杀爽感',
    board_label: '预设示例 · 可点击右侧“更换对标”从库中选择',
    has_style_fingerprint: false,
    weight: 40,
    elements: ['protagonist', 'golden_finger'],
  },
  {
    id: 'slot_3',
    candidate_id: 'default_3',
    type: 'inline',
    source_type: 'paste',
    title: '规则怪谈：等价契约反杀主宰',
    genre: '规则怪谈',
    tags: ['规则契约', '智斗反套路', '悬疑反转'],
    summary: '反套路规则博弈 + 章末高能悬崖钩子，强化追读留存曲线',
    board_label: '预设示例 · 可点击右侧“更换对标”从库中选择',
    has_style_fingerprint: false,
    weight: 20,
    elements: ['pacing', 'emotion'],
  },
]

const SOURCE_TYPE_LABELS: Record<RemixSlotState['source_type'], string> = {
  deconstruct: '拆书档案',
  rank_item: '榜单样本',
  blueprint: '已有蓝图',
  paste: '临时对标',
}

export function ForgeRemixPanel({
  activeKitId,
  seedConcept,
  extra,
  generating,
  setGenerating,
  onGenerated,
}: ForgeRemixPanelProps) {
  const showToast = useStudioStore((s) => s.showToast)

  const [remixTitle, setRemixTitle] = useState('')
  const [remixGenre, setRemixGenre] = useState('民俗高武 · 悬疑爽文')
  const [slots, setSlots] = useState<RemixSlotState[]>(DEFAULT_SLOTS)
  const [microInnovation, setMicroInnovation] = useState(
    '全面重构世界观地标与势力命名，金手指绑定明确代价/冷却边界，确保前 10 章主线矛盾 100% 原创去重。'
  )
  const [pickerSlotId, setPickerSlotId] = useState<string | null>(null)

  useEffect(() => {
    if (seedConcept) {
      setRemixTitle(`${seedConcept.title}（熔炉强化版）`)
      setRemixGenre(seedConcept.genre)
      setSlots((prev) =>
        prev.map((s, idx) =>
          idx === 0
            ? {
                ...s,
                candidate_id: `seed_${seedConcept.id}`,
                type: 'inline',
                source_type: 'rank_item',
                kit_id: undefined,
                title: seedConcept.title,
                genre: seedConcept.genre,
                tags: seedConcept.tags,
                summary: `${seedConcept.golden_finger} / ${seedConcept.opening_hook}`,
                board_label: '来自选题雷达脑洞',
                has_style_fingerprint: false,
              }
            : s
        )
      )
    }
  }, [seedConcept])

  const totalWeight = useMemo(() => slots.reduce((sum, s) => sum + s.weight, 0), [slots])

  // 实时计算元素归属总览
  const elementOverview = useMemo(() => {
    const topSlot = [...slots].sort((a, b) => b.weight - a.weight)[0]
    return REMIX_ELEMENT_OPTIONS.map((opt) => {
      const assigned = slots
        .filter((s) => s.elements.includes(opt.key))
        .sort((a, b) => b.weight - a.weight)
      if (assigned.length > 0) {
        return {
          ...opt,
          sourceTitle: assigned[0].title,
          weight: assigned[0].weight,
          isFallback: false,
        }
      }
      return {
        ...opt,
        sourceTitle: topSlot?.title ?? '未指定',
        weight: topSlot?.weight ?? 0,
        isFallback: true,
      }
    })
  }, [slots])

  // 实时本地撞车检测（两两标签 + 题材 Jaccard）
  const liveCollisionAlerts = useMemo(() => {
    const alerts: Array<{ pair: string; overlap: number; shared: string[]; level: 'high' | 'medium' }> = []
    for (let i = 0; i < slots.length; i += 1) {
      for (let j = i + 1; j < slots.length; j += 1) {
        const a = slots[i]
        const b = slots[j]
        const setA = new Set([a.genre, ...a.tags].map((x) => x.trim().toLowerCase()).filter(Boolean))
        const setB = new Set([b.genre, ...b.tags].map((x) => x.trim().toLowerCase()).filter(Boolean))
        const shared = Array.from(setA).filter((t) => setB.has(t))
        const unionSize = new Set([...setA, ...setB]).size
        const jaccard = unionSize > 0 ? shared.length / unionSize : 0
        if (jaccard >= 0.35) {
          alerts.push({
            pair: `《${a.title}》×《${b.title}》`,
            overlap: Math.round(jaccard * 100),
            shared,
            level: jaccard >= 0.55 ? 'high' : 'medium',
          })
        }
      }
    }
    return alerts
  }, [slots])

  const normalizeWeights = () => {
    if (slots.length === 0) return
    const sum = slots.reduce((acc, s) => acc + s.weight, 0)
    if (sum <= 0) {
      const even = Math.floor(100 / slots.length)
      setSlots((prev) =>
        prev.map((item, idx) => ({
          ...item,
          weight: idx === 0 ? 100 - even * (prev.length - 1) : even,
        }))
      )
      return
    }
    const scaled = slots.map((s) => Math.max(5, Math.round((s.weight / sum) * 100)))
    const diff = 100 - scaled.reduce((a, b) => a + b, 0)
    scaled[0] = Math.max(5, scaled[0] + diff)
    setSlots((prev) => prev.map((item, idx) => ({ ...item, weight: scaled[idx] })))
  }

  const updateSlotWeight = (id: string, nextVal: number) => {
    setSlots((prev) =>
      prev.map((s) => (s.id === id ? { ...s, weight: Math.max(5, Math.min(90, nextVal)) } : s))
    )
  }

  const toggleSlotElement = (slotId: string, elemKey: RemixElementKey) => {
    setSlots((prev) =>
      prev.map((s) => {
        if (s.id !== slotId) return s
        const exists = s.elements.includes(elemKey)
        return {
          ...s,
          elements: exists ? s.elements.filter((e) => e !== elemKey) : [...s.elements, elemKey],
        }
      })
    )
  }

  const handleAddSlot = () => {
    if (slots.length >= 3) return
    const newId = `slot_${Date.now()}`
    setSlots((prev) => [
      ...prev,
      {
        id: newId,
        candidate_id: `empty_${newId}`,
        type: 'inline',
        source_type: 'paste',
        title: '待选择第 3 本对标',
        genre: '跨赛道微创新',
        tags: ['悬疑反转'],
        summary: '点击“从库中选择”填入拆书档案、榜单样本或已有蓝图',
        board_label: '请从库中挑选对标',
        has_style_fingerprint: false,
        weight: 20,
        elements: ['emotion'],
      },
    ])
    setPickerSlotId(newId)
  }

  const handleRemoveSlot = (id: string) => {
    if (slots.length <= 2) {
      showToast('三书熔炉至少需要保留 2 本对标作品', 'warning')
      return
    }
    const next = slots.filter((s) => s.id !== id)
    // Auto rebalance to 100%
    const sum = next.reduce((acc, s) => acc + s.weight, 0) || 100
    const scaled = next.map((s) => Math.round((s.weight / sum) * 100))
    scaled[0] += 100 - scaled.reduce((a, b) => a + b, 0)
    setSlots(next.map((s, idx) => ({ ...s, weight: Math.max(5, scaled[idx]) })))
  }

  const handlePickedSource = (picked: PickedRemixSource) => {
    if (!pickerSlotId) return
    setSlots((prev) =>
      prev.map((s) =>
        s.id === pickerSlotId
          ? {
              ...s,
              candidate_id: picked.candidate_id,
              type: picked.type,
              source_type: picked.source_type,
              kit_id: picked.kit_id,
              title: picked.title,
              genre: picked.genre,
              tags: picked.tags,
              summary: picked.summary,
              heat_label: picked.heat_label,
              board_label: picked.board_label,
              has_style_fingerprint: picked.has_style_fingerprint,
            }
          : s
      )
    )
    setPickerSlotId(null)
    showToast(`已载入对标《${picked.title}》`, 'success')
  }

  const handleRunForgeRemix = async () => {
    if (Math.abs(totalWeight - 100) > 0.1) {
      showToast('请先点击「一键归一化 100%」确保权重总和为 100%', 'warning')
      return
    }
    setGenerating(true)
    try {
      const slotPayloads: RemixSlotPayload[] = slots.map((s) => ({
        type: s.type,
        ...(s.type === 'kit' && s.kit_id ? { kit_id: s.kit_id } : {}),
        title: s.title,
        genre: s.genre,
        tags: s.tags,
        summary: s.summary,
        selling_point: s.summary,
        weight: s.weight,
        elements: s.elements,
      }))
      const antiRules = microInnovation
        .split(/[；;\n]+/)
        .map((r) => r.trim())
        .filter(Boolean)

      const res = await generateBlueprint({
        mode: 'forge_remix',
        kit_id: activeKitId ?? undefined,
        payload: {
          title: remixTitle.trim() || undefined,
          genre: remixGenre.trim(),
          slots: slotPayloads,
          anti_collision_rules: antiRules,
        },
      })
      onGenerated(res)
      showToast('三书熔炉融合完成，已按元素配方生成防撞车立项蓝图', 'success')
    } catch (err) {
      showToast(`熔炉生成失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setGenerating(false)
    }
  }

  const excludedCandidateIds = useMemo(
    () =>
      slots
        .filter((s) => s.id !== pickerSlotId)
        .map((s) => s.candidate_id)
        .filter(Boolean),
    [slots, pickerSlotId]
  )

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">
            三书熔炉仿写工坊（对标库精选 × 元素配方）
          </h3>
          <p className="text-[11px] text-muted-foreground">
            从拆书档案、榜单样本或已有蓝图中挑选 2–3 本对标，指定每本贡献的叙事元素与权重配比
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant={totalWeight === 100 ? 'teal' : 'amber'}
            className="font-mono text-[10.5px]"
          >
            <Sliders className="h-3 w-3" />
            权重总和：{totalWeight}%
          </Badge>
          {totalWeight !== 100 && (
            <Button variant="outline" size="sm" onClick={normalizeWeights}>
              一键归一化 100%
            </Button>
          )}
          {slots.length < 3 && (
            <Button variant="outline" size="sm" onClick={handleAddSlot}>
              <Plus className="h-3.5 w-3.5" />
              添加第 3 本对标
            </Button>
          )}
          <Button
            id="btn-run-forge-remix"
            variant="teal"
            size="sm"
            disabled={generating}
            onClick={() => void handleRunForgeRemix()}
          >
            <Flame className="h-3.5 w-3.5" />
            {generating ? '正在按配方熔炼…' : '按元素配方熔炼蓝图'}
          </Button>
        </div>
      </div>

      {/* 书名与品类定位 */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="text-[11px] font-medium text-stone-700">
            暂定新书名（留空由熔炉自动拟定）
          </label>
          <input
            type="text"
            value={remixTitle}
            onChange={(e) => setRemixTitle(e.target.value)}
            placeholder="留空则根据配方自动生成商业书名"
            className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
          />
        </div>
        <div>
          <label className="text-[11px] font-medium text-stone-700">目标融合品类</label>
          <input
            type="text"
            value={remixGenre}
            onChange={(e) => setRemixGenre(e.target.value)}
            className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
          />
        </div>
      </div>

      {/* 2–3 个对标槽位 */}
      <div className={cn('grid grid-cols-1 gap-3', slots.length === 2 ? 'lg:grid-cols-2' : 'lg:grid-cols-3')}>
        {slots.map((slot, idx) => (
          <div
            key={slot.id}
            className="flex flex-col justify-between rounded-xl border bg-background/70 p-3 space-y-2.5"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <Badge variant="outline" className="font-mono text-[10px]">
                    对标 #{idx + 1}
                  </Badge>
                  <Badge
                    variant={slot.source_type === 'deconstruct' ? 'teal' : 'muted'}
                    className="text-[9.5px]"
                  >
                    {SOURCE_TYPE_LABELS[slot.source_type]}
                  </Badge>
                  {slot.has_style_fingerprint && (
                    <Badge variant="teal" className="gap-0.5 text-[9px]">
                      <Activity className="h-2.5 w-2.5" />
                      指纹
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPickerSlotId(slot.id)}
                    className="h-6 px-2 text-[10.5px]"
                  >
                    <FolderSearch className="h-3 w-3" />
                    从库中选择
                  </Button>
                  {slots.length > 2 && (
                    <button
                      type="button"
                      aria-label="移除该对标槽位"
                      onClick={() => handleRemoveSlot(slot.id)}
                      className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <div className="font-serif text-xs font-bold text-stone-900">
                  《{slot.title}》
                </div>
                <div className="mt-0.5 text-[10px] text-muted-foreground">
                  {slot.genre}
                  {slot.heat_label ? ` · ${slot.heat_label}` : ''}
                  {slot.board_label ? ` · ${slot.board_label}` : ''}
                </div>
                {slot.summary && (
                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-stone-600">
                    {slot.summary}
                  </p>
                )}
              </div>

              {/* 贡献元素多选 */}
              <div>
                <div className="text-[10px] font-medium text-stone-600">
                  贡献元素（多选，真正决定融合来源）：
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {REMIX_ELEMENT_OPTIONS.map((opt) => {
                    const active = slot.elements.includes(opt.key)
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => toggleSlotElement(slot.id, opt.key)}
                        className={cn(
                          'rounded-md px-1.5 py-0.5 text-[10px] font-medium transition-colors',
                          active
                            ? 'bg-teal-700 text-white shadow-sm'
                            : 'border border-border bg-card text-stone-600 hover:border-teal-400'
                        )}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* 权重滑块 */}
            <div className="border-t pt-2">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-muted-foreground">融合权重</span>
                <span className="font-mono font-bold text-teal-800">{slot.weight}%</span>
              </div>
              <input
                type="range"
                min={5}
                max={90}
                step={5}
                value={slot.weight}
                onChange={(e) => updateSlotWeight(slot.id, Number(e.target.value))}
                className="mt-1 w-full accent-teal-700"
              />
            </div>
          </div>
        ))}
      </div>

      {/* 元素分配总览条 */}
      <div className="rounded-lg border bg-muted/35 p-2.5">
        <div className="text-[10.5px] font-semibold text-stone-800">
          元素归属总览（未显式分配的元素将自动由权重最高的主对标兜底）：
        </div>
        <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
          {elementOverview.map((item) => (
            <div
              key={item.key}
              className={cn(
                'rounded-md border px-2 py-1.5 text-[10.5px]',
                item.isFallback
                  ? 'border-amber-300/80 bg-amber-50/70 text-amber-950'
                  : 'border-teal-200 bg-teal-50/60 text-teal-950'
              )}
            >
              <div className="flex items-center justify-between font-semibold">
                <span>{item.label}</span>
                {item.isFallback && <span className="text-[9px] text-amber-700">兜底</span>}
              </div>
              <div className="mt-0.5 truncate text-[10px] opacity-85" title={item.sourceTitle}>
                《{item.sourceTitle}》
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 实时撞车风险提醒 */}
      {liveCollisionAlerts.length > 0 && (
        <div className="rounded-lg border border-rose-200 bg-rose-50/75 p-3 text-[11px] text-rose-900">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5 text-rose-700" />
            检测到对标同质化/撞车风险，建议替换跨赛道对标：
          </div>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {liveCollisionAlerts.map((a, idx) => (
              <li key={idx}>
                {a.pair} 标签重合度 <strong>{a.overlap}%</strong>
                {a.shared.length > 0 ? `（共同标签：${a.shared.slice(0, 4).join('、')}）` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 防撞车微创新硬约束 */}
      <div>
        <label className="text-[11px] font-medium text-stone-700">
          防撞车微创新硬约束（多条可用分号或换行分隔）
        </label>
        <textarea
          value={microInnovation}
          onChange={(e) => setMicroInnovation(e.target.value)}
          rows={2}
          className="mt-1 w-full rounded-md border border-input bg-background p-2.5 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
        />
      </div>

      {/* 生成后回显的配方摘要与后端撞车评估 */}
      {(extra.remix_summary || extra.collision_report || (extra.anti_collision_checks?.length ?? 0) > 0) && (
        <div className="space-y-2 rounded-lg border border-teal-200 bg-teal-50/55 p-3 text-[11px]">
          {extra.remix_summary && (
            <div className="flex items-start gap-1.5 text-teal-950">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
              <div>
                <span className="font-semibold">生效配方：</span>
                {extra.remix_summary}
              </div>
            </div>
          )}
          {extra.collision_report && (
            <div className="flex flex-wrap items-center gap-2 text-stone-800">
              <Badge
                variant={
                  extra.collision_report.overall_risk === 'high'
                    ? 'danger'
                    : extra.collision_report.overall_risk === 'medium'
                      ? 'amber'
                      : 'teal'
                }
                className="text-[10px]"
              >
                撞车评估：{extra.collision_report.overall_risk === 'high' ? '高风险' : extra.collision_report.overall_risk === 'medium' ? '中风险' : '低风险'}（最高重合 {Math.round(extra.collision_report.max_overlap_score * 100)}%）
              </Badge>
              {extra.collision_report.warnings.slice(0, 2).map((w, idx) => (
                <span key={idx} className="text-[10.5px] text-amber-900">
                  {w}
                </span>
              ))}
            </div>
          )}
          {extra.anti_collision_checks && extra.anti_collision_checks.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4 text-teal-900">
              {extra.anti_collision_checks.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <RemixSourcePicker
        open={pickerSlotId !== null}
        onClose={() => setPickerSlotId(null)}
        excludedCandidateIds={excludedCandidateIds}
        onSelect={handlePickedSource}
      />
    </section>
  )
}
