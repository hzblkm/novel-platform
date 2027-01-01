import { useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  BookPlus,
  FileText,
  PenLine,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { useWorkbenchStore } from '@/store/useWorkbenchStore'
import type { BookProject } from '@/types/studio'
import { cn } from '@/lib/utils'

function getBookStats(book: BookProject) {
  const chapters = book.volumes.flatMap((v) => v.chapters)
  const totalWords = chapters.reduce((sum, ch) => sum + (ch.word_count || 0), 0)
  const target = Math.max(50000, book.worldBible.targetWords || 1000000)
  const progress = Math.min(100, Math.round((totalWords / target) * 100))
  return { chapterCount: chapters.length, totalWords, target, progress, chapters }
}

export function BookshelfHomeView() {
  const books = useStudioStore((s) => s.books)
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const worldBible = useStudioStore((s) => s.worldBible)
  const volumes = useStudioStore((s) => s.volumes)
  const switchBook = useStudioStore((s) => s.switchBook)
  const deleteBook = useStudioStore((s) => s.deleteBook)
  const openBookSwitcher = useStudioStore((s) => s.openBookSwitcher)

  const openTab = useWorkbenchStore((s) => s.openTab)
  const openChapterTab = useWorkbenchStore((s) => s.openChapterTab)

  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const activeBook = books.find((b) => b.id === activeBookId) ?? books[0]
  const currentChapters = volumes.flatMap((v) => v.chapters)
  const recentChapters = [...currentChapters].slice(-8).reverse()
  const activeStats = activeBook
    ? getBookStats({ ...activeBook, volumes })
    : { chapterCount: 0, totalWords: 0, target: 1000000, progress: 0, chapters: [] }

  const handleEnterBook = (book: BookProject) => {
    switchBook(book.id)
    const chList = book.volumes.flatMap((v) => v.chapters)
    const targetCh = chList.find((c) => c.id === book.activeChapterId) ?? chList[chList.length - 1]
    if (targetCh) {
      openChapterTab(targetCh.id, targetCh.number, targetCh.title)
    } else {
      openTab({ kind: 'world_bible' })
    }
  }

  const handleConfirmDelete = async (bookId: string) => {
    setDeletingId(bookId)
    try {
      await deleteBook(bookId)
    } finally {
      setDeletingId(null)
      setPendingDeleteId(null)
    }
  }

  return (
    <div id="bookshelf-home-view" className="min-h-0 flex-1 overflow-y-auto bg-paper-surface">
      <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        {/* 顶部品牌印章与主 CTA */}
        <section className="rounded-2xl border bg-card p-6 shadow-sm">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="space-y-2.5">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary font-serif text-xl font-bold text-primary-foreground shadow-sm">
                  墨
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="font-serif text-2xl font-bold tracking-tight text-foreground">
                      墨衡 · 长篇创作工作台
                    </h1>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      15维事实账本
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    长篇连载防崩架构 · 分层确定性门禁 · 旁路去 AI 味精修
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                id="bookshelf-cta-quick-start"
                size="lg"
                onClick={() => openTab({ kind: 'prewriting' })}
                className="h-11 gap-2 px-5 font-semibold shadow-sm"
              >
                <Zap className="h-4 w-4" />
                快速开篇（一句话 / 四模式立项）
              </Button>
              <Button
                id="bookshelf-cta-new-blank"
                variant="outline"
                size="lg"
                onClick={openBookSwitcher}
                className="h-11 gap-2 px-4"
              >
                <BookPlus className="h-4 w-4" />
                新建空白作品
              </Button>
            </div>
          </div>
        </section>

        {/* 我的书架网格 */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-primary" />
              <h2 className="font-serif text-base font-semibold text-foreground">我的书架</h2>
              <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground">
                {books.length} 部作品
              </span>
            </div>
            <button
              type="button"
              onClick={openBookSwitcher}
              className="text-xs text-muted-foreground transition-colors hover:text-primary"
            >
              管理全部作品 →
            </button>
          </div>

          {books.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-card/60 p-10 text-center">
              <Sparkles className="mx-auto h-7 w-7 text-primary/70" />
              <p className="mt-2 text-sm font-medium text-foreground">书架还是空的</p>
              <p className="mt-1 text-xs text-muted-foreground">
                点击「快速开篇」用一句话生成蓝图，或点击「新建空白作品」直接开写。
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {books.map((book) => {
                const isActive = book.id === activeBookId
                const stats = getBookStats(book)
                const isConfirming = pendingDeleteId === book.id
                return (
                  <article
                    key={book.id}
                    id={`bookshelf-card-${book.id}`}
                    className={cn(
                      'group flex flex-col justify-between rounded-xl border bg-card p-4 transition-all hover:shadow-md',
                      isActive
                        ? 'border-primary/60 ring-1 ring-primary/25'
                        : 'border-border hover:border-primary/40'
                    )}
                  >
                    <div>
                      <div className="flex items-start gap-3">
                        {/* 竖版书封徽章 */}
                        <div
                          className={cn(
                            'flex h-20 w-14 shrink-0 flex-col items-center justify-center rounded-md border px-1 text-center font-serif shadow-sm',
                            isActive
                              ? 'border-primary/40 bg-primary text-primary-foreground'
                              : 'border-border bg-muted text-foreground'
                          )}
                        >
                          <span className="line-clamp-3 text-[11px] font-semibold leading-tight">
                            {book.worldBible.title.slice(0, 6)}
                          </span>
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="truncate font-serif text-sm font-bold text-foreground">
                              {book.worldBible.title}
                            </h3>
                            {isActive && (
                              <Badge variant="amber" className="shrink-0 text-[9.5px]">
                                当前编辑
                              </Badge>
                            )}
                          </div>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {book.worldBible.genre}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10.5px] text-muted-foreground">
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono">
                              {stats.chapterCount} 章
                            </span>
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono">
                              {(stats.totalWords / 10000).toFixed(2)} 万字
                            </span>
                            <span className="inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.5 font-mono">
                              <ShieldCheck className="h-3 w-3 text-teal-700" />
                              {book.worldBible.hardConstraints.length} 条硬约束
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* 目标字数进度条 */}
                      <div className="mt-3 space-y-1">
                        <div className="flex items-center justify-between text-[10.5px] text-muted-foreground">
                          <span>目标进度</span>
                          <span className="font-mono">
                            {stats.progress}% / {(stats.target / 10000).toFixed(0)}万字
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary transition-all"
                            style={{ width: `${Math.max(2, stats.progress)}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t pt-3">
                      {isConfirming ? (
                        <div className="flex w-full items-center justify-between gap-2 text-[11px]">
                          <span className="text-destructive">确认删除此作品？</span>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-[10.5px]"
                              onClick={() => setPendingDeleteId(null)}
                            >
                              取消
                            </Button>
                            <Button
                              type="button"
                              variant="default"
                              size="sm"
                              disabled={deletingId === book.id}
                              className="h-6 bg-destructive px-2 text-[10.5px] text-destructive-foreground hover:bg-destructive/90"
                              onClick={() => void handleConfirmDelete(book.id)}
                            >
                              {deletingId === book.id ? '删除中…' : '确认删除'}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(book.id)}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                            title="删除作品"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            删除
                          </button>
                          <Button
                            type="button"
                            variant={isActive ? 'default' : 'outline'}
                            size="sm"
                            onClick={() => handleEnterBook(book)}
                            className="h-7 gap-1 px-3 text-xs"
                          >
                            <PenLine className="h-3 w-3" />
                            进入写作
                            <ArrowRight className="h-3 w-3" />
                          </Button>
                        </>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>

        {/* 当前作品概览 + 近期章节速览 */}
        {activeBook && (
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-5">
            <div className="rounded-xl border bg-card p-5 lg:col-span-2">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-sm font-semibold text-foreground">
                  当前作品概览
                </h2>
                <button
                  type="button"
                  onClick={() => openTab({ kind: 'world_bible' })}
                  className="text-[11px] text-primary hover:underline"
                >
                  编辑世界观圣经
                </button>
              </div>
              <div className="mt-3 space-y-2.5 text-xs">
                <div>
                  <div className="font-serif text-lg font-bold text-foreground">
                    《{worldBible.title}》
                  </div>
                  <p className="mt-1 line-clamp-3 text-[11.5px] leading-relaxed text-muted-foreground">
                    {worldBible.synopsis || '尚未填写核心剧情梗概，可在「世界观圣经」中补充。'}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="rounded-lg border bg-background/70 p-2.5">
                    <div className="text-[10.5px] text-muted-foreground">已写章节</div>
                    <div className="mt-0.5 font-mono text-base font-bold text-foreground">
                      {activeStats.chapterCount} 章
                    </div>
                  </div>
                  <div className="rounded-lg border bg-background/70 p-2.5">
                    <div className="text-[10.5px] text-muted-foreground">硬约束规则</div>
                    <div className="mt-0.5 font-mono text-base font-bold text-foreground">
                      {worldBible.hardConstraints.length} 条
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openTab({ kind: 'characters' })}
                    className="h-7 text-[11px]"
                  >
                    人物卡片
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openTab({ kind: 'foreshadowing' })}
                    className="h-7 text-[11px]"
                  >
                    伏笔看板
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openTab({ kind: 'style_lab' })}
                    className="h-7 text-[11px]"
                  >
                    风格实验室
                  </Button>
                </div>
              </div>
            </div>

            <div className="rounded-xl border bg-card p-5 lg:col-span-3">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-sm font-semibold text-foreground">
                  近期章节速览
                </h2>
                <span className="font-mono text-[10.5px] text-muted-foreground">
                  点击直接打开编辑页签
                </span>
              </div>

              {recentChapters.length === 0 ? (
                <div className="mt-4 rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                  暂无章节，进入写作后可在左侧目录树点击「新章」创建。
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {recentChapters.map((ch) => (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => openChapterTab(ch.id, ch.number, ch.title)}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/80 bg-background/60 px-3 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-muted/60"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-foreground">
                            第{ch.number}章 · {ch.title}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {ch.word_count.toLocaleString()} 字 · v{ch.version}
                          </div>
                        </div>
                      </div>
                      <Badge
                        variant={ch.status === 'published' ? 'teal' : 'outline'}
                        className="shrink-0 text-[9.5px]"
                      >
                        {ch.status === 'published' ? '已发布' : '写作中'}
                      </Badge>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
