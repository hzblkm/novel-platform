import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Home,
  Palette,
  PanelLeft,
  PanelRight,
  RotateCcw,
  TerminalSquare,
} from 'lucide-react'
import { IS_MOCK_MODE } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'
import {
  WORKBENCH_THEME_OPTIONS,
  useWorkbenchStore,
} from '@/store/useWorkbenchStore'
import { cn } from '@/lib/utils'

export function WorkbenchStatusBar() {
  const theme = useWorkbenchStore((s) => s.theme)
  const setTheme = useWorkbenchStore((s) => s.setTheme)
  const leftSidebarOpen = useWorkbenchStore((s) => s.leftSidebarOpen)
  const rightSidebarOpen = useWorkbenchStore((s) => s.rightSidebarOpen)
  const toggleLeftSidebar = useWorkbenchStore((s) => s.toggleLeftSidebar)
  const toggleRightSidebar = useWorkbenchStore((s) => s.toggleRightSidebar)
  const logDrawerOpen = useWorkbenchStore((s) => s.logDrawerOpen)
  const toggleLogDrawer = useWorkbenchStore((s) => s.toggleLogDrawer)
  const openTab = useWorkbenchStore((s) => s.openTab)
  const resetWorkbenchLayout = useWorkbenchStore((s) => s.resetWorkbenchLayout)

  const volumes = useStudioStore((s) => s.volumes)
  const activeChapterId = useStudioStore((s) => s.activeChapterId)
  const liveWordCount = useStudioStore((s) => s.liveWordCount)
  const byokConfig = useStudioStore((s) => s.byokConfig)
  const workflowStep = useStudioStore((s) => s.workflowStep)

  const [themeMenuOpen, setThemeMenuOpen] = useState(false)
  const themeMenuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!themeMenuOpen) return
    const onDown = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setThemeMenuOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [themeMenuOpen])

  const allChapters = volumes.flatMap((v) => v.chapters)
  const activeChapter = allChapters.find((c) => c.id === activeChapterId)
  const wordCount = liveWordCount || activeChapter?.word_count || 0
  const paragraphCount = activeChapter?.content
    ? activeChapter.content.split(/\n+/).filter((line) => line.trim().length > 0).length
    : 0
  const currentThemeMeta =
    WORKBENCH_THEME_OPTIONS.find((t) => t.id === theme) ?? WORKBENCH_THEME_OPTIONS[0]

  const isRunning =
    workflowStep === 'context_retrieval' ||
    workflowStep === 'outline_generation' ||
    workflowStep === 'drafting' ||
    workflowStep === 'sidecar_review'

  const shortModelName = (byokConfig.model || '未配置模型').split('/').pop() || byokConfig.model

  return (
    <footer
      id="workbench-status-bar"
      className="workbench-statusbar-surface flex h-8 shrink-0 items-center justify-between gap-2 border-t px-2.5 text-[11px] text-muted-foreground select-none"
    >
      {/* 左侧：书架 / 日志 / 恢复界面 */}
      <div className="flex min-w-0 items-center gap-1">
        <button
          id="statusbar-btn-home"
          type="button"
          onClick={() => openTab({ id: 'tab:home', kind: 'home', title: '书架首页', pinned: true, closable: false })}
          className="inline-flex h-6 items-center gap-1 rounded px-2 text-foreground/80 transition-colors hover:bg-muted hover:text-foreground"
          title="回到书架首页仪表盘"
        >
          <Home className="h-3.5 w-3.5 text-primary" />
          <span>书架</span>
        </button>

        <button
          id="statusbar-btn-logs"
          type="button"
          onClick={toggleLogDrawer}
          className={cn(
            'inline-flex h-6 items-center gap-1.5 rounded px-2 transition-colors hover:bg-muted hover:text-foreground',
            logDrawerOpen ? 'bg-muted font-medium text-foreground' : 'text-foreground/80'
          )}
          title="展开/收起工作流运行日志"
        >
          <TerminalSquare className="h-3.5 w-3.5" />
          <span>日志</span>
          <span
            className={cn(
              'h-1.5 w-1.5 rounded-full',
              workflowStep === 'error'
                ? 'bg-destructive'
                : isRunning
                  ? 'animate-pulse bg-amber-500'
                  : 'bg-emerald-500/70'
            )}
          />
        </button>

        <button
          id="statusbar-btn-reset-layout"
          type="button"
          onClick={resetWorkbenchLayout}
          className="inline-flex h-6 items-center gap-1 rounded px-2 text-foreground/75 transition-colors hover:bg-muted hover:text-foreground"
          title="恢复默认工作台界面布局"
        >
          <RotateCcw className="h-3 w-3" />
          <span className="hidden sm:inline">恢复界面</span>
        </button>
      </div>

      {/* 右侧：字数/段落/版本 + 主题切换器 + API路由胶囊 + 侧栏折叠 */}
      <div className="flex shrink-0 items-center gap-1.5">
        {activeChapter && (
          <div className="hidden items-center gap-2 rounded bg-muted/60 px-2 py-0.5 font-mono text-[10.5px] text-foreground/80 md:inline-flex">
            <span>{wordCount.toLocaleString()} 字</span>
            <span className="opacity-40">|</span>
            <span>{paragraphCount} 段</span>
            <span className="opacity-40">|</span>
            <span>v{activeChapter.version}</span>
          </div>
        )}

        {/* 三套主题快速切换器 */}
        <div ref={themeMenuRef} className="relative">
          <button
            id="statusbar-btn-theme-switcher"
            type="button"
            onClick={() => setThemeMenuOpen((v) => !v)}
            className="inline-flex h-6 items-center gap-1.5 rounded border border-border/80 bg-card/80 px-2 text-[10.5px] font-medium text-foreground transition-colors hover:bg-muted"
            title="切换工作台视觉主题"
          >
            <span
              className="inline-flex h-3 w-3 items-center justify-center rounded-full border border-black/15"
              style={{ backgroundColor: currentThemeMeta.swatchBg }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: currentThemeMeta.swatchAccent }}
              />
            </span>
            <span>{currentThemeMeta.label}</span>
          </button>

          {themeMenuOpen && (
            <div
              id="theme-switcher-popover"
              className="absolute bottom-8 right-0 z-50 w-56 rounded-lg border bg-card p-1.5 shadow-xl"
            >
              <div className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Palette className="h-3 w-3" />
                选择工作台主题
              </div>
              <div className="mt-0.5 space-y-0.5">
                {WORKBENCH_THEME_OPTIONS.map((opt) => {
                  const active = opt.id === theme
                  return (
                    <button
                      key={opt.id}
                      id={`theme-option-${opt.id}`}
                      type="button"
                      onClick={() => {
                        setTheme(opt.id)
                        setThemeMenuOpen(false)
                      }}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors',
                        active ? 'workbench-nav-active border' : 'border border-transparent hover:bg-muted'
                      )}
                    >
                      <span
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-black/15 shadow-sm"
                        style={{ backgroundColor: opt.swatchBg }}
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: opt.swatchAccent }}
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium">{opt.label}</div>
                        <div className="truncate text-[10px] opacity-75">{opt.description}</div>
                      </div>
                      {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* API 与模型路由状态胶囊 */}
        <button
          id="statusbar-btn-api-status"
          type="button"
          onClick={() => openTab({ kind: 'settings' })}
          className="inline-flex h-6 items-center gap-1.5 rounded-full border border-border/80 bg-card/80 px-2.5 font-mono text-[10px] text-foreground/85 transition-colors hover:border-primary/40 hover:bg-muted"
          title="点击打开模型与 API 路由设置"
        >
          <span
            className={cn(
              'h-1.5 w-1.5 rounded-full',
              IS_MOCK_MODE ? 'bg-amber-500' : 'bg-emerald-500'
            )}
          />
          <span className="max-w-[120px] truncate">{shortModelName}</span>
          <span className="rounded bg-muted px-1 py-0 text-[9px] font-semibold text-muted-foreground">
            {IS_MOCK_MODE ? 'MOCK' : 'LIVE'}
          </span>
        </button>

        {/* 左/右侧栏显隐按钮 */}
        <div className="flex items-center gap-0.5 border-l border-border/70 pl-1">
          <button
            id="statusbar-toggle-left"
            type="button"
            onClick={toggleLeftSidebar}
            className={cn(
              'inline-flex h-6 w-6 items-center justify-center rounded transition-colors hover:bg-muted hover:text-foreground',
              leftSidebarOpen ? 'text-primary' : 'text-muted-foreground'
            )}
            title={leftSidebarOpen ? '折叠左侧导航栏' : '展开左侧导航栏'}
            aria-label="切换左侧栏"
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>
          <button
            id="statusbar-toggle-right"
            type="button"
            onClick={toggleRightSidebar}
            className={cn(
              'inline-flex h-6 w-6 items-center justify-center rounded transition-colors hover:bg-muted hover:text-foreground',
              rightSidebarOpen ? 'text-primary' : 'text-muted-foreground'
            )}
            title={rightSidebarOpen ? '折叠右侧 AI 审校栏' : '展开右侧 AI 审校栏'}
            aria-label="切换右侧栏"
          >
            <PanelRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </footer>
  )
}
