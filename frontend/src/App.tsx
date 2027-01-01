import { useEffect, useRef } from 'react'
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { CenterEditorPane } from '@/components/editor/CenterEditorPane'
import { BatchDeslopAuditModal } from '@/components/modals/BatchDeslopAuditModal'
import { BookSwitcherModal } from '@/components/modals/BookSwitcherModal'
import { ByokSettingsModal } from '@/components/modals/ByokSettingsModal'
import { OptimisticLockModal } from '@/components/modals/OptimisticLockModal'
import { TitleBlurbModal } from '@/components/modals/TitleBlurbModal'
import { WorldBibleModal } from '@/components/modals/WorldBibleModal'
import { RightSidebar } from '@/components/right-sidebar/RightSidebar'
import { WorkbenchNavSidebar } from '@/components/workbench/WorkbenchNavSidebar'
import { WorkflowLogDrawer } from '@/components/workbench/WorkflowLogDrawer'
import { WorkbenchStatusBar } from '@/components/workbench/WorkbenchStatusBar'
import { WorkspaceTabBar } from '@/components/workbench/WorkspaceTabBar'
import { AssetsLibraryView } from '@/features/assets/AssetsLibraryView'
import { BookshelfHomeView } from '@/features/bookshelf/BookshelfHomeView'
import { ChapterAnalyzeView } from '@/features/chapter-tools/ChapterAnalyzeView'
import { ChapterPolishView } from '@/features/chapter-tools/ChapterPolishView'
import { OutlineStudioDrawer } from '@/features/outline/OutlineStudioDrawer'
import { PrewritingHubView } from '@/features/prewriting/PrewritingHubView'
import { SettingsHubView } from '@/features/settings/SettingsHubView'
import { CharacterCardsView } from '@/features/story-bible/CharacterCardsView'
import { FactionsView } from '@/features/story-bible/FactionsView'
import { ForeshadowingBoardView } from '@/features/story-bible/ForeshadowingBoardView'
import { RelationshipGraphView } from '@/features/story-bible/RelationshipGraphView'
import { StoryStatusView } from '@/features/story-status/StoryStatusView'
import { StyleLabView } from '@/features/style-lab/StyleLabView'
import { WorldBiblePageView } from '@/features/world-bible/WorldBiblePageView'
import { useStudioStore } from '@/store/useStudioStore'
import { useWorkbenchStore } from '@/store/useWorkbenchStore'
import { cn } from '@/lib/utils'

function StudioToastBanner() {
  const toast = useStudioStore((s) => s.actionToast)
  const dismissToast = useStudioStore((s) => s.dismissToast)

  if (!toast) return null

  const Icon =
    toast.tone === 'success'
      ? CheckCircle2
      : toast.tone === 'warning'
        ? AlertTriangle
        : Info

  return (
    <div
      id="studio-action-toast"
      role="status"
      className={cn(
        'fixed bottom-11 right-4 z-40 flex max-w-[440px] items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs shadow-lg',
        toast.tone === 'success'
          ? 'border-teal-300 bg-teal-50 text-teal-950'
          : toast.tone === 'warning'
            ? 'border-amber-300 bg-amber-50 text-amber-950'
            : 'border-border bg-card text-foreground'
      )}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="leading-snug">{toast.message}</span>
      <button
        type="button"
        onClick={dismissToast}
        className="ml-1 rounded p-0.5 opacity-60 hover:opacity-100"
        aria-label="关闭提示"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

export default function App() {
  const hydrateWorkspace = useStudioStore((s) => s.hydrateWorkspace)
  const activeWorkspaceView = useStudioStore((s) => s.activeWorkspaceView)
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const activeChapterId = useStudioStore((s) => s.activeChapterId)
  const activeIssueId = useStudioStore((s) => s.activeIssueId)
  const volumes = useStudioStore((s) => s.volumes)
  const workflowStep = useStudioStore((s) => s.workflowStep)
  const workflowLabel = useStudioStore((s) => s.workflowLabel)
  const workflowProgress = useStudioStore((s) => s.workflowProgress)
  const workflowId = useStudioStore((s) => s.workflowId)
  const lastError = useStudioStore((s) => s.lastError)

  const tabs = useWorkbenchStore((s) => s.tabs)
  const activeTabId = useWorkbenchStore((s) => s.activeTabId)
  const rightSidebarOpen = useWorkbenchStore((s) => s.rightSidebarOpen)
  const openTab = useWorkbenchStore((s) => s.openTab)
  const openChapterTab = useWorkbenchStore((s) => s.openChapterTab)
  const syncTabTitleForChapter = useWorkbenchStore((s) => s.syncTabTitleForChapter)
  const appendWorkflowLog = useWorkbenchStore((s) => s.appendWorkflowLog)

  const prevViewRef = useRef(activeWorkspaceView)
  const prevBookIdRef = useRef(activeBookId)
  const prevChapterIdRef = useRef(activeChapterId)
  const prevIssueIdRef = useRef(activeIssueId)
  const prevWorkflowKeyRef = useRef('')

  useEffect(() => {
    void hydrateWorkspace()
  }, [hydrateWorkspace])

  // 兼容旧组件通过 useStudioStore.setActiveWorkspaceView 触发的视图切换
  useEffect(() => {
    if (prevViewRef.current === activeWorkspaceView) return
    prevViewRef.current = activeWorkspaceView

    const activeTab = useWorkbenchStore
      .getState()
      .tabs.find((t) => t.id === useWorkbenchStore.getState().activeTabId)

    if (activeWorkspaceView === 'prewriting' && activeTab?.kind !== 'prewriting') {
      openTab({ kind: 'prewriting' })
    } else if (activeWorkspaceView === 'assets' && activeTab?.kind !== 'assets') {
      openTab({ kind: 'assets' })
    } else if (activeWorkspaceView === 'settings' && activeTab?.kind !== 'settings') {
      openTab({ kind: 'settings' })
    } else if (
      activeWorkspaceView === 'studio' &&
      (activeTab?.kind === 'prewriting' ||
        activeTab?.kind === 'assets' ||
        activeTab?.kind === 'settings')
    ) {
      const ch = volumes.flatMap((v) => v.chapters).find((c) => c.id === activeChapterId)
      if (ch) {
        openChapterTab(ch.id, ch.number, ch.title)
      } else {
        openTab({ id: 'tab:home', kind: 'home', title: '书架首页', pinned: true, closable: false })
      }
    }
  }, [activeWorkspaceView, activeChapterId, volumes, openTab, openChapterTab])

  // 同步当前章节标题到已打开页签
  useEffect(() => {
    const currentTabs = useWorkbenchStore.getState().tabs
    for (const vol of volumes) {
      for (const ch of vol.chapters) {
        const hasTab = currentTabs.some((t) => t.kind === 'chapter' && t.chapterId === ch.id)
        if (hasTab) {
          syncTabTitleForChapter(ch.id, ch.number, ch.title)
        }
      }
    }
  }, [volumes, syncTabTitleForChapter])

  // 同本书内点击目录树或伏笔看板跳转章节时，自动打开并聚焦对应章节 Tab
  useEffect(() => {
    const prevBookId = prevBookIdRef.current
    const prevChapterId = prevChapterIdRef.current
    const bookChanged = prevBookId !== activeBookId
    const chapterChanged = prevChapterId !== activeChapterId
    prevBookIdRef.current = activeBookId
    prevChapterIdRef.current = activeChapterId

    // 跳过首次 hydrate（prevChapterId 为空）与切书瞬间，避免劫持「书架首页」落地点
    if (!prevChapterId || bookChanged || !chapterChanged || !activeChapterId) return

    const curState = useWorkbenchStore.getState()
    const curTab = curState.tabs.find((t) => t.id === curState.activeTabId)
    if (curTab?.kind === 'chapter' && curTab.chapterId === activeChapterId) return
    if (curTab?.kind === 'chapter_polish' || curTab?.kind === 'chapter_analyze') return

    const ch = volumes.flatMap((v) => v.chapters).find((c) => c.id === activeChapterId)
    if (ch) {
      openChapterTab(ch.id, ch.number, ch.title)
    }
  }, [activeBookId, activeChapterId, volumes, openChapterTab])

  // 从章节诊断页点击「定位段落」时，自动切回章节编辑 Tab
  useEffect(() => {
    if (prevIssueIdRef.current === activeIssueId) return
    prevIssueIdRef.current = activeIssueId
    if (!activeIssueId || !activeChapterId) return

    const curState = useWorkbenchStore.getState()
    const curTab = curState.tabs.find((t) => t.id === curState.activeTabId)
    if (curTab?.kind === 'chapter_analyze') {
      const ch = volumes.flatMap((v) => v.chapters).find((c) => c.id === activeChapterId)
      if (ch) {
        openChapterTab(ch.id, ch.number, ch.title)
      }
    }
  }, [activeIssueId, activeChapterId, volumes, openChapterTab])

  // 将工作流关键状态变化写入底部日志抽屉
  useEffect(() => {
    if (workflowStep === 'idle') return
    const key = `${workflowId ?? 'none'}|${workflowStep}|${workflowLabel}|${workflowProgress}|${lastError ?? ''}`
    if (prevWorkflowKeyRef.current === key) return
    prevWorkflowKeyRef.current = key

    appendWorkflowLog({
      level:
        workflowStep === 'error'
          ? 'error'
          : workflowStep === 'completed'
            ? 'success'
            : workflowStep === 'wait_confirm'
              ? 'warning'
              : 'info',
      step: workflowStep,
      message: workflowStep === 'error' && lastError ? lastError : workflowLabel,
      workflowId,
      progress: workflowProgress,
    })
  }, [workflowStep, workflowLabel, workflowProgress, workflowId, lastError, appendWorkflowLog])

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0]
  const showRightSidebar =
    rightSidebarOpen &&
    (activeTab?.kind === 'chapter' ||
      activeTab?.kind === 'chapter_polish' ||
      activeTab?.kind === 'chapter_analyze')

  const renderMainContent = () => {
    switch (activeTab?.kind) {
      case 'home':
        return <BookshelfHomeView />
      case 'chapter':
        return <CenterEditorPane />
      case 'world_bible':
        return <WorldBiblePageView />
      case 'prewriting':
        return <PrewritingHubView />
      case 'assets':
        return <AssetsLibraryView />
      case 'settings':
        return <SettingsHubView />
      case 'characters':
        return (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <CharacterCardsView />
          </div>
        )
      case 'relations':
        return (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <RelationshipGraphView />
          </div>
        )
      case 'factions':
        return (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <FactionsView />
          </div>
        )
      case 'foreshadowing':
        return (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <ForeshadowingBoardView />
          </div>
        )
      case 'style_lab':
        return (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <StyleLabView />
          </div>
        )
      case 'chapter_polish':
        return (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <ChapterPolishView />
          </div>
        )
      case 'chapter_analyze':
        return (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <ChapterAnalyzeView />
          </div>
        )
      case 'story_status':
        return (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <StoryStatusView />
          </div>
        )
      case 'outline':
        return <BookshelfHomeView />
      default:
        return <BookshelfHomeView />
    }
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <WorkbenchNavSidebar />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <WorkspaceTabBar />
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {renderMainContent()}
            {showRightSidebar && <RightSidebar />}
          </div>
          <WorkflowLogDrawer />
        </div>
      </div>

      <WorkbenchStatusBar />

      {/* 保留全部全局弹窗组件 */}
      <OutlineStudioDrawer />
      <BookSwitcherModal />
      <WorldBibleModal />
      <TitleBlurbModal />
      <BatchDeslopAuditModal />
      <ByokSettingsModal />
      <OptimisticLockModal />
      <StudioToastBanner />
    </div>
  )
}
