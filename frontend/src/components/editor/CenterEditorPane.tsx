import { GenerationCommandBar } from './GenerationCommandBar'
import { NovelEditor } from './NovelEditor'
import { StylePresetSwitcher } from './StylePresetSwitcher'

export function CenterEditorPane() {
  return (
    <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-paper-surface">
      <StylePresetSwitcher />
      <NovelEditor />
      <GenerationCommandBar />
    </main>
  )
}
