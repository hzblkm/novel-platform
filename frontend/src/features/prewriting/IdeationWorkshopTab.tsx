import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  BookOpen,
  BookPlus,
  CheckCircle2,
  Dice5,
  FileSearch,
  Flame,
  HelpCircle,
  Layers,
  Radar,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
} from 'lucide-react'
import {
  generateBlueprint,
  getPrewritingKit,
  listPrewritingKits,
  type BlueprintGenerateExtra,
  type BlueprintGenerateMode,
  type BookBlueprint,
  type CandidateConcept,
  type PrewritingKitSummary,
  type SocraticCheckItem,
  type SparkCardItem,
} from '@/api/prewriting'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

interface IdeationWorkshopTabProps {
  initialMode?: BlueprintGenerateMode
  seedConcept?: CandidateConcept | null
  seedKitId?: string | null
  onOpenInstantiate: (kitId: string, blueprint: BookBlueprint) => void
}

const SAMPLE_DECONSTRUCT_CHAPTER = `暴雨砸在青石义庄的瓦片上，屋檐水连成一片白帘。
沈砚左手按住湿滑的棺木边沿，缺了无名指的掌心死死扣紧凿柄。
门被一脚踹开，青阳宗执事周奎甩进一口渗着黑血的紫金棺，冷笑道：“子时前把这口活棺钉死。钉不住，今夜你替它躺进去。”
棺盖突然往上一拱，十道指甲刮过木板，刺耳得让人牙酸。
学徒们吓得连滚带爬往门外逃，只有沈砚没退。他咬破拇指，在祖传镇魂墨斗上抹开一道血线，抬手一弹——
“啪！”
漆黑的墨线崩直落在紫金棺脊上，他眼前骤然浮起一行刺目的猩红小字：
【凶棺执念：青阳剑骨（紫）· 可剥离】`

interface RemixSource {
  id: string
  title: string
  selling_point: string
  weight: number
}

export function IdeationWorkshopTab({
  initialMode = 'single_deconstruct',
  seedConcept,
  seedKitId,
  onOpenInstantiate,
}: IdeationWorkshopTabProps) {
  const showToast = useStudioStore((s) => s.showToast)

  const [mode, setMode] = useState<BlueprintGenerateMode>(initialMode)
  const [generating, setGenerating] = useState(false)
  const [activeKitId, setActiveKitId] = useState<string | null>(seedKitId ?? null)
  const [blueprint, setBlueprint] = useState<BookBlueprint | null>(null)
  const [extra, setExtra] = useState<BlueprintGenerateExtra>({})

  // 模式 1：单本爆款拆书
  const [deconstructTitle, setDeconstructTitle] = useState('民俗诡仙开篇样章')
  const [sampleText, setSampleText] = useState(SAMPLE_DECONSTRUCT_CHAPTER)

  // 模式 2：三书熔炉仿写
  const [remixTitle, setRemixTitle] = useState('九幽守棺人：我用词条熔炉镇诸天')
  const [remixGenre, setRemixGenre] = useState('民俗高武 · 悬疑爽文')
  const [remixSources, setRemixSources] = useState<RemixSource[]>([
    { id: 'ref1', title: '长生修仙：从给宗门古尸修棺开始', selling_point: '冷门古职业仪轨 + 中式民俗压迫感', weight: 40 },
    { id: 'ref2', title: '高武：我把气血练成了词条收割机', selling_point: '击杀/封镇即时弹出金色词条量化爽感', weight: 40 },
    { id: 'ref3', title: '规则怪谈：我的SAN值越高诡异越怕我', selling_point: '反套路规则博弈 + 悬疑反转钩子', weight: 20 },
  ])
  const [microInnovation, setMicroInnovation] = useState(
    '加入「鲁班榫卯机械实操 + 墨煞刻痕反噬上限」，全套世界观地理与势力名称 100% 原创去重。'
  )

  // 模式 3：灵感火花九宫格抽卡
  const [sparkChannel, setSparkChannel] = useState('男频')
  const [sparkGenre, setSparkGenre] = useState('民俗仙侠 / 玄幻脑洞')
  const [sparkTags, setSparkTags] = useState('杀伐果断, 词条剥离, 悬疑反转')
  const [sparkStage, setSparkStage] = useState<1 | 2 | 3>(1)
  const [worldCards, setWorldCards] = useState<SparkCardItem[]>([])
  const [protCards, setProtCards] = useState<SparkCardItem[]>([])
  const [gfCards, setGfCards] = useState<SparkCardItem[]>([])
  const [selectedWorldId, setSelectedWorldId] = useState<string>('')
  const [selectedProtId, setSelectedProtId] = useState<string>('')
  const [selectedGfId, setSelectedGfId] = useState<string>('')

  // 模式 4：市场雷达直推
  const [kits, setKits] = useState<PrewritingKitSummary[]>([])
  const [selectedRadarKitId, setSelectedRadarKitId] = useState<string>('')

  // 苏格拉底拷问采纳状态
  const [socraticChecks, setSocraticChecks] = useState<SocraticCheckItem[]>([])
  const [showSocraticPanel, setShowSocraticPanel] = useState(true)

  useEffect(() => {
    setMode(initialMode)
  }, [initialMode])

  useEffect(() => {
    if (seedConcept) {
      setDeconstructTitle(seedConcept.title)
      setRemixTitle(`${seedConcept.title}（熔炉强化版）`)
      setRemixGenre(seedConcept.genre)
      setRemixSources((prev) =>
        prev.map((item, idx) =>
          idx === 0
            ? {
                ...item,
                title: seedConcept.title,
                selling_point: `${seedConcept.golden_finger} / ${seedConcept.opening_hook}`,
              }
            : item
        )
      )
      if (seedKitId) setActiveKitId(seedKitId)
    }
  }, [seedConcept, seedKitId])

  useEffect(() => {
    void listPrewritingKits()
      .then((rows) => {
        setKits(rows)
        if (rows.length > 0 && !selectedRadarKitId) {
          setSelectedRadarKitId(rows[0].kit_id)
        }
      })
      .catch(() => {})
  }, [selectedRadarKitId])

  const totalRemixWeight = useMemo(
    () => remixSources.reduce((acc, s) => acc + s.weight, 0),
    [remixSources]
  )

  const normalizeWeights = () => {
    if (remixSources.length === 0) return
    const sum = remixSources.reduce((acc, s) => acc + s.weight, 0)
    if (sum === 0) {
      const even = Math.floor(100 / remixSources.length)
      setRemixSources((prev) =>
        prev.map((item, idx) => ({
          ...item,
          weight: idx === 0 ? 100 - even * (prev.length - 1) : even,
        }))
      )
      return
    }
    const scaled = remixSources.map((s) => Math.round((s.weight / sum) * 100))
    const diff = 100 - scaled.reduce((a, b) => a + b, 0)
    scaled[0] += diff
    setRemixSources((prev) => prev.map((item, idx) => ({ ...item, weight: Math.max(0, scaled[idx]) })))
  }

  const updateWeight = (id: string, nextVal: number) => {
    setRemixSources((prev) =>
      prev.map((s) => (s.id === id ? { ...s, weight: Math.max(0, Math.min(100, nextVal)) } : s))
    )
  }

  const applyGenerateResult = (res: {
    kit_id: string
    blueprint: BookBlueprint
    extra: BlueprintGenerateExtra
  }) => {
    setActiveKitId(res.kit_id)
    setBlueprint(res.blueprint)
    setExtra(res.extra ?? {})
    if (res.extra?.world_cards?.length) {
      setWorldCards(res.extra.world_cards)
      if (!selectedWorldId) setSelectedWorldId(res.extra.world_cards[0].id)
    }
    if (res.extra?.protagonist_cards?.length) {
      setProtCards(res.extra.protagonist_cards)
      if (!selectedProtId) setSelectedProtId(res.extra.protagonist_cards[0].id)
    }
    if (res.extra?.golden_finger_cards?.length) {
      setGfCards(res.extra.golden_finger_cards)
      if (!selectedGfId) setSelectedGfId(res.extra.golden_finger_cards[0].id)
    }
    if (res.extra?.socratic_checks?.length) {
      setSocraticChecks(res.extra.socratic_checks.map((c) => ({ ...c, accepted: false })))
      setShowSocraticPanel(true)
    }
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

  const handleRunForgeRemix = async () => {
    setGenerating(true)
    try {
      const res = await generateBlueprint({
        mode: 'forge_remix',
        kit_id: activeKitId ?? undefined,
        payload: {
          working_title: remixTitle.trim(),
          genre: remixGenre.trim(),
          references: remixSources.map((s) => ({
            title: s.title,
            weight: s.weight,
            selling_point: s.selling_point,
          })),
          micro_innovation: microInnovation.trim(),
        },
      })
      applyGenerateResult(res)
      showToast('三书熔炉融合完成，已生成防撞车立项蓝图', 'success')
    } catch (err) {
      showToast(`熔炉生成失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setGenerating(false)
    }
  }

  const handleDrawSparkCards = async (finalizeBlueprint = false) => {
    setGenerating(true)
    try {
      const tags = sparkTags
        .split(/[,，、\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
      const res = await generateBlueprint({
        mode: 'spark_card',
        kit_id: activeKitId ?? undefined,
        payload: {
          channel: sparkChannel,
          genre: sparkGenre,
          tags,
          selected_world_card: selectedWorldId || undefined,
          selected_protagonist_card: selectedProtId || undefined,
          selected_golden_finger_card: selectedGfId || undefined,
          finalize: finalizeBlueprint,
        },
      })
      applyGenerateResult(res)
      showToast(
        finalizeBlueprint
          ? '已根据九宫格三选组合生成完整书名、黄金简介与初始硬设定'
          : '已抽取 3 组九宫格灵感卡牌（世界观 / 主角 / 金手指）',
        'success'
      )
    } catch (err) {
      showToast(`灵感抽卡失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setGenerating(false)
    }
  }

  const handleRunMarketRadarDirect = async () => {
    setGenerating(true)
    try {
      let payload: Record<string, unknown> = {}
      if (selectedRadarKitId) {
        const detail = await getPrewritingKit(selectedRadarKitId).catch(() => null)
        const firstConcept = detail?.market_insights?.candidate_concepts?.[0]
        if (firstConcept) {
          payload = {
            title: firstConcept.title,
            genre: firstConcept.genre,
            tags: firstConcept.tags,
            logline: firstConcept.logline,
            golden_finger: firstConcept.golden_finger,
          }
        }
      }
      const res = await generateBlueprint({
        mode: 'market_radar',
        kit_id: selectedRadarKitId || undefined,
        payload,
      })
      applyGenerateResult(res)
      showToast('已从市场雷达灵感池直推生成完整 BookBlueprint', 'success')
    } catch (err) {
      showToast(`市场雷达直推失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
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

  const activeSparkList =
    sparkStage === 1 ? worldCards : sparkStage === 2 ? protCards : gfCards
  const activeSparkSelected =
    sparkStage === 1 ? selectedWorldId : sparkStage === 2 ? selectedProtId : selectedGfId

  const handleSelectSparkCard = (cardId: string) => {
    if (sparkStage === 1) setSelectedWorldId(cardId)
    else if (sparkStage === 2) setSelectedProtId(cardId)
    else setSelectedGfId(cardId)
  }

  return (
    <div className="space-y-5">
      {/* 顶部四模式切换导航 */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            id: 'single_deconstruct' as const,
            title: '单本爆款拆书',
            sub: '投喂样章 → 节奏规范 + 风格指纹',
            Icon: FileSearch,
          },
          {
            id: 'forge_remix' as const,
            title: '三书熔炉仿写',
            sub: '2–3 本对标权重滑块 + 防撞车微创新',
            Icon: Flame,
          },
          {
            id: 'spark_card' as const,
            title: '灵感火花九宫格抽卡',
            sub: '世界观 / 主角 / 金手指 3×9 抽卡向导',
            Icon: Dice5,
          },
          {
            id: 'market_radar' as const,
            title: '市场雷达直推蓝图',
            sub: '从全局选题灵感池一键生成完整蓝图',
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

      {/* 子模式 1：单本爆款拆书 */}
      {mode === 'single_deconstruct' && (
        <section className="rounded-xl border bg-card p-4 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-stone-900">
                单本爆款样章拆解（提取开篇规范与文风指纹）
              </h3>
              <p className="text-[11px] text-muted-foreground">
                投喂对标爆款前 1–3 章样章原文，输出《赛道开篇与节奏规范》与量化文风指纹指标卡
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSampleText(SAMPLE_DECONSTRUCT_CHAPTER)}
                className="text-[11px] font-medium text-teal-700 hover:underline"
              >
                填入示例样章
              </button>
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

            {/* 左右双栏对比展示：节奏规范 Markdown + 风格指纹指标卡 */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:col-span-2">
              <div className="rounded-lg border bg-background/70 p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                  <BookOpen className="h-3.5 w-3.5 text-teal-700" />
                  《赛道开篇与节奏规范》Markdown
                </div>
                {specMarkdown ? (
                  <pre className="mt-2.5 max-h-[290px] overflow-y-auto whitespace-pre-wrap font-sans text-[11.5px] leading-relaxed text-stone-700">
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
        </section>
      )}

      {/* 子模式 2：三书熔炉仿写 */}
      {mode === 'forge_remix' && (
        <section className="rounded-xl border bg-card p-4 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-stone-900">
                三书熔炉仿写工坊（基因配比与防撞车微创新）
              </h3>
              <p className="text-[11px] text-muted-foreground">
                混合 2–3 本头部爆款的叙事骨架、爽点节奏与情绪锚点，通过防撞车微创新熔炼全新蓝图
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant={totalRemixWeight === 100 ? 'teal' : 'amber'}
                className="font-mono text-[10.5px]"
              >
                <Sliders className="h-3 w-3" />
                权重总和：{totalRemixWeight}%
              </Badge>
              {totalRemixWeight !== 100 && (
                <Button variant="outline" size="sm" onClick={normalizeWeights}>
                  一键归一化 100%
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
                {generating ? '正在熔炼融合蓝图…' : '熔炉生成融合蓝图'}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-[11px] font-medium text-stone-700">暂定新书名</label>
              <input
                type="text"
                value={remixTitle}
                onChange={(e) => setRemixTitle(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-700">融合品类定位</label>
              <input
                type="text"
                value={remixGenre}
                onChange={(e) => setRemixGenre(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
              />
            </div>
          </div>

          {/* 3 本对标档案与实时联动滑块 */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {remixSources.map((src, idx) => (
              <div key={src.id} className="rounded-lg border bg-background/70 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <Badge variant="outline" className="font-mono text-[10px]">
                    对标档案 #{idx + 1}
                  </Badge>
                  <span className="font-mono text-xs font-bold text-teal-800">
                    {src.weight}%
                  </span>
                </div>
                <input
                  type="text"
                  value={src.title}
                  onChange={(e) =>
                    setRemixSources((prev) =>
                      prev.map((item) =>
                        item.id === src.id ? { ...item, title: e.target.value } : item
                      )
                    )
                  }
                  placeholder="对标作品名称"
                  className="w-full rounded border border-input bg-card px-2 py-1 text-xs font-medium text-stone-900"
                />
                <input
                  type="text"
                  value={src.selling_point}
                  onChange={(e) =>
                    setRemixSources((prev) =>
                      prev.map((item) =>
                        item.id === src.id ? { ...item, selling_point: e.target.value } : item
                      )
                    )
                  }
                  placeholder="抽取的核心基因/卖点"
                  className="w-full rounded border border-input bg-card px-2 py-1 text-[11px] text-stone-700"
                />
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={src.weight}
                  onChange={(e) => updateWeight(src.id, Number(e.target.value))}
                  className="w-full accent-teal-700"
                />
              </div>
            ))}
          </div>

          <div>
            <label className="text-[11px] font-medium text-stone-700">
              防撞车微创新硬约束（差异化金手指/世界观/叙事视角）
            </label>
            <textarea
              value={microInnovation}
              onChange={(e) => setMicroInnovation(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-md border border-input bg-background p-2.5 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
            />
          </div>

          {extra.anti_collision_checks && extra.anti_collision_checks.length > 0 && (
            <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-3">
              <div className="text-[11px] font-semibold text-teal-900">防撞车去重校验通过：</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-teal-800">
                {extra.anti_collision_checks.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* 子模式 3：灵感火花九宫格抽卡 */}
      {mode === 'spark_card' && (
        <section className="rounded-xl border bg-card p-4 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-stone-900">
                灵感火花九宫格抽卡向导（3 阶段 × 9 格）
              </h3>
              <p className="text-[11px] text-muted-foreground">
                按「世界观 9 格 → 主角人设 9 格 → 金手指 9 格」三步抽选碰撞，自动合成爆款书名、黄金简介与初始硬设定
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                id="btn-spark-draw-cards"
                variant="outline"
                size="sm"
                disabled={generating}
                onClick={() => void handleDrawSparkCards(false)}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', generating && 'animate-spin')} />
                {worldCards.length > 0 ? '重新抽卡' : '开启九宫格抽卡'}
              </Button>
              <Button
                id="btn-spark-synthesize"
                variant="teal"
                size="sm"
                disabled={generating || !selectedWorldId || !selectedProtId || !selectedGfId}
                onClick={() => void handleDrawSparkCards(true)}
              >
                <Sparkles className="h-3.5 w-3.5" />
                合成最终蓝图与简介
              </Button>
            </div>
          </div>

          {/* 频道 / 类型 / 标签输入 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="text-[11px] font-medium text-stone-700">频道</label>
              <select
                value={sparkChannel}
                onChange={(e) => setSparkChannel(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
              >
                <option value="男频">男频</option>
                <option value="女频">女频</option>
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

          {/* 三阶段步骤条 */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background/70 px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { step: 1 as const, label: '1. 世界观九宫格', picked: worldCards.find((c) => c.id === selectedWorldId)?.title },
                { step: 2 as const, label: '2. 主角人设九宫格', picked: protCards.find((c) => c.id === selectedProtId)?.title },
                { step: 3 as const, label: '3. 金手指九宫格', picked: gfCards.find((c) => c.id === selectedGfId)?.title },
              ].map((st) => (
                <button
                  key={st.step}
                  type="button"
                  onClick={() => setSparkStage(st.step)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                    sparkStage === st.step
                      ? 'bg-stone-900 text-stone-50'
                      : st.picked
                        ? 'bg-teal-50 text-teal-900 ring-1 ring-teal-200'
                        : 'text-muted-foreground hover:bg-muted'
                  )}
                >
                  <span>{st.label}</span>
                  {st.picked && (
                    <span className="max-w-[90px] truncate rounded bg-white/20 px-1 text-[10px]">
                      · {st.picked}
                    </span>
                  )}
                </button>
              ))}
            </div>
            {activeSparkList.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const pick = activeSparkList[Math.floor(Math.random() * activeSparkList.length)]
                  if (pick) handleSelectSparkCard(pick.id)
                }}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 hover:underline"
              >
                <Dice5 className="h-3.5 w-3.5" />
                本阶段随机手气
              </button>
            )}
          </div>

          {/* 3x3 九宫格 */}
          {activeSparkList.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-background/50 p-8 text-center">
              <Dice5 className="mx-auto h-7 w-7 text-stone-400" />
              <p className="mt-2 text-xs font-medium text-stone-700">
                点击右上角「开启九宫格抽卡」，立即生成 27 张高概念灵感卡牌
              </p>
              <Button
                variant="teal"
                size="sm"
                className="mt-3"
                disabled={generating}
                onClick={() => void handleDrawSparkCards(false)}
              >
                <Sparkles className="h-3.5 w-3.5" />
                立即抽卡
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {activeSparkList.slice(0, 9).map((card, idx) => {
                const isSelected = activeSparkSelected === card.id
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => handleSelectSparkCard(card.id)}
                    className={cn(
                      'flex flex-col justify-between rounded-xl border p-3 text-left transition-all',
                      isSelected
                        ? 'border-teal-600 bg-teal-50/70 shadow-sm ring-2 ring-teal-500/30'
                        : 'border-border bg-background/70 hover:border-teal-300'
                    )}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] text-muted-foreground">
                          #{idx + 1} {card.subtitle || ''}
                        </span>
                        {isSelected ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" />
                        ) : (
                          card.hook_strength && (
                            <Badge variant="amber" className="font-mono text-[9.5px]">
                              吸睛 {card.hook_strength}
                            </Badge>
                          )
                        )}
                      </div>
                      <h4 className="mt-1 font-serif text-xs font-bold text-stone-900">
                        {card.title}
                      </h4>
                      <p className="mt-1 text-[11px] leading-relaxed text-stone-600">
                        {card.description}
                      </p>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {card.tags.map((t) => (
                        <span
                          key={t}
                          className="rounded bg-card px-1.5 py-0.5 text-[9.5px] text-stone-600 ring-1 ring-border"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  </button>
                )
              })}
            </div>
          )}

          {activeSparkList.length > 0 && (
            <div className="flex items-center justify-between">
              <Button
                variant="outline"
                size="sm"
                disabled={sparkStage === 1}
                onClick={() => setSparkStage((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))}
              >
                上一阶段
              </Button>
              {sparkStage < 3 ? (
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => setSparkStage((s) => (s < 3 ? ((s + 1) as 1 | 2 | 3) : s))}
                >
                  下一步：{sparkStage === 1 ? '抽取主角人设' : '抽取金手指'}
                </Button>
              ) : (
                <Button
                  variant="teal"
                  size="sm"
                  disabled={generating}
                  onClick={() => void handleDrawSparkCards(true)}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  按所选三张卡牌生成蓝图
                </Button>
              )}
            </div>
          )}
        </section>
      )}

      {/* 子模式 4：市场雷达直推 */}
      {mode === 'market_radar' && (
        <section className="rounded-xl border bg-card p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-stone-900">
                从工作区选题灵感池直推完整 BookBlueprint
              </h3>
              <p className="text-[11px] text-muted-foreground">
                直接复用已扫榜档案的高热标签与痛点洞察，一步生成完整商业立项蓝图
              </p>
            </div>
            <Button
              id="btn-run-market-direct"
              variant="teal"
              size="sm"
              disabled={generating}
              onClick={() => void handleRunMarketRadarDirect()}
            >
              <Radar className="h-3.5 w-3.5" />
              {generating ? '正在生成蓝图…' : '一键直推生成蓝图'}
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {kits.map((kit) => (
              <button
                key={kit.kit_id}
                type="button"
                onClick={() => setSelectedRadarKitId(kit.kit_id)}
                className={cn(
                  'rounded-lg border p-3 text-left transition-all',
                  selectedRadarKitId === kit.kit_id
                    ? 'border-teal-600 bg-teal-50/70 shadow-sm'
                    : 'border-border bg-background/60 hover:border-teal-300'
                )}
              >
                <div className="text-xs font-semibold text-stone-900">{kit.title}</div>
                <div className="mt-1 text-[10.5px] text-muted-foreground">
                  {kit.source_platform} · {kit.items_count} 条样本 · {kit.captured_at}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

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
                苏格拉底式脑洞拷问体检（挑剔编辑 4 维压力测试）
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

      {/* 当前立项蓝图成稿预览与拍板建书 CTA */}
      {effectiveBlueprint && (
        <section
          id="blueprint-result-card"
          className="rounded-xl border-2 border-stone-900/15 bg-card p-5 shadow-md"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3.5">
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="teal">BookBlueprint 就绪</Badge>
                <Badge variant="outline">{effectiveBlueprint.genre}</Badge>
                {effectiveBlueprint.tags.slice(0, 5).map((tag) => (
                  <Badge key={tag} variant="muted" className="text-[10px]">
                    #{tag}
                  </Badge>
                ))}
              </div>
              <h3 className="mt-2 font-serif text-lg font-bold text-stone-900">
                《{effectiveBlueprint.title}》
              </h3>
              <p className="mt-1 text-xs text-stone-600">{effectiveBlueprint.logline}</p>
            </div>

            <Button
              id="btn-open-instantiate-modal"
              variant="teal"
              size="lg"
              onClick={() =>
                onOpenInstantiate(
                  activeKitId || `kit_${Date.now().toString(36)}`,
                  effectiveBlueprint
                )
              }
            >
              <BookPlus className="h-4 w-4" />
              拍板建书（选择 A/B 分支）
            </Button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-7">
              <div className="rounded-lg border bg-background/70 p-3">
                <div className="text-[11px] font-semibold text-stone-800">黄金简介</div>
                <p className="mt-1 whitespace-pre-line font-serif text-xs leading-relaxed text-stone-800">
                  {effectiveBlueprint.golden_blurb}
                </p>
              </div>
              <div className="rounded-lg border bg-background/70 p-3">
                <div className="text-[11px] font-semibold text-stone-800">核心卖点与世界观</div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-stone-700">
                  {effectiveBlueprint.world_setting}
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-stone-700">
                  {effectiveBlueprint.core_selling_points.map((pt, idx) => (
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
                    {effectiveBlueprint.protagonist.name} · {effectiveBlueprint.protagonist.identity}
                  </div>
                  <div>
                    <span className="font-semibold">性格：</span>
                    {effectiveBlueprint.protagonist.personality}
                  </div>
                  <div>
                    <span className="font-semibold">金手指：</span>
                    {effectiveBlueprint.protagonist.golden_finger}
                  </div>
                </div>
              </div>

              <div className="rounded-lg border bg-background/70 p-3">
                <div className="flex items-center justify-between text-[11.5px] font-semibold text-stone-900">
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-amber-600" />
                    初始世界观硬约束 ({effectiveBlueprint.hard_constraints.length})
                  </span>
                  <span className="text-[10px] font-normal text-muted-foreground">
                    建书自动同步至 WorldBible
                  </span>
                </div>
                <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto">
                  {effectiveBlueprint.hard_constraints.map((hc, idx) => (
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
        </section>
      )}
    </div>
  )
}
