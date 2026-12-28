import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  BookMarked,
  FileText,
  FolderOpen,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type { BookBlueprint } from '@/api/prewriting'
import {
  createWritingSkillInlineApi,
  deleteWritingSkillApi,
  importDeconstructPackApi,
  listWritingSkillsApi,
  PRIORITY_LOCK_LABEL,
  updateWritingSkillApi,
  uploadWritingSkillApi,
  WRITING_SKILL_SLOTS,
  type DeconstructPackImportResponse,
  type StyleMetricsTarget,
  type WritingSkillSlot,
  type WritingSkillSummary,
} from '@/api/skills'
import { DeconstructCardsPanel } from '@/features/prewriting/DeconstructCardsPanel'
import { EmptyHintBar } from '@/components/layout/EmptyHintBar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { TemplateLibraryPanel } from '@/features/prewriting/TemplateLibraryPanel'
import { IS_MOCK_MODE } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

type AssetTab = 'references' | 'templates' | 'skills'

export function AssetsLibraryView() {
  const [activeTab, setActiveTab] = useState<AssetTab>('templates')
  const [slotFilter, setSlotFilter] = useState<WritingSkillSlot | 'all'>('all')
  const [tagFilter, setTagFilter] = useState<string>('')
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [uploadSlot, setUploadSlot] = useState<WritingSkillSlot | ''>('')
  const [uploading, setUploading] = useState(false)
  const [busySkillId, setBusySkillId] = useState<string | null>(null)
  const [editingMetricsId, setEditingMetricsId] = useState<string | null>(null)
  const [editingTagsId, setEditingTagsId] = useState<string | null>(null)
  const [tagsDraft, setTagsDraft] = useState<string>('')
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [creatingInline, setCreatingInline] = useState(false)
  const [inlineDraft, setInlineDraft] = useState<{
    name: string
    slot: WritingSkillSlot
    tags: string
    description: string
    content: string
  }>({
    name: '',
    slot: 'prose_dialogue',
    tags: '',
    description: '',
    content: '',
  })
  const [importingPack, setImportingPack] = useState(false)
  const [importedPack, setImportedPack] = useState<DeconstructPackImportResponse | null>(null)
  const packInputRef = useRef<HTMLInputElement | null>(null)
  const [metricsDraft, setMetricsDraft] = useState<{
    dMin: string
    dMax: string
    sMin: string
    sMax: string
    pMin: string
    pMax: string
    maxDash: string
  }>({ dMin: '', dMax: '', sMin: '', sMax: '', pMin: '', pMax: '', maxDash: '' })
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const openMetricsEditor = (skill: WritingSkillSummary) => {
    if (editingMetricsId === skill.id) {
      setEditingMetricsId(null)
      return
    }
    const sm = skill.style_metrics
    setMetricsDraft({
      dMin: sm?.dialogue_ratio_range ? String(Math.round(sm.dialogue_ratio_range[0] * 100)) : '',
      dMax: sm?.dialogue_ratio_range ? String(Math.round(sm.dialogue_ratio_range[1] * 100)) : '',
      sMin: sm?.avg_sentence_len_range ? String(sm.avg_sentence_len_range[0]) : '',
      sMax: sm?.avg_sentence_len_range ? String(sm.avg_sentence_len_range[1]) : '',
      pMin: sm?.paragraph_len_range ? String(sm.paragraph_len_range[0]) : '',
      pMax: sm?.paragraph_len_range ? String(sm.paragraph_len_range[1]) : '',
      maxDash: sm?.max_em_dash_per_1k != null ? String(sm.max_em_dash_per_1k) : '',
    })
    setEditingMetricsId(skill.id)
  }

  const saveMetricsEditor = async (skill: WritingSkillSummary) => {
    const payload: StyleMetricsTarget = {}
    if (metricsDraft.dMin.trim() && metricsDraft.dMax.trim()) {
      payload.dialogue_ratio_range = [
        Number(metricsDraft.dMin) / 100,
        Number(metricsDraft.dMax) / 100,
      ]
    }
    if (metricsDraft.sMin.trim() && metricsDraft.sMax.trim()) {
      payload.avg_sentence_len_range = [
        Number(metricsDraft.sMin),
        Number(metricsDraft.sMax),
      ]
    }
    if (metricsDraft.pMin.trim() && metricsDraft.pMax.trim()) {
      payload.paragraph_len_range = [
        Number(metricsDraft.pMin),
        Number(metricsDraft.pMax),
      ]
    }
    if (metricsDraft.maxDash.trim()) {
      payload.max_em_dash_per_1k = Number(metricsDraft.maxDash)
    }
    const isEmpty = Object.keys(payload).length === 0
    setBusySkillId(skill.id)
    try {
      await updateWritingSkillApi(skill.id, skill.version, {
        style_metrics: isEmpty ? null : payload,
      })
      await queryClient.invalidateQueries({ queryKey: ['writing-skills'] })
      await queryClient.invalidateQueries({ queryKey: ['book-writing-skills'] })
      setEditingMetricsId(null)
      showToast(isEmpty ? '已清空该 Skill 的量化文风区间' : '已保存量化文风区间', 'success')
    } catch (err) {
      showToast(
        `保存区间失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusySkillId(null)
    }
  }

  const books = useStudioStore((s) => s.books)
  const loreDocuments = useStudioStore((s) => s.loreDocuments)
  const setActiveWorkspaceView = useStudioStore((s) => s.setActiveWorkspaceView)
  const pendingAssetsTab = useStudioStore((s) => s.pendingAssetsTab)
  const clearPendingAssetsTab = useStudioStore((s) => s.clearPendingAssetsTab)
  const setPendingPrewritingCheckout = useStudioStore(
    (s) => s.setPendingPrewritingCheckout
  )
  const showToast = useStudioStore((s) => s.showToast)
  const queryClient = useQueryClient()

  useEffect(() => {
    if (pendingAssetsTab) {
      setActiveTab(pendingAssetsTab)
      clearPendingAssetsTab()
    }
  }, [pendingAssetsTab, clearPendingAssetsTab])

  const {
    data: skills = [],
    isFetching: isLoadingSkills,
    refetch: refetchSkills,
  } = useQuery<WritingSkillSummary[]>({
    queryKey: ['writing-skills', slotFilter, tagFilter, searchQuery.trim()],
    queryFn: () =>
      listWritingSkillsApi({
        slot: slotFilter === 'all' ? undefined : slotFilter,
        tag: tagFilter || undefined,
        q: searchQuery.trim() || undefined,
      }),
    enabled: !IS_MOCK_MODE && activeTab === 'skills',
  })

  const { data: allSkillsForTags = [] } = useQuery<WritingSkillSummary[]>({
    queryKey: ['writing-skills', 'all-tags'],
    queryFn: () => listWritingSkillsApi(),
    enabled: !IS_MOCK_MODE && activeTab === 'skills',
  })

  const availableTags = Array.from(
    new Set(
      allSkillsForTags.flatMap((sk) => (Array.isArray(sk.tags) ? sk.tags : []))
    )
  ).slice(0, 24)

  const handleCreateInlineSkill = async () => {
    if (!inlineDraft.name.trim() || !inlineDraft.content.trim()) {
      showToast('请填写 Skill 名称与 Markdown 正文', 'warning')
      return
    }
    if (IS_MOCK_MODE) {
      showToast('MOCK 模式下不支持新建持久化 Skill，请切至 LIVE 模式', 'info')
      return
    }
    setCreatingInline(true)
    try {
      const parsedTags = inlineDraft.tags
        .split(/[,，、]+/)
        .map((t) => t.trim())
        .filter(Boolean)
      const created = await createWritingSkillInlineApi({
        name: inlineDraft.name.trim(),
        slot: inlineDraft.slot,
        description: inlineDraft.description.trim(),
        content: inlineDraft.content,
        tags: parsedTags,
      })
      await queryClient.invalidateQueries({ queryKey: ['writing-skills'] })
      setIsCreateModalOpen(false)
      setInlineDraft({
        name: '',
        slot: 'prose_dialogue',
        tags: '',
        description: '',
        content: '',
      })
      showToast(`已新建 Skill「${created.name}」（槽位：${created.slot_label}）`, 'success')
    } catch (err) {
      showToast(
        `新建 Skill 失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setCreatingInline(false)
    }
  }

  const handleSaveTags = async (skill: WritingSkillSummary) => {
    setBusySkillId(skill.id)
    try {
      const parsedTags = tagsDraft
        .split(/[,，、]+/)
        .map((t) => t.trim())
        .filter(Boolean)
      await updateWritingSkillApi(skill.id, skill.version, { tags: parsedTags })
      await queryClient.invalidateQueries({ queryKey: ['writing-skills'] })
      setEditingTagsId(null)
      showToast(`已更新「${skill.name}」标签`, 'success')
    } catch (err) {
      showToast(
        `更新标签失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusySkillId(null)
    }
  }

  const handleImportPackFile = async (file: File) => {
    if (IS_MOCK_MODE) {
      showToast('MOCK 模式下不支持解析外部拆书包，请切至 LIVE 模式', 'info')
      return
    }
    setImportingPack(true)
    try {
      const res = await importDeconstructPackApi(file)
      setImportedPack(res)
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

  const handleApplyTemplateFromAssets = (
    kitId: string,
    blueprint: BookBlueprint
  ) => {
    setPendingPrewritingCheckout({ kitId, blueprint })
    setActiveWorkspaceView('prewriting')
    showToast(`已载入模板蓝图《${blueprint.title}》，确认后即可开书`, 'info')
  }

  const handleUploadFile = async (file: File) => {
    if (IS_MOCK_MODE) {
      showToast('MOCK 模式下不支持上传解析，请切至 LIVE 模式', 'info')
      return
    }
    setUploading(true)
    try {
      const created = await uploadWritingSkillApi({
        file,
        slot: uploadSlot,
      })
      await queryClient.invalidateQueries({ queryKey: ['writing-skills'] })
      showToast(
        `已解析入库 Skill「${created.name}」（槽位：${created.slot_label}，约 ${created.token_estimate} tokens）`,
        'success'
      )
    } catch (err) {
      showToast(
        `上传解析失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleChangeSlot = async (
    skill: WritingSkillSummary,
    nextSlot: WritingSkillSlot
  ) => {
    if (nextSlot === skill.slot) return
    setBusySkillId(skill.id)
    try {
      await updateWritingSkillApi(skill.id, skill.version, { slot: nextSlot })
      await queryClient.invalidateQueries({ queryKey: ['writing-skills'] })
      await queryClient.invalidateQueries({ queryKey: ['book-writing-skills'] })
      showToast(`已将「${skill.name}」归属槽位更新为 ${WRITING_SKILL_SLOTS.find((s) => s.id === nextSlot)?.label ?? nextSlot}`, 'success')
    } catch (err) {
      showToast(
        `更新槽位失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusySkillId(null)
    }
  }

  const handleDeleteSkill = async (skill: WritingSkillSummary) => {
    if (!window.confirm(`确认删除 writing_skill「${skill.name}」？已挂载该 Skill 的书籍将自动卸载。`)) {
      return
    }
    setBusySkillId(skill.id)
    try {
      const res = await deleteWritingSkillApi(skill.id)
      await queryClient.invalidateQueries({ queryKey: ['writing-skills'] })
      await queryClient.invalidateQueries({ queryKey: ['book-writing-skills'] })
      showToast(
        `已删除「${skill.name}」${res.detached_books > 0 ? `，并从 ${res.detached_books} 本书自动卸载` : ''}`,
        'info'
      )
    } catch (err) {
      showToast(
        `删除失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusySkillId(null)
    }
  }

  const workspaceDocs = books.flatMap((b) =>
    (b.loreDocuments ?? []).map((doc) => ({
      ...doc,
      bookTitle: b.worldBible.title,
    }))
  )
  const docsToShow =
    workspaceDocs.length > 0
      ? workspaceDocs
      : loreDocuments.map((d) => ({ ...d, bookTitle: '当前作品' }))

  return (
    <div
      id="assets-library-view"
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background"
    >
      {/* 「资产库」域二级 Tab 栏 */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b bg-card/90 px-6">
        <div className="flex items-center gap-1">
          <button
            id="tab-assets-references"
            type="button"
            onClick={() => setActiveTab('references')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors',
              activeTab === 'references'
                ? 'bg-stone-900 text-stone-50 shadow-sm'
                : 'text-stone-600 hover:bg-muted hover:text-stone-900'
            )}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            参考库
          </button>
          <button
            id="tab-assets-templates"
            type="button"
            onClick={() => setActiveTab('templates')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors',
              activeTab === 'templates'
                ? 'bg-stone-900 text-stone-50 shadow-sm'
                : 'text-stone-600 hover:bg-muted hover:text-stone-900'
            )}
          >
            <BookMarked className="h-3.5 w-3.5" />
            模板库
          </button>
          <button
            id="tab-assets-skills"
            type="button"
            onClick={() => setActiveTab('skills')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors',
              activeTab === 'skills'
                ? 'bg-stone-900 text-stone-50 shadow-sm'
                : 'text-stone-600 hover:bg-muted hover:text-stone-900'
            )}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Skill 库
          </button>
        </div>

        <span className="hidden text-[11px] text-muted-foreground sm:inline">
          跨书公共复用资产库
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-[1440px]">
          {/* 参考库 */}
          {activeTab === 'references' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-stone-900">
                    跨书参考资料库（已索引向量切片）
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    汇集当前工作区下作品上传的 Markdown / TXT 设定参考文档；完整跨书共享检索与批量上传将在后续迭代开放。
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={packInputRef}
                    id="input-import-deconstruct-pack-assets"
                    type="file"
                    accept=".zip"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) void handleImportPackFile(f)
                    }}
                  />
                  <Button
                    id="btn-import-deconstruct-pack-assets"
                    variant="teal"
                    size="sm"
                    disabled={importingPack}
                    onClick={() => packInputRef.current?.click()}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {importingPack ? '解析拆书包中…' : '导入外部拆书包 (.zip)'}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setActiveWorkspaceView('studio')}
                  >
                    前往作品资料库上传
                  </Button>
                </div>
              </div>

              {importedPack && (
                <div className="space-y-2">
                  {importedPack.warnings.length > 0 && (
                    <div className="rounded-md border border-amber-300 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-950">
                      {importedPack.warnings.map((w, i) => (
                        <div key={i}>• {w}</div>
                      ))}
                    </div>
                  )}
                  <DeconstructCardsPanel
                    kitId={null}
                    benchmarkTitle={importedPack.benchmark_title}
                    cards={importedPack.asset_cards}
                    cardCounts={importedPack.card_counts}
                    sampleScope={importedPack.sample_scope}
                    sampleScopeLabel={importedPack.sample_scope_label}
                    sampleChapterCount={importedPack.sample_chapters}
                  />
                </div>
              )}

              {docsToShow.length === 0 ? (
                <div className="rounded-xl border border-dashed bg-card px-6 py-12 text-center">
                  <FileText className="mx-auto h-6 w-6 text-stone-400" />
                  <p className="mt-2 text-xs font-medium text-stone-700">
                    暂无跨书参考文档
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    可在「作品」域左栏的「资料库」标签页导入设定文档，系统会自动进行 jieba 分词与 1024 维 BGE-M3 向量化。
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {docsToShow.map((doc) => (
                    <div
                      key={`${doc.bookTitle}-${doc.id}`}
                      className="rounded-xl border bg-card p-4 shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <FileText className="h-4 w-4 shrink-0 text-teal-700" />
                          <span className="truncate text-xs font-semibold text-stone-900">
                            {doc.filename}
                          </span>
                        </div>
                        <Badge variant="muted" className="shrink-0 font-mono text-[9.5px]">
                          {doc.format.toUpperCase()}
                        </Badge>
                      </div>
                      <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                        {doc.preview || '已切片入库，可参与混合检索。'}
                      </p>
                      <div className="mt-3 flex items-center justify-between text-[10.5px] text-muted-foreground">
                        <span className="truncate">所属：《{doc.bookTitle}》</span>
                        <span className="font-mono">{doc.chunkCount} 切片</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 模板库 */}
          <div className={activeTab === 'templates' ? undefined : 'hidden'}>
            <div className="mb-4">
              <h2 className="text-sm font-semibold text-stone-900">
                实证立项模板库（book_templates）
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                复用现有模板库视图；选用任一模板将自动携带蓝图跳转至「立项 → 新建作品」核对并一键建书。
              </p>
            </div>
            <TemplateLibraryPanel onApplyTemplate={handleApplyTemplateFromAssets} />
          </div>

          {/* Skill 库（真实 P1-5 资产库） */}
          {activeTab === 'skills' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-stone-900">
                    writing_skill 资产库（3 槽位可复用）
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    支持上传 <code className="rounded bg-muted px-1 font-mono text-[10.5px]">.md</code> /{' '}
                    <code className="rounded bg-muted px-1 font-mono text-[10.5px]">.txt</code> /{' '}
                    <code className="rounded bg-muted px-1 font-mono text-[10.5px]">.zip</code>（优先提取 SKILL.md 与 references/，自动防 Zip Slip 并剥离二进制）。
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-teal-800">
                    优先级锁：{PRIORITY_LOCK_LABEL}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="上传目标槽位"
                    value={uploadSlot}
                    onChange={(e) => setUploadSlot(e.target.value as WritingSkillSlot | '')}
                    className="h-8 rounded-md border border-input bg-card px-2 text-xs text-stone-800"
                  >
                    <option value="">自动识别槽位</option>
                    {WRITING_SKILL_SLOTS.map((slot) => (
                      <option key={slot.id} value={slot.id}>
                        归入：{slot.label}
                      </option>
                    ))}
                  </select>

                  <input
                    ref={fileInputRef}
                    id="input-upload-writing-skill"
                    type="file"
                    accept=".md,.markdown,.txt,.zip"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file) void handleUploadFile(file)
                    }}
                  />
                  <Button
                    id="btn-open-create-inline-skill"
                    variant="teal"
                    size="sm"
                    onClick={() => setIsCreateModalOpen(true)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    新建空白 Skill
                  </Button>
                  <Button
                    id="btn-upload-writing-skill"
                    size="sm"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {uploading ? '解析入库中…' : '上传 Skill 包'}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isLoadingSkills}
                    onClick={() => void refetchSkills()}
                  >
                    <RefreshCw className={cn('h-3.5 w-3.5', isLoadingSkills && 'animate-spin')} />
                    刷新
                  </Button>
                </div>
              </div>

              {/* 槽位筛选 + 关键词搜索 + 标签胶囊筛选 */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSlotFilter('all')}
                      className={cn(
                        'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                        slotFilter === 'all'
                          ? 'bg-stone-900 text-stone-50'
                          : 'bg-muted/70 text-stone-600 hover:bg-muted'
                      )}
                    >
                      全部槽位
                    </button>
                    {WRITING_SKILL_SLOTS.map((slot) => (
                      <button
                        key={slot.id}
                        type="button"
                        onClick={() => setSlotFilter(slot.id)}
                        className={cn(
                          'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                          slotFilter === slot.id
                            ? 'bg-teal-700 text-white'
                            : 'bg-muted/70 text-stone-600 hover:bg-muted'
                        )}
                      >
                        {slot.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-56">
                    <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      id="input-search-skills"
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜索 Skill 名称 / 标签…"
                      className="h-8 w-full rounded-md border border-input bg-card pl-7 pr-2 text-xs text-stone-900"
                    />
                  </div>
                </div>

                {availableTags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Tag className="h-3 w-3 text-muted-foreground" />
                    <button
                      type="button"
                      onClick={() => setTagFilter('')}
                      className={cn(
                        'rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors',
                        !tagFilter
                          ? 'border-stone-800 bg-stone-900 text-stone-50'
                          : 'border-border bg-card text-stone-600 hover:bg-muted'
                      )}
                    >
                      全部标签
                    </button>
                    {availableTags.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTagFilter(tagFilter === t ? '' : t)}
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors',
                          tagFilter === t
                            ? 'border-teal-600 bg-teal-50 text-teal-900'
                            : 'border-border bg-card text-stone-600 hover:bg-muted'
                        )}
                      >
                        #{t}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {IS_MOCK_MODE ? (
                <div className="rounded-xl border border-dashed bg-card px-6 py-10 text-center text-xs text-muted-foreground">
                  当前为 MOCK 模式，请切至 LIVE 模式连接后端以管理真实 writing_skill 资产库。
                </div>
              ) : skills.length === 0 ? (
                <div className="space-y-3">
                  <EmptyHintBar
                    hintKey="skills-library-empty"
                    message="还没有 Writing Skill？可从参考库导入拆书包勾选 5 类卡片一键沉淀，或直接新建空白 Skill。"
                    actions={
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-6 bg-white px-2 text-[10.5px]"
                        onClick={() => setActiveTab('references')}
                      >
                        去参考库导入
                      </Button>
                    }
                  />
                  <div className="rounded-xl border border-dashed bg-card px-6 py-12 text-center">
                    <Sparkles className="mx-auto h-6 w-6 text-stone-400" />
                    <p className="mt-2 text-xs font-medium text-stone-700">
                      暂无 writing_skill 资产
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      点击右上角「上传 Skill 包」导入 .md / .txt / .zip 文件，完成后即可在写作台中栏「＋ 挂载 Skill」按槽位绑定。
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {skills.map((skill) => {
                    const isBusy = busySkillId === skill.id
                    const skipped = Array.isArray(skill.metadata?.skipped_binaries)
                      ? (skill.metadata.skipped_binaries as string[])
                      : []
                    return (
                      <div
                        key={skill.id}
                        id={`skill-card-${skill.id}`}
                        className="flex flex-col justify-between rounded-xl border bg-card p-4 shadow-sm"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="truncate text-xs font-semibold text-stone-900">
                                {skill.name}
                              </h3>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <Badge variant="teal" className="text-[10px]">
                                  {skill.slot_label}
                                </Badge>
                                <Badge variant="muted" className="font-mono text-[9.5px]">
                                  .{skill.source_format}
                                </Badge>
                                <span className="font-mono text-[10px] text-muted-foreground">
                                  ≈ {skill.token_estimate} tok
                                </span>
                                {skill.is_truncated && (
                                  <Badge variant="amber" className="text-[9.5px]">
                                    <AlertTriangle className="h-2.5 w-2.5" />
                                    超限截断
                                  </Badge>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteSkill(skill)}
                              title="删除该 Skill（将自动从已挂载书籍卸载）"
                              className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <p className="mt-2 line-clamp-3 text-[11px] leading-relaxed text-stone-600">
                            {skill.description || skill.excerpt}
                          </p>

                          {/* 轻量元数据标签展示与编辑 */}
                          <div className="mt-2 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1">
                              {(skill.tags ?? []).map((t) => (
                                <span
                                  key={t}
                                  className="rounded-full border border-stone-200 bg-muted/60 px-1.5 py-0.5 text-[9.5px] font-medium text-stone-700"
                                >
                                  #{t}
                                </span>
                              ))}
                              <button
                                type="button"
                                onClick={() => {
                                  if (editingTagsId === skill.id) {
                                    setEditingTagsId(null)
                                  } else {
                                    setEditingTagsId(skill.id)
                                    setTagsDraft((skill.tags ?? []).join(', '))
                                  }
                                }}
                                className="text-[10px] font-medium text-teal-700 hover:underline"
                              >
                                {editingTagsId === skill.id ? '收起标签' : '+ 编辑标签'}
                              </button>
                            </div>
                            {editingTagsId === skill.id && (
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  value={tagsDraft}
                                  onChange={(e) => setTagsDraft(e.target.value)}
                                  placeholder="逗号分隔，如：长线样本, 悬念钩子"
                                  className="h-6 min-w-0 flex-1 rounded border bg-background px-1.5 text-[10.5px]"
                                />
                                <Button
                                  type="button"
                                  variant="teal"
                                  size="sm"
                                  className="h-6 px-2 text-[10px]"
                                  disabled={isBusy}
                                  onClick={() => void handleSaveTags(skill)}
                                >
                                  保存
                                </Button>
                              </div>
                            )}
                          </div>

                          {skipped.length > 0 && (
                            <p className="mt-1.5 text-[10px] text-amber-800">
                              已安全剥离 {skipped.length} 个非纯文本/二进制条目
                            </p>
                          )}

                          {skill.slot === 'prose_dialogue' && (
                            <div className="mt-2 space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                {skill.style_metrics_label ? (
                                  <span className="rounded border border-teal-200 bg-teal-50/80 px-1.5 py-0.5 font-mono text-[10px] text-teal-900">
                                    {skill.style_metrics_label}
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-muted-foreground">
                                    未配置量化文风区间
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openMetricsEditor(skill)}
                                  className="text-[10.5px] font-medium text-teal-700 hover:underline"
                                >
                                  {editingMetricsId === skill.id ? '收起' : '调整区间'}
                                </button>
                              </div>

                              {editingMetricsId === skill.id && (
                                <div className="rounded-md border border-border bg-background/80 p-2 text-[10.5px]">
                                  <div className="grid grid-cols-2 gap-1.5">
                                    <label className="flex flex-col gap-0.5 text-muted-foreground">
                                      对话比 (%)
                                      <div className="flex items-center gap-1">
                                        <input
                                          type="number"
                                          placeholder="25"
                                          value={metricsDraft.dMin}
                                          onChange={(e) => setMetricsDraft((d) => ({ ...d, dMin: e.target.value }))}
                                          className="h-6 w-full rounded border bg-card px-1.5 font-mono text-[10.5px] text-stone-900"
                                        />
                                        <span>–</span>
                                        <input
                                          type="number"
                                          placeholder="45"
                                          value={metricsDraft.dMax}
                                          onChange={(e) => setMetricsDraft((d) => ({ ...d, dMax: e.target.value }))}
                                          className="h-6 w-full rounded border bg-card px-1.5 font-mono text-[10.5px] text-stone-900"
                                        />
                                      </div>
                                    </label>
                                    <label className="flex flex-col gap-0.5 text-muted-foreground">
                                      均句长 (字)
                                      <div className="flex items-center gap-1">
                                        <input
                                          type="number"
                                          placeholder="14"
                                          value={metricsDraft.sMin}
                                          onChange={(e) => setMetricsDraft((d) => ({ ...d, sMin: e.target.value }))}
                                          className="h-6 w-full rounded border bg-card px-1.5 font-mono text-[10.5px] text-stone-900"
                                        />
                                        <span>–</span>
                                        <input
                                          type="number"
                                          placeholder="26"
                                          value={metricsDraft.sMax}
                                          onChange={(e) => setMetricsDraft((d) => ({ ...d, sMax: e.target.value }))}
                                          className="h-6 w-full rounded border bg-card px-1.5 font-mono text-[10.5px] text-stone-900"
                                        />
                                      </div>
                                    </label>
                                    <label className="flex flex-col gap-0.5 text-muted-foreground">
                                      段均字 (字)
                                      <div className="flex items-center gap-1">
                                        <input
                                          type="number"
                                          placeholder="30"
                                          value={metricsDraft.pMin}
                                          onChange={(e) => setMetricsDraft((d) => ({ ...d, pMin: e.target.value }))}
                                          className="h-6 w-full rounded border bg-card px-1.5 font-mono text-[10.5px] text-stone-900"
                                        />
                                        <span>–</span>
                                        <input
                                          type="number"
                                          placeholder="90"
                                          value={metricsDraft.pMax}
                                          onChange={(e) => setMetricsDraft((d) => ({ ...d, pMax: e.target.value }))}
                                          className="h-6 w-full rounded border bg-card px-1.5 font-mono text-[10.5px] text-stone-900"
                                        />
                                      </div>
                                    </label>
                                    <label className="flex flex-col gap-0.5 text-muted-foreground">
                                      破折号上限/千字
                                      <input
                                        type="number"
                                        step="0.5"
                                        placeholder="2"
                                        value={metricsDraft.maxDash}
                                        onChange={(e) => setMetricsDraft((d) => ({ ...d, maxDash: e.target.value }))}
                                        className="h-6 w-full rounded border bg-card px-1.5 font-mono text-[10.5px] text-stone-900"
                                      />
                                    </label>
                                  </div>
                                  <div className="mt-2 flex justify-end gap-1.5">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      className="h-6 px-2 text-[10.5px]"
                                      onClick={() => setEditingMetricsId(null)}
                                    >
                                      取消
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="teal"
                                      size="sm"
                                      className="h-6 px-2 text-[10.5px]"
                                      disabled={isBusy}
                                      onClick={() => void saveMetricsEditor(skill)}
                                    >
                                      保存区间
                                    </Button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2.5">
                          <span className="truncate font-mono text-[10px] text-muted-foreground">
                            {skill.source_filename}
                          </span>
                          <select
                            aria-label={`修改 ${skill.name} 归属槽位`}
                            disabled={isBusy}
                            value={skill.slot}
                            onChange={(e) =>
                              void handleChangeSlot(
                                skill,
                                e.target.value as WritingSkillSlot
                              )
                            }
                            className="h-7 rounded border border-input bg-background px-1.5 text-[10.5px] text-stone-700"
                          >
                            {WRITING_SKILL_SLOTS.map((s) => (
                              <option key={s.id} value={s.id}>
                                槽位：{s.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {/* 页内直编新建空白 Skill 弹窗 */}
      {isCreateModalOpen && (
        <div
          id="modal-create-inline-skill"
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-[1px]"
          onClick={() => setIsCreateModalOpen(false)}
        >
          <div
            className="w-full max-w-xl rounded-xl border bg-card p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-teal-700" />
                <h3 className="text-sm font-semibold text-stone-900">新建空白 writing_skill</h3>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setIsCreateModalOpen(false)}
                aria-label="关闭新建弹窗"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-[11px] font-medium text-stone-700">Skill 名称 *</label>
                  <input
                    id="input-inline-skill-name"
                    type="text"
                    value={inlineDraft.name}
                    onChange={(e) => setInlineDraft((d) => ({ ...d, name: e.target.value }))}
                    placeholder="例如：冷硬对话精修卡"
                    className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-stone-700">归属槽位 *</label>
                  <select
                    id="select-inline-skill-slot"
                    value={inlineDraft.slot}
                    onChange={(e) =>
                      setInlineDraft((d) => ({
                        ...d,
                        slot: e.target.value as WritingSkillSlot,
                      }))
                    }
                    className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    {WRITING_SKILL_SLOTS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}（{s.id}）
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-medium text-stone-700">
                  标签（逗号分隔，最多 10 个）
                </label>
                <input
                  id="input-inline-skill-tags"
                  type="text"
                  value={inlineDraft.tags}
                  onChange={(e) => setInlineDraft((d) => ({ ...d, tags: e.target.value }))}
                  placeholder="例如：冷硬, 对话流, 悬念钩子"
                  className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                />
              </div>

              <div>
                <label className="text-[11px] font-medium text-stone-700">
                  Markdown 正文内容 *
                </label>
                <textarea
                  id="textarea-inline-skill-content"
                  rows={8}
                  value={inlineDraft.content}
                  onChange={(e) => setInlineDraft((d) => ({ ...d, content: e.target.value }))}
                  placeholder={'# 规则摘要\n- 对话短促有力，避免情绪总结旁白。\n- 章末保留具体危机或信息差钩子。'}
                  className="mt-1 w-full rounded-md border border-input bg-background p-2.5 font-mono text-xs leading-relaxed"
                />
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2 border-t pt-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsCreateModalOpen(false)}
                disabled={creatingInline}
              >
                取消
              </Button>
              <Button
                id="btn-submit-inline-skill"
                variant="teal"
                size="sm"
                disabled={creatingInline}
                onClick={() => void handleCreateInlineSkill()}
              >
                {creatingInline ? '保存入库中…' : '保存并入库'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
