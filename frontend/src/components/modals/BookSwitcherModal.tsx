import { useState } from 'react'
import { AlertTriangle, BookMarked, Check, Library, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { EmptyHintBar } from '@/components/layout/EmptyHintBar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { STYLE_PRESETS } from '@/mocks/mockData'
import { useStudioStore } from '@/store/useStudioStore'
import type { StylePresetId } from '@/types/studio'
import { cn } from '@/lib/utils'

export function BookSwitcherModal() {
  const isOpen = useStudioStore((s) => s.isBookSwitcherOpen)
  const books = useStudioStore((s) => s.books)
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const closeModal = useStudioStore((s) => s.closeBookSwitcher)
  const switchBook = useStudioStore((s) => s.switchBook)
  const deleteBook = useStudioStore((s) => s.deleteBook)
  const createNewBook = useStudioStore((s) => s.createNewBook)

  const [tab, setTab] = useState<'shelf' | 'create'>('shelf')
  const [confirmDeleteBook, setConfirmDeleteBook] = useState<{
    id: string
    title: string
  } | null>(null)
  const [deletingBookId, setDeletingBookId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [genre, setGenre] = useState('玄幻仙侠 · 权谋')
  const [defaultStylePreset, setDefaultStylePreset] =
    useState<StylePresetId>('fierce_action')
  const [targetWords, setTargetWords] = useState(1500000)
  const [synopsis, setSynopsis] = useState('')
  const [firstRule, setFirstRule] = useState('')

  if (!isOpen) return null

  const handleCreate = () => {
    if (!title.trim()) return
    createNewBook({
      title,
      genre,
      defaultStylePreset,
      targetWords,
      synopsis,
      hardConstraints: firstRule.trim()
        ? [
            {
              id: `rule_${Date.now().toString(36)}`,
              category: '禁忌铁律',
              title: '开篇核心铁律',
              rule: firstRule.trim(),
              strictness: 'hard',
            },
          ]
        : [],
    })
    setTitle('')
    setSynopsis('')
    setFirstRule('')
    setTab('shelf')
  }

  return (
    <div
      id="bookshelf-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bookshelf-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-[2px]"
      onClick={closeModal}
    >
      <div
        className="w-full max-w-[580px] overflow-hidden rounded-xl border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-stone-900 text-stone-50">
              <Library className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="bookshelf-modal-title"
                className="text-sm font-semibold text-stone-900"
              >
                我的书架 · 切换或新建作品
              </h2>
              <p className="text-[11px] text-muted-foreground">
                每部作品拥有独立的卷章目录、15 维状态快照、伏笔表与向量资料库
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="关闭弹窗"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center gap-2 border-b bg-muted/30 px-5 py-2">
          <button
            id="bookshelf-tab-list"
            type="button"
            onClick={() => setTab('shelf')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              tab === 'shelf'
                ? 'bg-stone-900 text-stone-50 shadow-sm'
                : 'text-stone-600 hover:bg-muted'
            )}
          >
            <BookMarked className="h-3.5 w-3.5" />
            已有作品 ({books.length})
          </button>
          <button
            id="bookshelf-tab-create"
            type="button"
            onClick={() => setTab('create')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              tab === 'create'
                ? 'bg-stone-900 text-stone-50 shadow-sm'
                : 'text-stone-600 hover:bg-muted'
            )}
          >
            <Plus className="h-3.5 w-3.5" />
            新建作品
          </button>
        </div>

        {/* Body */}
        {tab === 'shelf' ? (
          <div className="max-h-[420px] space-y-2.5 overflow-y-auto p-5">
            {books.map((book) => {
              const isActive = book.id === activeBookId
              const chapterCount = book.volumes.reduce(
                (sum, v) => sum + v.chapters.length,
                0
              )
              const totalWords = book.volumes
                .flatMap((v) => v.chapters)
                .reduce((sum, c) => sum + c.word_count, 0)

              return (
                <div
                  key={book.id}
                  id={`book-item-${book.id}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => switchBook(book.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      switchBook(book.id)
                    }
                  }}
                  className={cn(
                    'w-full cursor-pointer rounded-lg border p-3.5 text-left transition-all',
                    isActive
                      ? 'border-stone-900 bg-stone-50 ring-1 ring-stone-900/20'
                      : 'border-border bg-background/60 hover:border-stone-400 hover:bg-card'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-serif text-sm font-semibold text-stone-900">
                          《{book.worldBible.title}》
                        </span>
                        <Badge variant="muted" className="text-[10px]">
                          {book.worldBible.genre}
                        </Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-muted-foreground">
                        {book.worldBible.synopsis}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {isActive && (
                        <Badge variant="teal" className="shrink-0 text-[10px]">
                          <Check className="h-3 w-3" />
                          当前编辑
                        </Badge>
                      )}
                      <button
                        id={`btn-delete-book-${book.id}`}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setConfirmDeleteBook({
                            id: book.id,
                            title: book.worldBible.title,
                          })
                        }}
                        title={`删除作品《${book.worldBible.title}》`}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-rose-700 transition-colors hover:bg-rose-50 hover:text-rose-800"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>删除</span>
                      </button>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-3 font-mono text-[10.5px] text-muted-foreground">
                    <span>{book.volumes.length} 卷 · {chapterCount} 章</span>
                    <span>已写 {totalWords.toLocaleString()} 字</span>
                    <span>目标 {(book.worldBible.targetWords / 10000).toFixed(0)} 万字</span>
                    <span>硬约束 {book.worldBible.hardConstraints.length} 条</span>
                  </div>
                </div>
              )
            })}
            {books.length === 0 && (
              <div className="space-y-2.5">
                <EmptyHintBar
                  hintKey="books-list-empty"
                  message="还没有作品？可先去模板库套用实证骨架，或直接去立项新建作品。"
                  actions={
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-6 bg-white px-2 text-[10.5px]"
                        onClick={() => {
                          useStudioStore.getState().openAssetsTab('templates')
                          useStudioStore.getState().closeBookSwitcher()
                        }}
                      >
                        去模板库选骨架
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-6 bg-white px-2 text-[10.5px]"
                        onClick={() => {
                          useStudioStore.getState().setActiveWorkspaceView('prewriting')
                          useStudioStore.getState().closeBookSwitcher()
                        }}
                      >
                        去立项新建
                      </Button>
                    </>
                  }
                />
                <div className="rounded-lg border border-dashed px-4 py-10 text-center text-xs text-muted-foreground">
                  书架暂无作品，请点击上方「新建作品」或前往「立项」域创建新书。
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3.5 p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="new-book-title"
                  className="mb-1 block text-xs font-medium text-stone-800"
                >
                  作品书名 *
                </label>
                <input
                  id="new-book-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="例如：太墟剑录"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
              <div>
                <label
                  htmlFor="new-book-genre"
                  className="mb-1 block text-xs font-medium text-stone-800"
                >
                  题材标签
                </label>
                <input
                  id="new-book-genre"
                  type="text"
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  placeholder="例如：古典仙侠 · 权谋"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-800">
                  默认文风预设
                </label>
                <select
                  value={defaultStylePreset}
                  onChange={(e) =>
                    setDefaultStylePreset(e.target.value as StylePresetId)
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring/40"
                >
                  {STYLE_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}（{p.tagline}）
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="new-book-target-words"
                  className="mb-1 block text-xs font-medium text-stone-800"
                >
                  目标总字数
                </label>
                <input
                  id="new-book-target-words"
                  type="number"
                  step={100000}
                  min={50000}
                  value={targetWords}
                  onChange={(e) => setTargetWords(Number(e.target.value) || 1000000)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="new-book-synopsis"
                className="mb-1 block text-xs font-medium text-stone-800"
              >
                作品简介
              </label>
              <textarea
                id="new-book-synopsis"
                value={synopsis}
                onChange={(e) => setSynopsis(e.target.value)}
                rows={2}
                placeholder="简要概括核心主线、主角金手指与矛盾冲突…"
                className="w-full resize-none rounded-md border border-input bg-background p-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>

            <div>
              <label
                htmlFor="new-book-hard-rule"
                className="mb-1 block text-xs font-medium text-stone-800"
              >
                首条核心硬约束（可选，后续可在世界观圣经增补）
              </label>
              <input
                id="new-book-hard-rule"
                type="text"
                value={firstRule}
                onChange={(e) => setFirstRule(e.target.value)}
                placeholder="例如：本界凡人严禁动用灵力，每次施展禁术必折损三年阳寿"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setTab('shelf')}>
                返回书架
              </Button>
              <Button
                id="btn-confirm-create-book"
                disabled={!title.trim()}
                onClick={handleCreate}
              >
                <Sparkles className="h-3.5 w-3.5" />
                创建并进入写作台
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* 删除作品二次确认弹窗 */}
      {confirmDeleteBook && (
        <div
          id="confirm-delete-book-modal"
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-950/55 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            e.stopPropagation()
            if (!deletingBookId) setConfirmDeleteBook(null)
          }}
        >
          <div
            className="w-full max-w-[420px] rounded-xl border border-rose-200 bg-card p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-100 text-rose-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-stone-900">
                  确认删除《{confirmDeleteBook.title}》？
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-stone-700">
                  <strong>正文、章节与快照将永久删除，立项蓝图默认保留。</strong>
                  该操作不可撤销；若存在进行中的写作任务，系统将拒绝删除。
                </p>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={Boolean(deletingBookId)}
                onClick={() => setConfirmDeleteBook(null)}
              >
                取消
              </Button>
              <Button
                id="btn-confirm-delete-book"
                type="button"
                size="sm"
                disabled={Boolean(deletingBookId)}
                className="bg-rose-700 text-white hover:bg-rose-800"
                onClick={async () => {
                  const id = confirmDeleteBook.id
                  setDeletingBookId(id)
                  try {
                    const ok = await deleteBook(id)
                    if (ok) setConfirmDeleteBook(null)
                  } finally {
                    setDeletingBookId(null)
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deletingBookId ? '删除中…' : '确认永久删除'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
