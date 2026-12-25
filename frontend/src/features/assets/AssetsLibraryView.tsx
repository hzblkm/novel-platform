import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  BookMarked,
  FileText,
  FolderOpen,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import type { BookBlueprint } from '@/api/prewriting'
import {
  deleteWritingSkillApi,
  listWritingSkillsApi,
  PRIORITY_LOCK_LABEL,
  updateWritingSkillApi,
  uploadWritingSkillApi,
  WRITING_SKILL_SLOTS,
  type WritingSkillSlot,
  type WritingSkillSummary,
} from '@/api/skills'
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
  const [uploadSlot, setUploadSlot] = useState<WritingSkillSlot | ''>('')
  const [uploading, setUploading] = useState(false)
  const [busySkillId, setBusySkillId] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const books = useStudioStore((s) => s.books)
  const loreDocuments = useStudioStore((s) => s.loreDocuments)
  const setActiveWorkspaceView = useStudioStore((s) => s.setActiveWorkspaceView)
  const setPendingPrewritingCheckout = useStudioStore(
    (s) => s.setPendingPrewritingCheckout
  )
  const showToast = useStudioStore((s) => s.showToast)
  const queryClient = useQueryClient()

  const {
    data: skills = [],
    isFetching: isLoadingSkills,
    refetch: refetchSkills,
  } = useQuery<WritingSkillSummary[]>({
    queryKey: ['writing-skills', slotFilter],
    queryFn: () =>
      listWritingSkillsApi(slotFilter === 'all' ? undefined : slotFilter),
    enabled: !IS_MOCK_MODE && activeTab === 'skills',
  })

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
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setActiveWorkspaceView('studio')}
                >
                  前往作品资料库上传
                </Button>
              </div>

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

              {/* 槽位筛选 */}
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

              {IS_MOCK_MODE ? (
                <div className="rounded-xl border border-dashed bg-card px-6 py-10 text-center text-xs text-muted-foreground">
                  当前为 MOCK 模式，请切至 LIVE 模式连接后端以管理真实 writing_skill 资产库。
                </div>
              ) : skills.length === 0 ? (
                <div className="rounded-xl border border-dashed bg-card px-6 py-12 text-center">
                  <Sparkles className="mx-auto h-6 w-6 text-stone-400" />
                  <p className="mt-2 text-xs font-medium text-stone-700">
                    暂无 writing_skill 资产
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    点击右上角「上传 Skill 包」导入 .md / .txt / .zip 文件，完成后即可在写作台中栏「＋ 挂载 Skill」按槽位绑定。
                  </p>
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

                          {skipped.length > 0 && (
                            <p className="mt-1.5 text-[10px] text-amber-800">
                              已安全剥离 {skipped.length} 个非纯文本/二进制条目
                            </p>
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
    </div>
  )
}
