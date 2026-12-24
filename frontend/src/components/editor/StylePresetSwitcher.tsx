import { useState } from 'react'
import { Flame, Eye, Feather, Plus, Sparkles, X } from 'lucide-react'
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

  const [isSkillSlotOpen, setIsSkillSlotOpen] = useState(false)

  return (
    <div className="relative flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2">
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

        <button
          id="btn-mount-writing-skill"
          type="button"
          onClick={() => setIsSkillSlotOpen((v) => !v)}
          className={cn(
            'ml-1 inline-flex items-center gap-1 rounded-md border border-dashed px-2.5 py-1 text-xs font-medium transition-colors',
            isSkillSlotOpen
              ? 'border-stone-700 bg-stone-100 text-stone-900'
              : 'border-border bg-background/60 text-stone-600 hover:border-stone-500 hover:text-stone-900'
          )}
          title="writing_skill 挂载槽位（P1/P2 迭代接入）"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>挂载 Skill</span>
        </button>
      </div>

      {isSkillSlotOpen && (
        <div
          id="panel-writing-skill-slots"
          className="absolute left-4 top-full z-30 mt-1.5 w-[320px] rounded-lg border bg-card p-3 shadow-lg"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
              <Sparkles className="h-3.5 w-3.5 text-amber-600" />
              writing_skill 挂载槽位
            </div>
            <button
              type="button"
              onClick={() => setIsSkillSlotOpen(false)}
              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            本迭代仅预留挂载入口与空槽位，量化文风区间与拆书卡将在 P1/P2 接入。
          </p>
          <div className="mt-2.5 space-y-1.5">
            <div className="rounded-md border border-dashed border-border bg-background/70 px-2.5 py-2 text-[11px] text-stone-500">
              槽位 1：量化文风区间规则 <span className="font-mono text-[10px]">[P1 待开放]</span>
            </div>
            <div className="rounded-md border border-dashed border-border bg-background/70 px-2.5 py-2 text-[11px] text-stone-500">
              槽位 2：拆书定量离散卡 <span className="font-mono text-[10px]">[P2 待开放]</span>
            </div>
            <div className="rounded-md border border-dashed border-border bg-background/70 px-2.5 py-2 text-[11px] text-stone-500">
              槽位 3：自定义写手 Skill <span className="font-mono text-[10px]">[空槽位]</span>
            </div>
          </div>
        </div>
      )}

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
