import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  BookOpen,
  ClipboardPaste,
  Flame,
  Radar,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import {
  listRemixCandidates,
  type RemixCandidate,
  type RemixSourceType,
} from '@/api/prewriting'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface PickedRemixSource {
  candidate_id: string
  type: 'kit' | 'inline'
  source_type: RemixSourceType | 'paste'
  kit_id?: string
  title: string
  genre: string
  tags: string[]
  summary: string
  heat_label?: string | null
  board_label?: string | null
  has_style_fingerprint: boolean
}

interface RemixSourcePickerProps {
  open: boolean
  onClose: () => void
  excludedCandidateIds: string[]
  onSelect: (picked: PickedRemixSource) => void
}

type PickerTab = RemixSourceType | 'paste'

export function RemixSourcePicker({
  open,
  onClose,
  excludedCandidateIds,
  onSelect,
}: RemixSourcePickerProps) {
  const [tab, setTab] = useState<PickerTab>('deconstruct')
  const [query, setQuery] = useState('')
  const [selectedTag, setSelectedTag] = useState('')
  const [loading, setLoading] = useState(false)
  const [candidates, setCandidates] = useState<RemixCandidate[]>([])

  // 临时粘贴表单
  const [pasteTitle, setPasteTitle] = useState('')
  const [pasteGenre, setPasteGenre] = useState('')
  const [pasteTags, setPasteTags] = useState('')
  const [pasteSummary, setPasteSummary] = useState('')

  const excludedSet = useMemo(() => new Set(excludedCandidateIds), [excludedCandidateIds])

  const loadCandidates = async () => {
    setLoading(true)
    try {
      const rows = await listRemixCandidates({ limit: 120 })
      setCandidates(rows)
    } catch {
      setCandidates([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open) {
      void loadCandidates()
    }
  }, [open])

  const tabCounts = useMemo(() => {
    const counts = { deconstruct: 0, rank_item: 0, blueprint: 0 }
    for (const c of candidates) {
      counts[c.source_type] += 1
    }
    return counts
  }, [candidates])

  const availableTags = useMemo(() => {
    if (tab === 'paste') return []
    const tagSet = new Set<string>()
    for (const c of candidates) {
      if (c.source_type !== tab) continue
      if (c.genre) tagSet.add(c.genre)
      for (const t of c.tags) tagSet.add(t)
    }
    return Array.from(tagSet).slice(0, 14)
  }, [candidates, tab])

  const filteredCandidates = useMemo(() => {
    if (tab === 'paste') return []
    const q = query.trim().toLowerCase()
    const tNorm = selectedTag.trim().toLowerCase()
    return candidates.filter((c) => {
      if (c.source_type !== tab) return false
      if (q) {
        const hay = `${c.title} ${c.genre} ${c.summary} ${c.board_label ?? ''} ${c.tags.join(' ')}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      if (tNorm) {
        const matchTag =
          c.genre.toLowerCase().includes(tNorm) ||
          c.tags.some((t) => t.toLowerCase().includes(tNorm))
        if (!matchTag) return false
      }
      return true
    })
  }, [candidates, tab, query, selectedTag])

  if (!open) return null

  const handleConfirmCandidate = (cand: RemixCandidate) => {
    const isKitSource = cand.source_type === 'deconstruct' || cand.source_type === 'blueprint'
    onSelect({
      candidate_id: cand.candidate_id,
      type: isKitSource && cand.kit_id ? 'kit' : 'inline',
      source_type: cand.source_type,
      kit_id: isKitSource ? (cand.kit_id ?? undefined) : undefined,
      title: cand.title,
      genre: cand.genre || '网文热门赛道',
      tags: cand.tags,
      summary: cand.summary,
      heat_label: cand.heat_label,
      board_label: cand.board_label,
      has_style_fingerprint: cand.has_style_fingerprint,
    })
    onClose()
  }

  const handleConfirmPaste = () => {
    const cleanTitle = pasteTitle.trim()
    if (!cleanTitle) return
    const parsedTags = pasteTags
      .split(/[,，、/\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    onSelect({
      candidate_id: `paste_${Date.now()}`,
      type: 'inline',
      source_type: 'paste',
      title: cleanTitle,
      genre: pasteGenre.trim() || '自定义题材',
      tags: parsedTags.length > 0 ? parsedTags : ['自定义对标'],
      summary: pasteSummary.trim(),
      board_label: '临时粘贴样本',
      has_style_fingerprint: false,
    })
    setPasteTitle('')
    setPasteGenre('')
    setPasteTags('')
    setPasteSummary('')
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-stone-950/45 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="从对标库选择作品"
        className="flex h-full w-full max-w-xl flex-col border-l bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 抽屉顶栏 */}
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-stone-900">选择熔炉对标来源</h3>
            <p className="text-[11px] text-muted-foreground">
              直接选用工作区内的拆书档案、榜单样本或已有蓝图，亦可临时粘贴对标简介
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭对标选择器"
            className="rounded-md p-1 text-stone-500 hover:bg-muted hover:text-stone-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 4 来源页签 */}
        <div className="grid grid-cols-4 gap-1.5 border-b bg-muted/40 px-5 py-2.5">
          {[
            { id: 'deconstruct' as const, label: '拆书档案', count: tabCounts.deconstruct, Icon: BookOpen },
            { id: 'rank_item' as const, label: '榜单样本', count: tabCounts.rank_item, Icon: Radar },
            { id: 'blueprint' as const, label: '已有蓝图', count: tabCounts.blueprint, Icon: Sparkles },
            { id: 'paste' as const, label: '临时粘贴', count: null, Icon: ClipboardPaste },
          ].map(({ id, label, count, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id)
                setSelectedTag('')
              }}
              className={cn(
                'flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors',
                tab === id
                  ? 'bg-stone-900 text-stone-50 shadow-sm'
                  : 'bg-card text-stone-700 hover:bg-teal-50/70'
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
              {count !== null && (
                <span className="font-mono text-[10px] opacity-80">({count})</span>
              )}
            </button>
          ))}
        </div>

        {tab === 'paste' ? (
          <div className="flex-1 space-y-3 overflow-y-auto p-5">
            <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-3 text-[11px] leading-relaxed text-teal-900">
              无需先走单本拆书流程，可直接粘贴一本心仪作品的书名、卖点简介或前几章关键片段作为临时熔炉对标。
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-700">对标书名 *</label>
              <input
                type="text"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder="例如：诡秘之主 / 长生修仙：从给古尸修棺开始"
                className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-medium text-stone-700">所属赛道</label>
                <input
                  type="text"
                  value={pasteGenre}
                  onChange={(e) => setPasteGenre(e.target.value)}
                  placeholder="例如：民俗悬疑 / 科幻末世"
                  className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-stone-700">核心标签（逗号分隔）</label>
                <input
                  type="text"
                  value={pasteTags}
                  onChange={(e) => setPasteTags(e.target.value)}
                  placeholder="例如：信息差, 慢热反转, 规则博弈"
                  className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-stone-900"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-700">简介 / 核心卖点 / 样章摘录</label>
              <textarea
                rows={7}
                value={pasteSummary}
                onChange={(e) => setPasteSummary(e.target.value)}
                placeholder="粘贴该书简介、金手指设定或开篇冲突片段，熔炉将据此提取对应元素的叙事基因..."
                className="mt-1 w-full rounded-md border border-input bg-background p-2.5 text-xs leading-relaxed text-stone-800"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={onClose}>
                取消
              </Button>
              <Button
                variant="teal"
                size="sm"
                disabled={!pasteTitle.trim()}
                onClick={handleConfirmPaste}
              >
                填入当前熔炉槽位
              </Button>
            </div>
          </div>
        ) : (
          <>
            {/* 搜索与标签筛选 */}
            <div className="space-y-2 border-b px-5 py-3">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="按书名、标签、简介关键词搜索..."
                    className="w-full rounded-md border border-input bg-background py-1.5 pl-8 pr-3 text-xs text-stone-900"
                  />
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void loadCandidates()}
                  disabled={loading}
                  className="h-8 px-2 text-xs"
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
                </Button>
              </div>
              {availableTags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setSelectedTag('')}
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors',
                      !selectedTag
                        ? 'bg-teal-700 text-white'
                        : 'bg-muted text-stone-600 hover:bg-teal-50'
                    )}
                  >
                    全部标签
                  </button>
                  {availableTags.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setSelectedTag((prev) => (prev === t ? '' : t))}
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors',
                        selectedTag === t
                          ? 'bg-teal-700 text-white'
                          : 'bg-muted text-stone-600 hover:bg-teal-50'
                      )}
                    >
                      #{t}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 候选卡片列表 */}
            <div className="flex-1 space-y-2 overflow-y-auto p-5">
              {loading ? (
                <div className="py-12 text-center text-xs text-muted-foreground">正在加载工作区对标库…</div>
              ) : filteredCandidates.length === 0 ? (
                <div className="rounded-xl border border-dashed p-8 text-center text-xs text-muted-foreground">
                  <p>当前分类下暂无匹配的候选作品。</p>
                  <p className="mt-1 text-[11px]">
                    可先在「选题雷达」扫榜或「单本爆款拆书」沉淀档案，或切换到「临时粘贴」直接录入。
                  </p>
                </div>
              ) : (
                filteredCandidates.map((cand) => {
                  const alreadyPicked = excludedSet.has(cand.candidate_id)
                  return (
                    <button
                      key={cand.candidate_id}
                      type="button"
                      disabled={alreadyPicked}
                      onClick={() => handleConfirmCandidate(cand)}
                      className={cn(
                        'w-full rounded-xl border p-3 text-left transition-all',
                        alreadyPicked
                          ? 'cursor-not-allowed border-border/60 bg-muted/40 opacity-55'
                          : 'border-border bg-background/70 hover:border-teal-500 hover:bg-teal-50/40 hover:shadow-sm'
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-serif text-xs font-bold text-stone-900">
                              《{cand.title}》
                            </span>
                            {cand.genre && (
                              <Badge variant="outline" className="text-[9.5px]">
                                {cand.genre}
                              </Badge>
                            )}
                            {cand.has_style_fingerprint && (
                              <Badge variant="teal" className="gap-0.5 text-[9.5px]">
                                <Activity className="h-2.5 w-2.5" />
                                含风格指纹
                              </Badge>
                            )}
                            {cand.heat_label && (
                              <Badge variant="amber" className="gap-0.5 font-mono text-[9.5px]">
                                <Flame className="h-2.5 w-2.5" />
                                {cand.heat_label}
                              </Badge>
                            )}
                          </div>
                          {cand.board_label && (
                            <div className="mt-0.5 text-[10px] text-muted-foreground">
                              来源：{cand.board_label} {cand.captured_at ? `· ${cand.captured_at}` : ''}
                            </div>
                          )}
                        </div>
                        {alreadyPicked && (
                          <Badge variant="muted" className="shrink-0 text-[9.5px]">
                            已在其他槽位
                          </Badge>
                        )}
                      </div>
                      {cand.summary && (
                        <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-stone-600">
                          {cand.summary}
                        </p>
                      )}
                      {cand.tags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {cand.tags.slice(0, 5).map((tag) => (
                            <span
                              key={tag}
                              className="rounded bg-card px-1.5 py-0.5 text-[9.5px] text-stone-600 ring-1 ring-border"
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
          </>
        )}
      </div>
    </div>
  )
}
