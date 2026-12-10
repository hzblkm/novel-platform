import { CenterEditorPane } from '@/components/editor/CenterEditorPane'
import { StudioHeader } from '@/components/layout/StudioHeader'
import { LeftSidebar } from '@/components/left-sidebar/LeftSidebar'
import { RightSidebar } from '@/components/right-sidebar/RightSidebar'

export default function App() {
  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      <StudioHeader />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <LeftSidebar />
        <CenterEditorPane />
        <RightSidebar />
      </div>
    </div>
  )
}
