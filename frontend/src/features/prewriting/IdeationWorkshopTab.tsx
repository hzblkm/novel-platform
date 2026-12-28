import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Dice5,
  FileSearch,
  Flame,
  HelpCircle,
  Radar,
  Wand2,
  Zap,
} from 'lucide-react'
import {
  generateBlueprint,
  listPrewritingKits,
  type BlueprintGenerateExtra,
  type BlueprintGenerateMode,
  type BookBlueprint,
  type CandidateConcept,
  type DeconstructAssetCard,
  type PrewritingKitSummary,
  type SocraticCheckItem,
} from '@/api/prewriting'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'
import { ForgeRemixPanel } from './ForgeRemixPanel'
import { FreezeProfileModal } from './FreezeProfileModal'
import { InlineBlueprintCheckout } from './InlineBlueprintCheckout'
import { MarketRadarDirectPanel } from './MarketRadarDirectPanel'
import { QuickFreeStartPanel } from './QuickFreeStartPanel'
import { Upload } from 'lucide-react'
import {
  importDeconstructPackApi,
  type DeconstructPackImportResponse,
} from '@/api/skills'
import { DeconstructCardsPanel } from './DeconstructCardsPanel'
import { SaveTemplateModal } from './SaveTemplateModal'
import { SparkCardPanel } from './SparkCardPanel'

type WorkshopMode = BlueprintGenerateMode | 'quick_free'

interface IdeationWorkshopTabProps {
  initialMode?: WorkshopMode
  seedConcept?: CandidateConcept | null
  seedKitId?: string | null
  externalCheckout?: {
    kitId: string
    blueprint: BookBlueprint
    extra?: BlueprintGenerateExtra
  } | null
}

const SAMPLE_DECONSTRUCT_CHAPTER = `暴雨砸在青石义庄的瓦片上，屋檐水连成一片白帘。
沈砚左手按住湿滑的棺木边沿，缺了无名指的掌心死死扣紧凿柄。
门被一脚踹开，青阳宗执事周奎甩进一口渗着黑血的紫金棺，冷笑道：“子时前把这口活棺钉死。钉不住，今夜你替它躺进去。”
棺盖突然往上一拱，十道指甲刮过木板，刺耳得让人牙酸。
学徒们吓得连滚带爬往门外逃，只有沈砚没退。他咬破拇指，在祖传镇魂墨斗上抹开一道血线，抬手一弹——
“啪！”
漆黑的墨线崩直落在紫金棺脊上，棺内裂纹瞬间泛起淡金古纹，隐约传出一声熟悉至极的低唤。`

export function IdeationWorkshopTab({
  initialMode = 'quick_free',
  seedConcept,
  seedKitId,
  externalCheckout,
}: IdeationWorkshopTabProps) {
  const showToast = useStudioStore((s) => s.showToast)

  const [mode, setMode] = useState<WorkshopMode>(initialMode)
  const [generating, setGenerating] = useState(false)
  const [activeKitId, setActiveKitId] = useState<string | null>(seedKitId ?? null)
  const [blueprint, setBlueprint] = useState<BookBlueprint | null>(null)
  const [extra, setExtra] = useState<BlueprintGenerateExtra>({})
  const checkoutRef = useRef<HTMLDivElement | null>(null)

  // 前置素材：单本爆款拆书
  const [deconstructTitle, setDeconstructTitle] = useState('民俗诡仙开篇样章')
  const [sampleText, setSampleText] = useState(SAMPLE_DECONSTRUCT_CHAPTER)

  // 市场雷达档案列表
  const [kits, setKits] = useState<PrewritingKitSummary[]>([])
  const [selectedRadarKitId, setSelectedRadarKitId] = useState<string>('')

  // 苏格拉底拷问采纳状态
  const [socraticChecks, setSocraticChecks] = useState<SocraticCheckItem[]>([])
  const [showSocraticPanel, setShowSocraticPanel] = useState(true)
  const [isSaveTemplateOpen, setIsSaveTemplateOpen] = useState(false)
  const [isFreezeProfileOpen, setIsFreezeProfileOpen] = useState(false)
  const [selectedDeconstructCards, setSelectedDeconstructCards] = useState<
    DeconstructAssetCard[]
  >([])
  const [importingPack, setImportingPack] = useState(false)
  const [importedPack, setImportedPack] = useState<DeconstructPackImportResponse | null>(null)
  const packInputRef = useRef<HTMLInputElement | null>(null)

  const handleImportPackFile = async (file: File) => {
    setImportingPack(true)
    try {
      const res = await importDeconstructPackApi(file)
      setImportedPack(res)
      setDeconstructTitle(res.benchmark_title)
      showToast(
        `已解析外部拆书包「${res.benchmark_title}」：${res.sample_chapters} 章 · ${res.asset_cards.length} 张离散卡`,
        'success'
      )
    } catch (err) {
      showToast(
        `导入拆书包失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setImportingPack(false)
      if (packInputRef.current) packInputRef.current.value = ''
    }
  }

  useEffect(() => {
    setMode(initialMode)
  }, [initialMode])

  useEffect(() => {
    if (seedConcept) {
      setDeconstructTitle(seedConcept.title)
      if (seedKitId) setActiveKitId(seedKitId)
    }
  }, [seedConcept, seedKitId])

  useEffect(() => {
    if (externalCheckout) {
      setActiveKitId(externalCheckout.kitId)
      setBlueprint(externalCheckout.blueprint)
      setExtra(externalCheckout.extra ?? {})
      setTimeout(() => {
        checkoutRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 60)
    }
  }, [externalCheckout])

  useEffect(() => {
    void listPrewritingKits()
      .then((rows) => {
        setKits(rows)
      })
      .catch(() => {})
  }, [])

  const applyGenerateResult = (res: {
    kit_id: string
    blueprint: BookBlueprint
    extra: BlueprintGenerateExtra
  }) => {
    setActiveKitId(res.kit_id)
    setBlueprint(res.blueprint)
    setExtra(res.extra ?? {})
    if (res.extra?.socratic_checks?.length) {
      setSocraticChecks(res.extra.socratic_checks.map((c) => ({ ...c, accepted: false })))
      setShowSocraticPanel(true)
    }
    // 刷新档案列表以便新拆书/蓝图可立即被熔炉与雷达复用
    void listPrewritingKits()
      .then((rows) => setKits(rows))
      .catch(() => {})
  }

  const scrollToCheckout = () => {
    checkoutRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const handleRunDeconstruct = async () => {
    if (!sampleText.trim()) {
      showToast('请先粘贴样章原文后再执行单本爆款拆书', 'warning')
      return
    }
    setGenerating(true)
    try {
      const res = await generateBlueprint({
        mode: 'single_deconstruct',
        kit_id: activeKitId ?? undefined,
        payload: {
          source_title: deconstructTitle.trim() || '爆款样章',
          benchmark_title: deconstructTitle.trim() || '爆款样章',
          sample_text: sampleText,
        },
      })
      applyGenerateResult(res)
      showToast('已完成单本爆款拆书，生成《赛道开篇与节奏规范》与风格指纹', 'success')
    } catch (err) {
      showToast(`拆书失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setGenerating(false)
    }
  }

  const toggleAcceptSocratic = (checkId: string) => {
    setSocraticChecks((prev) =>
      prev.map((item) => (item.id === checkId ? { ...item, accepted: !item.accepted } : item))
    )
  }

  // 将勾选采纳的苏格拉底修正合并到最终蓝图硬约束中
  const effectiveBlueprint = useMemo<BookBlueprint | null>(() => {
    if (!blueprint) return null
    const acceptedRules = socraticChecks
      .filter((c) => c.accepted)
      .map((c) => ({
        id: `hc_soc_${c.id}`,
        category: '禁忌铁律' as const,
        title: `体检收敛：${c.dimension}`,
        rule: c.convergence_advice,
        strictness: 'hard' as const,
      }))
    const existingIds = new Set(blueprint.hard_constraints.map((h) => h.id))
    const merged = [
      ...blueprint.hard_constraints,
      ...acceptedRules.filter((r) => !existingIds.has(r.id)),
    ]
    return { ...blueprint, hard_constraints: merged }
  }, [blueprint, socraticChecks])

  const styleProfile = extra.style_fingerprint ?? effectiveBlueprint?.custom_style_profile
  const specMarkdown =
    extra.opening_and_pacing_spec_md ?? effectiveBlueprint?.opening_and_pacing_spec_md
  const empiricalMetrics = extra.empirical_metrics

  return (
    <div className="space-y-5">
      {/* 顶部入口分层：4 种直接开书模式 + 1 个前置素材准备工具 */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-stone-700">
            直接开书方式（4 选 1）
          </span>
          <button
            id="btn-workshop-mode-single_deconstruct"
            type="button"
            onClick={() => setMode('single_deconstruct')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors',
              mode === 'single_deconstruct'
                ? 'border-amber-500 bg-amber-50 text-amber-900 ring-1 ring-amber-400/40'
                : 'border-dashed border-stone-300 bg-card text-stone-700 hover:border-amber-400'
            )}
          >
            <FileSearch className="h-3.5 w-3.5 text-amber-600" />
            前置素材工具：单本爆款拆书（提取规范与指纹）
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              id: 'quick_free' as const,
              title: '极速自由开书',
              sub: '填梗/大纲 + 选平台 → 10 秒进写作台',
              Icon: Zap,
            },
            {
              id: 'forge_remix' as const,
              title: '三书熔炉仿写',
              sub: '对标库精选 + 元素配方 + 防撞车熔炼',
              Icon: Flame,
            },
            {
              id: 'spark_card' as const,
              title: '灵感火花九宫格抽卡',
              sub: '3–6 维动态碰撞 + 锚卡锁定重抽',
              Icon: Dice5,
            },
            {
              id: 'market_radar' as const,
              title: '市场雷达直推蓝图',
              sub: '选有效扫榜档案 → 挑/换脑洞直推',
              Icon: Radar,
            },
          ].map(({ id, title, sub, Icon }) => {
            const active = mode === id
            return (
              <button
                key={id}
                id={`btn-workshop-mode-${id}`}
                type="button"
                onClick={() => setMode(id)}
                className={cn(
                  'flex items-start gap-2.5 rounded-xl border p-3 text-left transition-all',
                  active
                    ? 'border-teal-600 bg-teal-50/70 shadow-sm ring-1 ring-teal-500/30'
                    : 'border-border bg-card hover:border-teal-300'
                )}
              >
                <div
                  className={cn(
                    'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                    active ? 'bg-teal-700 text-white' : 'bg-muted text-stone-700'
                  )}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-stone-900">{title}</div>
                  <div className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
                    {sub}
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* 模式 0：极速自由开书（保活） */}
      <div className={mode === 'quick_free' ? undefined : 'hidden'}>
        <QuickFreeStartPanel />
      </div>

      {/* 前置素材：单本爆款拆书（保活） */}
      <section
        className={cn(
          'space-y-4 rounded-xl border bg-card p-4 shadow-sm',
          mode !== 'single_deconstruct' && 'hidden'
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-stone-900">
              单本爆款样章拆解（前置素材工具 · 提取开篇规范与文风指纹）
            </h3>
            <p className="text-[11px] text-muted-foreground">
              投喂对标爆款前 1–3 章样章原文，输出《赛道开篇与节奏规范》与量化文风指纹指标卡，完成后可一键带入三书熔炉或直接开新书
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSampleText(SAMPLE_DECONSTRUCT_CHAPTER)}
              className="text-[11px] font-medium text-teal-700 hover:underline"
            >
              填入示例样章
            </button>
            <input
              ref={packInputRef}
              id="input-import-deconstruct-pack-workshop"
              type="file"
              accept=".zip"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void handleImportPackFile(f)
              }}
            />
            <Button
              id="btn-import-deconstruct-pack-workshop"
              variant="outline"
              size="sm"
              disabled={importingPack}
              onClick={() => packInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              {importingPack ? '解析中…' : '导入外部拆书包 (.zip)'}
            </Button>
            <Button
              id="btn-run-deconstruct"
              variant="teal"
              size="sm"
              disabled={generating}
              onClick={() => void handleRunDeconstruct()}
            >
              <FileSearch className="h-3.5 w-3.5" />
              {generating ? '正在深度拆书…' : '开始拆书并提取指纹'}
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <div className="space-y-2 lg:col-span-1">
            <label className="text-[11px] font-medium text-stone-700">对标样本标题</label>
            <input
              type="text"
              value={deconstructTitle}
              onChange={(e) => setDeconstructTitle(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
            />
            <label className="block text-[11px] font-medium text-stone-700">
              样章原文（建议 500–5000 字）
            </label>
            <textarea
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
              rows={10}
              className="w-full rounded-md border border-input bg-background p-2.5 font-serif text-xs leading-relaxed text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
            />
          </div>

          <div className="space-y-3 lg:col-span-2">
            {/* 拆书完成后右上角顺流出口 */}
            {(specMarkdown || styleProfile) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2">
                <span className="text-[11px] font-medium text-teal-900">
                  拆书档案已就绪，可直接顺流进入下一步：
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    id="btn-deconstruct-apply-profile"
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!activeKitId}
                    onClick={() => setIsFreezeProfileOpen(true)}
                  >
                    <Wand2 className="h-3.5 w-3.5 text-teal-700" />
                    应用到文风画像
                  </Button>
                  <Button
                    id="btn-save-deconstruct-template"
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!activeKitId}
                    onClick={() => setIsSaveTemplateOpen(true)}
                  >
                    沉淀为我的模板
                  </Button>
                  <Button
                    id="btn-deconstruct-to-remix"
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setMode('forge_remix')
                      showToast('已携带当前拆书档案进入三书熔炉', 'info')
                    }}
                  >
                    带此档案去三书熔炉
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    id="btn-deconstruct-to-book"
                    type="button"
                    variant="teal"
                    size="sm"
                    onClick={scrollToCheckout}
                  >
                    直接以此指纹开新书
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}

            {/* P2-8 定量拆书卡片视图（5 维计数 + 勾选沉淀 Skill / 模板，兼容外部重资产 ZIP 包） */}
            {(importedPack || (extra.asset_cards && extra.asset_cards.length > 0)) && (
              <DeconstructCardsPanel
                kitId={importedPack ? null : activeKitId}
                benchmarkTitle={importedPack?.benchmark_title || deconstructTitle}
                cards={importedPack?.asset_cards ?? extra.asset_cards ?? []}
                cardCounts={importedPack?.card_counts ?? extra.card_counts}
                sampleScope={importedPack?.sample_scope ?? extra.sample_scope}
                sampleScopeLabel={importedPack?.sample_scope_label ?? extra.sample_scope_label}
                sampleChapterCount={
                  importedPack?.sample_chapters ?? empiricalMetrics?.batch_summary.chapter_count
                }
                onSelectedCardsChange={setSelectedDeconstructCards}
              />
            )}

            {/* 批量拆书 4 项结构化实证指标卡 */}
            {empiricalMetrics && (
              <div
                id="deconstruct-empirical-metrics-grid"
                className="space-y-2 rounded-lg border border-amber-200/90 bg-amber-50/35 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-stone-900">
                    实证模板指标卡（零 LLM 统计 · 可一键带入文风画像）
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="teal" className="text-[10px]">
                      {empiricalMetrics.batch_summary.chapter_count} 章 ·{' '}
                      {empiricalMetrics.batch_summary.total_chars} 字
                    </Badge>
                    {empiricalMetrics.batch_summary.truncated && (
                      <Badge variant="amber" className="text-[10px]">
                        已按上限 {empiricalMetrics.batch_summary.max_chapters} 章截断
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {/* 1. 黄金三章落点 */}
                  <div className="rounded-md border bg-card p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-stone-900">
                        黄金三章落点
                      </span>
                      <Badge variant="teal" className="text-[10px]">
                        钩子 {empiricalMetrics.golden_three_landing.end_hook_hit_count}/
                        {empiricalMetrics.golden_three_landing.covered_chapters}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[10.5px] leading-relaxed text-stone-600">
                      {empiricalMetrics.golden_three_landing.summary}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {empiricalMetrics.golden_three_landing.chapters.map((ch) => (
                        <span
                          key={ch.chapter_num}
                          className="rounded border bg-muted/50 px-1.5 py-0.5 text-[10px] text-stone-700"
                        >
                          第{ch.chapter_num}章：{ch.has_end_hook ? '含断章钩' : '常规收尾'}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* 2. 高潮周期 */}
                  <div className="rounded-md border bg-card p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-stone-900">
                        高潮周期
                      </span>
                      <Badge variant="amber" className="text-[10px]">
                        小 {empiricalMetrics.climax_cycle.minor_climax_chapters.length} / 大{' '}
                        {empiricalMetrics.climax_cycle.major_climax_chapters.length}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[10.5px] leading-relaxed text-stone-600">
                      {empiricalMetrics.climax_cycle.summary}
                    </p>
                    <div className="mt-1.5 font-mono text-[10px] text-teal-800">
                      小高潮均隔 {empiricalMetrics.climax_cycle.avg_minor_interval ?? '-'} 章 ·
                      大高潮均隔 {empiricalMetrics.climax_cycle.avg_major_interval ?? '-'} 章
                    </div>
                  </div>

                  {/* 3. 金手指代价曲线 */}
                  <div className="rounded-md border bg-card p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-stone-900">
                        金手指代价曲线
                      </span>
                      <Badge
                        variant={
                          empiricalMetrics.golden_finger_cost_curve.trend === 'rising'
                            ? 'danger'
                            : empiricalMetrics.golden_finger_cost_curve.trend === 'stable'
                              ? 'teal'
                              : 'muted'
                        }
                        className="text-[10px]"
                      >
                        趋势：
                        {empiricalMetrics.golden_finger_cost_curve.trend === 'rising'
                          ? '上升'
                          : empiricalMetrics.golden_finger_cost_curve.trend === 'falling'
                            ? '下降'
                            : empiricalMetrics.golden_finger_cost_curve.trend === 'stable'
                              ? '平稳'
                              : '样本不足'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[10.5px] leading-relaxed text-stone-600">
                      {empiricalMetrics.golden_finger_cost_curve.summary}
                    </p>
                    <div className="mt-1.5 font-mono text-[10px] text-stone-700">
                      触发 {empiricalMetrics.golden_finger_cost_curve.total_activation_hits} 次 ·
                      代价 {empiricalMetrics.golden_finger_cost_curve.total_cost_hits} 次 ·
                      代价占比{' '}
                      {Math.round(
                        empiricalMetrics.golden_finger_cost_curve.overall_cost_ratio * 100
                      )}
                      %
                    </div>
                  </div>

                  {/* 4. 对话占比与句长指纹 */}
                  <div className="rounded-md border bg-card p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-stone-900">
                        对话占比与句长指纹
                      </span>
                      <Badge variant="muted" className="text-[10px]">
                        P90 {empiricalMetrics.dialogue_and_sentence_fingerprint.p90_sentence_length}{' '}
                        字
                      </Badge>
                    </div>
                    <p className="mt-1 text-[10.5px] leading-relaxed text-stone-600">
                      {empiricalMetrics.dialogue_and_sentence_fingerprint.summary}
                    </p>
                    <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="bg-teal-600"
                        style={{
                          width: `${Math.round(empiricalMetrics.dialogue_and_sentence_fingerprint.short_sentence_ratio * 100)}%`,
                        }}
                        title="短句 ≤15 字"
                      />
                      <div
                        className="bg-amber-500"
                        style={{
                          width: `${Math.round(empiricalMetrics.dialogue_and_sentence_fingerprint.medium_sentence_ratio * 100)}%`,
                        }}
                        title="中句 16–30 字"
                      />
                      <div
                        className="bg-stone-500"
                        style={{
                          width: `${Math.round(empiricalMetrics.dialogue_and_sentence_fingerprint.long_sentence_ratio * 100)}%`,
                        }}
                        title="长句 >30 字"
                      />
                    </div>
                    <div className="mt-1 flex justify-between font-mono text-[9.5px] text-muted-foreground">
                      <span>
                        短{' '}
                        {Math.round(
                          empiricalMetrics.dialogue_and_sentence_fingerprint.short_sentence_ratio *
                            100
                        )}
                        %
                      </span>
                      <span>
                        中{' '}
                        {Math.round(
                          empiricalMetrics.dialogue_and_sentence_fingerprint.medium_sentence_ratio *
                            100
                        )}
                        %
                      </span>
                      <span>
                        长{' '}
                        {Math.round(
                          empiricalMetrics.dialogue_and_sentence_fingerprint.long_sentence_ratio *
                            100
                        )}
                        %
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-lg border bg-background/70 p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                  <BookOpen className="h-3.5 w-3.5 text-teal-700" />
                  《赛道开篇与节奏规范》Markdown
                </div>
                {specMarkdown ? (
                  <pre className="mt-2.5 max-h-[260px] overflow-y-auto whitespace-pre-wrap font-sans text-[11.5px] leading-relaxed text-stone-700">
                    {specMarkdown}
                  </pre>
                ) : (
                  <p className="mt-4 text-center text-[11px] text-muted-foreground">
                    点击「开始拆书并提取指纹」生成开篇与节奏规范
                  </p>
                )}
              </div>

              <div className="rounded-lg border bg-background/70 p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                  <Activity className="h-3.5 w-3.5 text-amber-600" />
                  量化风格指纹指标卡（custom_style_profile）
                </div>
                {styleProfile ? (
                  <div className="mt-2.5 space-y-2.5">
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-md border bg-card p-2 text-center">
                        <div className="font-mono text-base font-bold text-teal-800">
                          {styleProfile.avg_sentence_length}
                        </div>
                        <div className="text-[10px] text-muted-foreground">平均句长(字)</div>
                      </div>
                      <div className="rounded-md border bg-card p-2 text-center">
                        <div className="font-mono text-base font-bold text-amber-700">
                          {Math.round(styleProfile.verb_density * 100)}%
                        </div>
                        <div className="text-[10px] text-muted-foreground">动词密度</div>
                      </div>
                      <div className="rounded-md border bg-card p-2 text-center">
                        <div className="font-mono text-base font-bold text-stone-900">
                          {Math.round(styleProfile.dialogue_ratio * 100)}%
                        </div>
                        <div className="text-[10px] text-muted-foreground">对话占比</div>
                      </div>
                    </div>

                    <div className="rounded-md border bg-card p-2.5 text-[11px]">
                      <div className="font-semibold text-stone-800">旁白与镜头习惯</div>
                      <p className="mt-0.5 text-stone-600">{styleProfile.narration_habit}</p>
                    </div>

                    {styleProfile.pacing_curve && (
                      <div className="rounded-md border bg-card p-2.5 text-[11px]">
                        <div className="font-semibold text-stone-800">节奏曲线</div>
                        <p className="mt-0.5 font-mono text-[10.5px] text-teal-800">
                          {styleProfile.pacing_curve}
                        </p>
                      </div>
                    )}

                    {styleProfile.forbidden_cliches && styleProfile.forbidden_cliches.length > 0 && (
                      <div>
                        <div className="text-[10.5px] font-semibold text-red-700">
                          自动注入去 AI 味禁用词：
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {styleProfile.forbidden_cliches.map((c) => (
                            <Badge key={c} variant="danger" className="text-[10px]">
                              {c}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-4 text-center text-[11px] text-muted-foreground">
                    拆书完成后将自动生成句长、动词密度、对话占比与旁白风格指纹
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 子模式 2：三书熔炉仿写（保活） */}
      <div className={mode === 'forge_remix' ? undefined : 'hidden'}>
        <ForgeRemixPanel
          activeKitId={activeKitId}
          seedConcept={seedConcept}
          extra={extra}
          generating={generating}
          setGenerating={setGenerating}
          onGenerated={applyGenerateResult}
        />
      </div>

      {/* 子模式 3：灵感火花九宫格抽卡（保活） */}
      <div className={mode === 'spark_card' ? undefined : 'hidden'}>
        <SparkCardPanel
          activeKitId={activeKitId}
          generating={generating}
          setGenerating={setGenerating}
          onGenerated={applyGenerateResult}
        />
      </div>

      {/* 子模式 4：市场雷达直推（保活） */}
      <div className={mode === 'market_radar' ? undefined : 'hidden'}>
        <MarketRadarDirectPanel
          kits={kits}
          selectedRadarKitId={selectedRadarKitId}
          onSelectRadarKitId={setSelectedRadarKitId}
          generating={generating}
          setGenerating={setGenerating}
          onGenerated={applyGenerateResult}
        />
      </div>

      {/* 苏格拉底式脑洞拷问体检面板 */}
      {socraticChecks.length > 0 && (
        <section
          id="socratic-check-panel"
          className="rounded-xl border border-amber-300/80 bg-amber-50/45 p-4 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HelpCircle className="h-4 w-4 text-amber-700" />
              <h3 className="text-xs font-semibold text-amber-950">
                苏格拉底式脑洞拷问体检（挑剔编辑多维压力测试）
              </h3>
              <Badge variant="amber" className="text-[10px]">
                已采纳修正 {socraticChecks.filter((c) => c.accepted).length} / {socraticChecks.length}
              </Badge>
            </div>
            <button
              type="button"
              onClick={() => setShowSocraticPanel((v) => !v)}
              className="text-[11px] font-medium text-amber-800 hover:underline"
            >
              {showSocraticPanel ? '收起拷问列表' : '展开拷问列表'}
            </button>
          </div>

          {showSocraticPanel && (
            <div className="mt-3 grid grid-cols-1 gap-2.5 lg:grid-cols-2">
              {socraticChecks.map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    'rounded-lg border bg-card p-3 transition-all',
                    item.accepted ? 'border-teal-500 ring-1 ring-teal-400/30' : 'border-amber-200'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Badge
                        variant={
                          item.risk_level === 'high'
                            ? 'danger'
                            : item.risk_level === 'medium'
                              ? 'amber'
                              : 'muted'
                        }
                        className="text-[10px]"
                      >
                        <AlertTriangle className="h-2.5 w-2.5" />
                        {item.risk_level === 'high'
                          ? '高风险'
                          : item.risk_level === 'medium'
                            ? '中风险'
                            : '优化项'}
                      </Badge>
                      <span className="text-xs font-semibold text-stone-900">
                        {item.dimension}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleAcceptSocratic(item.id)}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-medium transition-colors',
                        item.accepted
                          ? 'bg-teal-700 text-white'
                          : 'border border-input bg-background text-stone-700 hover:bg-muted'
                      )}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {item.accepted ? '已采纳写入约束' : '勾选采纳修正'}
                    </button>
                  </div>

                  <p className="mt-1.5 text-[11.5px] font-medium leading-relaxed text-stone-800">
                    拷问：{item.question}
                  </p>
                  <p className="mt-1 rounded bg-teal-50/70 px-2 py-1 text-[11px] leading-relaxed text-teal-950">
                    收敛建议：{item.convergence_advice}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 当前立项蓝图成稿预览与一站收口建书区 */}
      {effectiveBlueprint && (
        <div ref={checkoutRef}>
          <InlineBlueprintCheckout
            kitId={activeKitId}
            blueprint={effectiveBlueprint}
            extra={extra}
          />
        </div>
      )}

      <SaveTemplateModal
        open={isSaveTemplateOpen}
        kitId={activeKitId}
        defaultName={`${deconstructTitle || '爆款拆书'} · 实证模板`}
        defaultSubgenre={effectiveBlueprint?.genre || '都市高武'}
        defaultEvidence={`基于对标样本《${deconstructTitle || '爆款样章'}》拆书提炼的节奏规范与文风指纹。`}
        sourceType="deconstruct_verified"
        selectedCards={selectedDeconstructCards}
        onClose={() => setIsSaveTemplateOpen(false)}
      />

      <FreezeProfileModal
        open={isFreezeProfileOpen}
        kitId={activeKitId}
        blueprint={effectiveBlueprint}
        extra={extra}
        onClose={() => setIsFreezeProfileOpen(false)}
        onFrozen={(profile) => {
          setIsFreezeProfileOpen(false)
          showToast(
            `已将拆书实证指标写入文风画像「${profile.name}」(v${profile.version})`,
            'success'
          )
        }}
      />
    </div>
  )
}
