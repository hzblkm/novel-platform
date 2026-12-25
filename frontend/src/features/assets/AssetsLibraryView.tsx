import { useState } from 'react'
import {
  BookMarked,
  FileText,
  FolderOpen,
  Layers,
  Sparkles,
  Upload,
} from 'lucide-react'
import type { BookBlueprint } from '@/api/prewriting'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { TemplateLibraryPanel } from '@/features/prewriting/TemplateLibraryPanel'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

type AssetTab = 'references' | 'templates' | 'skills'

export function AssetsLibraryView() {
  const [activeTab, setActiveTab] = useState<AssetTab>('templates')
  const books = useStudioStore((s) => s.books)
  const loreDocuments = useStudioStore((s) => s.loreDocuments)
  const setActiveWorkspaceView = useStudioStore((s) => s.setActiveWorkspaceView)
  const setPendingPrewritingCheckout = useStudioStore(
    (s) => s.setPendingPrewritingCheckout
  )
  const showToast = useStudioStore((s) => s.showToast)

  const handleApplyTemplateFromAssets = (
    kitId: string,
    blueprint: BookBlueprint
  ) => {
    setPendingPrewritingCheckout({ kitId, blueprint })
    setActiveWorkspaceView('prewriting')
    showToast(`已载入模板蓝图《${blueprint.title}》，确认后即可开书`, 'info')
  }

  // 汇总当前工作区各书可见资料文档（仅展示，不发起新接口）
  const workspaceDocs = books.flatMap((b) =>
    (b.loreDocuments ?? []).map((doc) => ({
      ...doc,
      bookTitle: b.worldBible.title,
    }))
  )
  const docsToShow = workspaceDocs.length > 0 ? workspaceDocs : loreDocuments.map((d) => ({ ...d, bookTitle: '当前作品' }))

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

          {/* 模板库：复用现有 book_templates 视图 */}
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

          {/* Skill 库（P1 占位页） */}
          {activeTab === 'skills' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-stone-900">
                    writing_skill 资产库（占位预览）
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    本迭代仅搭建资产库入口与槽位说明，真实 Skill 上传、解析与版本挂载将在 P1/P2 接入。
                  </p>
                </div>
                <Button variant="outline" size="sm" disabled title="P1 迭代开放">
                  <Upload className="h-3.5 w-3.5" />
                  上传 Skill（P1 待开放）
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {[
                  {
                    title: '量化文风区间 Skill',
                    stage: 'P1 规划中',
                    desc: '封装句长分布、对话占比、段落节奏与禁词清单，可在写作台中栏「＋ 挂载 Skill」直接启用。',
                  },
                  {
                    title: '拆书定量离散卡 Skill',
                    stage: 'P2 规划中',
                    desc: '沉淀爆款前十章爽点密度、钩子频率与情绪曲线离散卡，支持跨书复用与对照审校。',
                  },
                  {
                    title: '自定义写手指令包',
                    stage: '空槽位',
                    desc: '预留用于导入作者个人文风 Prompt 与角色口癖词典，挂载后仅作用于正文阶段且优先级低于 15 维账本。',
                  },
                ].map((slot) => (
                  <div
                    key={slot.title}
                    className="rounded-xl border border-dashed border-border bg-card/70 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-800">
                        <Layers className="h-3.5 w-3.5 text-amber-600" />
                        <span>{slot.title}</span>
                      </div>
                      <Badge variant="outline" className="font-mono text-[9.5px]">
                        {slot.stage}
                      </Badge>
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                      {slot.desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
