import { Flame, Eye, Feather } from 'lucide-react'
import { STYLE_PRESETS } from '@/mocks/mockData'
import { useStudioStore } from '@/store/useStudioStore'
import type { StylePresetId } from '@/types/studio'
import { cn } from '@/lib/utils'

const PRESET_ICONS: Record<StylePresetId, typeof Flame> = {
  fierce_action: Flame,
  dark_mystery: Eye,
  classical_elegance: Feather,
}

export function StylePresetSwitcher() {
  const stylePreset = useStudioStore((s) => s.stylePreset)
  const setStylePreset = useStudioStore((s) => s.setStylePreset)
  const liveWordCount = useStudioStore((s) => s.liveWordCount)
  const cursorParagraphIndex = useStudioStore((s) => s.cursorParagraphIndex)
  const activeChapterId = useStudioStore((s) => s.activeChapterId)
  const volumes = useStudioStore((s) => s.volumes)

  const activeChapter = volumes
    .flatMap((v) => v.chapters)
    .find((c) => c.id === activeChapterId)

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2">
      {/* 3 套风格预设切换 */}
      <div className="flex items-center gap-1.5" role="radiogroup" aria-label="风格预设">
        <span className="mr-1 text-[11px] font-medium text-muted-foreground">
          文风预设
        </span>
        {STYLE_PRESETS.map((preset) => {
          const Icon = PRESET_ICONS[preset.id]
          const active = stylePreset === preset.id
          return (
            <button
              key={preset.id}
              id={`style-preset-${preset.id}`}
              type="button"
              role="radio"
              aria-checked={active}
              title={preset.description}
              onClick={() => setStylePreset(preset.id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-all',
                active
                  ? 'border-stone-800 bg-stone-900 text-stone-50 shadow-sm'
                  : 'border-border bg-background/70 text-stone-600 hover:bg-accent hover:text-stone-900'
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{preset.name}</span>
              <span
                className={cn(
                  'hidden text-[10px] xl:inline',
                  active ? 'text-stone-300' : 'text-muted-foreground'
                )}
              >
                · {preset.badge}
              </span>
            </button>
          )
        })}
      </div>

      {/* 编辑器实时元数据（字数 / 当前段 / 乐观锁版本） */}
      <div className="flex items-center gap-3 font-mono text-[11px] text-muted-foreground">
        <span>字数 {liveWordCount.toLocaleString()}</span>
        <span className="text-border">|</span>
        <span>光标 第 {cursorParagraphIndex + 1} 段</span>
        <span className="text-border">|</span>
        <span title="数据库乐观锁版本号">
          v{activeChapter?.version ?? 1}
        </span>
      </div>
    </div>
  )
}
