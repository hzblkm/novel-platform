import { useEffect, useMemo, useRef, useState } from 'react'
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
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react'
import {
  batchDeletePrewritingKits,
  buildInsightsForRankItems,
  decodeFanqiePuaText,
  deletePrewritingKit,
  extractInlineBracketTags,
  getPrewritingKit,
  ingestMarketRadar,
  listPrewritingKits,
  regenerateMarketIdeas,
  SAMPLE_TOMATO_RANK_JSON,
  type CandidateConcept,
  type MarketInsights,
  type MarketRankItem,
  type PrewritingKitSummary,
} from '@/api/prewriting'
import type { PuaReportSummary } from '@/api/trendProfile'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

interface MarketRadarTabProps {
  onSendConceptToWorkshop: (concept: CandidateConcept, kitId: string | null) => void
  onDirectGenerateBlueprint: (concept: CandidateConcept, kitId: string | null) => void
  onOpenKitForBook?: (kitId: string) => void
}

type ImportMode = 'json' | 'text_csv' | 'screenshot'

const SAMPLE_CSV_TEXT = `书名,品类,标签,热度,简介
高武：我把气血练成了词条收割机,高武都市,高武/词条掠夺/杀伐果断,98万在读,考场被废当夜觉醒金色词条视野
长生修仙：从给宗门古尸修棺开始,民俗仙侠,民俗/修棺/苟道长生,84万在读,修补一口古棺即可继承棺主一缕遗泽
规则怪谈：我的SAN值越高诡异越怕我,规则怪谈,怪谈/智斗/反套路,79万在读,把怪谈守则当漏洞说明书反向执法`

interface ExtractedRankJsonResult {
  sourcePlatform?: string
  boardName?: string
  capturedAt?: string
  categories: Array<{ name: string; count: number }>
  items: MarketRankItem[]
}

const BOOK_ARRAY_KEYS = [
  'items',
  'books',
  'book_list',
  'bookList',
  'list',
  'ranks',
  'ranking',
  'data',
  'results',
  'records',
] as const

const CATEGORY_ARRAY_KEYS = ['categories', 'groups', 'boards', 'sections'] as const

const TITLE_LIKE_KEYS = ['title', 'book_name', 'bookName', 'name', 'book_title'] as const

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
}

function pickNonEmptyString(val: unknown): string | undefined {
  if (typeof val !== 'string' && typeof val !== 'number') return undefined
  const text = String(val).trim()
  return text || undefined
}

function hasTitleLikeField(obj: Record<string, unknown>): boolean {
  return TITLE_LIKE_KEYS.some((key) => {
    const val = obj[key]
    return typeof val === 'string' ? val.trim().length > 0 : typeof val === 'number'
  })
}

function normalizeSourcePlatform(rawSource: unknown): string | undefined {
  const text = pickNonEmptyString(rawSource)
  if (!text) return undefined
  const lower = text.toLowerCase()
  if (lower.includes('fanqie') || text.includes('番茄')) return '番茄小说'
  if (lower.includes('qidian') || text.includes('起点')) return '起点中文网'
  if (lower.includes('jjwxc') || text.includes('晋江')) return '晋江文学城'
  return text
}

function extractBookArrayFromContainer(obj: Record<string, unknown>): Array<Record<string, unknown>> {
  for (const key of BOOK_ARRAY_KEYS) {
    const candidate = obj[key]
    if (Array.isArray(candidate)) {
      const records = candidate.filter(isRecord)
      if (records.length > 0) return records
    }
  }

  // Fallback: prefer arrays of objects with title-like keys, then any non-category object array
  let fallbackRecords: Array<Record<string, unknown>> = []
  for (const [key, val] of Object.entries(obj)) {
    if ((CATEGORY_ARRAY_KEYS as readonly string[]).includes(key) || !Array.isArray(val)) continue
    const records = val.filter(isRecord)
    if (records.length === 0) continue
    if (records.some(hasTitleLikeField)) return records
    if (fallbackRecords.length === 0) fallbackRecords = records
  }
  return fallbackRecords
}

function scanForBookArray(node: unknown, depth = 0): Array<Record<string, unknown>> {
  if (depth > 3) return []
  if (Array.isArray(node)) {
    const records = node.filter(isRecord)
    if (records.length > 0 && records.some(hasTitleLikeField)) return records
    for (const entry of node) {
      const found = scanForBookArray(entry, depth + 1)
      if (found.length > 0) return found
    }
    return []
  }
  if (isRecord(node)) {
    for (const val of Object.values(node)) {
      const found = scanForBookArray(val, depth + 1)
      if (found.length > 0) return found
    }
  }
  return []
}

function normalizeBookTags(
  rawTags: unknown,
  extraGenre?: string,
  inlineTags: string[] = []
): string[] {
  const tags: string[] = []
  const pushTag = (raw: unknown) => {
    if (typeof raw === 'string' || typeof raw === 'number') {
      const decoded = decodeFanqiePuaText(String(raw))
      const parts = decoded
        .split(/[,，/|、;；\s]+/)
        .map((p) => p.replace(/^[\[【#]+|[\]】#]+$/g, '').trim())
        .filter(Boolean)
      tags.push(...parts)
    } else if (isRecord(raw)) {
      const label = pickNonEmptyString(raw.name ?? raw.tag ?? raw.label)
      if (label) pushTag(label)
    }
  }

  if (Array.isArray(rawTags)) {
    for (const entry of rawTags) pushTag(entry)
  } else if (rawTags !== undefined && rawTags !== null) {
    pushTag(rawTags)
  }

  return Array.from(
    new Set([
      ...(extraGenre ? [extraGenre] : []),
      ...tags,
      ...inlineTags,
    ])
  )
}

function mapRawBookToMarketRankItem(
  rawBook: Record<string, unknown>,
  idx: number
): MarketRankItem | null {
  const rawTitle =
    rawBook.title ??
    rawBook.book_name ??
    rawBook.bookName ??
    rawBook.name ??
    rawBook.book_title
  const titleText = pickNonEmptyString(rawTitle)
  const title = titleText
    ? decodeFanqiePuaText(titleText).replace(/^《|》$/g, '').trim()
    : ''
  if (!title) return null

  const rankCandidate = Number(
    rawBook.rank ??
      rawBook.rank_num ??
      rawBook.index ??
      rawBook.order ??
      rawBook.top ??
      rawBook.no ??
      idx + 1
  )
  const rank = Number.isFinite(rankCandidate) && rankCandidate >= 1 ? Math.round(rankCandidate) : idx + 1

  const authorRaw = pickNonEmptyString(
    rawBook.author ?? rawBook.author_name ?? rawBook.authorName ?? rawBook.writer
  )
  const author = authorRaw ? decodeFanqiePuaText(authorRaw).trim() : undefined

  const genreRaw = pickNonEmptyString(
    rawBook.genre ??
      rawBook.category ??
      rawBook.sub_category ??
      rawBook.category_name ??
      rawBook._categoryName
  )
  const genre = genreRaw ? decodeFanqiePuaText(genreRaw).trim() : undefined

  const statusRaw = pickNonEmptyString(
    rawBook.status ?? rawBook.creation_status ?? rawBook.serial_status ?? rawBook.state
  )
  const status = statusRaw ? decodeFanqiePuaText(statusRaw).trim() : undefined

  const blurbRaw = pickNonEmptyString(
    rawBook.blurb ??
      rawBook.summary ??
      rawBook.abstract ??
      rawBook.description ??
      rawBook.desc ??
      rawBook.intro ??
      rawBook.synopsis
  )
  const blurb = blurbRaw ? decodeFanqiePuaText(blurbRaw).trim() : ''

  const inlineTags = extractInlineBracketTags(blurb)
  const tags = normalizeBookTags(
    rawBook.tags ?? rawBook.tag_list ?? rawBook.tagList ?? rawBook.labels ?? rawBook.keywords,
    genre,
    inlineTags
  )

  const heatMetric = isRecord(rawBook.heat_metric) ? rawBook.heat_metric : undefined
  const heatRaw =
    rawBook.heat_score ??
    rawBook.heat ??
    rawBook.read_count ??
    rawBook.reading_count ??
    rawBook.readCount ??
    rawBook.score ??
    rawBook.popularity ??
    rawBook.hot ??
    heatMetric?.value
  const heat_score =
    typeof heatRaw === 'number'
      ? heatRaw
      : typeof heatRaw === 'string'
        ? decodeFanqiePuaText(heatRaw)
        : undefined

  const wordRaw =
    rawBook.word_count ??
    rawBook.wordCount ??
    rawBook.words ??
    rawBook.char_count ??
    rawBook.total_words
  const word_count =
    typeof wordRaw === 'number'
      ? wordRaw
      : typeof wordRaw === 'string'
        ? decodeFanqiePuaText(wordRaw)
        : undefined

  const hookRaw = pickNonEmptyString(rawBook.hook ?? rawBook.highlight ?? rawBook.selling_point)
  const hook = hookRaw ? decodeFanqiePuaText(hookRaw).trim() : undefined

  return {
    rank,
    title,
    ...(author ? { author } : {}),
    ...(genre ? { genre } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(status ? { status } : {}),
    ...(word_count !== undefined ? { word_count } : {}),
    ...(heat_score !== undefined ? { heat_score } : {}),
    blurb,
    ...(hook ? { hook } : {}),
  }
}

function findCategoryContainers(parsed: Record<string, unknown>): Array<Record<string, unknown>> {
  const roots: Array<Record<string, unknown>> = [parsed]
  if (isRecord(parsed.data)) roots.push(parsed.data)
  for (const root of roots) {
    for (const key of CATEGORY_ARRAY_KEYS) {
      const candidate = root[key]
      if (Array.isArray(candidate)) {
        const records = candidate.filter(isRecord)
        if (records.length > 0) return records
      }
    }
  }
  return []
}

function extractNormalizedRankJson(
  parsed: unknown,
  selectedCategory = 'ALL'
): ExtractedRankJsonResult {
  const categories: Array<{ name: string; count: number }> = []
  let sourcePlatform: string | undefined
  let boardName: string | undefined
  let capturedAt: string | undefined
  let rawEntries: Array<Record<string, unknown>> = []

  if (isRecord(parsed)) {
    sourcePlatform = normalizeSourcePlatform(
      parsed.source_platform ?? parsed.platform ?? parsed.source
    )
    boardName = pickNonEmptyString(
      parsed.board_name ?? parsed.rank_type ?? parsed.rank_name ?? parsed.board ?? parsed.title
    )
    capturedAt = pickNonEmptyString(
      parsed.captured_at ?? parsed.date ?? parsed.updated_at ?? parsed.crawl_time
    )

    const categoryContainers = findCategoryContainers(parsed)
    if (categoryContainers.length > 0) {
      const categoryEntries = categoryContainers.map((cat) => ({
        name:
          pickNonEmptyString(
            cat.name ?? cat.category_name ?? cat.title ?? cat.genre ?? cat.label
          ) ?? '默认分类',
        books: extractBookArrayFromContainer(cat),
      }))
      for (const entry of categoryEntries) {
        categories.push({ name: entry.name, count: entry.books.length })
      }
      const hasMatchingCategory =
        selectedCategory === 'ALL' ||
        categoryEntries.some((entry) => entry.name === selectedCategory)
      const effectiveCategory = hasMatchingCategory ? selectedCategory : 'ALL'
      for (const entry of categoryEntries) {
        if (effectiveCategory === 'ALL' || effectiveCategory === entry.name) {
          for (const book of entry.books) {
            rawEntries.push({ ...book, _categoryName: entry.name })
          }
        }
      }
    } else {
      rawEntries = extractBookArrayFromContainer(parsed)
      if (rawEntries.length === 0 && isRecord(parsed.data)) {
        rawEntries = extractBookArrayFromContainer(parsed.data)
      }
      if (rawEntries.length === 0) {
        rawEntries = scanForBookArray(parsed)
      }
    }
  } else if (Array.isArray(parsed)) {
    rawEntries = parsed.filter(isRecord)
  }

  const items: MarketRankItem[] = []
  for (let i = 0; i < rawEntries.length; i += 1) {
    const mapped = mapRawBookToMarketRankItem(rawEntries[i], i)
    if (mapped) items.push(mapped)
  }

  return {
    sourcePlatform,
    boardName,
    capturedAt,
    categories,
    items,
  }
}

export function MarketRadarTab({
  onSendConceptToWorkshop,
  onDirectGenerateBlueprint,
  onOpenKitForBook,
}: MarketRadarTabProps) {
  const showToast = useStudioStore((s) => s.showToast)

  const [importMode, setImportMode] = useState<ImportMode>('json')
  const [sourcePlatform, setSourcePlatform] = useState('番茄小说')
  const [boardName, setBoardName] = useState('男频新书巅峰榜 TOP 10')
  const [jsonInput, setJsonInput] = useState(SAMPLE_TOMATO_RANK_JSON)
  const [selectedJsonCategory, setSelectedJsonCategory] = useState('ALL')
  const [textFormat, setTextFormat] = useState<'csv' | 'raw_text'>('csv')
  const [textInput, setTextInput] = useState(SAMPLE_CSV_TEXT)
  const [imageBase64, setImageBase64] = useState<string>('')
  const [imageFilename, setImageFilename] = useState<string>('')
  const [screenshotNote, setScreenshotNote] = useState('')
  const [uploadedDataFilename, setUploadedDataFilename] = useState<string>('')
  const [isDraggingFile, setIsDraggingFile] = useState(false)
  const [isDraggingDataFile, setIsDraggingDataFile] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const dataFileInputRef = useRef<HTMLInputElement | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [kits, setKits] = useState<PrewritingKitSummary[]>([])
  const [loadingKits, setLoadingKits] = useState(false)
  const [activeKitId, setActiveKitId] = useState<string | null>(null)
  const [activeKitCategory, setActiveKitCategory] = useState('ALL')
  const [activeKitPlatform, setActiveKitPlatform] = useState('番茄小说')
  const [activeKitBoard, setActiveKitBoard] = useState('男频新书巅峰榜 TOP 10')
  const [normalizedItems, setNormalizedItems] = useState<MarketRankItem[]>([])
  const [insights, setInsights] = useState<MarketInsights | null>(null)
  const [puaReport, setPuaReport] = useState<PuaReportSummary | null>(null)
  const [puaWarnings, setPuaWarnings] = useState<string[]>([])
  const [regeneratedConcepts, setRegeneratedConcepts] = useState<CandidateConcept[] | null>(null)
  const [regeneratingIdeas, setRegeneratingIdeas] = useState(false)
  const [useFocusCombo, setUseFocusCombo] = useState(true)
  const [selectedFocusCombo, setSelectedFocusCombo] = useState('')
  const [pendingDeleteKit, setPendingDeleteKit] = useState<PrewritingKitSummary | null>(null)
  const [deletingKitId, setDeletingKitId] = useState<string | null>(null)
  const [confirmCleanUninstantiated, setConfirmCleanUninstantiated] = useState(false)
  const [cleaningBatch, setCleaningBatch] = useState(false)

  const kitCategories = useMemo(() => {
    const map = new Map<string, number>()
    for (const item of normalizedItems) {
      const name = (item.genre || '').trim() || '未分类'
      map.set(name, (map.get(name) ?? 0) + 1)
    }
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }))
  }, [normalizedItems])

  const effectiveActiveKitCategory =
    activeKitCategory !== 'ALL' && kitCategories.some((c) => c.name === activeKitCategory)
      ? activeKitCategory
      : 'ALL'

  const displayedNormalizedItems = useMemo(
    () =>
      effectiveActiveKitCategory === 'ALL'
        ? normalizedItems
        : normalizedItems.filter(
            (item) => ((item.genre || '').trim() || '未分类') === effectiveActiveKitCategory
          ),
    [normalizedItems, effectiveActiveKitCategory]
  )

  const displayedInsights = useMemo(() => {
    if (!insights) return null
    const base =
      normalizedItems.length > 0 &&
      (kitCategories.length > 1 || effectiveActiveKitCategory !== 'ALL')
        ? buildInsightsForRankItems(
            normalizedItems,
            activeKitPlatform || sourcePlatform,
            activeKitBoard || boardName,
            effectiveActiveKitCategory
          )
        : insights
    return regeneratedConcepts
      ? { ...base, candidate_concepts: regeneratedConcepts }
      : base
  }, [
    insights,
    regeneratedConcepts,
    normalizedItems,
    kitCategories.length,
    effectiveActiveKitCategory,
    activeKitPlatform,
    activeKitBoard,
    sourcePlatform,
    boardName,
  ])

  const focusComboOptions = useMemo(() => {
    if (!displayedInsights) return []
    const opts: string[] = []
    for (const tr of displayedInsights.hot_tracks) {
      const cleanedTrack = tr.track.replace(/^微创新组合\s*\d*\s*[:：]\s*/, '').trim()
      if (cleanedTrack.includes('+') || cleanedTrack.includes('×')) {
        opts.push(cleanedTrack.replace(/×/g, '+'))
      } else if (tr.tag_combinations.length >= 2) {
        opts.push(`${tr.tag_combinations[0]} + ${tr.tag_combinations[1]}`)
      } else if (cleanedTrack) {
        opts.push(cleanedTrack)
      }
    }
    return Array.from(new Set(opts))
  }, [displayedInsights])

  const effectiveFocusCombo =
    selectedFocusCombo && focusComboOptions.includes(selectedFocusCombo)
      ? selectedFocusCombo
      : focusComboOptions[0] ?? ''

  const jsonPreviewInfo = useMemo<ExtractedRankJsonResult>(() => {
    if (!jsonInput.trim()) return { categories: [], items: [] }
    try {
      const parsed = JSON.parse(jsonInput) as unknown
      return extractNormalizedRankJson(parsed, selectedJsonCategory)
    } catch {
      return { categories: [], items: [] }
    }
  }, [jsonInput, selectedJsonCategory])

  const effectiveSelectedCategory =
    selectedJsonCategory !== 'ALL' &&
    jsonPreviewInfo.categories.some((c) => c.name === selectedJsonCategory)
      ? selectedJsonCategory
      : 'ALL'

  const totalCategoryBookCount = jsonPreviewInfo.categories.reduce(
    (sum, cat) => sum + cat.count,
    0
  )

  const refreshKits = async (autoSelectFirst = false) => {
    setLoadingKits(true)
    try {
      const list = await listPrewritingKits()
      setKits(list)
      if (autoSelectFirst && list.length > 0 && !activeKitId) {
        const detail = await getPrewritingKit(list[0].kit_id)
        setActiveKitId(detail.kit_id)
        setActiveKitPlatform(detail.source_platform)
        setActiveKitBoard(detail.board_name)
        setActiveKitCategory('ALL')
        setNormalizedItems(detail.normalized_items)
        setInsights(detail.market_insights ?? null)
        setPuaReport(detail.pua_report ?? null)
        setPuaWarnings(detail.pua_warnings ?? [])
        setRegeneratedConcepts(null)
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

  const clearActiveKitView = () => {
    setActiveKitId(null)
    setNormalizedItems([])
    setInsights(null)
    setPuaReport(null)
    setPuaWarnings([])
    setRegeneratedConcepts(null)
  }

  const handleSelectKit = async (kitId: string) => {
    try {
      const detail = await getPrewritingKit(kitId)
      setActiveKitId(detail.kit_id)
      setActiveKitPlatform(detail.source_platform)
      setActiveKitBoard(detail.board_name)
      setActiveKitCategory('ALL')
      setNormalizedItems(detail.normalized_items)
      setInsights(detail.market_insights ?? null)
      setPuaReport(detail.pua_report ?? null)
      setPuaWarnings(detail.pua_warnings ?? [])
      setRegeneratedConcepts(null)
      showToast(`已切换查看档案「${detail.title}」`, 'info')
    } catch (err) {
      showToast(
        `读取档案失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    }
  }

  const handleConfirmDeleteKit = async (kit: PrewritingKitSummary) => {
    setDeletingKitId(kit.kit_id)
    const needsForce = Boolean(
      kit.has_blueprint || kit.status === 'instantiated' || kit.book_id
    )
    try {
      try {
        await deletePrewritingKit(kit.kit_id, { force: needsForce })
      } catch (err) {
        if (!needsForce && err instanceof Error && err.message.includes('409')) {
          await deletePrewritingKit(kit.kit_id, { force: true })
        } else {
          throw err
        }
      }
      const remaining = kits.filter((k) => k.kit_id !== kit.kit_id)
      setKits(remaining)
      setPendingDeleteKit(null)
      if (activeKitId === kit.kit_id) {
        if (remaining.length > 0) {
          await handleSelectKit(remaining[0].kit_id)
        } else {
          clearActiveKitView()
        }
      }
      await refreshKits(false)
      showToast(
        needsForce
          ? `已从策划池移除「${kit.title}」（已保留关联作品）`
          : `已移除档案「${kit.title}」`,
        'success'
      )
    } catch (err) {
      showToast(
        `删除档案失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setDeletingKitId(null)
    }
  }

  const handleBatchCleanUninstantiated = async () => {
    const targetIds = kits
      .filter((k) => k.status !== 'instantiated' && !k.book_id)
      .map((k) => k.kit_id)
    if (targetIds.length === 0) {
      setConfirmCleanUninstantiated(false)
      showToast('当前没有可清理的未建书策划档案', 'info')
      return
    }
    setCleaningBatch(true)
    try {
      const res = await batchDeletePrewritingKits(targetIds, { force: false })
      const deletedSet = new Set(res.deleted_ids)
      const remaining = kits.filter((k) => !deletedSet.has(k.kit_id))
      setKits(remaining)
      setConfirmCleanUninstantiated(false)
      if (activeKitId && deletedSet.has(activeKitId)) {
        if (remaining.length > 0) {
          await handleSelectKit(remaining[0].kit_id)
        } else {
          clearActiveKitView()
        }
      }
      await refreshKits(false)
      showToast(
        res.skipped_instantiated_ids.length > 0
          ? `已清理 ${res.deleted_count} 份未建书档案，已自动跳过 ${res.skipped_instantiated_ids.length} 份已建书档案`
          : `已清理 ${res.deleted_count} 份未建书策划档案`,
        'success'
      )
    } catch (err) {
      showToast(
        `批量清理失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setCleaningBatch(false)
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

  const handleDataFile = (file: File) => {
    if (file.type.startsWith('image/')) {
      setImportMode('screenshot')
      handleImageFile(file)
      return
    }
    const lowerName = file.name.toLowerCase()
    const reader = new FileReader()
    reader.onload = () => {
      const rawContent = typeof reader.result === 'string' ? reader.result : ''
      const content = decodeFanqiePuaText(rawContent)
      if (!content.trim()) {
        showToast(`文件「${file.name}」内容为空`, 'warning')
        return
      }
      setUploadedDataFilename(file.name)

      // 1. JSONL (newline-delimited JSON objects)
      if (lowerName.endsWith('.jsonl') || lowerName.endsWith('.ndjson')) {
        try {
          const items = content
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => JSON.parse(line) as Record<string, unknown>)
          const wrapped = {
            source_platform: sourcePlatform,
            board_name: boardName,
            items,
          }
          setJsonInput(JSON.stringify(wrapped, null, 2))
          setImportMode('json')
          showToast(`已导入 JSONL 文件「${file.name}」（共 ${items.length} 条）`, 'success')
          return
        } catch (err) {
          showToast(
            `JSONL 解析失败，已作为纯文本载入：${err instanceof Error ? err.message : ''}`,
            'warning'
          )
          setTextFormat('raw_text')
          setTextInput(content)
          setImportMode('text_csv')
          return
        }
      }

      // 2. JSON file or valid JSON content
      const looksLikeJson =
        lowerName.endsWith('.json') ||
        content.trimStart().startsWith('{') ||
        content.trimStart().startsWith('[')
      if (looksLikeJson) {
        try {
          const parsed = JSON.parse(content) as unknown
          const extracted = extractNormalizedRankJson(parsed, 'ALL')
          if (extracted.sourcePlatform) {
            setSourcePlatform(extracted.sourcePlatform)
          }
          if (extracted.boardName) {
            setBoardName(extracted.boardName)
          }
          setSelectedJsonCategory('ALL')
          setJsonInput(JSON.stringify(parsed, null, 2))
          setImportMode('json')
          showToast(
            `已导入 JSON 文件「${file.name}」${
              extracted.items.length > 0
                ? `（共识别 ${extracted.items.length} 条作品${
                    extracted.categories.length > 1
                      ? `，含 ${extracted.categories.length} 个分类`
                      : ''
                  }）`
                : ''
            }`,
            'success'
          )
          return
        } catch {
          if (lowerName.endsWith('.json')) {
            setJsonInput(content)
            setImportMode('json')
            showToast(`已载入「${file.name}」，但 JSON 格式有误，请检查后提交`, 'warning')
            return
          }
        }
      }

      // 3. CSV / TSV
      if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv')) {
        setTextFormat('csv')
        setTextInput(content)
        setImportMode('text_csv')
        showToast(`已导入表格文件「${file.name}」，可直接点击解析榜单`, 'success')
        return
      }

      // 4. Plain text / Markdown fallback
      setTextFormat('raw_text')
      setTextInput(content)
      setImportMode('text_csv')
      showToast(`已导入文本文件「${file.name}」，可直接点击解析榜单`, 'success')
    }
    reader.readAsText(file, 'utf-8')
  }

  const handleIngest = async () => {
    setSubmitting(true)
    try {
      if (importMode === 'json') {
        let parsed: unknown
        try {
          parsed = JSON.parse(jsonInput) as unknown
        } catch (err) {
          showToast(
            `JSON 解析失败：${err instanceof Error ? err.message : '请检查格式'}`,
            'warning'
          )
          setSubmitting(false)
          return
        }
        const extracted = extractNormalizedRankJson(parsed, selectedJsonCategory)
        const effectivePlatform = extracted.sourcePlatform || sourcePlatform
        const baseBoard = extracted.boardName || boardName
        const hasChosenCategory =
          selectedJsonCategory !== 'ALL' &&
          extracted.categories.some((c) => c.name === selectedJsonCategory)
        const effectiveBoard = hasChosenCategory ? `${baseBoard} · ${selectedJsonCategory}` : baseBoard

        setSourcePlatform(effectivePlatform)
        setBoardName(effectiveBoard)

        const res =
          extracted.items.length > 0
            ? await ingestMarketRadar({
                source_platform: effectivePlatform,
                board_name: effectiveBoard,
                captured_at: extracted.capturedAt,
                items: extracted.items,
              })
            : await ingestMarketRadar({
                source_platform: effectivePlatform,
                board_name: effectiveBoard,
                raw_text: jsonInput,
              })
        setActiveKitId(res.kit_id)
        setActiveKitPlatform(res.source_platform)
        setActiveKitBoard(res.board_name)
        setActiveKitCategory('ALL')
        setNormalizedItems(res.normalized_items)
        setInsights(res.market_insights)
        setPuaReport(res.pua_report ?? null)
        setPuaWarnings(res.pua_warnings ?? [])
        setRegeneratedConcepts(null)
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
        setActiveKitPlatform(res.source_platform)
        setActiveKitBoard(res.board_name)
        setActiveKitCategory('ALL')
        setNormalizedItems(res.normalized_items)
        setInsights(res.market_insights)
        setPuaReport(res.pua_report ?? null)
        setPuaWarnings(res.pua_warnings ?? [])
        setRegeneratedConcepts(null)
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
      setActiveKitPlatform(res.source_platform)
      setActiveKitBoard(res.board_name)
      setActiveKitCategory('ALL')
      setNormalizedItems(res.normalized_items)
      setInsights(res.market_insights)
      setPuaReport(res.pua_report ?? null)
      setPuaWarnings(res.pua_warnings ?? [])
      setRegeneratedConcepts(null)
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

  const handleRegenerateIdeas = async () => {
    if (!activeKitId || !displayedInsights) {
      showToast('请先完成榜单导入解析生成档案后再换一批脑洞', 'warning')
      return
    }
    setRegeneratingIdeas(true)
    try {
      const focus = useFocusCombo && effectiveFocusCombo ? effectiveFocusCombo : undefined
      const excludeTitles = displayedInsights.candidate_concepts
        .map((c) => c.title)
        .filter(Boolean)
      const res = await regenerateMarketIdeas(activeKitId, {
        focus_combo: focus,
        exclude_titles: excludeTitles,
        avoid_tropes: ['词条', '审计'],
      })
      setRegeneratedConcepts(res.candidate_concepts)
      setInsights((prev) =>
        prev
          ? {
              ...prev,
              candidate_concepts: res.candidate_concepts,
            }
          : res.market_insights
      )
      showToast(
        focus
          ? `已贴合「${focus}」重新发散 3 组差异化脑洞`
          : '已重新生成 3 组不同金手指维度的备选脑洞',
        'success'
      )
    } catch (err) {
      showToast(
        `重新生成脑洞失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setRegeneratingIdeas(false)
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

          {/* 隐藏的数据文件选择器（支持 JSON / JSONL / CSV / TXT / MD） */}
          <input
            ref={dataFileInputRef}
            id="input-upload-rank-file"
            type="file"
            accept=".json,.jsonl,.ndjson,.csv,.tsv,.txt,.md,application/json,text/csv,text/plain"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) handleDataFile(file)
              e.target.value = ''
            }}
          />

          {/* Tab 1: 标准 JSON 导入 */}
          {importMode === 'json' && (
            <div
              className="mt-3"
              onDragOver={(e) => {
                e.preventDefault()
                setIsDraggingDataFile(true)
              }}
              onDragLeave={() => setIsDraggingDataFile(false)}
              onDrop={(e) => {
                e.preventDefault()
                setIsDraggingDataFile(false)
                const file = e.dataTransfer.files?.[0]
                if (file) handleDataFile(file)
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">
                  粘贴榜单 JSON（含 <code className="font-mono">items</code> 数组）或直接拖入 JSON / CSV / TXT 文件
                  {uploadedDataFilename && (
                    <span className="ml-1.5 rounded bg-teal-50 px-1.5 py-0.5 font-mono text-[10px] text-teal-800">
                      已载入：{uploadedDataFilename}
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    id="btn-upload-rank-json"
                    type="button"
                    onClick={() => dataFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50/70 px-2 py-0.5 text-[11px] font-medium text-teal-800 hover:bg-teal-100/80"
                  >
                    <Upload className="h-3 w-3" />
                    上传榜单文件 (JSON/CSV/TXT)
                  </button>
                  <button
                    id="btn-fill-sample-tomato-json"
                    type="button"
                    onClick={() => {
                      setSourcePlatform('番茄小说')
                      setBoardName('男频新书巅峰榜 TOP 10')
                      setSelectedJsonCategory('ALL')
                      setJsonInput(SAMPLE_TOMATO_RANK_JSON)
                      setUploadedDataFilename('')
                    }}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-teal-700 hover:bg-teal-50"
                  >
                    <Sparkles className="h-3 w-3" />
                    一键填入示例番茄男频新书榜 JSON
                  </button>
                </div>
              </div>
              {jsonPreviewInfo.categories.length > 1 && (
                <div
                  id="json-category-filter-bar"
                  className="mt-2 flex flex-wrap items-center gap-1.5 rounded-md border border-teal-100 bg-teal-50/40 px-2.5 py-1.5"
                >
                  <span className="text-[11px] font-medium text-teal-900">
                    识别到 {jsonPreviewInfo.categories.length} 个榜单分类：
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedJsonCategory('ALL')}
                    className={cn(
                      'rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                      effectiveSelectedCategory === 'ALL'
                        ? 'bg-teal-600 text-white shadow-xs'
                        : 'border border-teal-200 bg-card text-stone-700 hover:bg-teal-50'
                    )}
                  >
                    全部类别 ({totalCategoryBookCount}条)
                  </button>
                  {jsonPreviewInfo.categories.map((cat) => (
                    <button
                      key={cat.name}
                      type="button"
                      onClick={() => setSelectedJsonCategory(cat.name)}
                      className={cn(
                        'rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                        effectiveSelectedCategory === cat.name
                          ? 'bg-teal-600 text-white shadow-xs'
                          : 'border border-teal-200 bg-card text-stone-700 hover:bg-teal-50'
                      )}
                    >
                      {cat.name} ({cat.count}条)
                    </button>
                  ))}
                </div>
              )}
              <textarea
                id="textarea-ingest-json"
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                rows={7}
                spellCheck={false}
                className={cn(
                  'mt-1.5 w-full rounded-md border bg-background p-2.5 font-mono text-[11px] leading-relaxed text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-600/30',
                  isDraggingDataFile
                    ? 'border-2 border-dashed border-teal-600 bg-teal-50/40'
                    : 'border-input'
                )}
              />
            </div>
          )}

          {/* Tab 2: 文本/CSV 粘贴清洗 */}
          {importMode === 'text_csv' && (
            <div
              className="mt-3"
              onDragOver={(e) => {
                e.preventDefault()
                setIsDraggingDataFile(true)
              }}
              onDragLeave={() => setIsDraggingDataFile(false)}
              onDrop={(e) => {
                e.preventDefault()
                setIsDraggingDataFile(false)
                const file = e.dataTransfer.files?.[0]
                if (file) handleDataFile(file)
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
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
                  {uploadedDataFilename && (
                    <span className="rounded bg-teal-50 px-1.5 py-0.5 font-mono text-[10px] text-teal-800">
                      已载入：{uploadedDataFilename}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    id="btn-upload-rank-text"
                    type="button"
                    onClick={() => dataFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50/70 px-2 py-0.5 text-[11px] font-medium text-teal-800 hover:bg-teal-100/80"
                  >
                    <Upload className="h-3 w-3" />
                    上传文件 (CSV/TXT/JSON)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTextInput(SAMPLE_CSV_TEXT)
                      setUploadedDataFilename('')
                    }}
                    className="text-[11px] font-medium text-teal-700 hover:underline"
                  >
                    填入示例 CSV
                  </button>
                </div>
              </div>
              <textarea
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                rows={6}
                placeholder="直接粘贴从榜单页面复制的文本或 CSV 表格内容，或拖入本地文件，系统将自动去噪归一化…"
                className={cn(
                  'mt-1.5 w-full rounded-md border bg-background p-2.5 text-xs leading-relaxed text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-600/30',
                  isDraggingDataFile
                    ? 'border-2 border-dashed border-teal-600 bg-teal-50/40'
                    : 'border-input'
                )}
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
              当前清洗样本：
              {importMode === 'json'
                ? displayedNormalizedItems.length > 0
                  ? displayedNormalizedItems.length
                  : jsonPreviewInfo.items.length
                : displayedNormalizedItems.length}{' '}
              条
              {kitCategories.length > 1 && normalizedItems.length > 0
                ? `（${
                    effectiveActiveKitCategory === 'ALL'
                      ? `共 ${kitCategories.length} 个分类`
                      : effectiveActiveKitCategory
                  }）`
                : importMode === 'json' &&
                    normalizedItems.length === 0 &&
                    jsonPreviewInfo.items.length > 0
                  ? '（待解析 JSON 已就绪）'
                  : ''}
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
        {displayedInsights && (
          <div className="space-y-4">
            {/* 多分类洞察视角切换栏 */}
            {kitCategories.length > 1 && (
              <div
                id="kit-category-switcher-bar"
                className="flex flex-wrap items-center gap-1.5 rounded-xl border border-teal-200/80 bg-card px-3.5 py-2.5 shadow-xs"
              >
                <span className="mr-1 text-[11px] font-semibold text-stone-800">
                  按分类切换洞察视图（{kitCategories.length} 个赛道）：
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveKitCategory('ALL')
                    setRegeneratedConcepts(null)
                  }}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                    effectiveActiveKitCategory === 'ALL'
                      ? 'bg-teal-600 text-white shadow-xs'
                      : 'border border-border bg-muted/50 text-stone-700 hover:bg-teal-50'
                  )}
                >
                  全榜综合 ({normalizedItems.length}本 · {kitCategories.length}类)
                </button>
                {kitCategories.map((cat) => (
                  <button
                    key={cat.name}
                    type="button"
                    onClick={() => {
                      setActiveKitCategory(cat.name)
                      setRegeneratedConcepts(null)
                    }}
                    className={cn(
                      'rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                      effectiveActiveKitCategory === cat.name
                        ? 'bg-teal-600 text-white shadow-xs'
                        : 'border border-border bg-muted/50 text-stone-700 hover:bg-teal-50'
                    )}
                  >
                    {cat.name} ({cat.count})
                  </button>
                ))}
              </div>
            )}

            {/* Unicode PUA 字体混淆隔离警告横幅（保留分类数值与明文最新章节） */}
            {(puaReport?.has_pua || puaWarnings.length > 0) && (
              <div
                id="pua-quarantine-banner"
                className="rounded-xl border border-amber-300 bg-amber-50/80 px-4 py-3 text-xs text-amber-950 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-900">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    Unicode PUA 字体混淆乱码分级防护已生效
                  </span>
                  {puaReport && (
                    <Badge variant="amber" className="font-mono text-[10px]">
                      隔离 {puaReport.contaminated_items}/{puaReport.total_items} 本乱码文本
                    </Badge>
                  )}
                </div>
                {puaWarnings.map((warn, idx) => (
                  <p key={idx} className="mt-1 text-[11.5px] leading-relaxed text-amber-900">
                    {warn}
                  </p>
                ))}
                {puaReport?.category_stats && puaReport.category_stats.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {puaReport.category_stats.slice(0, 6).map((stat) => (
                      <span
                        key={stat.category}
                        className="inline-flex items-center gap-1 rounded border border-amber-200 bg-white/80 px-2 py-0.5 text-[10.5px] text-stone-800"
                      >
                        <strong className="text-amber-900">{stat.category}</strong>
                        <span>{stat.book_count}本</span>
                        <span>· 均读 {(stat.avg_reads / 10000).toFixed(1)}万</span>
                        {stat.surge_count > 0 && <span>· 飙升 {stat.surge_count}</span>}
                      </span>
                    ))}
                  </div>
                )}
                {puaReport?.plaintext_last_chapters && puaReport.plaintext_last_chapters.length > 0 && (
                  <div className="mt-2 border-t border-amber-200/80 pt-2 text-[10.5px] text-stone-700">
                    <span className="font-semibold text-amber-900">已保留明文最新章节样本：</span>
                    {puaReport.plaintext_last_chapters
                      .slice(0, 4)
                      .map((ch) => `[${ch.category}] ${ch.last_chapter}`)
                      .join(' ｜ ')}
                  </div>
                )}
              </div>
            )}

            {/* 总结横幅 */}
            <div className="rounded-xl border border-teal-200 bg-teal-50/60 px-4 py-3 text-xs leading-relaxed text-teal-950">
              <span className="mr-1.5 font-semibold text-teal-800">雷达总评：</span>
              {displayedInsights.summary}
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
                  {displayedInsights.hot_tracks.map((tr, i) => {
                    const comboVal =
                      focusComboOptions[i] ??
                      (tr.tag_combinations.length >= 2
                        ? `${tr.tag_combinations[0]} + ${tr.tag_combinations[1]}`
                        : tr.track)
                    const isFocusSelected = useFocusCombo && effectiveFocusCombo === comboVal
                    return (
                      <div
                        key={`${tr.track}-${i}`}
                        onClick={() => {
                          setSelectedFocusCombo(comboVal)
                          setUseFocusCombo(true)
                        }}
                        title="点击选定为「换一批脑洞」优先贴合组合"
                        className={cn(
                          'cursor-pointer rounded-lg border p-2.5 transition-all',
                          isFocusSelected
                            ? 'border-teal-500 bg-teal-50/40 ring-1 ring-teal-500/30'
                            : 'bg-background/70 hover:border-teal-300'
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-stone-900">
                            {tr.track}
                          </span>
                          <div className="flex items-center gap-1">
                            {isFocusSelected && (
                              <Badge variant="teal" className="text-[9.5px]">
                                已选组合
                              </Badge>
                            )}
                            {tr.heat_level && (
                              <Badge variant="amber" className="text-[10px]">
                                <Flame className="h-2.5 w-2.5" />
                                {tr.heat_level}
                              </Badge>
                            )}
                          </div>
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
                    )
                  })}
                </div>
              </div>

              {/* ② 爆款书名与简介公式 */}
              <div className="rounded-xl border bg-card p-4 shadow-sm">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                  <Sparkles className="h-4 w-4 text-amber-600" />
                  ② 爆款书名与简介公式
                </div>
                <div className="mt-3 space-y-2.5">
                  {displayedInsights.title_formulas.map((f, i) => (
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
                  {displayedInsights.reader_pain_points.map((p, i) => (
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                    <Sparkles className="h-4 w-4 text-teal-700" />
                    ④ 备选爆款脑洞方案（{displayedInsights.candidate_concepts.length} 组）
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    覆盖不同金手指机制维度，可转入工坊精细拆书/熔炉，或直接生成完整蓝图拍板建书
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border bg-background px-2 py-1 text-[11px] text-stone-700">
                    <input
                      id="chk-focus-combo"
                      type="checkbox"
                      checked={useFocusCombo}
                      onChange={(e) => setUseFocusCombo(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-stone-300 text-teal-700 focus:ring-teal-600"
                    />
                    <span>贴合当前选中微创新组合</span>
                  </label>

                  {useFocusCombo && focusComboOptions.length > 0 && (
                    <select
                      id="select-focus-combo"
                      value={effectiveFocusCombo}
                      onChange={(e) => setSelectedFocusCombo(e.target.value)}
                      className="h-7 max-w-[200px] rounded-md border border-input bg-background px-2 text-[11px] text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                    >
                      {focusComboOptions.map((combo) => (
                        <option key={combo} value={combo}>
                          {combo}
                        </option>
                      ))}
                    </select>
                  )}

                  <Button
                    id="btn-regenerate-ideas"
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={regeneratingIdeas || !activeKitId}
                    onClick={() => void handleRegenerateIdeas()}
                    className="h-7 border-teal-300 bg-teal-50/70 text-[11px] font-medium text-teal-800 hover:bg-teal-100"
                  >
                    <RefreshCw
                      className={cn('h-3 w-3', regeneratingIdeas && 'animate-spin')}
                    />
                    {regeneratingIdeas ? '正在发散…' : '换一批脑洞'}
                  </Button>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3.5 lg:grid-cols-3">
                {displayedInsights.candidate_concepts.map((concept) => (
                  <div
                    key={concept.id}
                    className="flex flex-col justify-between rounded-xl border bg-background/70 p-3.5 transition-all hover:border-teal-400 hover:shadow-sm"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge variant="teal" className="text-[10px]">
                          {concept.genre}
                        </Badge>
                        {concept.mechanism_label && (
                          <Badge variant="amber" className="text-[10px]">
                            {concept.mechanism_label}
                          </Badge>
                        )}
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

            {/* 清洗榜单样本预览列表 */}
            {displayedNormalizedItems.length > 0 && (
              <section className="rounded-xl border bg-card p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                    <Database className="h-4 w-4 text-teal-700" />
                    已清洗榜单样本明细（共 {displayedNormalizedItems.length} 条
                    {effectiveActiveKitCategory !== 'ALL'
                      ? ` · ${effectiveActiveKitCategory}`
                      : ''}
                    {displayedNormalizedItems.length > 30 ? '，展示前 30 条' : ''}）
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    已自动解码番茄反爬字符并提取简介内嵌标签
                  </span>
                </div>
                <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
                  {displayedNormalizedItems.slice(0, 30).map((item, idx) => (
                    <div
                      key={`${item.rank ?? idx}-${item.title}-${idx}`}
                      className="rounded-lg border bg-background/70 px-3 py-2 text-[11px]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                            #{item.rank ?? idx + 1}
                          </span>
                          <span className="font-serif text-xs font-bold text-stone-900">
                            《{item.title}》
                          </span>
                          {item.author && (
                            <span className="text-[10.5px] text-muted-foreground">
                              {item.author}
                            </span>
                          )}
                          {item.genre && (
                            <Badge variant="teal" className="text-[10px]">
                              {item.genre}
                            </Badge>
                          )}
                          {(item.tags ?? [])
                            .filter((t) => t !== item.genre)
                            .slice(0, 4)
                            .map((tag) => (
                              <span
                                key={tag}
                                className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] text-teal-800 ring-1 ring-teal-200/60"
                              >
                                {tag}
                              </span>
                            ))}
                        </div>
                        {item.heat_score && (
                          <span className="font-mono text-[10.5px] font-medium text-amber-700">
                            {String(item.heat_score)}
                          </span>
                        )}
                      </div>
                      {item.blurb && (
                        <p className="mt-1 line-clamp-2 leading-relaxed text-stone-600">
                          {item.blurb}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* 右侧：工作空间级「全局选题灵感池」历史档案列表 */}
      <aside className="flex flex-col rounded-xl border bg-card p-4 shadow-sm xl:col-span-3">
        <div className="flex items-center justify-between gap-1.5 border-b pb-2.5">
          <div className="flex items-center gap-1.5">
            <Database className="h-4 w-4 text-teal-700" />
            <h3 className="text-xs font-semibold text-stone-900">全局选题灵感池</h3>
          </div>
          <div className="flex items-center gap-1">
            {kits.some((k) => k.status !== 'instantiated' && !k.book_id) && (
              <Button
                id="btn-clean-uninstantiated-kits"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setPendingDeleteKit(null)
                  setConfirmCleanUninstantiated(true)
                }}
                disabled={cleaningBatch || loadingKits}
                className="h-6 px-1.5 text-[10.5px] text-rose-700 hover:bg-rose-50 hover:text-rose-800"
              >
                清理未建书项
              </Button>
            )}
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
        </div>

        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          工作区跨作品共享的扫榜与脑洞档案，点击任意档案可立即切换复盘。
        </p>

        {pendingDeleteKit && (
          <div
            role="alertdialog"
            aria-label="确认删除策划档案"
            className="mt-2.5 rounded-lg border border-rose-200 bg-rose-50/90 p-2.5 text-[11px]"
          >
            <div className="font-semibold text-rose-900">
              删除「{pendingDeleteKit.title}」
            </div>
            <p className="mt-1 leading-relaxed text-rose-800">
              {pendingDeleteKit.has_blueprint ||
              pendingDeleteKit.status === 'instantiated' ||
              pendingDeleteKit.book_id
                ? '仅移除策划池档案，不会删除已创建的作品。'
                : '确认从灵感池永久移除该扫榜/策划档案？'}
            </p>
            <div className="mt-2 flex items-center justify-end gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={Boolean(deletingKitId)}
                onClick={() => setPendingDeleteKit(null)}
                className="h-6 px-2 text-[10.5px]"
              >
                取消
              </Button>
              <Button
                id="btn-confirm-delete-kit"
                type="button"
                variant="destructive"
                size="sm"
                disabled={Boolean(deletingKitId)}
                onClick={() => void handleConfirmDeleteKit(pendingDeleteKit)}
                className="h-6 px-2.5 text-[10.5px]"
              >
                {deletingKitId === pendingDeleteKit.kit_id ? '移除中...' : '确认移除'}
              </Button>
            </div>
          </div>
        )}

        {confirmCleanUninstantiated && (
          <div
            role="alertdialog"
            aria-label="确认批量清理未建书项"
            className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50/90 p-2.5 text-[11px]"
          >
            <div className="font-semibold text-amber-900">
              清理未建书项（
              {kits.filter((k) => k.status !== 'instantiated' && !k.book_id).length} 份）
            </div>
            <p className="mt-1 leading-relaxed text-amber-800">
              仅清理尚未建书的策划档案，已关联作品的档案会自动跳过保留。
            </p>
            <div className="mt-2 flex items-center justify-end gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={cleaningBatch}
                onClick={() => setConfirmCleanUninstantiated(false)}
                className="h-6 px-2 text-[10.5px]"
              >
                取消
              </Button>
              <Button
                id="btn-confirm-clean-uninstantiated"
                type="button"
                variant="destructive"
                size="sm"
                disabled={cleaningBatch}
                onClick={() => void handleBatchCleanUninstantiated()}
                className="h-6 px-2.5 text-[10.5px]"
              >
                {cleaningBatch ? '清理中...' : '确认清理'}
              </Button>
            </div>
          </div>
        )}

        <div className="mt-3 space-y-2 overflow-y-auto">
          {kits.length === 0 ? (
            <div className="rounded-lg border border-dashed p-5 text-center text-[11px] text-muted-foreground">
              暂无历史扫榜档案，点击左侧提交即可创建第一份雷达档案。
            </div>
          ) : (
            kits.map((kit) => {
              const isSelected = kit.kit_id === activeKitId
              return (
                <div
                  key={kit.kit_id}
                  role="button"
                  tabIndex={0}
                  onClick={() => void handleSelectKit(kit.kit_id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      void handleSelectKit(kit.kit_id)
                    }
                  }}
                  className={cn(
                    'group relative w-full cursor-pointer rounded-lg border p-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600',
                    isSelected
                      ? 'border-teal-600 bg-teal-50/60 shadow-sm'
                      : 'border-border bg-background/60 hover:border-teal-300'
                  )}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <span className="line-clamp-2 text-xs font-semibold text-stone-900">
                      {kit.title}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      {kit.has_blueprint && (
                        <Badge variant="teal" className="shrink-0 text-[9.5px]">
                          已成蓝图
                        </Badge>
                      )}
                      <button
                        type="button"
                        aria-label="删除档案"
                        title="删除档案"
                        disabled={deletingKitId === kit.kit_id}
                        onClick={(e) => {
                          e.stopPropagation()
                          setConfirmCleanUninstantiated(false)
                          setPendingDeleteKit(kit)
                        }}
                        className="rounded p-0.5 text-stone-400 opacity-70 transition-colors hover:bg-rose-100 hover:text-rose-700 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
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
                  {kit.has_blueprint && onOpenKitForBook && (
                    <div className="mt-2 flex justify-end border-t border-border/60 pt-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpenKitForBook(kit.kit_id)
                        }}
                        className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2 py-0.5 text-[10.5px] font-medium text-white transition-colors hover:bg-teal-800"
                      >
                        以此开书
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </aside>
    </div>
  )
}
