import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CheckSquare,
  Copy,
  Download,
  FileSearch,
  Link2,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  X,
} from 'lucide-react'
import {
  dispatchDraftToExtension,
  isPublisherExtensionReady,
  preparePublishDrafts,
} from '@/api/publisher'
import { RankSyncInstallModal } from '@/features/prewriting/RankSyncInstallModal'
import {
  buildBatchExportTxt,
  runBatchAuditApi,
  triggerTxtDownload,
  type BatchAuditChapterResult,
  type BatchAuditMode,
  type BatchAuditResponse,
} from '@/api/batchAudit'
import { getModelRoutingApi } from '@/api/modelRouting'
import {
  getBookWritingSkillsApi,
  listWritingSkillsApi,
  type WritingSkillSummary,
} from '@/api/skills'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  ApiConflictError,
  IS_MOCK_MODE,
  patchChapter,
} from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

const MAX_SELECT_CHAPTERS = 30

export function BatchDeslopAuditModal() {
  const isOpen = useStudioStore((s) => s.isBatchAuditOpen)
  const closeModal = useStudioStore((s) => s.closeBatchAudit)
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const activeChapterId = useStudioStore((s) => s.activeChapterId)
  const worldBible = useStudioStore((s) => s.worldBible)
  const volumes = useStudioStore((s) => s.volumes)
  const showToast = useStudioStore((s) => s.showToast)
  const applyBatchAuditChapter = useStudioStore((s) => s.applyBatchAuditChapter)

  const allChapters = useMemo(() => volumes.flatMap((v) => v.chapters), [volumes])

  const [selectedChapterIds, setSelectedChapterIds] = useState<Set<string>>(() => new Set())
  const [mode, setMode] = useState<BatchAuditMode>('scan_only')
  const [normalizeFormat, setNormalizeFormat] = useState(true)
  const [selectedSkillId, setSelectedSkillId] = useState<string>('')
  const [selectedModelProfileId, setSelectedModelProfileId] = useState<string>('')
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<BatchAuditResponse | null>(null)
  const [activeAuditChapterId, setActiveAuditChapterId] = useState<string>('')

  // Dual-pane toggles
  const [onlyChanged, setOnlyChanged] = useState(false)
  const [syncScroll, setSyncScroll] = useState(true)

  // Apply confirmation & busy states
  const [confirmApplyId, setConfirmApplyId] = useState<string | null>(null)
  const [applyingId, setApplyingId] = useState<string | null>(null)
  const [pushingBatchDraft, setPushingBatchDraft] = useState(false)
  const [installModalOpen, setInstallModalOpen] = useState(false)

  const handleBatchPushDraft = async () => {
    if (!result || result.chapters.length === 0) return
    if (!isPublisherExtensionReady()) {
      setInstallModalOpen(true)
      return
    }
    setPushingBatchDraft(true)
    try {
      const prepared = await preparePublishDrafts({
        platform: 'fanqie',
        book_id: activeBookId || undefined,
        book_title: worldBible.title || undefined,
        chapters: result.chapters.map((ch) => ({
          chapter_number: ch.chapter_num,
          title: ch.normalized_title,
          content: ch.revised_content,
        })),
      })
      dispatchDraftToExtension(prepared)
      const warnSuffix =
        prepared.warnings.length > 0 ? `（提醒 ${prepared.warnings.length} 条：${prepared.warnings[0]}）` : ''
      showToast(
        `已批量推送 ${prepared.chapter_count} 章草稿（共 ${prepared.total_words} 字），请在番茄后台逐章核对填充${warnSuffix}`,
        prepared.warnings.length > 0 ? 'warning' : 'success'
      )
    } catch (err) {
      showToast(
        `批量推送草稿失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setPushingBatchDraft(false)
    }
  }

  const leftScrollRef = useRef<HTMLDivElement | null>(null)
  const rightScrollRef = useRef<HTMLDivElement | null>(null)
  const scrollLockRef = useRef<'left' | 'right' | null>(null)

  const { data: deslopSkills = [] } = useQuery<WritingSkillSummary[]>({
    queryKey: ['writing-skills', 'deslop_polish'],
    queryFn: () => listWritingSkillsApi('deslop_polish'),
    enabled: isOpen && !IS_MOCK_MODE,
  })

  const { data: modelRouting } = useQuery({
    queryKey: ['settings-model-routing'],
    queryFn: getModelRoutingApi,
    enabled: isOpen,
  })

  const { data: bookSkills } = useQuery({
    queryKey: ['book-writing-skills', activeBookId],
    queryFn: () => getBookWritingSkillsApi(activeBookId),
    enabled: isOpen && !IS_MOCK_MODE && Boolean(activeBookId),
  })

  // Initialize default selection when modal opens
  useEffect(() => {
    if (!isOpen) return
    setConfirmApplyId(null)
    if (allChapters.length > 0 && selectedChapterIds.size === 0) {
      const initial = allChapters.slice(0, Math.min(allChapters.length, 10)).map((c) => c.id)
      if (activeChapterId && !initial.includes(activeChapterId)) {
        initial.unshift(activeChapterId)
      }
      setSelectedChapterIds(new Set(initial.slice(0, MAX_SELECT_CHAPTERS)))
    }
  }, [isOpen, allChapters, activeChapterId])

  // Auto-select the book's mounted deslop_polish skill
  useEffect(() => {
    if (!isOpen) return
    const mountedId = bookSkills?.slots?.deslop_polish?.id
    if (mountedId && !selectedSkillId) {
      setSelectedSkillId(mountedId)
    }
  }, [isOpen, bookSkills, selectedSkillId])

  // Escape key closes modal
  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, closeModal])

  const activeChapterResult: BatchAuditChapterResult | null = useMemo(() => {
    if (!result || result.chapters.length === 0) return null
    return (
      result.chapters.find((c) => c.chapter_id === activeAuditChapterId) ??
      result.chapters[0]
    )
  }, [result, activeAuditChapterId])

  const visibleParagraphs = useMemo(() => {
    if (!activeChapterResult) return []
    if (!onlyChanged) return activeChapterResult.paragraphs
    return activeChapterResult.paragraphs.filter((p) => p.changed || p.hits.length > 0)
  }, [activeChapterResult, onlyChanged])

  if (!isOpen) return null

  const toggleChapter = (chapterId: string) => {
    setSelectedChapterIds((prev) => {
      const next = new Set(prev)
      if (next.has(chapterId)) {
        next.delete(chapterId)
      } else {
        if (next.size >= MAX_SELECT_CHAPTERS) {
          showToast(`单批最多选择 ${MAX_SELECT_CHAPTERS} 章`, 'warning')
          return prev
        }
        next.add(chapterId)
      }
      return next
    })
  }

  const toggleVolume = (chapterIdsInVol: string[]) => {
    const allSelected =
      chapterIdsInVol.length > 0 && chapterIdsInVol.every((id) => selectedChapterIds.has(id))
    setSelectedChapterIds((prev) => {
      const next = new Set(prev)
      if (allSelected) {
        for (const id of chapterIdsInVol) next.delete(id)
      } else {
        for (const id of chapterIdsInVol) {
          if (next.size >= MAX_SELECT_CHAPTERS) break
          next.add(id)
        }
      }
      return next
    })
  }

  const handleRunAudit = async () => {
    if (!activeBookId && !IS_MOCK_MODE) {
      showToast('请先打开一部作品', 'warning')
      return
    }
    const ids = Array.from(selectedChapterIds)
    if (ids.length === 0) {
      showToast('请至少勾选 1 个章节再开始预审', 'warning')
      return
    }
    setRunning(true)
    setConfirmApplyId(null)
    try {
      const selectedNodes = allChapters.filter((c) => selectedChapterIds.has(c.id))
      const res = await runBatchAuditApi(
        activeBookId || 'mock-book',
        {
          chapter_ids: ids,
          mode,
          deslop_skill_id: selectedSkillId || null,
          model_profile_id: selectedModelProfileId || null,
          normalize_format: normalizeFormat,
        },
        { bookTitle: worldBible.title, chapters: selectedNodes }
      )
      setResult(res)
      if (res.chapters.length > 0) {
        const preferred =
          res.chapters.find((c) => c.chapter_id === activeChapterId) ?? res.chapters[0]
        setActiveAuditChapterId(preferred.chapter_id)
      }
      showToast(
        `预审完成：共 ${res.summary.chapter_count} 章，检出 ${res.summary.total_deslop_hits} 处 AI 痕迹、${res.summary.total_changed_paragraphs} 段建议改动（只读未改库）`,
        'success'
      )
    } catch (err) {
      showToast(
        `批次预审失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setRunning(false)
    }
  }

  const handleSyncScroll = (source: 'left' | 'right') => {
    if (!syncScroll) return
    if (scrollLockRef.current && scrollLockRef.current !== source) return
    const srcEl = source === 'left' ? leftScrollRef.current : rightScrollRef.current
    const dstEl = source === 'left' ? rightScrollRef.current : leftScrollRef.current
    if (!srcEl || !dstEl) return
    const maxSrc = srcEl.scrollHeight - srcEl.clientHeight
    const maxDst = dstEl.scrollHeight - dstEl.clientHeight
    if (maxSrc <= 0 || maxDst <= 0) return
    scrollLockRef.current = source
    dstEl.scrollTop = (srcEl.scrollTop / maxSrc) * maxDst
    requestAnimationFrame(() => {
      scrollLockRef.current = null
    })
  }

  const handleApplyCurrentChapter = async (ch: BatchAuditChapterResult) => {
    setApplyingId(ch.chapter_id)
    try {
      let nextVersion = ch.version + 1
      let nextWordCount = ch.revised_word_count
      if (!IS_MOCK_MODE && activeBookId) {
        const resp = await patchChapter(
          activeBookId,
          ch.chapter_num,
          { content: ch.revised_content },
          ch.version
        )
        nextVersion = resp.version
        nextWordCount = resp.word_count ?? ch.revised_word_count
      }
      applyBatchAuditChapter(ch.chapter_id, ch.revised_content, nextVersion, nextWordCount)
      setResult((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          chapters: prev.chapters.map((item) =>
            item.chapter_id === ch.chapter_id
              ? {
                  ...item,
                  version: nextVersion,
                  original_content: ch.revised_content,
                  original_word_count: nextWordCount,
                  changed_paragraph_count: 0,
                  paragraphs: item.paragraphs.map((p) => ({
                    ...p,
                    original: p.revised,
                    changed: false,
                  })),
                }
              : item
          ),
        }
      })
      setConfirmApplyId(null)
      showToast(`已将消痕与排版结果应用到第 ${ch.chapter_num} 章（v${nextVersion}）`, 'success')
    } catch (err) {
      if (err instanceof ApiConflictError) {
        showToast(
          `第 ${ch.chapter_num} 章版本冲突（HTTP 409）：正文已被其他端修改，请重新扫描后再应用`,
          'warning'
        )
      } else {
        showToast(
          `应用改写失败：${err instanceof Error ? err.message : '未知错误'}`,
          'warning'
        )
      }
    } finally {
      setApplyingId(null)
    }
  }

  const handleCopyCurrent = async () => {
    if (!activeChapterResult) return
    const text = `${activeChapterResult.normalized_title}\n\n${activeChapterResult.revised_content}`
    try {
      await navigator.clipboard.writeText(text)
      showToast(`已复制「${activeChapterResult.normalized_title}」清洗结果到剪贴板`, 'success')
    } catch {
      showToast('剪贴板写入受限，请改用「导出清洗后 TXT」', 'warning')
    }
  }

  const handleExportTxt = (scope: 'current' | 'all') => {
    if (!result || result.chapters.length === 0) return
    const list =
      scope === 'current' && activeChapterResult ? [activeChapterResult] : result.chapters
    const bookName = result.book_title || worldBible.title || '作品'
    const txt = buildBatchExportTxt(bookName, list)
    const suffix =
      scope === 'current' && activeChapterResult
        ? `第${activeChapterResult.chapter_num}章_清洗稿`
        : `批次清洗_${list.length}章`
    triggerTxtDownload(`${bookName}_${suffix}.txt`, txt)
    showToast(`已导出 ${list.length} 章规范排版 TXT 文件`, 'success')
  }

  return (
    <div
      id="batch-deslop-audit-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/55 p-3 backdrop-blur-[1px]"
      onClick={closeModal}
    >
      <div
        className="flex h-[92vh] w-[96vw] max-w-[1520px] flex-col overflow-hidden rounded-xl border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b bg-muted/30 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-teal-700" />
            <h2 className="truncate text-sm font-semibold text-stone-900">
              发布前预审与批次去 AI 味（《{worldBible.title}》）
            </h2>
            <Badge variant="muted" className="text-[10px]">
              默认只读 · 不静默改库 · 不写待确认
            </Badge>
          </div>
          <Button
            id="btn-close-batch-audit"
            variant="ghost"
            size="icon"
            onClick={closeModal}
            aria-label="关闭发布前预审"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* 主体：左（批次选择与风险清单）+ 右（双栏对照） */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* 左侧边栏 */}
          <div className="flex w-[320px] shrink-0 flex-col border-r bg-background/70">
            {/* 参数控制区 */}
            <div className="space-y-2.5 border-b p-3">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  id="btn-audit-mode-scan"
                  type="button"
                  onClick={() => setMode('scan_only')}
                  className={cn(
                    'rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors',
                    mode === 'scan_only'
                      ? 'border-teal-600 bg-teal-50 text-teal-950'
                      : 'border-border bg-card text-stone-600 hover:bg-muted'
                  )}
                >
                  快速预审（零成本）
                </button>
                <button
                  id="btn-audit-mode-rewrite"
                  type="button"
                  onClick={() => setMode('deslop_rewrite')}
                  className={cn(
                    'rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors',
                    mode === 'deslop_rewrite'
                      ? 'border-amber-500 bg-amber-50 text-amber-950'
                      : 'border-border bg-card text-stone-600 hover:bg-muted'
                  )}
                >
                  <Sparkles className="mr-1 inline h-3 w-3" />
                  AI 深度消痕
                </button>
              </div>

              <div className="space-y-1">
                <label className="block text-[10.5px] font-medium text-stone-600">
                  去 AI 味精修 Skill（deslop_polish 槽位）
                </label>
                <select
                  id="select-audit-deslop-skill"
                  value={selectedSkillId}
                  onChange={(e) => setSelectedSkillId(e.target.value)}
                  className="h-7 w-full rounded-md border border-input bg-card px-2 text-[11px] text-stone-800"
                >
                  <option value="">自动使用本书挂载 / 默认规则</option>
                  {deslopSkills.map((sk) => (
                    <option key={sk.id} value={sk.id}>
                      {sk.name}
                      {bookSkills?.slots?.deslop_polish?.id === sk.id ? '（当前已挂载）' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {(modelRouting?.model_profiles?.length ?? 0) > 0 && (
                <div className="space-y-1">
                  <label className="block text-[10.5px] font-medium text-stone-600">
                    改写模型档位（polish_climax）
                  </label>
                  <select
                    id="select-audit-model-profile"
                    value={selectedModelProfileId}
                    onChange={(e) => setSelectedModelProfileId(e.target.value)}
                    className="h-7 w-full rounded-md border border-input bg-card px-2 text-[11px] text-stone-800"
                  >
                    <option value="">
                      跟随精修路由
                      {modelRouting?.task_routing?.polish_climax
                        ? `（${modelRouting.model_profiles.find((p) => p.id === modelRouting.task_routing.polish_climax)?.name ?? ''}）`
                        : '（默认 BYOK）'}
                    </option>
                    {modelRouting!.model_profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        临时：{p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-stone-700">
                <input
                  id="chk-audit-normalize-format"
                  type="checkbox"
                  checked={normalizeFormat}
                  onChange={(e) => setNormalizeFormat(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-stone-300 text-teal-700"
                />
                <span>同步排版清洗（规范标题、标点与空行）</span>
              </label>

              <Button
                id="btn-run-batch-audit"
                type="button"
                variant="teal"
                size="sm"
                disabled={running || selectedChapterIds.size === 0}
                onClick={() => void handleRunAudit()}
                className="w-full"
              >
                {running ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileSearch className="h-3.5 w-3.5" />
                )}
                {running
                  ? '正在扫描分析…'
                  : `开始批次扫描（已选 ${selectedChapterIds.size}/${MAX_SELECT_CHAPTERS} 章）`}
              </Button>
            </div>

            {/* 卷/章勾选 & 扫描后风险清单 */}
            <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-3">
              {result && (
                <div
                  id="batch-audit-summary-card"
                  className="space-y-1.5 rounded-lg border border-teal-200 bg-teal-50/60 p-2.5 text-[11px]"
                >
                  <div className="flex items-center justify-between font-semibold text-teal-950">
                    <span>整批预审汇总</span>
                    <span className="font-mono text-[10px]">
                      {result.summary.chapter_count} 章 · {result.summary.total_original_words} 字
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[10px]">
                    <Badge variant={result.summary.total_deslop_hits > 0 ? 'amber' : 'teal'}>
                      AI 痕迹 {result.summary.total_deslop_hits}
                    </Badge>
                    <Badge variant={result.summary.total_drift_warnings > 0 ? 'amber' : 'muted'}>
                      文风偏离 {result.summary.total_drift_warnings}
                    </Badge>
                    <Badge variant="muted">
                      改动段 {result.summary.total_changed_paragraphs}
                    </Badge>
                  </div>
                  {result.summary.high_risk_chapters.length > 0 && (
                    <div className="text-[10px] text-amber-900">
                      高风险章：第 {result.summary.high_risk_chapters.join('、')} 章
                    </div>
                  )}
                </div>
              )}

              {/* 扫描结果清单 */}
              {result && result.chapters.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                    扫描风险清单（点击对照）
                  </div>
                  {result.chapters.map((ch) => {
                    const isActive = activeChapterResult?.chapter_id === ch.chapter_id
                    return (
                      <button
                        key={ch.chapter_id}
                        id={`btn-audit-chapter-row-${ch.chapter_num}`}
                        type="button"
                        onClick={() => {
                          setActiveAuditChapterId(ch.chapter_id)
                          setConfirmApplyId(null)
                        }}
                        className={cn(
                          'flex w-full flex-col gap-1 rounded-md border px-2.5 py-2 text-left transition-colors',
                          isActive
                            ? 'border-teal-600 bg-teal-50/70'
                            : 'border-border bg-card hover:bg-muted/60'
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-[11.5px] font-medium text-stone-900">
                            {ch.normalized_title}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                            {ch.original_word_count}字
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge
                            variant={
                              ch.risk_level === 'high'
                                ? 'danger'
                                : ch.deslop_hit_count > 0
                                  ? 'amber'
                                  : 'teal'
                            }
                            className="text-[9.5px]"
                          >
                            AI 痕迹 {ch.deslop_hit_count}
                          </Badge>
                          {ch.style_drift_status === 'drift' && (
                            <Badge variant="amber" className="text-[9.5px]">
                              文风偏离 {ch.style_drift_warnings.length}
                            </Badge>
                          )}
                          {ch.changed_paragraph_count > 0 && (
                            <Badge variant="muted" className="text-[9.5px]">
                              改 {ch.changed_paragraph_count} 段
                            </Badge>
                          )}
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}

              {/* 卷 / 章节勾选区 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                    勾选扫描范围（上限 {MAX_SELECT_CHAPTERS} 章）
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedChapterIds(
                        selectedChapterIds.size > 0
                          ? new Set()
                          : new Set(allChapters.slice(0, MAX_SELECT_CHAPTERS).map((c) => c.id))
                      )
                    }
                    className="text-[10.5px] font-medium text-teal-700 hover:underline"
                  >
                    {selectedChapterIds.size > 0 ? '清空' : '全选'}
                  </button>
                </div>

                {volumes.map((vol) => {
                  const volChapterIds = vol.chapters.map((c) => c.id)
                  const allVolSelected =
                    volChapterIds.length > 0 &&
                    volChapterIds.every((id) => selectedChapterIds.has(id))
                  return (
                    <div key={vol.id} className="rounded-md border bg-card p-2">
                      <button
                        type="button"
                        onClick={() => toggleVolume(volChapterIds)}
                        className="flex w-full items-center gap-1.5 text-left text-[11px] font-semibold text-stone-800 hover:text-teal-800"
                      >
                        {allVolSelected ? (
                          <CheckSquare className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                        ) : (
                          <Square className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                        )}
                        <span className="truncate">{vol.title}</span>
                        <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                          {vol.chapters.length}章
                        </span>
                      </button>
                      <div className="mt-1.5 space-y-0.5 pl-4">
                        {vol.chapters.map((ch) => {
                          const checked = selectedChapterIds.has(ch.id)
                          return (
                            <button
                              key={ch.id}
                              type="button"
                              onClick={() => toggleChapter(ch.id)}
                              className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-[11px] text-stone-700 hover:bg-muted/70"
                            >
                              {checked ? (
                                <CheckSquare className="h-3 w-3 shrink-0 text-teal-700" />
                              ) : (
                                <Square className="h-3 w-3 shrink-0 text-stone-400" />
                              )}
                              <span className="truncate">
                                第{ch.number}章 {ch.title || '未命名'}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          {/* 右侧：双栏对照工作区 */}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-card">
            {/* 右栏顶部控制条 */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  id="btn-toggle-only-changed"
                  type="button"
                  onClick={() => setOnlyChanged((v) => !v)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors',
                    onlyChanged
                      ? 'border-teal-600 bg-teal-600 text-white'
                      : 'border-border bg-background text-stone-700 hover:bg-muted'
                  )}
                >
                  <Check className="h-3 w-3" />
                  只看改动
                </button>
                <button
                  id="btn-toggle-sync-scroll"
                  type="button"
                  onClick={() => setSyncScroll((v) => !v)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors',
                    syncScroll
                      ? 'border-stone-800 bg-stone-900 text-stone-50'
                      : 'border-border bg-background text-stone-600 hover:bg-muted'
                  )}
                >
                  <Link2 className="h-3 w-3" />
                  同步滚动
                </button>
                {activeChapterResult && (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {activeChapterResult.normalized_title} · 原文{' '}
                    {activeChapterResult.original_word_count} 字 → 清洗后{' '}
                    {activeChapterResult.revised_word_count} 字
                  </span>
                )}
              </div>

              {activeChapterResult && activeChapterResult.style_drift_warnings.length > 0 && (
                <Badge variant="amber" className="text-[10px]">
                  <AlertTriangle className="mr-1 h-3 w-3" />
                  文风偏离 {activeChapterResult.style_drift_warnings.length} 项
                </Badge>
              )}
            </div>

            {/* 双栏正文对照区 */}
            {!activeChapterResult ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-stone-500">
                <ShieldCheck className="h-10 w-10 text-stone-300" />
                <p className="text-sm font-medium text-stone-700">
                  在左侧勾选卷或章节，点击「开始批次扫描」进入双栏对照
                </p>
                <p className="max-w-md text-xs text-muted-foreground">
                  「快速预审」零 LLM 成本，实时执行去 AI 味规则、文风偏离检查与标点/段落排版清洗；「AI 深度消痕」调用当前工作区 BYOK 模型结合 deslop_polish Skill 生成精修对照，绝不静默覆盖原稿。
                </p>
              </div>
            ) : (
              <div
                id="batch-audit-dual-pane"
                className="grid min-h-0 flex-1 grid-cols-2 divide-x overflow-hidden"
              >
                {/* 左栏：原文 */}
                <div className="flex min-h-0 flex-col overflow-hidden">
                  <div className="shrink-0 border-b bg-muted/40 px-4 py-1.5 text-[11px] font-semibold text-stone-700">
                    原文（第 {activeChapterResult.chapter_num} 章 · v{activeChapterResult.version}）
                  </div>
                  <div
                    ref={leftScrollRef}
                    onScroll={() => handleSyncScroll('left')}
                    className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4"
                  >
                    {visibleParagraphs.length === 0 ? (
                      <div className="rounded-md border border-dashed p-6 text-center text-xs text-muted-foreground">
                        当前筛选条件下无可显示的改动或命中段落
                      </div>
                    ) : (
                      visibleParagraphs.map((p) => (
                        <div
                          key={`orig-${p.paragraph_index}`}
                          className={cn(
                            'rounded-md border p-2.5 font-serif text-[13px] leading-relaxed',
                            p.hits.length > 0
                              ? 'border-amber-300 bg-amber-50/55 text-stone-900'
                              : p.changed
                                ? 'border-rose-200 bg-rose-50/40 text-stone-800'
                                : 'border-border/60 bg-background text-stone-700'
                          )}
                        >
                          <div className="mb-1 flex flex-wrap items-center gap-1">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              #{p.paragraph_index + 1}
                            </span>
                            {p.hits.map((h, i) => (
                              <span
                                key={`${h.rule}-${i}`}
                                title={h.message}
                                className="rounded bg-amber-200/80 px-1.5 py-0.5 font-sans text-[9.5px] font-medium text-amber-950"
                              >
                                {h.rule}: {h.message.slice(0, 18)}
                              </span>
                            ))}
                          </div>
                          <p className="whitespace-pre-wrap">{p.original || '（空段）'}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* 右栏：消痕与排版结果 */}
                <div className="flex min-h-0 flex-col overflow-hidden">
                  <div className="shrink-0 border-b bg-teal-50/50 px-4 py-1.5 text-[11px] font-semibold text-teal-950">
                    消痕与排版结果（只读预览 · 未落库）
                  </div>
                  <div
                    ref={rightScrollRef}
                    onScroll={() => handleSyncScroll('right')}
                    className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4"
                  >
                    {visibleParagraphs.length === 0 ? (
                      <div className="rounded-md border border-dashed p-6 text-center text-xs text-muted-foreground">
                        当前筛选条件下无可显示的改动或命中段落
                      </div>
                    ) : (
                      visibleParagraphs.map((p) => (
                        <div
                          key={`rev-${p.paragraph_index}`}
                          className={cn(
                            'rounded-md border p-2.5 font-serif text-[13px] leading-relaxed',
                            p.changed
                              ? 'border-teal-300 bg-teal-50/55 text-stone-900'
                              : 'border-border/60 bg-background text-stone-700'
                          )}
                        >
                          <div className="mb-1 flex items-center justify-between gap-1">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              #{p.paragraph_index + 1}
                            </span>
                            {p.changed && (
                              <span className="rounded bg-teal-200/70 px-1.5 py-0.5 font-sans text-[9.5px] font-medium text-teal-950">
                                已清洗/改写
                              </span>
                            )}
                          </div>
                          <p className="whitespace-pre-wrap">{p.revised || '（空段）'}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 底部操作栏 */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-4 py-2.5">
              <div className="flex items-center gap-2">
                {activeChapterResult && (
                  confirmApplyId === activeChapterResult.chapter_id ? (
                    <div className="flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] text-amber-950">
                      <span>
                        确认覆盖第 {activeChapterResult.chapter_num} 章正文（校验 If-Match v
                        {activeChapterResult.version}）？
                      </span>
                      <Button
                        id="btn-confirm-apply-audit-chapter"
                        type="button"
                        variant="teal"
                        size="sm"
                        className="h-6 px-2 text-[10.5px]"
                        disabled={applyingId === activeChapterResult.chapter_id}
                        onClick={() => void handleApplyCurrentChapter(activeChapterResult)}
                      >
                        {applyingId === activeChapterResult.chapter_id ? '写入中…' : '确认应用'}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-1.5 text-[10.5px]"
                        onClick={() => setConfirmApplyId(null)}
                      >
                        取消
                      </Button>
                    </div>
                  ) : (
                    <Button
                      id="btn-apply-audit-chapter"
                      type="button"
                      variant="teal"
                      size="sm"
                      disabled={activeChapterResult.changed_paragraph_count === 0}
                      onClick={() => setConfirmApplyId(activeChapterResult.chapter_id)}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      应用改写到本章
                    </Button>
                  )
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  id="btn-copy-audit-chapter"
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!activeChapterResult}
                  onClick={() => void handleCopyCurrent()}
                >
                  <Copy className="h-3.5 w-3.5" />
                  复制当前章
                </Button>
                <Button
                  id="btn-export-audit-txt"
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!result || result.chapters.length === 0}
                  onClick={() => handleExportTxt('all')}
                >
                  <Download className="h-3.5 w-3.5" />
                  一键导出清洗后 TXT
                  {result && result.chapters.length > 1 ? `（${result.chapters.length}章）` : ''}
                </Button>
                <Button
                  id="btn-batch-push-draft"
                  type="button"
                  variant="teal"
                  size="sm"
                  disabled={pushingBatchDraft || !result || result.chapters.length === 0}
                  onClick={() => void handleBatchPushDraft()}
                  title="将当前扫描/清洗结果推送到番茄作家草稿箱（仅填充，绝不自动发布）"
                >
                  <Send className="h-3.5 w-3.5" />
                  {pushingBatchDraft ? '推送中…' : '推送到番茄草稿箱'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
      <RankSyncInstallModal
        isOpen={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        mode="publisher"
      />
    </div>
  )
}
