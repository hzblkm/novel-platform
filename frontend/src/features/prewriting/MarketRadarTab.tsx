import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  BookPlus,
  Database,
  FileJson,
  FileSpreadsheet,
  Flame,
  Image as ImageIcon,
  Radar,
  RefreshCw,
  Sparkles,
  Tag,
  TrendingUp,
  Upload,
} from 'lucide-react'
import {
  getPrewritingKit,
  ingestMarketRadar,
  listPrewritingKits,
  SAMPLE_TOMATO_RANK_JSON,
  type CandidateConcept,
  type MarketInsights,
  type MarketRankItem,
  type PrewritingKitSummary,
} from '@/api/prewriting'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

interface MarketRadarTabProps {
  onSendConceptToWorkshop: (concept: CandidateConcept, kitId: string | null) => void
  onDirectGenerateBlueprint: (concept: CandidateConcept, kitId: string | null) => void
}

type ImportMode = 'json' | 'text_csv' | 'screenshot'

const SAMPLE_CSV_TEXT = `书名,品类,标签,热度,简介
高武：我把气血练成了词条收割机,高武都市,高武/词条掠夺/杀伐果断,98万在读,考场被废当夜觉醒金色词条视野
长生修仙：从给宗门古尸修棺开始,民俗仙侠,民俗/修棺/苟道长生,84万在读,修补一口古棺即可继承棺主一缕遗泽
规则怪谈：我的SAN值越高诡异越怕我,规则怪谈,怪谈/智斗/反套路,79万在读,把怪谈守则当漏洞说明书反向执法`

export function MarketRadarTab({
  onSendConceptToWorkshop,
  onDirectGenerateBlueprint,
}: MarketRadarTabProps) {
  const showToast = useStudioStore((s) => s.showToast)

  const [importMode, setImportMode] = useState<ImportMode>('json')
  const [sourcePlatform, setSourcePlatform] = useState('番茄小说')
  const [boardName, setBoardName] = useState('男频新书巅峰榜 TOP 10')
  const [jsonInput, setJsonInput] = useState(SAMPLE_TOMATO_RANK_JSON)
  const [textFormat, setTextFormat] = useState<'csv' | 'raw_text'>('csv')
  const [textInput, setTextInput] = useState(SAMPLE_CSV_TEXT)
  const [imageBase64, setImageBase64] = useState<string>('')
  const [imageFilename, setImageFilename] = useState<string>('')
  const [screenshotNote, setScreenshotNote] = useState('')
  const [isDraggingFile, setIsDraggingFile] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [kits, setKits] = useState<PrewritingKitSummary[]>([])
  const [loadingKits, setLoadingKits] = useState(false)
  const [activeKitId, setActiveKitId] = useState<string | null>(null)
  const [normalizedItems, setNormalizedItems] = useState<MarketRankItem[]>([])
  const [insights, setInsights] = useState<MarketInsights | null>(null)

  const refreshKits = async (autoSelectFirst = false) => {
    setLoadingKits(true)
    try {
      const list = await listPrewritingKits()
      setKits(list)
      if (autoSelectFirst && list.length > 0 && !activeKitId) {
        const detail = await getPrewritingKit(list[0].kit_id)
        setActiveKitId(detail.kit_id)
        setNormalizedItems(detail.normalized_items)
        setInsights(detail.market_insights ?? null)
      }
    } catch {
      // ignore initial empty load
    } finally {
      setLoadingKits(false)
    }
  }

  useEffect(() => {
    void refreshKits(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleSelectKit = async (kitId: string) => {
    try {
      const detail = await getPrewritingKit(kitId)
      setActiveKitId(detail.kit_id)
      setNormalizedItems(detail.normalized_items)
      setInsights(detail.market_insights ?? null)
      showToast(`已切换查看档案「${detail.title}」`, 'info')
    } catch (err) {
      showToast(
        `读取档案失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    }
  }

  const handleImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      showToast('请上传 PNG / JPG / WebP 格式的榜单截图', 'warning')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      setImageBase64(result)
      setImageFilename(file.name)
    }
    reader.readAsDataURL(file)
  }

  const handleIngest = async () => {
    setSubmitting(true)
    try {
      if (importMode === 'json') {
        let parsed: Record<string, unknown>
        try {
          parsed = JSON.parse(jsonInput) as Record<string, unknown>
        } catch (err) {
          showToast(
            `JSON 解析失败：${err instanceof Error ? err.message : '请检查格式'}`,
            'warning'
          )
          setSubmitting(false)
          return
        }
        const items = Array.isArray(parsed)
          ? (parsed as MarketRankItem[])
          : Array.isArray(parsed.items)
            ? (parsed.items as MarketRankItem[])
            : []
        const res = await ingestMarketRadar({
          source_platform: String(parsed.source_platform ?? sourcePlatform),
          board_name: String(parsed.board_name ?? boardName),
          captured_at: parsed.captured_at ? String(parsed.captured_at) : undefined,
          items,
        })
        setActiveKitId(res.kit_id)
        setNormalizedItems(res.normalized_items)
        setInsights(res.market_insights)
        await refreshKits(false)
        showToast(
          `已完成「${res.source_platform} · ${res.board_name}」扫榜拆解（共 ${res.normalized_items.length} 条）`,
          'success'
        )
        return
      }

      if (importMode === 'text_csv') {
        if (!textInput.trim()) {
          showToast('请粘贴榜单文本或 CSV 内容后再提交', 'warning')
          setSubmitting(false)
          return
        }
        const res = await ingestMarketRadar({
          source_platform: sourcePlatform,
          board_name: boardName,
          ...(textFormat === 'csv' ? { csv_text: textInput } : { raw_text: textInput }),
        })
        setActiveKitId(res.kit_id)
        setNormalizedItems(res.normalized_items)
        setInsights(res.market_insights)
        await refreshKits(false)
        showToast(`已清洗 ${res.normalized_items.length} 条榜单条目并生成赛道分析`, 'success')
        return
      }

      if (!imageBase64) {
        showToast('请先拖入或选择一张榜单截图图片', 'warning')
        setSubmitting(false)
        return
      }
      const res = await ingestMarketRadar({
        source_platform: sourcePlatform,
        board_name: boardName,
        ingest_plugin: 'board_screenshot_ocr',
        image_base64: imageBase64,
        screenshot_note: screenshotNote.trim() || undefined,
      })
      setActiveKitId(res.kit_id)
      setNormalizedItems(res.normalized_items)
      setInsights(res.market_insights)
      await refreshKits(false)
      showToast(`截图识别完成，已提取 ${res.normalized_items.length} 条榜单数据`, 'success')
    } catch (err) {
      showToast(
        `榜单导入分析失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
      {/* 左侧主区域：导入台 + 4 块结构化分析卡片 */}
      <div className="space-y-5 xl:col-span-9">
        {/* 多通道榜单导入面板 */}
        <section className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-teal-50 text-teal-700 ring-1 ring-teal-200">
                <Radar className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-stone-900">
                  全网榜单数据摄取与赛道雷达
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  支持 JSON 标准化榜单、文本/CSV 粘贴清洗与榜单截图视觉识别，一次扫榜沉淀至工作区灵感池
                </p>
              </div>
            </div>

            {/* 导入模式 Tab */}
            <div className="flex items-center rounded-lg border bg-muted/60 p-0.5">
              <button
                id="tab-ingest-json"
                type="button"
                onClick={() => setImportMode('json')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                  importMode === 'json'
                    ? 'bg-card text-stone-900 shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <FileJson className="h-3.5 w-3.5 text-teal-700" />
                标准 JSON 导入
              </button>
              <button
                id="tab-ingest-text"
                type="button"
                onClick={() => setImportMode('text_csv')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                  importMode === 'text_csv'
                    ? 'bg-card text-stone-900 shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-amber-600" />
                文本/CSV 粘贴清洗
              </button>
              <button
                id="tab-ingest-screenshot"
                type="button"
                onClick={() => setImportMode('screenshot')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                  importMode === 'screenshot'
                    ? 'bg-card text-stone-900 shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <ImageIcon className="h-3.5 w-3.5 text-stone-700" />
                榜单截图拖入识别
              </button>
            </div>
          </div>

          {/* 平台与榜单名称 */}
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-[11px] font-medium text-stone-700">来源平台</label>
              <input
                type="text"
                value={sourcePlatform}
                onChange={(e) => setSourcePlatform(e.target.value)}
                placeholder="如：番茄小说 / 起点中文网 / 晋江文学城"
                className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-700">榜单名称</label>
              <input
                type="text"
                value={boardName}
                onChange={(e) => setBoardName(e.target.value)}
                placeholder="如：男频新书巅峰榜 TOP 10"
                className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              />
            </div>
          </div>

          {/* Tab 1: 标准 JSON 导入 */}
          {importMode === 'json' && (
            <div className="mt-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-muted-foreground">
                  粘贴榜单 JSON（含 <code className="font-mono">items</code> 数组）
                </span>
                <button
                  id="btn-fill-sample-tomato-json"
                  type="button"
                  onClick={() => {
                    setSourcePlatform('番茄小说')
                    setBoardName('男频新书巅峰榜 TOP 10')
                    setJsonInput(SAMPLE_TOMATO_RANK_JSON)
                  }}
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-teal-700 hover:bg-teal-50"
                >
                  <Sparkles className="h-3 w-3" />
                  一键填入示例番茄男频新书榜 JSON
                </button>
              </div>
              <textarea
                id="textarea-ingest-json"
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                rows={7}
                spellCheck={false}
                className="mt-1.5 w-full rounded-md border border-input bg-background p-2.5 font-mono text-[11px] leading-relaxed text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              />
            </div>
          )}

          {/* Tab 2: 文本/CSV 粘贴清洗 */}
          {importMode === 'text_csv' && (
            <div className="mt-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTextFormat('csv')}
                    className={cn(
                      'rounded px-2 py-0.5 text-[11px] font-medium',
                      textFormat === 'csv'
                        ? 'bg-stone-900 text-stone-50'
                        : 'bg-muted text-muted-foreground'
                    )}
                  >
                    CSV 表格模式
                  </button>
                  <button
                    type="button"
                    onClick={() => setTextFormat('raw_text')}
                    className={cn(
                      'rounded px-2 py-0.5 text-[11px] font-medium',
                      textFormat === 'raw_text'
                        ? 'bg-stone-900 text-stone-50'
                        : 'bg-muted text-muted-foreground'
                    )}
                  >
                    网页纯文本粘贴
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setTextInput(SAMPLE_CSV_TEXT)}
                  className="text-[11px] font-medium text-teal-700 hover:underline"
                >
                  填入示例 CSV
                </button>
              </div>
              <textarea
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                rows={6}
                placeholder="直接粘贴从榜单页面复制的文本或 CSV 表格内容，系统将自动去噪归一化…"
                className="mt-1.5 w-full rounded-md border border-input bg-background p-2.5 text-xs leading-relaxed text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              />
            </div>
          )}

          {/* Tab 3: 榜单截图拖入识别 */}
          {importMode === 'screenshot' && (
            <div className="mt-3 space-y-2.5">
              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setIsDraggingFile(true)
                }}
                onDragLeave={() => setIsDraggingFile(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setIsDraggingFile(false)
                  const file = e.dataTransfer.files?.[0]
                  if (file) handleImageFile(file)
                }}
                onClick={() => fileInputRef.current?.click()}
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-5 text-center transition-colors',
                  isDraggingFile
                    ? 'border-teal-600 bg-teal-50/70'
                    : 'border-border bg-background/60 hover:border-teal-400'
                )}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) handleImageFile(file)
                  }}
                />
                {imageBase64 ? (
                  <div className="flex flex-col items-center gap-2">
                    <img
                      src={imageBase64}
                      alt="榜单截图预览"
                      className="max-h-40 rounded-md border object-contain shadow-sm"
                    />
                    <span className="text-[11px] font-medium text-teal-800">
                      已载入截图：{imageFilename}（点击可重新选择）
                    </span>
                  </div>
                ) : (
                  <>
                    <Upload className="h-6 w-6 text-stone-400" />
                    <p className="mt-1.5 text-xs font-medium text-stone-700">
                      拖拽手机/网页榜单截图到此处，或点击选择图片
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      自动转为 base64 提交 Vision OCR 插件提取书名、标签与热度值
                    </p>
                  </>
                )}
              </div>
              <input
                type="text"
                value={screenshotNote}
                onChange={(e) => setScreenshotNote(e.target.value)}
                placeholder="可选备注：例如「番茄男频新书榜前 10，重点关注民俗诡异类」"
                className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              />
            </div>
          )}

          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">
              当前清洗样本：{normalizedItems.length} 条
              {activeKitId ? ` · 档案 ID: ${activeKitId}` : ''}
            </span>
            <Button
              id="btn-submit-market-ingest"
              variant="teal"
              size="sm"
              disabled={submitting}
              onClick={() => void handleIngest()}
            >
              <Radar className="h-3.5 w-3.5" />
              {submitting ? '正在扫榜解析…' : '解析榜单并生成赛道洞察'}
            </Button>
          </div>
        </section>

        {/* 4 块结构化分析卡片 */}
        {insights && (
          <div className="space-y-4">
            {/* 总结横幅 */}
            <div className="rounded-xl border border-teal-200 bg-teal-50/60 px-4 py-3 text-xs leading-relaxed text-teal-950">
              <span className="mr-1.5 font-semibold text-teal-800">雷达总评：</span>
              {insights.summary}
            </div>

            {/* 卡片 1 & 卡片 2 & 卡片 3 */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {/* ① 细分赛道与高热标签组合 */}
              <div className="rounded-xl border bg-card p-4 shadow-sm">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                  <TrendingUp className="h-4 w-4 text-teal-700" />
                  ① 细分赛道与高热标签组合
                </div>
                <div className="mt-3 space-y-2.5">
                  {insights.hot_tracks.map((tr, i) => (
                    <div
                      key={`${tr.track}-${i}`}
                      className="rounded-lg border bg-background/70 p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-stone-900">
                          {tr.track}
                        </span>
                        {tr.heat_level && (
                          <Badge variant="amber" className="text-[10px]">
                            <Flame className="h-2.5 w-2.5" />
                            {tr.heat_level}
                          </Badge>
                        )}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {tr.tag_combinations.map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex items-center gap-0.5 rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-800 ring-1 ring-teal-200/70"
                          >
                            <Tag className="h-2.5 w-2.5" />
                            {tag}
                          </span>
                        ))}
                      </div>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-stone-600">
                        {tr.rationale}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* ② 爆款书名与简介公式 */}
              <div className="rounded-xl border bg-card p-4 shadow-sm">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                  <Sparkles className="h-4 w-4 text-amber-600" />
                  ② 爆款书名与简介公式
                </div>
                <div className="mt-3 space-y-2.5">
                  {insights.title_formulas.map((f, i) => (
                    <div
                      key={`${f.formula_name}-${i}`}
                      className="rounded-lg border bg-background/70 p-2.5"
                    >
                      <div className="text-xs font-semibold text-stone-900">
                        {f.formula_name}
                      </div>
                      <div className="mt-1 rounded bg-amber-50/90 px-2 py-1 font-mono text-[10.5px] text-amber-950">
                        {f.pattern}
                      </div>
                      {f.example && (
                        <div className="mt-1.5 font-serif text-[11px] text-stone-800">
                          例：{f.example}
                        </div>
                      )}
                      {f.conversion_tip && (
                        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                          转化要点：{f.conversion_tip}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* ③ 读者情绪痛点与避坑雷区 */}
              <div className="rounded-xl border bg-card p-4 shadow-sm">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                  <AlertTriangle className="h-4 w-4 text-red-600" />
                  ③ 读者情绪痛点与避坑雷区
                </div>
                <div className="mt-3 space-y-2.5">
                  {insights.reader_pain_points.map((p, i) => (
                    <div
                      key={i}
                      className="rounded-lg border bg-background/70 p-2.5 text-[11px] leading-relaxed"
                    >
                      <div className="font-semibold text-stone-900">
                        痛点：{p.pain_point}
                      </div>
                      <div className="mt-1 text-teal-800">
                        爽点兑现：{p.emotional_payoff}
                      </div>
                      <div className="mt-1 rounded bg-red-50/80 px-2 py-1 text-red-800">
                        避坑红线：{p.avoid_trap}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* ④ 3 组备选脑洞方案卡片 */}
            <section className="rounded-xl border bg-card p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                  <Sparkles className="h-4 w-4 text-teal-700" />
                  ④ 备选爆款脑洞方案（{insights.candidate_concepts.length} 组）
                </div>
                <span className="text-[11px] text-muted-foreground">
                  可转入工坊精细拆书/熔炉，或直接生成完整蓝图拍板建书
                </span>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3.5 lg:grid-cols-3">
                {insights.candidate_concepts.map((concept) => (
                  <div
                    key={concept.id}
                    className="flex flex-col justify-between rounded-xl border bg-background/70 p-3.5 transition-all hover:border-teal-400 hover:shadow-sm"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge variant="teal" className="text-[10px]">
                          {concept.genre}
                        </Badge>
                        {concept.tags.slice(0, 3).map((t) => (
                          <Badge key={t} variant="muted" className="text-[10px]">
                            {t}
                          </Badge>
                        ))}
                      </div>
                      <h3 className="mt-2 font-serif text-sm font-bold leading-snug text-stone-900">
                        《{concept.title}》
                      </h3>
                      <p className="mt-1.5 text-[11.5px] leading-relaxed text-stone-700">
                        {concept.logline}
                      </p>
                      <div className="mt-2 space-y-1 rounded-md bg-card p-2 text-[11px]">
                        <div>
                          <span className="font-semibold text-amber-800">核心金手指：</span>
                          <span className="text-stone-700">{concept.golden_finger}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-teal-800">开篇钩子：</span>
                          <span className="text-stone-700">{concept.opening_hook}</span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t pt-2.5">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        onClick={() => onSendConceptToWorkshop(concept, activeKitId)}
                      >
                        转入拆书/熔炉
                        <ArrowRight className="h-3 w-3" />
                      </Button>
                      <Button
                        variant="teal"
                        size="sm"
                        className="flex-1"
                        onClick={() => onDirectGenerateBlueprint(concept, activeKitId)}
                      >
                        <BookPlus className="h-3 w-3" />
                        生成蓝图建书
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* 右侧：工作空间级「全局选题灵感池」历史档案列表 */}
      <aside className="flex flex-col rounded-xl border bg-card p-4 shadow-sm xl:col-span-3">
        <div className="flex items-center justify-between gap-2 border-b pb-2.5">
          <div className="flex items-center gap-1.5">
            <Database className="h-4 w-4 text-teal-700" />
            <h3 className="text-xs font-semibold text-stone-900">全局选题灵感池</h3>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void refreshKits(false)}
            disabled={loadingKits}
            className="h-6 px-1.5 text-[10.5px]"
          >
            <RefreshCw className={cn('h-3 w-3', loadingKits && 'animate-spin')} />
            刷新
          </Button>
        </div>

        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          工作区跨作品共享的扫榜与脑洞档案，点击任意档案可立即切换复盘。
        </p>

        <div className="mt-3 space-y-2 overflow-y-auto">
          {kits.length === 0 ? (
            <div className="rounded-lg border border-dashed p-5 text-center text-[11px] text-muted-foreground">
              暂无历史扫榜档案，点击左侧提交即可创建第一份雷达档案。
            </div>
          ) : (
            kits.map((kit) => {
              const isSelected = kit.kit_id === activeKitId
              return (
                <button
                  key={kit.kit_id}
                  type="button"
                  onClick={() => void handleSelectKit(kit.kit_id)}
                  className={cn(
                    'w-full rounded-lg border p-2.5 text-left transition-all',
                    isSelected
                      ? 'border-teal-600 bg-teal-50/60 shadow-sm'
                      : 'border-border bg-background/60 hover:border-teal-300'
                  )}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <span className="line-clamp-2 text-xs font-semibold text-stone-900">
                      {kit.title}
                    </span>
                    {kit.has_blueprint && (
                      <Badge variant="teal" className="shrink-0 text-[9.5px]">
                        已成蓝图
                      </Badge>
                    )}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>
                      {kit.source_platform} · {kit.items_count} 条
                    </span>
                    <span className="font-mono">{kit.captured_at}</span>
                  </div>
                  {kit.tags.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {kit.tags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="rounded bg-muted px-1.5 py-0.5 text-[9.5px] text-stone-600"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              )
            })
          )}
        </div>
      </aside>
    </div>
  )
}
