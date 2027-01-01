import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  CheckCircle2,
  FlaskConical,
  Play,
  RefreshCw,
  Sparkles,
  AlertTriangle,
} from 'lucide-react'
import {
  getBookWritingSkillsApi,
  listWritingSkillsApi,
  previewWritingSkillApi,
  PRIORITY_LOCK_LABEL,
  updateBookWritingSkillsApi,
  WRITING_SKILL_SLOTS,
  type BookSkillSlotsResponse,
  type SkillPreviewResponse,
  type WritingSkillSlot,
  type WritingSkillSummary,
} from '@/api/skills'
import { STYLE_PRESETS } from '@/mocks/mockData'
import {
  getChapterReviewApi,
  IS_MOCK_MODE,
  type ChapterReviewResponse,
} from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'
import type { StylePresetId } from '@/types/studio'

const MOCK_SKILLS: WritingSkillSummary[] = [
  {
    id: 'mock-skill-outline',
    workspace_id: 'mock',
    name: '高密度三幕钩子节奏卡',
    slot: 'outline_rhythm',
    slot_label: '章纲节奏',
    description: '每 800 字一个微冲突，章末强制留信息差悬念。',
    source_filename: 'rhythm_hook.md',
    source_format: 'md',
    token_estimate: 420,
    is_truncated: false,
    excerpt: '开场即入戏，中段必反转，章尾留半句。',
    metadata: {},
    style_metrics: {
      dialogue_ratio_range: [0.3, 0.45],
      avg_sentence_len_range: [14, 22],
      paragraph_len_range: [35, 80],
    },
    version: 1,
    created_by: 'system',
    created_at: '',
    updated_at: '',
  },
  {
    id: 'mock-skill-prose',
    workspace_id: 'mock',
    name: '冷峻白描与短句对白',
    slot: 'prose_dialogue',
    slot_label: '文风与对话',
    description: '强化动词密度，减少形容词堆砌，对白带潜台词。',
    source_filename: 'crisp_prose.md',
    source_format: 'md',
    token_estimate: 560,
    is_truncated: false,
    excerpt: '用动作代替心理总结，用环境细节衬托人物压迫感。',
    metadata: {},
    style_metrics: {
      dialogue_ratio_range: [0.28, 0.48],
      avg_sentence_len_range: [12, 20],
      paragraph_len_range: [30, 75],
      max_em_dash_per_1k: 2,
    },
    version: 1,
    created_by: 'system',
    created_at: '',
    updated_at: '',
  },
  {
    id: 'mock-skill-deslop',
    workspace_id: 'mock',
    name: '去 AI 味精修红线',
    slot: 'deslop_polish',
    slot_label: '去 AI 味精修',
    description: '清除“嘴角勾起一抹弧度”“空气仿佛凝固”等高频套话。',
    source_filename: 'deslop_rules.md',
    source_format: 'md',
    token_estimate: 380,
    is_truncated: false,
    excerpt: '禁止总结性段尾感叹，禁止翻译腔连接词。',
    metadata: {},
    style_metrics: {
      banned_cliches: ['嘴角勾起', '空气仿佛凝固', '眼神一凛', '倒吸一口凉气'],
    },
    version: 1,
    created_by: 'system',
    created_at: '',
    updated_at: '',
  },
]

const MOCK_BOOK_SLOTS = (bookId: string): BookSkillSlotsResponse => ({
  book_id: bookId,
  book_version: 1,
  slots: {
    outline_rhythm: MOCK_SKILLS[0],
    prose_dialogue: MOCK_SKILLS[1],
    deslop_polish: MOCK_SKILLS[2],
  },
  priority_rule: PRIORITY_LOCK_LABEL,
  max_slot_chars: 6000,
})

const MOCK_REVIEW = (bookId: string, chapterNum: number): ChapterReviewResponse => ({
  book_id: bookId,
  chapter_num: chapterNum,
  status: 'reviewed',
  workflow_id: null,
  sidecar_status: 'completed',
  sidecar_elapsed_ms: 420,
  total_chars: 3180,
  local_gates: { passed: true, violations: [], change_count: 2 },
  sidecar_warnings: [],
  deslop_hits: [],
  profile_style_metrics: {
    char_count: 3180,
    paragraph_count: 64,
    avg_paragraph_chars: 49.7,
    dialogue_ratio: 0.36,
    exposition_ratio: 0.24,
    banned_hit_count: 1,
    banned_hits: ['空气仿佛凝固'],
    should_mark_style_dirty: false,
    violations: [],
  },
  style_drift_report: {
    status: 'ok',
    source: 'prose_dialogue',
    target: {},
    target_label: '冷峻白描与短句对白',
    measured: {
      char_count: 3180,
      paragraph_count: 64,
      avg_paragraph_chars: 49.7,
      sentence_count: 196,
      avg_sentence_len: 16.2,
      dialogue_ratio: 0.36,
      em_dash_count: 3,
      em_dash_per_1k: 0.94,
    },
    checks: [
      { metric: 'dialogue_ratio', label: '对话占比', actual: 0.36, target_range: [0.28, 0.48], passed: true },
      { metric: 'avg_sentence_len', label: '平均句长', actual: 16.2, target_range: [12, 20], passed: true },
      { metric: 'paragraph_len', label: '段落均长', actual: 49.7, target_range: [30, 75], passed: true },
    ],
    warnings: [],
  },
  style_dirty_flag: false,
  style_dirty_reason: '',
  updated_at: new Date().toISOString(),
})

function MetricBar({
  label,
  actual,
  range,
  format = (v: number) => String(v),
}: {
  label: string
  actual: number
  range: [number, number]
  format?: (v: number) => string
}) {
  const [min, max] = range
  const span = Math.max(0.001, max - min)
  const scaleMin = Math.max(0, min - span * 0.6)
  const scaleMax = max + span * 0.6
  const totalSpan = Math.max(0.001, scaleMax - scaleMin)
  const targetLeft = ((min - scaleMin) / totalSpan) * 100
  const targetWidth = ((max - min) / totalSpan) * 100
  const actualPct = Math.max(2, Math.min(98, ((actual - scaleMin) / totalSpan) * 100))
  const passed = actual >= min && actual <= max

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-foreground">{label}</span>
        <span className={passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
          {format(actual)} <span className="text-muted-foreground">（目标 {format(min)}–{format(max)}）</span>
        </span>
      </div>
      <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="absolute inset-y-0 rounded-full bg-primary/20"
          style={{ left: `${targetLeft}%`, width: `${targetWidth}%` }}
        />
        <div
          className={`absolute top-1/2 h-3.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm ${
            passed ? 'bg-emerald-600' : 'bg-amber-600'
          }`}
          style={{ left: `${actualPct}%` }}
        />
      </div>
    </div>
  )
}

export function StyleLabView() {
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const books = useStudioStore((s) => s.books)
  const queryClient = useQueryClient()

  const activeBook = useMemo(
    () => books.find((b) => b.id === activeBookId),
    [books, activeBookId]
  )
  const currentChapterNum = useMemo(() => {
    if (!activeBook) return 1
    for (const vol of activeBook.volumes) {
      const ch = vol.chapters.find((c) => c.id === activeBook.activeChapterId)
      if (ch) return ch.number
    }
    return activeBook.volumes[0]?.chapters[0]?.number ?? 1
  }, [activeBook])

  const [selectedPreset, setSelectedPreset] = useState<StylePresetId>(
    activeBook?.worldBible.defaultStylePreset ?? 'fierce_action'
  )
  const [previewPrompt, setPreviewPrompt] = useState(
    '林渊推开黑雨驿站的木门，檐水顺着斗笠滴落，柜台后的掌柜正不动声色地合上账册。'
  )
  const [previewSlot, setPreviewSlot] = useState<WritingSkillSlot>('prose_dialogue')
  const [previewResult, setPreviewResult] = useState<SkillPreviewResponse | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [savingSlot, setSavingSlot] = useState<WritingSkillSlot | null>(null)
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text })
    window.setTimeout(() => setToast(null), 3200)
  }

  const skillsQuery = useQuery({
    queryKey: ['writing-skills'],
    queryFn: () => (IS_MOCK_MODE ? Promise.resolve(MOCK_SKILLS) : listWritingSkillsApi()),
  })

  const bookSlotsQuery = useQuery({
    queryKey: ['book-writing-skills', activeBookId],
    queryFn: () =>
      IS_MOCK_MODE
        ? Promise.resolve(MOCK_BOOK_SLOTS(activeBookId))
        : getBookWritingSkillsApi(activeBookId),
    enabled: Boolean(activeBookId),
  })

  const reviewQuery = useQuery({
    queryKey: ['chapter-review', activeBookId, currentChapterNum],
    queryFn: () =>
      IS_MOCK_MODE
        ? Promise.resolve(MOCK_REVIEW(activeBookId, currentChapterNum))
        : getChapterReviewApi(activeBookId, currentChapterNum),
    enabled: Boolean(activeBookId),
  })

  const handleMountSkill = async (slot: WritingSkillSlot, skillId: string) => {
    if (!bookSlotsQuery.data) return
    setSavingSlot(slot)
    try {
      const nextSkillId = skillId || null
      if (IS_MOCK_MODE) {
        const skill = (skillsQuery.data ?? []).find((s) => s.id === nextSkillId) ?? null
        queryClient.setQueryData<BookSkillSlotsResponse>(
          ['book-writing-skills', activeBookId],
          (old) =>
            old
              ? {
                  ...old,
                  book_version: old.book_version + 1,
                  slots: { ...old.slots, [slot]: skill },
                }
              : old
        )
      } else {
        await updateBookWritingSkillsApi(activeBookId, bookSlotsQuery.data.book_version, {
          [slot]: nextSkillId,
        })
        queryClient.invalidateQueries({ queryKey: ['book-writing-skills', activeBookId] })
      }
      showToast('ok', nextSkillId ? '已更新槽位挂载' : '已卸载槽位技能')
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '挂载失败')
    } finally {
      setSavingSlot(null)
    }
  }

  const handlePreview = async () => {
    const mounted = bookSlotsQuery.data?.slots[previewSlot]
    if (!mounted) {
      showToast('err', '请先为该槽位挂载一个写作技能')
      return
    }
    setPreviewing(true)
    try {
      if (IS_MOCK_MODE) {
        const presetName = STYLE_PRESETS.find((p) => p.id === selectedPreset)?.name ?? selectedPreset
        setPreviewResult({
          book_id: activeBookId,
          skill_id: mounted.id,
          skill_name: mounted.name,
          slot: previewSlot,
          slot_label: mounted.slot_label,
          is_truncated: false,
          token_estimate: mounted.token_estimate,
          persisted: false,
          priority_rule: PRIORITY_LOCK_LABEL,
          preview_text:
            `【试写模式 · ${presetName} × ${mounted.name}】\n\n` +
            `木门在风里吱呀一声推开。檐角雨水砸在林渊斗笠边缘，碎成一线冷光。\n` +
            `柜台后，掌柜指尖一顿，啪地合上泛黄账册，抬眼时已换上一副笑脸：\n` +
            `“客官这身湿气，倒比今夜的雨还冷几分。”\n` +
            `林渊没接话，只在桌上放下一枚青铜旧钱，目光越过掌柜肩头，落向那扇虚掩的后窗。`,
        })
      } else {
        const res = await previewWritingSkillApi(activeBookId, {
          skill_id: mounted.id,
          slot: previewSlot,
          scene_prompt: previewPrompt,
          chapter_num: currentChapterNum,
        })
        setPreviewResult(res)
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '试写预览失败')
    } finally {
      setPreviewing(false)
    }
  }

  const allSkills = skillsQuery.data ?? []
  const drift = reviewQuery.data?.style_drift_report
  const profileMetrics = reviewQuery.data?.profile_style_metrics

  if (!activeBookId) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-sm text-muted-foreground">
        请先选择或创建一本书籍。
      </div>
    )
  }

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-background text-foreground">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-6 py-4">
        <div>
          <div className="flex items-center gap-2">
            <FlaskConical className="h-5 w-5 text-primary" />
            <h1 className="text-lg font-semibold tracking-tight">风格实验室</h1>
            <span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">
              第 {currentChapterNum} 章体检
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            优先级：{PRIORITY_LOCK_LABEL}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            skillsQuery.refetch()
            bookSlotsQuery.refetch()
            reviewQuery.refetch()
          }}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          刷新指标
        </button>
      </div>

      {/* Main split */}
      <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-6 lg:grid-cols-12">
        {/* Left column: Presets, 3 Skill Slots, Drift Dashboard */}
        <div className="space-y-5 lg:col-span-7">
          {/* Style Presets */}
          <section className="rounded-lg border border-border bg-card p-4">
            <div className="mb-3 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              <h2 className="text-sm font-semibold">文风预设</h2>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {STYLE_PRESETS.map((preset) => {
                const active = selectedPreset === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelectedPreset(preset.id)}
                    className={`rounded-md border p-3 text-left transition-all ${
                      active
                        ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                        : 'border-border bg-background hover:bg-accent/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-foreground">{preset.name}</span>
                      <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-secondary-foreground">
                        {preset.badge}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] font-medium text-primary/90">{preset.tagline}</p>
                    <p className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-muted-foreground">
                      {preset.description}
                    </p>
                  </button>
                )
              })}
            </div>
          </section>

          {/* 3-Slot Writing Skills */}
          <section className="rounded-lg border border-border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">3 槽位写作技能挂载</h2>
            <div className="space-y-3">
              {WRITING_SKILL_SLOTS.map((slot) => {
                const mounted = bookSlotsQuery.data?.slots[slot.id] ?? null
                const candidates = allSkills.filter((s) => s.slot === slot.id)
                return (
                  <div
                    key={slot.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-background/60 p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-foreground">{slot.label}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">{slot.id}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{slot.hint}</p>
                    </div>
                    <select
                      disabled={savingSlot === slot.id}
                      value={mounted?.id ?? ''}
                      onChange={(e) => handleMountSkill(slot.id, e.target.value)}
                      className="w-56 rounded-md border border-input bg-card px-2.5 py-1.5 text-xs text-foreground"
                    >
                      <option value="">（未挂载）</option>
                      {candidates.map((sk) => (
                        <option key={sk.id} value={sk.id}>
                          {sk.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )
              })}
            </div>
          </section>

          {/* Style Drift Dashboard */}
          <section className="rounded-lg border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-primary" />
                <h2 className="text-sm font-semibold">量化文风体检仪表盘（第 {currentChapterNum} 章）</h2>
              </div>
              {drift ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    drift.status === 'ok'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {drift.status === 'ok' ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <AlertTriangle className="h-3 w-3" />
                  )}
                  {drift.status === 'ok' ? '文风达标' : '检测到偏离'}
                </span>
              ) : (
                <span className="text-[11px] text-muted-foreground">暂无体检报告</span>
              )}
            </div>

            {drift?.checks && drift.checks.length > 0 ? (
              <div className="space-y-3.5">
                {drift.checks.map((chk) => (
                  <MetricBar
                    key={chk.metric}
                    label={chk.label}
                    actual={chk.actual}
                    range={chk.target_range}
                    format={(v) => (chk.metric.includes('ratio') ? `${Math.round(v * 100)}%` : v.toFixed(1))}
                  />
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                当前章节尚无量化文风偏离检测数据，运行审校或挂载带 `style_metrics` 的技能后可查看。
              </p>
            )}

            {profileMetrics && (
              <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-border pt-3 sm:grid-cols-4">
                <div className="rounded bg-muted/60 p-2 text-center">
                  <div className="text-[10px] text-muted-foreground">字数</div>
                  <div className="text-sm font-semibold">{profileMetrics.char_count}</div>
                </div>
                <div className="rounded bg-muted/60 p-2 text-center">
                  <div className="text-[10px] text-muted-foreground">对话占比</div>
                  <div className="text-sm font-semibold">
                    {Math.round(profileMetrics.dialogue_ratio * 100)}%
                  </div>
                </div>
                <div className="rounded bg-muted/60 p-2 text-center">
                  <div className="text-[10px] text-muted-foreground">段落均长</div>
                  <div className="text-sm font-semibold">{profileMetrics.avg_paragraph_chars.toFixed(1)}</div>
                </div>
                <div className="rounded bg-muted/60 p-2 text-center">
                  <div className="text-[10px] text-muted-foreground">禁用套话命中</div>
                  <div
                    className={`text-sm font-semibold ${
                      profileMetrics.banned_hit_count > 0 ? 'text-amber-600' : 'text-emerald-600'
                    }`}
                  >
                    {profileMetrics.banned_hit_count}
                  </div>
                </div>
              </div>
            )}

            {profileMetrics && profileMetrics.banned_hits.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-muted-foreground">命中词：</span>
                {profileMetrics.banned_hits.map((hit) => (
                  <span
                    key={hit}
                    className="rounded bg-amber-500/15 px-2 py-0.5 text-amber-800 dark:text-amber-300"
                  >
                    {hit}
                  </span>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right column: Live Try-Write Preview */}
        <div className="flex flex-col lg:col-span-5">
          <section className="flex h-full flex-col rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">一键试写预览对比</h2>
              <select
                value={previewSlot}
                onChange={(e) => setPreviewSlot(e.target.value as WritingSkillSlot)}
                className="rounded border border-input bg-background px-2 py-1 text-[11px]"
              >
                {WRITING_SKILL_SLOTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-3">
              <label className="mb-1 block text-xs text-muted-foreground">试写场景提示</label>
              <textarea
                rows={4}
                value={previewPrompt}
                onChange={(e) => setPreviewPrompt(e.target.value)}
                className="w-full resize-none rounded-md border border-input bg-background p-2.5 text-xs leading-relaxed"
              />
            </div>

            <button
              type="button"
              disabled={previewing}
              onClick={handlePreview}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {previewing ? '正在生成试写预览…' : '运行试写预览'}
            </button>

            <div className="mt-4 flex-1 overflow-y-auto rounded-md border border-border bg-background/70 p-4">
              {previewResult ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2 text-[11px] text-muted-foreground">
                    <span>技能：{previewResult.skill_name}</span>
                    <span>约 {previewResult.token_estimate} tokens · 不落库</span>
                  </div>
                  <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                    {previewResult.preview_text}
                  </div>
                </div>
              ) : (
                <div className="flex h-40 flex-col items-center justify-center text-center text-xs text-muted-foreground">
                  <FlaskConical className="mb-2 h-6 w-6 opacity-50" />
                  <p>点击上方「运行试写预览」即时对比当前文风预设与挂载技能的成稿效果。</p>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 rounded-md border px-4 py-2 text-xs font-medium shadow-md ${
            toast.kind === 'ok'
              ? 'border-emerald-500/40 bg-card text-emerald-700 dark:text-emerald-300'
              : 'border-destructive/40 bg-card text-destructive'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  )
}
