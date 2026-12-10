import { create } from 'zustand'
import {
  INITIAL_FACT_SNAPSHOT,
  INITIAL_OPEN_LOOPS,
  INITIAL_VOLUMES,
  WORKSPACE_META,
} from '@/mocks/mockData'
import {
  IS_MOCK_MODE,
  patchSnapshot,
  startChapterGenerationStream,
  type WorkflowStreamHandle,
} from '@/services/workflowClient'
import type {
  ChapterItem,
  DeslopDiff,
  FactSnapshot,
  GateWarning,
  OpenLoop,
  SSEEventMessage,
  StylePresetId,
  VolumeNode,
  WorkflowStep,
} from '@/types/studio'

export interface EditorImperativeBridge {
  resetForStreaming: () => void
  appendDraftDelta: (delta: string) => void
  replaceExactText: (originalText: string, suggestedText: string, paragraphHint?: number) => boolean
  scrollToParagraph: (paragraphIndex: number, issueId?: string) => void
  loadChapterContent: (plainText: string) => void
}

let activeStreamHandle: WorkflowStreamHandle | null = null
let editorBridge: EditorImperativeBridge | null = null

export function registerEditorBridge(bridge: EditorImperativeBridge | null) {
  editorBridge = bridge
}

interface StudioState {
  volumes: VolumeNode[]
  activeChapterId: string
  factSnapshot: FactSnapshot
  openLoops: OpenLoop[]
  stylePreset: StylePresetId
  instruction: string
  targetWordCount: number

  // Workflow SSE State
  workflowId: string | null
  workflowStep: WorkflowStep
  workflowLabel: string
  workflowProgress: number
  isStreamingDraft: boolean
  lastError: string | null

  // Outline Human-in-the-Loop State
  outlineText: string
  outlineWaitMessage: string
  isOutlineConfirmed: boolean

  // Sidecar Review State
  gateWarnings: GateWarning[]
  deslopDiffs: DeslopDiff[]
  activeIssueId: string | null

  // Editor Live Stats
  liveWordCount: number
  cursorParagraphIndex: number

  // Actions
  selectChapter: (chapterId: string) => void
  setStylePreset: (preset: StylePresetId) => void
  setInstruction: (value: string) => void
  setTargetWordCount: (count: number) => void
  setOutlineText: (text: string) => void
  setActiveIssueId: (id: string | null) => void
  updateLiveStats: (wordCount: number, paragraphIndex: number) => void
  updateChapterContent: (chapterId: string, content: string, wordCount: number) => void

  // Snapshot Dirty & Historical Edit Simulation
  simulateHistoricalChapterEdit: (chapterId: string) => void
  reconcileFactSnapshot: () => void

  // Workflow Controls
  startGenerateChapter: () => void
  confirmOutlineAndDraft: () => void
  cancelGeneration: () => void

  // Sidecar Actions
  adoptDeslopDiff: (diffId: string) => boolean
  dismissDeslopDiff: (diffId: string) => void
  dismissGateWarning: (warningId: string) => void
  focusIssueInEditor: (paragraphIndex: number, issueId: string) => void
}

function findChapter(volumes: VolumeNode[], chapterId: string): ChapterItem | undefined {
  for (const vol of volumes) {
    const hit = vol.chapters.find((c) => c.id === chapterId)
    if (hit) return hit
  }
  return undefined
}

export const useStudioStore = create<StudioState>((set, get) => ({
  volumes: INITIAL_VOLUMES,
  activeChapterId: 'ch_42',
  factSnapshot: INITIAL_FACT_SNAPSHOT,
  openLoops: INITIAL_OPEN_LOOPS,
  stylePreset: 'fierce_action',
  instruction: '承接第41章毒箭左肩伤势，在石洞深处回收第12章无舌青铜铃伏笔并引出黑风峡内鬼线索',
  targetWordCount: 3000,

  workflowId: null,
  workflowStep: 'idle',
  workflowLabel: '就绪 · 等待生成本章',
  workflowProgress: 0,
  isStreamingDraft: false,
  lastError: null,

  outlineText: '',
  outlineWaitMessage: '',
  isOutlineConfirmed: false,

  gateWarnings: [],
  deslopDiffs: [],
  activeIssueId: null,

  liveWordCount: 0,
  cursorParagraphIndex: 0,

  selectChapter: (chapterId) => {
    const state = get()
    if (state.activeChapterId === chapterId) return
    const chapter = findChapter(state.volumes, chapterId)
    if (!chapter) return
    set({
      activeChapterId: chapterId,
      activeIssueId: null,
      liveWordCount: chapter.word_count,
    })
    editorBridge?.loadChapterContent(chapter.content)
  },

  setStylePreset: (preset) => set({ stylePreset: preset }),
  setInstruction: (value) => set({ instruction: value }),
  setTargetWordCount: (count) => set({ targetWordCount: count }),
  setOutlineText: (text) => set({ outlineText: text }),
  setActiveIssueId: (id) => set({ activeIssueId: id }),

  updateLiveStats: (wordCount, paragraphIndex) =>
    set((s) =>
      s.liveWordCount === wordCount && s.cursorParagraphIndex === paragraphIndex
        ? s
        : { liveWordCount: wordCount, cursorParagraphIndex: paragraphIndex }
    ),

  updateChapterContent: (chapterId, content, wordCount) =>
    set((state) => ({
      volumes: state.volumes.map((vol) => ({
        ...vol,
        chapters: vol.chapters.map((ch) =>
          ch.id === chapterId ? { ...ch, content, word_count: wordCount } : ch
        ),
      })),
    })),

  simulateHistoricalChapterEdit: (chapterId) => {
    const state = get()
    const target = findChapter(state.volumes, chapterId)
    if (!target) return
    set({
      volumes: state.volumes.map((vol) => ({
        ...vol,
        chapters: vol.chapters.map((ch) =>
          ch.id === chapterId
            ? { ...ch, version: ch.version + 1 }
            : ch.number > target.number
              ? { ...ch, is_dirty: true }
              : ch
        ),
      })),
      factSnapshot: {
        ...state.factSnapshot,
        is_dirty: true,
        dirty_reason: `第 ${target.number} 章《${target.title}》刚被历史改写（v${target.version + 1}），系统已异步重算 lore_chunks 并将后续快照置为 dirty，请校对。`,
      },
    })
  },

  reconcileFactSnapshot: () => {
    const current = get().factSnapshot
    if (!IS_MOCK_MODE) {
      void patchSnapshot(WORKSPACE_META.book_id, current.chapter_number, {
        is_dirty: false,
      }).catch(() => {
        // 保留本地提示；真实后端错误由接口日志暴露
      })
    }
    set((state) => ({
      factSnapshot: {
        ...state.factSnapshot,
        is_dirty: false,
        dirty_reason: undefined,
        version: state.factSnapshot.version + 1,
        updated_at: '刚刚校对同步',
      },
      volumes: state.volumes.map((vol) => ({
        ...vol,
        chapters: vol.chapters.map((ch) => ({ ...ch, is_dirty: false })),
      })),
    }))
  },

  startGenerateChapter: () => {
    const state = get()
    if (activeStreamHandle) {
      activeStreamHandle.cancel()
      activeStreamHandle = null
    }

    // 切回当前待写章节（默认第42章）
    const activeChapter = findChapter(state.volumes, state.activeChapterId)
    const targetChapter =
      activeChapter && activeChapter.status === 'writing'
        ? activeChapter
        : findChapter(state.volumes, 'ch_42') ?? state.volumes[0].chapters[0]

    set({
      activeChapterId: targetChapter.id,
      workflowStep: 'context_retrieval',
      workflowLabel: '初始化工作流...',
      workflowProgress: 5,
      isStreamingDraft: false,
      lastError: null,
      outlineText: '',
      outlineWaitMessage: '',
      isOutlineConfirmed: false,
      gateWarnings: [],
      deslopDiffs: [],
      activeIssueId: null,
    })

    const handleEvent = (msg: SSEEventMessage) => {
      switch (msg.event) {
        case 'step_change': {
          set({
            workflowId: msg.data.workflow_id,
            workflowStep: msg.data.step,
            workflowLabel: msg.data.label,
            workflowProgress: msg.data.progress,
            isStreamingDraft: msg.data.step === 'drafting',
          })
          break
        }
        case 'outline_delta': {
          set((s) => ({ outlineText: s.outlineText + msg.data.delta }))
          break
        }
        case 'wait_confirm': {
          set({
            workflowStep: 'wait_confirm',
            outlineWaitMessage: msg.data.message,
            isOutlineConfirmed: false,
          })
          break
        }
        case 'draft_delta': {
          // 关键：直接通过 ProseMirror 事务增量写入，严禁触发全量 React 重渲染或 setContent
          editorBridge?.appendDraftDelta(msg.data.delta)
          break
        }
        case 'gate_warning': {
          const incoming = msg.data.warning
          set((s) => ({
            gateWarnings: s.gateWarnings.some((w) => w.id === incoming.id)
              ? s.gateWarnings
              : [...s.gateWarnings, { ...incoming, status: 'pending' }],
          }))
          break
        }
        case 'deslop_diff': {
          const incoming = msg.data.diff
          set((s) => ({
            deslopDiffs: s.deslopDiffs.some((d) => d.id === incoming.id)
              ? s.deslopDiffs
              : [...s.deslopDiffs, { ...incoming, status: 'pending' }],
          }))
          break
        }
        case 'completed': {
          set((s) => ({
            workflowStep: 'completed',
            workflowProgress: 100,
            isStreamingDraft: false,
            volumes: s.volumes.map((vol) => ({
              ...vol,
              chapters: vol.chapters.map((ch) =>
                ch.id === s.activeChapterId
                  ? {
                      ...ch,
                      word_count: msg.data.total_chars,
                      version: msg.data.version,
                    }
                  : ch
              ),
            })),
          }))
          activeStreamHandle = null
          break
        }
        case 'error': {
          set({
            workflowStep: 'error',
            isStreamingDraft: false,
            lastError: `[${msg.data.code}] ${msg.data.message}`,
          })
          activeStreamHandle = null
          break
        }
      }
    }

    activeStreamHandle = startChapterGenerationStream({
      bookId: WORKSPACE_META.book_id,
      chapterId: targetChapter.id,
      chapterNumber: targetChapter.number,
      stylePreset: state.stylePreset,
      instruction: state.instruction,
      onEvent: handleEvent,
    })
  },

  confirmOutlineAndDraft: () => {
    const state = get()
    if (!activeStreamHandle || state.workflowStep !== 'wait_confirm') return
    // 清空画布准备流式写入本章正文
    editorBridge?.resetForStreaming()
    set({
      isOutlineConfirmed: true,
      isStreamingDraft: true,
      liveWordCount: 0,
    })
    activeStreamHandle.confirmOutline(state.outlineText)
  },

  cancelGeneration: () => {
    if (activeStreamHandle) {
      activeStreamHandle.cancel()
      activeStreamHandle = null
    }
    set({
      workflowStep: 'idle',
      workflowLabel: '已手动终止生成',
      workflowProgress: 0,
      isStreamingDraft: false,
    })
  },

  adoptDeslopDiff: (diffId) => {
    const state = get()
    const target = state.deslopDiffs.find((d) => d.id === diffId)
    if (!target || target.status !== 'pending') return false

    const replaced =
      editorBridge?.replaceExactText(
        target.original_text,
        target.suggested_text,
        target.paragraph_index
      ) ?? false

    if (replaced) {
      set((s) => ({
        deslopDiffs: s.deslopDiffs.map((d) =>
          d.id === diffId ? { ...d, status: 'adopted' } : d
        ),
        activeIssueId: s.activeIssueId === diffId ? null : s.activeIssueId,
      }))
    }
    return replaced
  },

  dismissDeslopDiff: (diffId) =>
    set((s) => ({
      deslopDiffs: s.deslopDiffs.map((d) =>
        d.id === diffId ? { ...d, status: 'dismissed' } : d
      ),
      activeIssueId: s.activeIssueId === diffId ? null : s.activeIssueId,
    })),

  dismissGateWarning: (warningId) =>
    set((s) => ({
      gateWarnings: s.gateWarnings.map((w) =>
        w.id === warningId ? { ...w, status: 'dismissed' } : w
      ),
      activeIssueId: s.activeIssueId === warningId ? null : s.activeIssueId,
    })),

  focusIssueInEditor: (paragraphIndex, issueId) => {
    set({ activeIssueId: issueId })
    editorBridge?.scrollToParagraph(paragraphIndex, issueId)
  },
}))
