import { create } from 'zustand'
import {
  INITIAL_BYOK_CONFIG,
  INITIAL_FACT_SNAPSHOT,
  INITIAL_OPEN_LOOPS,
  INITIAL_VOLUMES,
  WORKSPACE_META,
} from '@/mocks/mockData'
import {
  IS_MOCK_MODE,
  patchChapter,
  patchOpenLoop,
  patchSnapshot,
  resumeWorkflowStream,
  startChapterGenerationStream,
  type WorkflowStreamHandle,
} from '@/services/workflowClient'
import type {
  ByokConfig,
  ByokProviderId,
  ChapterItem,
  DeslopDiff,
  FactSnapshot,
  GateWarning,
  OpenLoop,
  OptimisticLockConflict,
  SSEEventMessage,
  StylePresetId,
  VolumeNode,
  WorkflowCheckpoint,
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
let toastTimer: number | null = null

export function registerEditorBridge(bridge: EditorImperativeBridge | null) {
  editorBridge = bridge
}

function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim()
  if (trimmed.length <= 4) return 'sk-****'
  const prefix = trimmed.startsWith('sk-') ? 'sk-' : trimmed.slice(0, 2) + '-'
  return `${prefix}****${trimmed.slice(-4)}`
}

interface StudioToast {
  id: number
  message: string
  tone: 'info' | 'success' | 'warning'
}

interface StudioState {
  volumes: VolumeNode[]
  activeChapterId: string
  factSnapshot: FactSnapshot
  openLoops: OpenLoop[]
  stylePreset: StylePresetId
  instruction: string
  targetWordCount: number

  // BYOK Model & Encrypted Key State
  byokConfig: ByokConfig
  isByokModalOpen: boolean

  // 409 Optimistic Lock Conflict State
  optimisticLockConflict: OptimisticLockConflict | null

  // Workflow SSE & Resumable Checkpoint State
  workflowId: string | null
  workflowStep: WorkflowStep
  workflowLabel: string
  workflowProgress: number
  isStreamingDraft: boolean
  lastError: string | null
  workflowCheckpoint: WorkflowCheckpoint | null

  // Outline Human-in-the-Loop State
  outlineText: string
  outlineWaitMessage: string
  isOutlineConfirmed: boolean

  // Sidecar Review State
  gateWarnings: GateWarning[]
  deslopDiffs: DeslopDiff[]
  activeIssueId: string | null

  // Editor Live Stats & Feedback Toast
  liveWordCount: number
  cursorParagraphIndex: number
  actionToast: StudioToast | null

  // Actions
  showToast: (message: string, tone?: StudioToast['tone']) => void
  dismissToast: () => void
  selectChapter: (chapterId: string) => void
  setStylePreset: (preset: StylePresetId) => void
  setInstruction: (value: string) => void
  setTargetWordCount: (count: number) => void
  setOutlineText: (text: string) => void
  setActiveIssueId: (id: string | null) => void
  updateLiveStats: (wordCount: number, paragraphIndex: number) => void
  updateChapterContent: (chapterId: string, content: string, wordCount: number) => void

  // BYOK Modal Actions
  openByokModal: () => void
  closeByokModal: () => void
  saveByokConfig: (params: {
    provider: ByokProviderId
    model: string
    baseUrl: string
    rawApiKey?: string
  }) => void
  clearByokKey: () => void

  // Snapshot & OpenLoop Manual Calibration Actions
  simulateHistoricalChapterEdit: (chapterId: string) => void
  reconcileFactSnapshot: () => void
  updateSnapshotDimension: (dimKey: string, nextValue: string) => void
  updateOpenLoopItem: (
    loopId: string,
    patch: {
      summary?: string
      target_hint?: string
      status?: OpenLoop['status']
    }
  ) => void

  // 409 Optimistic Lock Conflict Actions
  triggerMock409Conflict: () => void
  resolveConflictRefresh: () => void
  resolveConflictForceOverwrite: () => void
  dismissConflictModal: () => void

  // Workflow Controls & Checkpoint Retry
  startGenerateChapter: () => void
  confirmOutlineAndDraft: () => void
  cancelGeneration: () => void
  triggerMockWorkflowFailure: () => void
  retryFailedWorkflow: () => void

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

export const useStudioStore = create<StudioState>((set, get) => {
  const handleWorkflowEvent = (msg: SSEEventMessage) => {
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
          lastError: null,
          workflowCheckpoint: null,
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
        set((s) => ({
          workflowStep: 'error',
          isStreamingDraft: false,
          lastError: `[${msg.data.code}] ${msg.data.message}`,
          workflowCheckpoint: {
            workflowId: msg.data.workflow_id,
            failedStep: s.isOutlineConfirmed ? 'drafting' : 'outline_generation',
            errorCode: msg.data.code,
            errorMessage: msg.data.message,
            savedArtifacts: s.isOutlineConfirmed
              ? ['context_snapshot', 'outline_confirmed']
              : ['context_snapshot'],
            canRetry: true,
          },
        }))
        activeStreamHandle = null
        break
      }
    }
  }

  return {
    volumes: INITIAL_VOLUMES,
    activeChapterId: 'ch_42',
    factSnapshot: INITIAL_FACT_SNAPSHOT,
    openLoops: INITIAL_OPEN_LOOPS,
    stylePreset: 'fierce_action',
    instruction: '承接第41章毒箭左肩伤势，在石洞深处回收第12章无舌青铜铃伏笔并引出黑风峡内鬼线索',
    targetWordCount: 3000,

    byokConfig: INITIAL_BYOK_CONFIG,
    isByokModalOpen: false,

    optimisticLockConflict: null,

    workflowId: null,
    workflowStep: 'idle',
    workflowLabel: '就绪 · 等待生成本章',
    workflowProgress: 0,
    isStreamingDraft: false,
    lastError: null,
    workflowCheckpoint: null,

    outlineText: '',
    outlineWaitMessage: '',
    isOutlineConfirmed: false,

    gateWarnings: [],
    deslopDiffs: [],
    activeIssueId: null,

    liveWordCount: 0,
    cursorParagraphIndex: 0,
    actionToast: null,

    showToast: (message, tone = 'info') => {
      if (toastTimer !== null) {
        window.clearTimeout(toastTimer)
      }
      const id = Date.now()
      set({ actionToast: { id, message, tone } })
      toastTimer = window.setTimeout(() => {
        toastTimer = null
        set((s) => (s.actionToast?.id === id ? { actionToast: null } : s))
      }, 3600)
    },

    dismissToast: () => {
      if (toastTimer !== null) {
        window.clearTimeout(toastTimer)
        toastTimer = null
      }
      set({ actionToast: null })
    },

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

    openByokModal: () => set({ isByokModalOpen: true }),
    closeByokModal: () => set({ isByokModalOpen: false }),

    saveByokConfig: ({ provider, model, baseUrl, rawApiKey }) => {
      const prev = get().byokConfig
      const nextMasked = rawApiKey ? maskApiKey(rawApiKey) : prev.maskedKey
      const hasKey = Boolean(nextMasked)
      set({
        byokConfig: {
          provider,
          model,
          baseUrl,
          maskedKey: nextMasked,
          hasKey,
          updatedAt: rawApiKey ? '刚刚（AES-256-GCM 已加密，明文已销毁）' : prev.updatedAt,
        },
      })
      get().showToast(
        rawApiKey
          ? `已加密保存 ${model}（掩码 ${nextMasked}），BGE-M3 向量库不受影响`
          : `已切换生成模型为 ${model}（沿用已保存密文密钥）`,
        'success'
      )
    },

    clearByokKey: () => {
      set((s) => ({
        byokConfig: {
          ...s.byokConfig,
          maskedKey: null,
          hasKey: false,
          updatedAt: null,
        },
      }))
      get().showToast('已清除当前工作区 BYOK 密钥', 'warning')
    },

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
      get().showToast(`第 ${target.number} 章已改写，后续快照已标记 is_dirty=true`, 'warning')
    },

    reconcileFactSnapshot: () => {
      const current = get().factSnapshot
      const nextVersion = current.version + 1
      if (!IS_MOCK_MODE) {
        void patchSnapshot(WORKSPACE_META.book_id, current.chapter_number, {
          facts: current.dimensions.map((d) => ({
            key: d.key,
            label: d.label,
            value: d.value,
          })),
          is_dirty: false,
        }).catch(() => {})
      }
      set((state) => ({
        factSnapshot: {
          ...state.factSnapshot,
          is_dirty: false,
          dirty_reason: undefined,
          version: nextVersion,
          updated_at: '刚刚校对同步',
        },
        volumes: state.volumes.map((vol) => ({
          ...vol,
          chapters: vol.chapters.map((ch) => ({ ...ch, is_dirty: false })),
        })),
      }))
      get().showToast(`已调用 patchSnapshot 校对同步（v${nextVersion}）`, 'success')
    },

    updateSnapshotDimension: (dimKey, nextValue) => {
      const trimmed = nextValue.trim()
      if (!trimmed) return
      const current = get().factSnapshot
      const nextDimensions = current.dimensions.map((d) =>
        d.key === dimKey ? { ...d, value: trimmed } : d
      )
      const nextVersion = current.version + 1

      if (!IS_MOCK_MODE) {
        void patchSnapshot(WORKSPACE_META.book_id, current.chapter_number, {
          facts: nextDimensions.map((d) => ({
            key: d.key,
            label: d.label,
            value: d.value,
          })),
          is_dirty: current.is_dirty,
        }).catch(() => {})
      }

      set({
        factSnapshot: {
          ...current,
          dimensions: nextDimensions,
          version: nextVersion,
          updated_at: '刚刚手动微调',
        },
      })
      get().showToast(`已通过 patchSnapshot 保存状态维度（v${nextVersion}）`, 'success')
    },

    updateOpenLoopItem: (loopId, patch) => {
      const state = get()
      const target = state.openLoops.find((l) => l.id === loopId)
      if (!target) return

      const nextStatus = patch.status ?? target.status
      const closedChapter =
        nextStatus === 'resolved'
          ? state.factSnapshot.chapter_number
          : nextStatus === 'open' || nextStatus === 'triggered'
            ? null
            : target.closed_chapter ?? null

      const nextSummary = patch.summary !== undefined ? patch.summary.trim() : target.summary
      const nextHint =
        patch.target_hint !== undefined ? patch.target_hint.trim() : target.target_hint

      if (!IS_MOCK_MODE) {
        void patchOpenLoop(target.uuid, {
          description: nextSummary,
          status: nextStatus === 'triggered' ? 'open' : nextStatus,
          closed_chapter: closedChapter,
        }).catch(() => {})
      }

      set({
        openLoops: state.openLoops.map((loop) =>
          loop.id === loopId
            ? {
                ...loop,
                summary: nextSummary,
                target_hint: nextHint,
                status: nextStatus,
                closed_chapter: closedChapter,
              }
            : loop
        ),
      })

      const statusLabel =
        nextStatus === 'resolved'
          ? `已标记回收（第${closedChapter}章）`
          : nextStatus === 'abandoned'
            ? '已标记废弃'
            : patch.summary !== undefined
              ? '已微调伏笔描述'
              : '已重新开启追踪'
      get().showToast(`${loopId} ${statusLabel}（patchOpenLoop）`, 'success')
    },

    triggerMock409Conflict: () => {
      const state = get()
      const chapter =
        findChapter(state.volumes, state.activeChapterId) ??
        findChapter(state.volumes, 'ch_42') ??
        state.volumes[0].chapters[0]

      const localText =
        chapter.content.trim() ||
        '钟乳石顶的水滴啪嗒砸在青石上，林玄按住发麻的左肩，单手倒提残锋铁剑戒备洞口脚步声。'

      const serverText =
        '【远端修订版】钟乳石顶的水滴砸在青石上，激起清脆回音。林玄以右手死死勒紧左肩止血布条，耳廓捕捉到洞外寒潭水面传来的六道轻重不一的涉水声——血影卫统领亲自下水合围了。\n\n他退入石洞深处，怀中无舌青铜铃竟无风自颤。'

      set({
        optimisticLockConflict: {
          chapterId: chapter.id,
          chapterNumber: chapter.number,
          chapterTitle: chapter.title,
          localVersion: chapter.version,
          serverVersion: chapter.version + 1,
          serverUpdatedBy: '协同编辑 · 主编老周',
          serverUpdatedAt: '12 秒前',
          localContent: localText,
          serverContent: serverText,
        },
      })
    },

    resolveConflictRefresh: () => {
      const conflict = get().optimisticLockConflict
      if (!conflict) return
      const wordCount = conflict.serverContent.replace(/\s+/g, '').length
      set((state) => ({
        optimisticLockConflict: null,
        liveWordCount: wordCount,
        volumes: state.volumes.map((vol) => ({
          ...vol,
          chapters: vol.chapters.map((ch) =>
            ch.id === conflict.chapterId
              ? {
                  ...ch,
                  content: conflict.serverContent,
                  word_count: wordCount,
                  version: conflict.serverVersion,
                }
              : ch
          ),
        })),
      }))
      editorBridge?.loadChapterContent(conflict.serverContent)
      get().showToast(
        `已拉取远端最新内容，乐观锁版本已同步至 v${conflict.serverVersion}`,
        'success'
      )
    },

    resolveConflictForceOverwrite: () => {
      const conflict = get().optimisticLockConflict
      if (!conflict) return
      const nextVersion = conflict.serverVersion + 1

      if (!IS_MOCK_MODE) {
        void patchChapter(WORKSPACE_META.book_id, conflict.chapterNumber, {
          content: conflict.localContent,
        }).catch(() => {})
      }

      set((state) => ({
        optimisticLockConflict: null,
        volumes: state.volumes.map((vol) => ({
          ...vol,
          chapters: vol.chapters.map((ch) =>
            ch.id === conflict.chapterId ? { ...ch, version: nextVersion } : ch
          ),
        })),
      }))
      get().showToast(
        `已强制覆盖保存本地草稿，乐观锁推进至 v${nextVersion}`,
        'warning'
      )
    },

    dismissConflictModal: () => set({ optimisticLockConflict: null }),

    startGenerateChapter: () => {
      const state = get()
      if (activeStreamHandle) {
        activeStreamHandle.cancel()
        activeStreamHandle = null
      }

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
        workflowCheckpoint: null,
        outlineText: '',
        outlineWaitMessage: '',
        isOutlineConfirmed: false,
        gateWarnings: [],
        deslopDiffs: [],
        activeIssueId: null,
      })

      activeStreamHandle = startChapterGenerationStream({
        bookId: WORKSPACE_META.book_id,
        chapterId: targetChapter.id,
        chapterNumber: targetChapter.number,
        stylePreset: state.stylePreset,
        instruction: state.instruction,
        onEvent: handleWorkflowEvent,
      })
    },

    confirmOutlineAndDraft: () => {
      const state = get()
      if (!activeStreamHandle || state.workflowStep !== 'wait_confirm') return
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

    triggerMockWorkflowFailure: () => {
      if (activeStreamHandle) {
        activeStreamHandle.cancel()
        activeStreamHandle = null
      }
      const state = get()
      const wfId = state.workflowId ?? `wf_mock_${Date.now().toString(36)}`
      const preservedOutline =
        state.outlineText.trim() ||
        `【第42章细纲 · 已持久化至 step_artifacts】\n1. 绝境止血：承接第41章左肩毒箭伤，右手单剑布防。\n2. 伏笔回收：暗道深处以心头血滴入第12章无舌青铜铃开启九头蛇黑碑。\n3. 悬念收尾：引出青云宗内鬼线索。`

      set({
        workflowId: wfId,
        workflowStep: 'error',
        workflowLabel: '工作流在 drafting 阶段异常中断（断点产物已保留）',
        workflowProgress: 58,
        isStreamingDraft: false,
        outlineText: preservedOutline,
        isOutlineConfirmed: true,
        lastError:
          '[LLM_STREAM_TIMEOUT] 上游生成模型响应超时（HTTP 504），已持久化细纲产物至 workflows.step_artifacts，无需重跑细纲。',
        workflowCheckpoint: {
          workflowId: wfId,
          failedStep: 'drafting',
          errorCode: 'LLM_STREAM_TIMEOUT',
          errorMessage:
            '上游生成模型响应超时（HTTP 504），已持久化细纲产物至 workflows.step_artifacts，支持从 drafting 节点直接断点续传。',
          savedArtifacts: ['context_snapshot_v3', 'outline_confirmed'],
          canRetry: true,
        },
      })
      get().showToast('已模拟工作流在 drafting 阶段中断，可在右栏点击断点续传重试', 'warning')
    },

    retryFailedWorkflow: () => {
      const state = get()
      const cp = state.workflowCheckpoint
      if (!cp) return

      if (activeStreamHandle) {
        activeStreamHandle.cancel()
        activeStreamHandle = null
      }

      editorBridge?.resetForStreaming()
      set({
        workflowStep: 'drafting',
        workflowLabel: `正在调用 retryWorkflow 从 ${cp.failedStep} 断点续传…`,
        workflowProgress: 60,
        isStreamingDraft: true,
        lastError: null,
        workflowCheckpoint: null,
        gateWarnings: [],
        deslopDiffs: [],
        activeIssueId: null,
        liveWordCount: 0,
      })

      get().showToast(`已触发 retryWorkflow（from_step: ${cp.failedStep}）`, 'info')

      activeStreamHandle = resumeWorkflowStream({
        workflowId: cp.workflowId,
        fromStep: cp.failedStep,
        onEvent: handleWorkflowEvent,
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
  }
})
