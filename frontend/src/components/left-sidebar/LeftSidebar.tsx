import { StateSnapshotPanel } from './StateSnapshotPanel'
import { VolumeChapterTree } from './VolumeChapterTree'

export function LeftSidebar() {
  return (
    <aside className="flex w-[296px] shrink-0 flex-col overflow-hidden border-r bg-card xl:w-[320px]">
      <VolumeChapterTree />
      <StateSnapshotPanel />
    </aside>
  )
}
