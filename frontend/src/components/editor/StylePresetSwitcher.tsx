import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Eye,
  Feather,
  Flame,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import {
  getBookWritingSkillsApi,
  listWritingSkillsApi,
  previewWritingSkillApi,
  PRIORITY_LOCK_LABEL,
  updateBookWritingSkillsApi,
  WRITING_SKILL_SLOTS,
  type SkillPreviewResponse,
  type WritingSkillSlot,
} from '@/api/skills'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { STYLE_PRESETS } from '@/mocks/mockData'
import { IS_MOCK_MODE } from '@/services/workflowClient'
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
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const volumes = useStudioStore((s) => s.volumes)
  const refreshActiveBook = useStudioStore((s) => s.refreshActiveBook)
  const setActiveWorkspaceView = useStudioStore((s) => s.setActiveWorkspaceView)
  const showToast = useStudioStore((s) => s.showToast)
  const queryClient = useQueryClient()

  const activeChapter = volumes
    .flatMap((v) => v.chapters)
    .find((c) => c.id === activeChapterId)

  const [isSkillSlotOpen, setIsSkillSlotOpen] = useState(false)
  const [busySlot, setBusySlot] = useState<WritingSkillSlot | null>(null)
  const [previewBusySlot, setPreviewBusySlot] = useState<WritingSkillSlot | null>(null)
  const [previewResult, setPreviewResult] = useState<SkillPreviewResponse | null>(null)

  const { data: bookSkills } = useQuery({
    queryKey: ['book-writing-skills', activeBookId],
    queryFn: () => getBookWritingSkillsApi(activeBookId),
    enabled: !IS_MOCK_MODE && Boolean(activeBookId),
  })

  const { data: allSkills = [] } = useQuery({
    queryKey: ['writing-skills', 'all'],
    queryFn: () => listWritingSkillsApi(),
    enabled: !IS_MOCK_MODE && isSkillSlotOpen,
  })

  const mountedCount = bookSkills
    ? WRITING_SKILL_SLOTS.filter((s) => Boolean(bookSkills.slots[s.id])).length
    : 0

  const handleBindSlot = async (
    slot: WritingSkillSlot,
    skillId: string | null
  ) => {
    if (!activeBookId || !bookSkills) return
    setBusySlot(slot)
    try {
      await updateBookWritingSkillsApi(activeBookId, bookSkills.book_version, {
        [slot]: skillId,
      })
      await queryClient.invalidateQueries({
        queryKey: ['book-writing-skills', activeBookId],
      })
      await refreshActiveBook(activeBookId, activeChapter?.number)
      showToast(
        skillId ? '已挂载 writing_skill 到当前槽位' : '已卸载该槽位 Skill',
        'success'
      )
    } catch (err) {
      showToast(
        `挂载更新失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
      await queryClient.invalidateQueries({
        queryKey: ['book-writing-skills', activeBookId],
      })
    } finally {
      setBusySlot(null)
    }
  }

  const handlePreview = async (slot: WritingSkillSlot, skillId: string) => {
    if (!activeBookId) return
    setPreviewBusySlot(slot)
    setPreviewResult(null)
    try {
      const res = await previewWritingSkillApi(activeBookId, {
        skill_id: skillId,
        slot,
        chapter_num: activeChapter?.number,
      })
      setPreviewResult(res)
    } catch (err) {
      showToast(
        `试写预览失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setPreviewBusySlot(null)
    }
  }

  return (
    <div className="relative flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2">
      {/* 3 套风格预设切换 + 挂载 Skill */}
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="风格预设">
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
            'ml-1 inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
            isSkillSlotOpen || mountedCount > 0
              ? 'border-teal-600 bg-teal-50 text-teal-900'
              : 'border-dashed border-border bg-background/60 text-stone-600 hover:border-stone-500 hover:text-stone-900'
          )}
          title="挂载 3 槽位 writing_skill（优先级低于世界观与 15 维快照）"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>挂载 Skill{mountedCount > 0 ? ` (${mountedCount}/3)` : ''}</span>
        </button>
      </div>

      {isSkillSlotOpen && (
        <div
          id="panel-writing-skill-slots"
          className="absolute left-4 top-full z-30 mt-1.5 w-[440px] max-w-[calc(100vw-2rem)] rounded-xl border bg-card p-3.5 shadow-xl"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
              <Sparkles className="h-3.5 w-3.5 text-teal-700" />
              writing_skill 3 槽位挂载
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setIsSkillSlotOpen(false)
                  setActiveWorkspaceView('assets')
                }}
                className="text-[11px] font-medium text-teal-700 hover:underline"
              >
                去资产库管理
              </button>
              <button
                type="button"
                onClick={() => setIsSkillSlotOpen(false)}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-2 flex items-start gap-1.5 rounded-md border border-teal-200 bg-teal-50/70 px-2.5 py-1.5 text-[10.5px] leading-relaxed text-teal-950">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
            <span>
              <strong>优先级锁：</strong>
              {PRIORITY_LOCK_LABEL}
            </span>
          </div>

          {IS_MOCK_MODE ? (
            <div className="mt-2.5 rounded-md border border-dashed px-3 py-4 text-center text-[11px] text-muted-foreground">
              MOCK 模式下仅展示占位，请切至 LIVE 模式挂载与试写真实 Skill。
            </div>
          ) : (
            <div className="mt-2.5 space-y-2.5">
              {WRITING_SKILL_SLOTS.map((slotMeta) => {
                const mounted = bookSkills?.slots?.[slotMeta.id] ?? null
                const candidates = allSkills.filter((s) => s.slot === slotMeta.id)
                const isBusy = busySlot === slotMeta.id
                const isPreviewing = previewBusySlot === slotMeta.id
                return (
                  <div
                    key={slotMeta.id}
                    className="rounded-lg border bg-background/70 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[11.5px] font-semibold text-stone-900">
                          {slotMeta.label}
                        </span>
                        <span className="ml-1.5 font-mono text-[9.5px] text-muted-foreground">
                          {slotMeta.id}
                        </span>
                      </div>
                      {mounted && (
                        <div className="flex items-center gap-1">
                          <span className="font-mono text-[10px] text-muted-foreground">
                            ≈{mounted.token_estimate}t
                          </span>
                          {mounted.is_truncated && (
                            <Badge variant="amber" className="text-[9px]">
                              <AlertTriangle className="h-2.5 w-2.5" />
                              截断
                            </Badge>
                          )}
                        </div>
                      )}
                    </div>
                    <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                      {slotMeta.hint}
                    </p>
                    <div className="mt-2 flex items-center gap-1.5">
                      <select
                        aria-label={`选择 ${slotMeta.label} Skill`}
                        disabled={isBusy || !bookSkills}
                        value={mounted?.id ?? ''}
                        onChange={(e) =>
                          void handleBindSlot(
                            slotMeta.id,
                            e.target.value || null
                          )
                        }
                        className="h-7 min-w-0 flex-1 rounded border border-input bg-card px-2 text-[11px] text-stone-900"
                      >
                        <option value="">（未挂载 · 使用默认管线）</option>
                        {candidates.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}（≈{c.token_estimate} tok）
                          </option>
                        ))}
                      </select>
                      {mounted && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 shrink-0 px-2 text-[10.5px]"
                          disabled={isPreviewing}
                          onClick={() => void handlePreview(slotMeta.id, mounted.id)}
                        >
                          <Play className="h-3 w-3" />
                          {isPreviewing ? '试写中…' : '试写预览'}
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}

              {previewResult && (
                <div
                  id="panel-skill-preview-result"
                  className="rounded-lg border border-amber-300 bg-amber-50/70 p-2.5 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-950">
                      试写预览 · {previewResult.slot_label} · {previewResult.skill_name}
                    </span>
                    <Badge variant="outline" className="text-[9.5px]">
                      不落盘 / 不改账本
                    </Badge>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-stone-800">
                    {previewResult.preview_text}
                  </p>
                </div>
              )}
            </div>
          )}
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
