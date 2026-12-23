import { useEffect, useState } from 'react'
import {
  AlertCircle,
  BookMarked,
  Check,
  Copy,
  Loader2,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  generateTitleBlurbApi,
  IS_MOCK_MODE,
  type BlurbVariant,
  type TitleBlurbGenerateResponse,
  type TitleBlurbItem,
} from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

function buildMockTitleBlurbResponse(params: {
  bookId: string
  bookTitle: string
  genre: string
  premise: string
  useBookContext: boolean
  synopsis: string
  chaptersCount: number
  constraintsCount: number
}): TitleBlurbGenerateResponse {
  const coreGenre = (params.genre.split('·')[0] || params.genre).trim() || '长篇'
  const seed = params.premise.trim() || params.synopsis.trim() || params.bookTitle
  const shortTag = seed.replace(/[，。；：！？、“”"'《》【】()\s]/g, '').slice(0, 8) || params.bookTitle

  const titles: TitleBlurbItem[] = [
    { title: `开局${shortTag}，全城跪求我别动手`, style: '短钩子', hook: '强开局冲突 + 即时反馈悬念' },
    { title: `别惹那个${coreGenre}人，他连底牌都没翻`, style: '短钩子', hook: '短句留白，强化主角神秘感' },
    { title: '这一局，我从第1章就看穿了终局', style: '短钩子', hook: '信息差先知钩子，直击追读欲' },
    { title: '你们当他是弃子，他却把规则全改了', style: '反差', hook: '底层身份与破局掌控力的强反差' },
    { title: '人人都说此路绝境，我偏在这里封神', style: '反差', hook: '绝境预期与逆势崛起的反差张力' },
    { title: '表面最守规矩的人，掀桌时最狠', style: '反差', hook: '人设表里不一，记忆点鲜明' },
    { title: `${params.bookTitle}：我有一本账，专收天下恶果`, style: '爽点', hook: '借用书名核心意象，凸显清算爽感' },
    { title: `从零开始横推${coreGenre}，我只讲因果不讲情面`, style: '爽点', hook: '干净利落的升级与打脸预期' },
    { title: '退路断尽那天，我的金手指终于到账了', style: '爽点', hook: '绝处逢生 + 破局回报直给' },
    { title: '步步算计到绝巅：这一次换我执棋', style: '爽点', hook: '智斗翻盘与格局跃迁双重爽点' },
  ]

  const blurbs: BlurbVariant[] = [
    {
      key: 'fanqie',
      label: '番茄强情绪快节奏版',
      content: `【${coreGenre}·强节奏·反杀爽文】\n${seed.slice(0, 140)}\n所有人都以为他必死无疑，没人知道他早就看穿了局中死穴。第一波打脸来得比谁都快，欠他的连本带利讨回来，想踩他的统统反噬！不圣母、不拖沓，点开第一章直接停不下来！`,
    },
    {
      key: 'qidian',
      label: '起点稳重格局版',
      content: `${seed.slice(0, 160)}\n在这盘横跨势力与人心的棋局里，主角既非天命宠儿，也无无代价的捷径，只能凭一手筹谋与隐忍，从微末处一点点撕开秩序的裂口。且看他如何借势而起，在风云变幻的${params.genre}格局中走出自己的大道。`,
    },
    {
      key: 'general',
      label: '通用钩子版',
      content: `如果重来一次，你会顺着规矩苟活，还是亲手掀翻棋盘？\n${seed.slice(0, 140)}\n悬念层层加码，反转紧扣人心——当所有人都以为胜券在握时，真正的底牌才刚刚翻开。`,
    },
  ]

  const sourceMode =
    params.premise.trim() && params.useBookContext
      ? 'mixed'
      : params.premise.trim()
        ? 'custom'
        : 'book_context'

  return {
    book_id: params.bookId,
    source_mode: sourceMode,
    context_used: {
      used_book_context: params.useBookContext || !params.premise.trim(),
      has_premise: Boolean(params.premise.trim()),
      genre: params.genre,
      chapters_count: params.useBookContext ? Math.min(3, params.chaptersCount) : 0,
      constraints_count: params.useBookContext ? params.constraintsCount : 0,
    },
    titles,
    blurbs,
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fallback below
  }
  try {
    const el = document.createElement('textarea')
    el.value = text
    el.style.position = 'fixed'
    el.style.opacity = '0'
    document.body.appendChild(el)
    el.focus()
    el.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(el)
    return ok
  } catch {
    return false
  }
}

function getStyleBadgeVariant(style: string): 'amber' | 'teal' | 'outline' {
  if (style === '短钩子') return 'teal'
  if (style === '反差') return 'amber'
  return 'outline'
}

export function TitleBlurbModal() {
  const isOpen = useStudioStore((s) => s.isTitleBlurbOpen)
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const worldBible = useStudioStore((s) => s.worldBible)
  const volumes = useStudioStore((s) => s.volumes)
  const closeModal = useStudioStore((s) => s.closeTitleBlurb)
  const showToast = useStudioStore((s) => s.showToast)

  const [premise, setPremise] = useState('')
  const [genre, setGenre] = useState(worldBible.genre)
  const [useBookContext, setUseBookContext] = useState(true)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<TitleBlurbGenerateResponse | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const chaptersCount = volumes.reduce((sum, v) => sum + v.chapters.length, 0)

  useEffect(() => {
    if (isOpen) {
      setGenre(worldBible.genre)
      setError(null)
      setCopiedKey(null)
    }
  }, [isOpen, worldBible.genre])

  if (!isOpen) return null

  const handleCopy = async (key: string, text: string, label: string) => {
    const ok = await copyTextToClipboard(text)
    if (ok) {
      setCopiedKey(key)
      showToast(`已复制${label}`, 'success')
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev))
      }, 1800)
    } else {
      showToast('复制失败，请手动选中复制', 'warning')
    }
  }

  const handleGenerate = async () => {
    if (!activeBookId) {
      setError('请先选择或创建一部作品。')
      return
    }
    setIsLoading(true)
    setError(null)
    try {
      if (IS_MOCK_MODE) {
        await new Promise((r) => window.setTimeout(r, 320))
        const mockRes = buildMockTitleBlurbResponse({
          bookId: activeBookId,
          bookTitle: worldBible.title,
          genre: genre.trim() || worldBible.genre,
          premise,
          useBookContext,
          synopsis: worldBible.synopsis,
          chaptersCount,
          constraintsCount: worldBible.hardConstraints.length,
        })
        setResult(mockRes)
      } else {
        const res = await generateTitleBlurbApi(activeBookId, {
          premise: premise.trim(),
          use_book_context: useBookContext,
          genre: genre.trim(),
        })
        setResult(res)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成失败，请稍后重试')
    } finally {
      setIsLoading(false)
    }
  }

  const sourceLabel =
    result?.source_mode === 'custom'
      ? '仅使用自定义梗概/卖点'
      : result?.source_mode === 'mixed'
        ? '自定义卖点 + 书籍上下文'
        : '自动读取当前书世界观与前 3 章摘要'

  return (
    <div
      id="title-blurb-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="title-blurb-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-[2px]"
      onClick={closeModal}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-[820px] flex-col overflow-hidden rounded-xl border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b px-5 py-3.5">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-stone-900 text-amber-300">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="title-blurb-modal-title"
                className="text-sm font-semibold text-stone-900"
              >
                商业书名 + 简介生成器
              </h2>
              <p className="text-[11px] text-muted-foreground">
                一次产出 10 个商业向书名（短钩子 / 反差 / 爽点）与 3 版平台简介，支持单项一键复制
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

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Input controls */}
          <div className="rounded-lg border border-border/80 bg-background/60 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="tb-premise-input"
                className="text-xs font-medium text-stone-800"
              >
                核心梗概 / 卖点（留空自动读取《{worldBible.title}》世界观与前 3 章摘要）
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-stone-700">
                <input
                  id="tb-use-book-context"
                  type="checkbox"
                  checked={useBookContext}
                  onChange={(e) => setUseBookContext(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-input accent-stone-900"
                />
                自动结合当前书世界观与前 3 章
              </label>
            </div>

            <textarea
              id="tb-premise-input"
              value={premise}
              onChange={(e) => setPremise(e.target.value)}
              rows={3}
              placeholder="例如：落魄账房重生回灭门前三天，觉醒因果账簿，每次清算恶人都要先预支自身阳寿……（可选）"
              className="w-full resize-none rounded-md border border-input bg-card p-2.5 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-ring/40"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-[220px] flex-1 items-center gap-2">
                <span className="shrink-0 text-[11px] text-muted-foreground">题材标签</span>
                <input
                  id="tb-genre-input"
                  type="text"
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  placeholder="如：玄幻仙侠 · 权谋"
                  className="h-8 flex-1 rounded-md border border-input bg-card px-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>

              <Button
                id="btn-generate-title-blurb"
                type="button"
                onClick={() => void handleGenerate()}
                disabled={isLoading || !activeBookId}
              >
                {isLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5" />
                )}
                {isLoading ? '正在生成…' : result ? '重新生成' : '一键生成'}
              </Button>
            </div>

            {error && (
              <div className="flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>

          {/* Empty state */}
          {!result && !isLoading && (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-10 text-center">
              <BookMarked className="mb-2 h-6 w-6 text-stone-400" />
              <p className="text-xs font-medium text-stone-700">
                点击「一键生成」，立即获取投放级书名与简介方案
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                当前将读取：《{worldBible.title}》 · 硬约束 {worldBible.hardConstraints.length} 条 · 已载入 {chaptersCount} 章
              </p>
            </div>
          )}

          {/* Results */}
          {result && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <Badge variant="outline" className="text-[10px]">
                  来源：{sourceLabel}
                </Badge>
                {typeof result.context_used?.chapters_count === 'number' &&
                  result.context_used.chapters_count > 0 && (
                    <span>参考前 {result.context_used.chapters_count} 章摘要</span>
                  )}
                {typeof result.context_used?.constraints_count === 'number' &&
                  result.context_used.constraints_count > 0 && (
                    <span>参考 {result.context_used.constraints_count} 条世界观硬约束</span>
                  )}
              </div>

              {/* 10 Titles */}
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-stone-900">
                    商业向书名推荐（{result.titles.length} 个）
                  </h3>
                  <span className="text-[10.5px] text-muted-foreground">
                    覆盖短钩子 / 反差 / 爽点型
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {result.titles.map((item, idx) => {
                    const copyId = `title-${idx}`
                    const isCopied = copiedKey === copyId
                    return (
                      <div
                        key={copyId}
                        className="flex items-start justify-between gap-2 rounded-lg border bg-background/70 p-2.5 transition-colors hover:border-stone-400"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <Badge
                              variant={getStyleBadgeVariant(item.style)}
                              className="px-1.5 py-0 text-[10px]"
                            >
                              {item.style}
                            </Badge>
                          </div>
                          <p className="mt-1 font-serif text-[13px] font-medium leading-snug text-stone-900">
                            《{item.title}》
                          </p>
                          {item.hook && (
                            <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                              {item.hook}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          id={`btn-copy-${copyId}`}
                          onClick={() =>
                            void handleCopy(copyId, item.title, `书名《${item.title}》`)
                          }
                          className={cn(
                            'inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-medium transition-colors',
                            isCopied
                              ? 'border-teal-300 bg-teal-50 text-teal-800'
                              : 'border-border bg-card text-stone-700 hover:bg-muted'
                          )}
                          title="复制此书名"
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3 w-3" />
                              已复制
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              复制
                            </>
                          )}
                        </button>
                      </div>
                    )
                  })}
                </div>
              </section>

              {/* 3 Blurbs */}
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-stone-900">
                    三版平台简介（{result.blurbs.length} 版）
                  </h3>
                  <span className="text-[10.5px] text-muted-foreground">
                    番茄强情绪 / 起点稳重 / 通用钩子
                  </span>
                </div>
                <div className="space-y-2.5">
                  {result.blurbs.map((blurb) => {
                    const copyId = `blurb-${blurb.key}`
                    const isCopied = copiedKey === copyId
                    return (
                      <div
                        key={blurb.key}
                        className="rounded-lg border bg-background/70 p-3"
                      >
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Badge
                              variant={
                                blurb.key === 'fanqie'
                                  ? 'amber'
                                  : blurb.key === 'qidian'
                                    ? 'teal'
                                    : 'outline'
                              }
                              className="text-[10px]"
                            >
                              {blurb.label}
                            </Badge>
                            <span className="font-mono text-[10px] text-muted-foreground">
                              {blurb.content.replace(/\s+/g, '').length} 字
                            </span>
                          </div>
                          <button
                            type="button"
                            id={`btn-copy-${copyId}`}
                            onClick={() =>
                              void handleCopy(copyId, blurb.content, `「${blurb.label}」`)
                            }
                            className={cn(
                              'inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-medium transition-colors',
                              isCopied
                                ? 'border-teal-300 bg-teal-50 text-teal-800'
                                : 'border-border bg-card text-stone-700 hover:bg-muted'
                            )}
                            title="复制此版简介"
                          >
                            {isCopied ? (
                              <>
                                <Check className="h-3 w-3" />
                                已复制
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                复制
                              </>
                            )}
                          </button>
                        </div>
                        <p className="whitespace-pre-line text-xs leading-relaxed text-stone-800">
                          {blurb.content}
                        </p>
                      </div>
                    )
                  })}
                </div>
              </section>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between border-t bg-muted/30 px-5 py-3">
          <span className="text-[11px] text-muted-foreground">
            {IS_MOCK_MODE ? '当前为 Mock 演示模式，切换 LIVE 后将调用已配置模型生成' : '结果不落库，点击「复制」即可粘贴到平台发布页或世界观圣经'}
          </span>
          <Button variant="outline" size="sm" onClick={closeModal}>
            关闭
          </Button>
        </div>
      </div>
    </div>
  )
}
