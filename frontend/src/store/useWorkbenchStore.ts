import { create } from 'zustand'
import { useStudioStore } from './useStudioStore'

export type WorkbenchTheme = 'cinnabar-scroll' | 'ink-paper' | 'night-study'

export type LeftRailMode = 'nav' | 'chapters' | 'search' | 'snapshot'

export type WorkbenchTabKind =
  | 'home'
  | 'chapter'
  | 'world_bible'
  | 'characters'
  | 'relations'
  | 'factions'
  | 'outline'
  | 'foreshadowing'
  | 'style_lab'
  | 'prewriting'
  | 'assets'
  | 'story_status'
  | 'chapter_polish'
  | 'chapter_analyze'
  | 'settings'

export interface WorkbenchTab {
  id: string
  kind: WorkbenchTabKind
  title: string
  chapterId?: string
  chapterNumber?: number
  pinned?: boolean
  closable?: boolean
}

export interface WorkflowLogEntry {
  id: string
  timestamp: string
  level: 'info' | 'success' | 'warning' | 'error'
  step: string
  message: string
  workflowId?: string | null
  progress?: number
}

export const THEME_STORAGE_KEY = 'novel_platform_theme'

export const WORKBENCH_THEME_OPTIONS: {
  id: WorkbenchTheme
  label: string
  shortLabel: string
  description: string
  swatchBg: string
  swatchAccent: string
}[] = [
  {
    id: 'cinnabar-scroll',
    label: '暖笺朱砂',
    shortLabel: '朱砂',
    description: '温润米黄宣纸底与朱砂印泥主色',
    swatchBg: '#FAF5EA',
    swatchAccent: '#C83E2B',
  },
  {
    id: 'ink-paper',
    label: '墨衡素宣',
    shortLabel: '素宣',
    description: '高雅暖白宣纸与墨石青黛',
    swatchBg: '#F9F8F5',
    swatchAccent: '#1E293B',
  },
  {
    id: 'night-study',
    label: '夜读松烟',
    shortLabel: '松烟',
    description: '护眼深暖炭灰暗色书房',
    swatchBg: '#1F1C19',
    swatchAccent: '#D96B52',
  },
]

export const TAB_DEFAULT_TITLES: Record<Exclude<WorkbenchTabKind, 'chapter'>, string> = {
  home: '书架首页',
  world_bible: '世界观圣经',
  characters: '人物卡片',
  relations: '关系图谱',
  factions: '组织势力',
  outline: '大纲编排',
  foreshadowing: '伏笔看板',
  style_lab: '风格实验室',
  prewriting: '快速开篇 & 立项',
  assets: '跨书资产库',
  story_status: '故事状态',
  chapter_polish: '精修当前章节',
  chapter_analyze: '分析当前章节',
  settings: '模型与路由设置',
}

export function applyWorkbenchTheme(theme: WorkbenchTheme) {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // ignore storage errors in restricted contexts
    }
  }
}

function readInitialTheme(): WorkbenchTheme {
  if (typeof window === 'undefined') return 'cinnabar-scroll'
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (raw === 'ink-paper' || raw === 'cinnabar-scroll' || raw === 'night-study') {
      return raw
    }
  } catch {
    // ignore storage errors
  }
  return 'cinnabar-scroll'
}

export function formatChapterTabTitle(chapterNumber: number, title: string): string {
  const clean = (title || '').trim().replace(/\.md$/i, '').trim()
  const stripped = clean
    .replace(new RegExp(`^第\\s*${chapterNumber}\\s*章[\\s·:：\\-—]*`), '')
    .trim()
  if (!stripped) return `第${chapterNumber}章.md`
  return `第${chapterNumber}章-${stripped}.md`
}

const HOME_TAB: WorkbenchTab = {
  id: 'tab:home',
  kind: 'home',
  title: '书架首页',
  pinned: true,
  closable: false,
}

const initialTheme = readInitialTheme()
// 初始化时立即同步 document.documentElement.dataset.theme，避免首帧闪烁
if (typeof document !== 'undefined') {
  document.documentElement.dataset.theme = initialTheme
}

interface WorkbenchState {
  theme: WorkbenchTheme
  leftRailMode: LeftRailMode
  leftSidebarOpen: boolean
  rightSidebarOpen: boolean
  logDrawerOpen: boolean
  tabs: WorkbenchTab[]
  activeTabId: string
  workflowLogs: WorkflowLogEntry[]

  setTheme: (theme: WorkbenchTheme) => void
  cycleTheme: () => void
  setLeftRailMode: (mode: LeftRailMode) => void
  setLeftSidebarOpen: (open: boolean) => void
  toggleLeftSidebar: () => void
  setRightSidebarOpen: (open: boolean) => void
  toggleRightSidebar: () => void
  setLogDrawerOpen: (open: boolean) => void
  toggleLogDrawer: () => void

  openTab: (tab: {
    id?: string
    kind: WorkbenchTabKind
    title?: string
    chapterId?: string
    chapterNumber?: number
    pinned?: boolean
    closable?: boolean
  }) => void
  openChapterTab: (chapterId: string, chapterNumber: number, title: string) => void
  setActiveTab: (tabId: string) => void
  closeTab: (tabId: string) => void
  closeOtherTabs: (tabId: string) => void
  resetWorkbenchLayout: () => void
  syncTabTitleForChapter: (chapterId: string, chapterNumber: number, title: string) => void

  appendWorkflowLog: (entry: Omit<WorkflowLogEntry, 'id' | 'timestamp'>) => void
  clearWorkflowLogs: () => void
}

function makeLogTime(): string {
  const d = new Date()
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

export const useWorkbenchStore = create<WorkbenchState>((set, get) => ({
  theme: initialTheme,
  leftRailMode: 'nav',
  leftSidebarOpen: true,
  rightSidebarOpen: true,
  logDrawerOpen: false,
  tabs: [HOME_TAB],
  activeTabId: HOME_TAB.id,
  workflowLogs: [
    {
      id: 'log_init',
      timestamp: makeLogTime(),
      level: 'info',
      step: 'ready',
      message: '墨衡工作台已就绪，可通过左侧导航或书架首页打开作品与章节。',
    },
  ],

  setTheme: (theme) => {
    applyWorkbenchTheme(theme)
    set({ theme })
  },

  cycleTheme: () => {
    const order: WorkbenchTheme[] = ['cinnabar-scroll', 'ink-paper', 'night-study']
    const idx = order.indexOf(get().theme)
    const next = order[(idx + 1) % order.length]
    get().setTheme(next)
  },

  setLeftRailMode: (mode) => {
    set({ leftRailMode: mode, leftSidebarOpen: true })
  },

  setLeftSidebarOpen: (open) => set({ leftSidebarOpen: open }),
  toggleLeftSidebar: () => set((s) => ({ leftSidebarOpen: !s.leftSidebarOpen })),

  setRightSidebarOpen: (open) => set({ rightSidebarOpen: open }),
  toggleRightSidebar: () => set((s) => ({ rightSidebarOpen: !s.rightSidebarOpen })),

  setLogDrawerOpen: (open) => set({ logDrawerOpen: open }),
  toggleLogDrawer: () => set((s) => ({ logDrawerOpen: !s.logDrawerOpen })),

  openTab: (input) => {
    const tabId =
      input.id ??
      (input.kind === 'chapter' && input.chapterId
        ? `tab:chapter:${input.chapterId}`
        : `tab:${input.kind}`)

    const defaultTitle =
      input.kind === 'chapter'
        ? formatChapterTabTitle(input.chapterNumber ?? 1, input.title ?? '')
        : input.title ?? TAB_DEFAULT_TITLES[input.kind]

    const nextTab: WorkbenchTab = {
      id: tabId,
      kind: input.kind,
      title: defaultTitle,
      chapterId: input.chapterId,
      chapterNumber: input.chapterNumber,
      pinned: input.pinned ?? input.kind === 'home',
      closable: input.closable ?? input.kind !== 'home',
    }

    set((s) => {
      const exists = s.tabs.some((t) => t.id === tabId)
      return {
        tabs: exists
          ? s.tabs.map((t) => (t.id === tabId ? { ...t, title: nextTab.title } : t))
          : [...s.tabs, nextTab],
        activeTabId: tabId,
      }
    })

    // 与 useStudioStore 保持联动
    const studio = useStudioStore.getState()
    if (input.kind === 'chapter' && input.chapterId) {
      if (studio.activeChapterId !== input.chapterId) {
        studio.selectChapter(input.chapterId)
      }
      if (studio.activeWorkspaceView !== 'studio') {
        studio.setActiveWorkspaceView('studio')
      }
    } else if (input.kind === 'prewriting' && studio.activeWorkspaceView !== 'prewriting') {
      studio.setActiveWorkspaceView('prewriting')
    } else if (input.kind === 'assets' && studio.activeWorkspaceView !== 'assets') {
      studio.setActiveWorkspaceView('assets')
    } else if (input.kind === 'settings' && studio.activeWorkspaceView !== 'settings') {
      studio.setActiveWorkspaceView('settings')
    } else if (
      input.kind !== 'prewriting' &&
      input.kind !== 'assets' &&
      input.kind !== 'settings' &&
      studio.activeWorkspaceView !== 'studio'
    ) {
      studio.setActiveWorkspaceView('studio')
    }
  },

  openChapterTab: (chapterId, chapterNumber, title) => {
    get().openTab({
      id: `tab:chapter:${chapterId}`,
      kind: 'chapter',
      chapterId,
      chapterNumber,
      title,
      closable: true,
    })
  },

  setActiveTab: (tabId) => {
    const target = get().tabs.find((t) => t.id === tabId)
    if (!target) return
    set({ activeTabId: tabId })

    const studio = useStudioStore.getState()
    if (target.kind === 'chapter' && target.chapterId) {
      if (studio.activeChapterId !== target.chapterId) {
        studio.selectChapter(target.chapterId)
      }
      if (studio.activeWorkspaceView !== 'studio') {
        studio.setActiveWorkspaceView('studio')
      }
    } else if (target.kind === 'prewriting' && studio.activeWorkspaceView !== 'prewriting') {
      studio.setActiveWorkspaceView('prewriting')
    } else if (target.kind === 'assets' && studio.activeWorkspaceView !== 'assets') {
      studio.setActiveWorkspaceView('assets')
    } else if (target.kind === 'settings' && studio.activeWorkspaceView !== 'settings') {
      studio.setActiveWorkspaceView('settings')
    } else if (
      target.kind !== 'prewriting' &&
      target.kind !== 'assets' &&
      target.kind !== 'settings' &&
      studio.activeWorkspaceView !== 'studio'
    ) {
      studio.setActiveWorkspaceView('studio')
    }
  },

  closeTab: (tabId) => {
    set((s) => {
      const target = s.tabs.find((t) => t.id === tabId)
      if (!target || target.closable === false || target.pinned) return s
      const idx = s.tabs.findIndex((t) => t.id === tabId)
      const remaining = s.tabs.filter((t) => t.id !== tabId)
      const safeTabs = remaining.length > 0 ? remaining : [HOME_TAB]
      if (s.activeTabId !== tabId) {
        return { tabs: safeTabs }
      }
      const fallback = safeTabs[Math.max(0, idx - 1)] ?? safeTabs[0]
      return { tabs: safeTabs, activeTabId: fallback.id }
    })

    // 关闭后同步激活页签对应的 studio 状态
    const after = get().tabs.find((t) => t.id === get().activeTabId)
    if (after) {
      const studio = useStudioStore.getState()
      if (after.kind === 'chapter' && after.chapterId && studio.activeChapterId !== after.chapterId) {
        studio.selectChapter(after.chapterId)
      }
      if (after.kind === 'prewriting' && studio.activeWorkspaceView !== 'prewriting') {
        studio.setActiveWorkspaceView('prewriting')
      } else if (after.kind === 'assets' && studio.activeWorkspaceView !== 'assets') {
        studio.setActiveWorkspaceView('assets')
      } else if (after.kind === 'settings' && studio.activeWorkspaceView !== 'settings') {
        studio.setActiveWorkspaceView('settings')
      } else if (
        after.kind !== 'prewriting' &&
        after.kind !== 'assets' &&
        after.kind !== 'settings' &&
        studio.activeWorkspaceView !== 'studio'
      ) {
        studio.setActiveWorkspaceView('studio')
      }
    }
  },

  closeOtherTabs: (tabId) => {
    set((s) => {
      const kept = s.tabs.filter((t) => t.pinned || t.id === tabId)
      const nextTabs = kept.length > 0 ? kept : [HOME_TAB]
      const nextActive = nextTabs.some((t) => t.id === tabId) ? tabId : nextTabs[0].id
      return { tabs: nextTabs, activeTabId: nextActive }
    })
  },

  resetWorkbenchLayout: () => {
    set({
      leftRailMode: 'nav',
      leftSidebarOpen: true,
      rightSidebarOpen: true,
      logDrawerOpen: false,
    })
    useStudioStore.getState().showToast('已恢复默认工作台界面布局', 'info')
  },

  syncTabTitleForChapter: (chapterId, chapterNumber, title) => {
    const nextTitle = formatChapterTabTitle(chapterNumber, title)
    set((s) => {
      const target = s.tabs.find((t) => t.kind === 'chapter' && t.chapterId === chapterId)
      if (!target || (target.chapterNumber === chapterNumber && target.title === nextTitle)) {
        return s
      }
      return {
        tabs: s.tabs.map((t) =>
          t.kind === 'chapter' && t.chapterId === chapterId
            ? { ...t, chapterNumber, title: nextTitle }
            : t
        ),
      }
    })
  },

  appendWorkflowLog: (entry) => {
    set((s) => {
      const item: WorkflowLogEntry = {
        ...entry,
        id: `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: makeLogTime(),
      }
      const next = [...s.workflowLogs, item]
      return {
        workflowLogs: next.length > 120 ? next.slice(next.length - 120) : next,
      }
    })
  },

  clearWorkflowLogs: () => {
    set({
      workflowLogs: [
        {
          id: `log_clear_${Date.now().toString(36)}`,
          timestamp: makeLogTime(),
          level: 'info',
          step: 'cleared',
          message: '已清空运行日志。',
        },
      ],
    })
  },
}))
