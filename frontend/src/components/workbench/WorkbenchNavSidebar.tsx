import { useMemo, useState } from 'react'
import {
  Activity,
  BarChart3,
  BookOpen,
  BookOpenCheck,
  Bookmark,
  ChevronDown,
  ChevronRight,
  Compass,
  Database,
  FileSearch,
  FolderKanban,
  GitFork,
  Home,
  LayoutList,
  ListTree,
  Palette,
  PenLine,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  Wand2,
  X,
  Zap,
} from 'lucide-react'
import { StateSnapshotPanel } from '@/components/left-sidebar/StateSnapshotPanel'
import { VolumeChapterTree } from '@/components/left-sidebar/VolumeChapterTree'
import { useStudioStore } from '@/store/useStudioStore'
import {
  type LeftRailMode,
  type WorkbenchTabKind,
  useWorkbenchStore,
} from '@/store/useWorkbenchStore'
import { cn } from '@/lib/utils'

interface NavItemDef {
  id: string
  label: string
  icon: typeof Home
  tabKind?: WorkbenchTabKind
  badge?: string
  highlight?: boolean
  action?: () => void
  isActive?: boolean
}

const RAIL_MODES: { id: LeftRailMode; label: string; icon: typeof Compass }[] = [
  { id: 'nav', label: '导航控制台', icon: Compass },
  { id: 'chapters', label: '卷章目录树', icon: ListTree },
  { id: 'search', label: '全书速搜', icon: Search },
  { id: 'snapshot', label: '15维事实锚点', icon: Database },
]

export function WorkbenchNavSidebar() {
  const leftSidebarOpen = useWorkbenchStore((s) => s.leftSidebarOpen)
  const leftRailMode = useWorkbenchStore((s) => s.leftRailMode)
  const setLeftRailMode = useWorkbenchStore((s) => s.setLeftRailMode)
  const tabs = useWorkbenchStore((s) => s.tabs)
  const activeTabId = useWorkbenchStore((s) => s.activeTabId)
  const openTab = useWorkbenchStore((s) => s.openTab)
  const openChapterTab = useWorkbenchStore((s) => s.openChapterTab)

  const worldBible = useStudioStore((s) => s.worldBible)
  const volumes = useStudioStore((s) => s.volumes)
  const activeChapterId = useStudioStore((s) => s.activeChapterId)
  const openLoops = useStudioStore((s) => s.openLoops)
  const factSnapshot = useStudioStore((s) => s.factSnapshot)
  const openOutlineDrawer = useStudioStore((s) => s.openOutlineDrawer)
  const openTitleBlurb = useStudioStore((s) => s.openTitleBlurb)
  const openBatchAudit = useStudioStore((s) => s.openBatchAudit)
  const openBookSwitcher = useStudioStore((s) => s.openBookSwitcher)

  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
  const [searchQuery, setSearchQuery] = useState('')

  const activeTab = tabs.find((t) => t.id === activeTabId)
  const allChapters = useMemo(() => volumes.flatMap((v) => v.chapters), [volumes])
  const currentChapter = allChapters.find((c) => c.id === activeChapterId) ?? allChapters[0]

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return { chapters: [], loops: [], dims: [] }

    const chapters = allChapters
      .filter(
        (ch) =>
          ch.title.toLowerCase().includes(q) ||
          `第${ch.number}章`.includes(q) ||
          ch.content.toLowerCase().includes(q)
      )
      .slice(0, 12)
      .map((ch) => {
        const idx = ch.content.toLowerCase().indexOf(q)
        const snippet =
          idx >= 0
            ? ch.content.slice(Math.max(0, idx - 18), Math.min(ch.content.length, idx + 42)).replace(/\n+/g, ' ')
            : ch.content.slice(0, 50).replace(/\n+/g, ' ')
        return { chapter: ch, snippet }
      })

    const loops = openLoops
      .filter(
        (l) =>
          l.summary.toLowerCase().includes(q) ||
          l.target_hint.toLowerCase().includes(q)
      )
      .slice(0, 8)

    const dims = factSnapshot.dimensions
      .filter(
        (d) =>
          d.label.toLowerCase().includes(q) ||
          d.value.toLowerCase().includes(q)
      )
      .slice(0, 8)

    return { chapters, loops, dims }
  }, [searchQuery, allChapters, openLoops, factSnapshot.dimensions])

  if (!leftSidebarOpen) return null

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const handleOpenCurrentChapter = () => {
    if (currentChapter) {
      openChapterTab(currentChapter.id, currentChapter.number, currentChapter.title)
    } else {
      openTab({ kind: 'home' })
    }
  }

  const navGroups: { key: string; title: string; items: NavItemDef[] }[] = [
    {
      key: 'creation',
      title: '创作中心',
      items: [
        {
          id: 'home',
          label: '书架首页',
          icon: Home,
          tabKind: 'home',
          isActive: activeTab?.kind === 'home',
        },
        {
          id: 'quick_start',
          label: '快速开篇',
          icon: Zap,
          tabKind: 'prewriting',
          highlight: true,
          isActive: activeTab?.kind === 'prewriting',
        },
        {
          id: 'chapter_writing',
          label: '章节写作',
          icon: PenLine,
          action: handleOpenCurrentChapter,
          isActive: activeTab?.kind === 'chapter',
        },
        {
          id: 'chapter_polish',
          label: '精修当前章节',
          icon: Wand2,
          tabKind: 'chapter_polish',
          isActive: activeTab?.kind === 'chapter_polish',
        },
        {
          id: 'chapter_analyze',
          label: '分析当前章节',
          icon: FileSearch,
          tabKind: 'chapter_analyze',
          badge: '分析',
          isActive: activeTab?.kind === 'chapter_analyze',
        },
      ],
    },
    {
      key: 'core',
      title: '核心管理',
      items: [
        {
          id: 'world_bible',
          label: '世界观圣经',
          icon: BookOpenCheck,
          tabKind: 'world_bible',
          badge: String(worldBible.hardConstraints.length),
          isActive: activeTab?.kind === 'world_bible',
        },
        {
          id: 'characters',
          label: '人物卡片',
          icon: Users,
          tabKind: 'characters',
          isActive: activeTab?.kind === 'characters',
        },
        {
          id: 'relations',
          label: '关系图谱',
          icon: GitFork,
          tabKind: 'relations',
          isActive: activeTab?.kind === 'relations',
        },
        {
          id: 'factions',
          label: '组织势力',
          icon: ShieldAlert,
          tabKind: 'factions',
          isActive: activeTab?.kind === 'factions',
        },
        {
          id: 'outline',
          label: '大纲编排',
          icon: LayoutList,
          action: openOutlineDrawer,
          isActive: activeTab?.kind === 'outline',
        },
        {
          id: 'foreshadowing',
          label: '伏笔看板',
          icon: Bookmark,
          tabKind: 'foreshadowing',
          badge: String(
            openLoops.filter((l) => l.status === 'open' || l.status === 'triggered').length
          ),
          isActive: activeTab?.kind === 'foreshadowing',
        },
        {
          id: 'style_lab',
          label: '风格实验室',
          icon: Palette,
          tabKind: 'style_lab',
          isActive: activeTab?.kind === 'style_lab',
        },
      ],
    },
    {
      key: 'extensions',
      title: '立项与扩展',
      items: [
        {
          id: 'prewriting_radar',
          label: '立项工坊 & 榜单雷达',
          icon: BarChart3,
          tabKind: 'prewriting',
          isActive: activeTab?.kind === 'prewriting',
        },
        {
          id: 'assets',
          label: '跨书资产库',
          icon: FolderKanban,
          tabKind: 'assets',
          isActive: activeTab?.kind === 'assets',
        },
        {
          id: 'story_status',
          label: '故事状态',
          icon: Activity,
          tabKind: 'story_status',
          isActive: activeTab?.kind === 'story_status',
        },
        {
          id: 'title_blurb',
          label: '书名简介',
          icon: Sparkles,
          action: openTitleBlurb,
        },
        {
          id: 'batch_audit',
          label: '发布前预审',
          icon: ShieldCheck,
          action: openBatchAudit,
        },
      ],
    },
  ]

  const totalSearchHits =
    searchResults.chapters.length + searchResults.loops.length + searchResults.dims.length

  return (
    <aside
      id="workbench-nav-sidebar"
      className="workbench-sidebar-surface flex w-[268px] shrink-0 flex-col overflow-hidden border-r xl:w-[282px]"
    >
      {/* 品牌标识与当前书名 */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3">
        <button
          type="button"
          onClick={() => openTab({ id: 'tab:home', kind: 'home', title: '书架首页', pinned: true, closable: false })}
          className="flex min-w-0 items-center gap-2 text-left"
          title="返回书架首页"
        >
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary font-serif text-xs font-bold text-primary-foreground shadow-sm">
            墨
          </span>
          <span className="truncate font-serif text-sm font-semibold text-foreground">
            墨衡
          </span>
        </button>

        <button
          type="button"
          onClick={openBookSwitcher}
          className="inline-flex max-w-[148px] items-center gap-1 rounded border border-border/80 bg-card/70 px-1.5 py-0.5 text-[10.5px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
          title="切换当前作品"
        >
          <BookOpen className="h-3 w-3 shrink-0 text-primary" />
          <span className="truncate">{worldBible.title}</span>
        </button>
      </div>

      {/* 顶部 4 枚模式切换图标 */}
      <div className="grid shrink-0 grid-cols-4 gap-1 border-b bg-background/40 p-1.5">
        {RAIL_MODES.map((mode) => {
          const Icon = mode.icon
          const active = leftRailMode === mode.id
          return (
            <button
              key={mode.id}
              id={`left-rail-mode-${mode.id}`}
              type="button"
              onClick={() => setLeftRailMode(mode.id)}
              title={mode.label}
              aria-label={mode.label}
              className={cn(
                'flex h-8 flex-col items-center justify-center rounded-md border text-[10px] transition-colors',
                active
                  ? 'workbench-nav-active shadow-sm'
                  : 'border-transparent text-muted-foreground hover:bg-muted/80 hover:text-foreground'
              )}
            >
              <Icon className="h-4 w-4" />
            </button>
          )
        })}
      </div>

      {/* 模式主体 */}
      {leftRailMode === 'nav' && (
        <nav className="min-h-0 flex-1 space-y-3 overflow-y-auto px-2.5 py-3">
          {navGroups.map((group) => {
            const isCollapsed = Boolean(collapsedGroups[group.key])
            return (
              <div key={group.key}>
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  className="mb-1 flex w-full items-center justify-between px-1.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground"
                >
                  <span>{group.title}</span>
                  {isCollapsed ? (
                    <ChevronRight className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>

                {!isCollapsed && (
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon
                      const active = Boolean(item.isActive)
                      return (
                        <button
                          key={item.id}
                          id={`workbench-nav-${item.id}`}
                          type="button"
                          onClick={() => {
                            if (item.action) {
                              item.action()
                            } else if (item.tabKind) {
                              openTab({ kind: item.tabKind })
                            }
                          }}
                          className={cn(
                            'group flex w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-all',
                            item.highlight
                              ? active
                                ? 'workbench-nav-active font-semibold shadow-sm'
                                : 'border-primary/45 bg-primary/10 font-semibold text-primary hover:bg-primary/15'
                              : active
                                ? 'workbench-nav-active font-medium shadow-sm'
                                : 'border-transparent text-foreground/80 hover:bg-muted/80 hover:text-foreground'
                          )}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                          {item.badge && (
                            <span
                              className={cn(
                                'shrink-0 rounded px-1.5 py-0 font-mono text-[9.5px]',
                                active
                                  ? 'bg-background/30 text-current'
                                  : item.badge === '分析'
                                    ? 'bg-primary/12 text-primary'
                                    : 'bg-muted text-muted-foreground'
                              )}
                            >
                              {item.badge}
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </nav>
      )}

      {leftRailMode === 'chapters' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-card">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <VolumeChapterTree />
          </div>
          <div className="shrink-0 border-t bg-muted/30 px-3 py-2 text-[10.5px] text-muted-foreground">
            共 {allChapters.length} 章 · 单击切换正文，双击改名
          </div>
        </div>
      )}

      {leftRailMode === 'search' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-card/60">
          <div className="shrink-0 border-b p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
              <input
                id="workbench-global-search-input"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜章节、正文、伏笔、快照…"
                autoFocus
                className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-7 text-xs focus:outline-none focus:ring-2 focus:ring-ring/40"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-2 text-muted-foreground hover:text-foreground"
                  aria-label="清空搜索"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2.5 text-xs">
            {!searchQuery.trim() ? (
              <div className="rounded-lg border border-dashed p-4 text-center text-[11px] text-muted-foreground">
                输入关键词实时检索当前作品《{worldBible.title}》的章节标题、正文段落、未闭合伏笔与 15 维快照。
              </div>
            ) : totalSearchHits === 0 ? (
              <div className="rounded-lg border border-dashed p-4 text-center text-[11px] text-muted-foreground">
                未找到与 “{searchQuery}” 匹配的内容。
              </div>
            ) : (
              <>
                {searchResults.chapters.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      章节与正文 ({searchResults.chapters.length})
                    </div>
                    <div className="space-y-1">
                      {searchResults.chapters.map(({ chapter, snippet }) => (
                        <button
                          key={chapter.id}
                          type="button"
                          onClick={() => openChapterTab(chapter.id, chapter.number, chapter.title)}
                          className="w-full rounded-md border border-border/70 bg-card p-2 text-left transition-colors hover:border-primary/50 hover:bg-muted/60"
                        >
                          <div className="truncate font-medium text-foreground">
                            第{chapter.number}章 · {chapter.title}
                          </div>
                          {snippet && (
                            <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-snug text-muted-foreground">
                              {snippet}
                            </p>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {searchResults.loops.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      伏笔线索 ({searchResults.loops.length})
                    </div>
                    <div className="space-y-1">
                      {searchResults.loops.map((loop) => (
                        <button
                          key={loop.id}
                          type="button"
                          onClick={() => openTab({ kind: 'foreshadowing' })}
                          className="w-full rounded-md border border-border/70 bg-card p-2 text-left transition-colors hover:border-primary/50 hover:bg-muted/60"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-medium text-foreground">
                              {loop.summary}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                              第{loop.planted_chapter}章
                            </span>
                          </div>
                          {loop.target_hint && (
                            <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
                              预期：{loop.target_hint}
                            </p>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {searchResults.dims.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      15维状态快照 ({searchResults.dims.length})
                    </div>
                    <div className="space-y-1">
                      {searchResults.dims.map((dim) => (
                        <button
                          key={dim.key}
                          type="button"
                          onClick={() => setLeftRailMode('snapshot')}
                          className="w-full rounded-md border border-border/70 bg-card p-2 text-left transition-colors hover:border-primary/50 hover:bg-muted/60"
                        >
                          <div className="text-[10px] font-medium text-primary">
                            {dim.label}
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-snug text-foreground/85">
                            {dim.value}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {leftRailMode === 'snapshot' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-card">
          <StateSnapshotPanel />
        </div>
      )}
    </aside>
  )
}
