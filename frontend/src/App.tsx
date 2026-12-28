import { useEffect } from 'react'
import { CheckCircle2, Info, AlertTriangle, X } from 'lucide-react'
import { CenterEditorPane } from '@/components/editor/CenterEditorPane'
import { BookSecondaryToolbar } from '@/components/layout/BookSecondaryToolbar'
import { StudioHeader } from '@/components/layout/StudioHeader'
import { LeftSidebar } from '@/components/left-sidebar/LeftSidebar'
import { BatchDeslopAuditModal } from '@/components/modals/BatchDeslopAuditModal'
import { BookSwitcherModal } from '@/components/modals/BookSwitcherModal'
import { ByokSettingsModal } from '@/components/modals/ByokSettingsModal'
import { OptimisticLockModal } from '@/components/modals/OptimisticLockModal'
import { TitleBlurbModal } from '@/components/modals/TitleBlurbModal'
import { WorldBibleModal } from '@/components/modals/WorldBibleModal'
import { RightSidebar } from '@/components/right-sidebar/RightSidebar'
import { AssetsLibraryView } from '@/features/assets/AssetsLibraryView'
import { OutlineStudioDrawer } from '@/features/outline/OutlineStudioDrawer'
import { PrewritingHubView } from '@/features/prewriting/PrewritingHubView'
import { SettingsHubView } from '@/features/settings/SettingsHubView'
import { useStudioStore } from '@/store/useStudioStore'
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
        'fixed bottom-4 right-4 z-40 flex max-w-[440px] items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs shadow-lg',
        toast.tone === 'success'
          ? 'border-teal-300 bg-teal-50 text-teal-950'
          : toast.tone === 'warning'
            ? 'border-amber-300 bg-amber-50 text-amber-950'
            : 'border-stone-300 bg-card text-stone-900'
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

  useEffect(() => {
    void hydrateWorkspace()
  }, [hydrateWorkspace])

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      <StudioHeader />
      {activeWorkspaceView === 'prewriting' ? (
        <PrewritingHubView />
      ) : activeWorkspaceView === 'assets' ? (
        <AssetsLibraryView />
      ) : activeWorkspaceView === 'settings' ? (
        <SettingsHubView />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <BookSecondaryToolbar />
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <LeftSidebar />
            <CenterEditorPane />
            <RightSidebar />
          </div>
        </div>
      )}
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
