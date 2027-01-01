import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Sparkles,
  Wand2,
} from 'lucide-react'
import { runBatchAuditApi } from '@/api/batchAudit'
import { useStudioStore } from '@/store/useStudioStore'
import {
  ApiConflictError,
  IS_MOCK_MODE,
  patchChapter,
} from '@/services/workflowClient'
import type { ChapterItem } from '@/types/studio'

interface PolishParagraphDiff {
  index: number
  original: string
  revised: string
  changed: boolean
  adopted: boolean
}

function splitParagraphs(text: string): string[] {
  return text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
}

function buildParagraphDiffs(originalText: string, revisedText: string): PolishParagraphDiff[] {
  const origParas = splitParagraphs(originalText)
  const revParas = splitParagraphs(revisedText)
  const maxLen = Math.max(origParas.length, revParas.length)
  const rows: PolishParagraphDiff[] = []
  for (let i = 0; i < maxLen; i += 1) {
    const orig = origParas[i] ?? ''
    const rev = revParas[i] ?? ''
    const changed = orig !== rev
    rows.push({
      index: i,
      original: orig,
      revised: rev,
      changed,
      adopted: changed,
    })
  }
  return rows
}

function findActiveChapter(
  volumes: ReturnType<typeof useStudioStore.getState>['volumes'],
  activeChapterId: string
): ChapterItem | undefined {
  for (const vol of volumes) {
    const found = vol.chapters.find((c) => c.id === activeChapterId)
    if (found) return found
  }
  return volumes[0]?.chapters[0]
}

export function ChapterPolishView() {
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const books = useStudioStore((s) => s.books)
  const volumes = useStudioStore((s) => s.volumes)
  const activeChapterId = useStudioStore((s) => s.activeChapterId)
  const chapterModelProfileId = useStudioStore((s) => s.chapterModelProfileId)
  const styleRewriteActiveChapter = useStudioStore((s) => s.styleRewriteActiveChapter)
  const updateChapterContent = useStudioStore((s) => s.updateChapterContent)
  const reconcileFactSnapshot = useStudioStore((s) => s.reconcileFactSnapshot)
  const showToast = useStudioStore((s) => s.showToast)

  const activeBook = useMemo(
    () => books.find((b) => b.id === activeBookId),
    [books, activeBookId]
  )
  const activeChapter = useMemo(
    () => findActiveChapter(volumes, activeChapterId),
    [volumes, activeChapterId]
  )

  const [mode, setMode] = useState<'deslop_rewrite' | 'style_rewrite' | null>(null)
  const [isGenerating, setIsGenerating] = useState(false)
  const [isApplying, setIsApplying] = useState(false)
  const [diffs, setDiffs] = useState<PolishParagraphDiff[]>([])
  const [statusNote, setStatusNote] = useState<string>('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const changedCount = useMemo(() => diffs.filter((d) => d.changed).length, [diffs])
  const adoptedCount = useMemo(
    () => diffs.filter((d) => d.changed && d.adopted).length,
    [diffs]
  )

  const handleRunDeslopPolish = async () => {
    if (!activeChapter || !activeBookId) return
    if (!activeChapter.content.trim()) {
      showToast('当前章节正文为空，无法执行精修', 'warning')
      return
    }
    setIsGenerating(true)
    setMode('deslop_rewrite')
    setErrorMsg(null)
    setStatusNote('')
    try {
      const res = await runBatchAuditApi(
        activeBookId,
        {
          chapter_ids: [activeChapter.id],
          mode: 'deslop_rewrite',
          model_profile_id: chapterModelProfileId,
          normalize_format: true,
        },
        {
          bookTitle: activeBook?.worldBible.title || '当前作品',
          chapters: [activeChapter],
        }
      )
      const target = res.chapters[0]
      if (!target) {
        setErrorMsg('未返回本章精修结果，请稍后重试。')
        return
      }
      const nextDiffs = buildParagraphDiffs(activeChapter.content, target.revised_content)
      setDiffs(nextDiffs)
      const hitsChanged = nextDiffs.filter((d) => d.changed).length
      setStatusNote(
        hitsChanged > 0
          ? `已完成去 AI 味深度精修预览，共发现 ${hitsChanged} 处可优化段落。`
          : '本章表达已较为干净，暂未检测到需要改写的段落。'
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : '精修请求失败'
      setErrorMsg(msg)
      showToast(msg, 'warning')
    } finally {
      setIsGenerating(false)
    }
  }

  const handleRunStyleRewrite = async () => {
    if (!activeChapter) return
    if (!activeChapter.content.trim()) {
      showToast('当前章节正文为空，无法执行契约文风重写', 'warning')
      return
    }
    const beforeContent = activeChapter.content
    setIsGenerating(true)
    setMode('style_rewrite')
    setErrorMsg(null)
    setStatusNote('')
    try {
      await styleRewriteActiveChapter()
      const latestChapter = findActiveChapter(
        useStudioStore.getState().volumes,
        activeChapter.id
      )
      const afterContent = latestChapter?.content ?? beforeContent
      const nextDiffs = buildParagraphDiffs(beforeContent, afterContent)
      setDiffs(nextDiffs)
      setStatusNote(
        afterContent !== beforeContent
          ? '契约文风重写已完成并同步到编辑器（已触发 15 维事实不变性校验）。'
          : '契约文风重写执行完成，未产生实质性文本差异。'
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : '契约文风重写失败'
      setErrorMsg(msg)
      showToast(msg, 'warning')
    } finally {
      setIsGenerating(false)
    }
  }

  const toggleParagraph = (index: number) => {
    setDiffs((prev) =>
      prev.map((row) =>
        row.index === index && row.changed ? { ...row, adopted: !row.adopted } : row
      )
    )
  }

  const setAllChangedAdopted = (adopted: boolean) => {
    setDiffs((prev) =>
      prev.map((row) => (row.changed ? { ...row, adopted } : row))
    )
  }

  const handleApplySelected = async () => {
    if (!activeChapter || !activeBookId || adoptedCount === 0) return
    const nextContent = diffs
      .map((row) => (row.changed && row.adopted ? row.revised : row.original))
      .filter((p) => p.length > 0)
      .join('\n\n')

    if (!nextContent.trim()) return

    setIsApplying(true)
    setErrorMsg(null)
    try {
      const nextWordCount = nextContent.replace(/\s+/g, '').length
      if (!IS_MOCK_MODE) {
        const res = await patchChapter(
          activeBookId,
          activeChapter.number,
          { content: nextContent },
          activeChapter.version
        )
        updateChapterContent(activeChapter.id, nextContent, res.word_count ?? nextWordCount)
        if (res.downstream_marked_dirty) {
          showToast(
            `已写回第 ${activeChapter.number} 章（v${res.version}），并已标记后续 ${res.downstream_dirty_count ?? 0} 章快照待校对。`,
            'warning'
          )
        } else {
          showToast(`已应用 ${adoptedCount} 段精修并保存至第 ${activeChapter.number} 章`, 'success')
        }
      } else {
        updateChapterContent(activeChapter.id, nextContent, nextWordCount)
        if (activeChapter.status === 'published') {
          showToast(
            `Mock 模式已写回已发布章节第 ${activeChapter.number} 章（建议随后在「故事状态」中校对快照）`,
            'warning'
          )
        } else {
          showToast(`已应用 ${adoptedCount} 段精修并同步至编辑器`, 'success')
        }
      }
      setStatusNote(`已成功应用 ${adoptedCount} 段精修建议。`)
      setDiffs([])
    } catch (err) {
      if (err instanceof ApiConflictError) {
        const msg = '检测到章节版本冲突 (HTTP 409)，请先刷新章节后重试。'
        setErrorMsg(msg)
        showToast(msg, 'warning')
      } else {
        const msg = err instanceof Error ? err.message : '写回章节失败'
        setErrorMsg(msg)
        showToast(msg, 'warning')
      }
    } finally {
      setIsApplying(false)
    }
  }

  if (!activeChapter) {
    return (
      <div className="flex h-full items-center justify-center bg-background p-8 text-sm text-muted-foreground">
        暂无选中章节，请先在目录树中选择或创建一章。
      </div>
    )
  }

  const isPublished = activeChapter.status === 'published'

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background text-foreground">
      {/* Header */}
      <div className="border-b border-border bg-card px-6 py-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              <h1 className="text-base font-semibold tracking-tight">
                精修当前章节 · 第 {activeChapter.number} 章 {activeChapter.title}
              </h1>
              <span className="rounded-md border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground">
                v{activeChapter.version}
              </span>
              <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                {activeChapter.word_count} 字
              </span>
              <span
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                  isPublished
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {isPublished ? '已发布历史章' : '草稿编辑中'}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              提供双栏段落对照精修，支持逐段勾选「采纳 / 保留原文」，写回时严格携带乐观锁版本号校验。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isGenerating}
              onClick={handleRunDeslopPolish}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground shadow-sm transition hover:opacity-90 disabled:opacity-50"
            >
              {isGenerating && mode === 'deslop_rewrite' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wand2 className="h-3.5 w-3.5" />
              )}
              去 AI 味深度精修
            </button>
            <button
              type="button"
              disabled={isGenerating}
              onClick={handleRunStyleRewrite}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary px-3.5 py-2 text-xs font-medium text-secondary-foreground transition hover:bg-muted disabled:opacity-50"
            >
              {isGenerating && mode === 'style_rewrite' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              契约文风重写
            </button>
          </div>
        </div>

        {isPublished && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>
                当前为已发布历史章，应用精修写回后将自动把后续章节快照标记为{' '}
                <code className="font-mono font-semibold">is_dirty=true</code>，以触发一致性保护。
              </span>
            </div>
            <button
              type="button"
              onClick={reconcileFactSnapshot}
              className="shrink-0 rounded border border-amber-500/40 px-2 py-0.5 text-[11px] hover:bg-amber-500/15"
            >
              校对快照
            </button>
          </div>
        )}

        {statusNote && (
          <div className="mt-3 flex items-center gap-2 rounded-md border border-border bg-muted/60 px-3 py-2 text-xs text-foreground">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span>{statusNote}</span>
          </div>
        )}

        {errorMsg && (
          <div className="mt-3 flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Main diff body */}
      <div className="flex-1 overflow-y-auto px-6 py-4">
        {diffs.length === 0 ? (
          <div className="flex h-full min-h-[280px] flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 p-10 text-center">
            <Wand2 className="mb-3 h-8 w-8 text-muted-foreground/60" />
            <p className="text-sm font-medium text-foreground">尚未生成精修对照预览</p>
            <p className="mt-1 max-w-md text-xs text-muted-foreground">
              点击上方「去 AI 味深度精修」获取逐段改写建议（先预览再应用），或点击「契约文风重写」直接按 15 维事实不变性护栏对齐本书语感。
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                共 {diffs.length} 段，其中{' '}
                <strong className="text-foreground">{changedCount}</strong> 段存在建议改写
              </span>
              {changedCount > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAllChangedAdopted(true)}
                    className="rounded border border-border bg-card px-2 py-1 hover:bg-muted"
                  >
                    全部采纳
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllChangedAdopted(false)}
                    className="rounded border border-border bg-card px-2 py-1 hover:bg-muted"
                  >
                    全部保留原文
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3">
              {diffs.map((row) => (
                <div
                  key={row.index}
                  className={`rounded-lg border transition ${
                    row.changed
                      ? row.adopted
                        ? 'border-primary/50 bg-card shadow-sm'
                        : 'border-border bg-card/70'
                      : 'border-border/60 bg-muted/20'
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-border/60 px-3 py-1.5 text-[11px]">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <span className="font-mono">P{row.index + 1}</span>
                      {row.changed ? (
                        <span className="rounded bg-primary/10 px-1.5 py-0.5 font-medium text-primary">
                          建议优化
                        </span>
                      ) : (
                        <span className="rounded bg-muted px-1.5 py-0.5">无改动</span>
                      )}
                    </div>
                    {row.changed && (
                      <button
                        type="button"
                        onClick={() => toggleParagraph(row.index)}
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition ${
                          row.adopted
                            ? 'bg-primary text-primary-foreground'
                            : 'border border-border bg-secondary text-secondary-foreground hover:bg-muted'
                        }`}
                      >
                        {row.adopted ? (
                          <>
                            <Check className="h-3 w-3" />
                            采纳精修
                          </>
                        ) : (
                          <>
                            <RotateCcw className="h-3 w-3" />
                            保留原文
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 divide-y divide-border/60 md:grid-cols-2 md:divide-x md:divide-y-0">
                    <div className="p-3">
                      <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        原段落
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                        {row.original || '（空段落）'}
                      </p>
                    </div>
                    <div
                      className={`p-3 ${
                        row.changed && row.adopted ? 'bg-primary/5' : ''
                      }`}
                    >
                      <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        精修建议
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                        {row.revised || '（删除该段）'}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Footer sticky action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-6 py-3">
        <div className="text-xs text-muted-foreground">
          {mode === 'style_rewrite' ? (
            <span>契约文风重写已在服务端直接校验并落盘；如后续有手动微调可再次运行。</span>
          ) : (
            <span>
              已勾选采纳 <strong className="text-foreground">{adoptedCount}</strong> /{' '}
              {changedCount} 处修改段落
            </span>
          )}
        </div>
        <button
          type="button"
          disabled={isApplying || adoptedCount === 0 || mode === 'style_rewrite'}
          onClick={handleApplySelected}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-xs font-medium text-primary-foreground shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {isApplying ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
          应用所选精修写回本章
        </button>
      </div>
    </div>
  )
}
