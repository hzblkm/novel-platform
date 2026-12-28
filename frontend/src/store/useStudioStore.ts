import { create } from 'zustand'
import { rollbackWorkflowApi } from '@/api/pending'
import type { BookBlueprint, BranchMode } from '@/api/prewriting'
import type { WritingSkillSlot } from '@/api/skills'
import {
  bindBookTrendProfile as bindBookTrendProfileApi,
  getTrendProfile,
  styleRewriteChapterApi,
  TrendProfileApiError,
  type TrendProfileSummary,
} from '@/api/trendProfile'
import {
  INITIAL_BOOKS,
  INITIAL_BYOK_CONFIG,
  WORKSPACE_META,
} from '@/mocks/mockData'
import {
  ApiConflictError,
  clearByokKeyApi,
  createBookApi,
  createChapterApi,
  DEFAULT_WORKSPACE_ID,
  deleteBook as deleteBookApi,
  deleteLoreDocumentApi,
  getByokSettingsApi,
  getChapterApi,
  getChapterReviewApi,
  IS_MOCK_MODE,
  isValidWorkflowId,
  listBooks,
  listChaptersApi,
  listLoreDocumentsApi,
  listOpenLoopsApi,
  listSnapshotsApi,
  patchChapter,
  patchOpenLoop,
  patchSnapshot,
  requestReviewPatchApi,
  rerunChapterReviewApi,
  resyncChapterSnapshotApi,
  resumeWorkflowStream,
  type ChapterReviewResponse,
  saveByokSettingsApi,
  startChapterGenerationStream,
  updateWorldBibleApi,
  uploadLoreDocumentApi,
  type WorkflowStreamHandle,
} from '@/services/workflowClient'
import {
  DEFAULT_15_DIMENSIONS,
  mapBookSummaryToProject,
  mapByokSettings,
  mapChaptersToVolumes,
  mapLoreDocuments,
  mapOpenLoops,
  mapSnapshotSummary,
  mapWorldBible,
} from '@/services/studioMappers'
import type {
  BookProject,
  ByokConfig,
  ByokProviderId,
  ChapterItem,
  DeslopDiff,
  FactSnapshot,
  GateWarning,
  HardConstraintRule,
  HookOption,
  LoreDocument,
  OpenLoop,
  OptimisticLockConflict,
  SSEEventMessage,
  StylePresetId,
  VolumeNode,
  WorkflowCheckpoint,
  WorkflowStep,
  WorldBible,
} from '@/types/studio'

export interface EditorImperativeBridge {
  resetForStreaming: () => void
  appendDraftDelta: (delta: string) => void
  replaceExactText: (originalText: string, suggestedText: string, paragraphHint?: number) => boolean
  scrollToParagraph: (paragraphIndex: number, issueId?: string) => void
  loadChapterContent: (plainText: string) => void
}

let activeStreamHandle: WorkflowStreamHandle | null = null
let pendingAutoConfirmOutline: string | null = null
let editorBridge: EditorImperativeBridge | null = null
let toastTimer: number | null = null
let autosaveTimer: number | null = null
const ACTIVE_BOOK_STORAGE_KEY = 'novel_platform_active_book_id'
const ACTIVE_CHAPTER_STORAGE_KEY = 'novel_platform_active_chapter_num'

export function registerEditorBridge(bridge: EditorImperativeBridge | null) {
  editorBridge = bridge
}

function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim()
  if (trimmed.length <= 4) return 'sk-****'
  const prefix = trimmed.startsWith('sk-') ? 'sk-' : trimmed.slice(0, 2) + '-'
  return `${prefix}****${trimmed.slice(-4)}`
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

interface StudioToast {
  id: number
  message: string
  tone: 'info' | 'success' | 'warning'
}

interface StudioState {
  // Workspace Navigation, Pre-Writing Hub & 3-Tier Outline Studio
  activeWorkspaceView: 'studio' | 'prewriting' | 'assets' | 'settings'
  pendingAssetsTab: 'references' | 'templates' | 'skills' | null
  pendingPrewritingCheckout: { kitId: string; blueprint: BookBlueprint } | null
  isOutlineDrawerOpen: boolean
  activeBranchMode: BranchMode
  activeTrendProfile: TrendProfileSummary | null
  isStyleRewriting: boolean
  chapterReview: ChapterReviewResponse | null
  isReviewingChapter: boolean
  isPatchingWarningId: string | null
  isResyncingSnapshot: boolean
  isRollingBackWorkflow: boolean
  pendingRefreshTick: number
  bumpPendingRefresh: () => void
  rollbackActiveWorkflow: () => Promise<boolean>
  replaceSnippetInEditor: (originalText: string, replacement: string, paragraphIndex?: number) => boolean
  loadChapterReview: (bookId: string, chapterNum: number) => Promise<void>
  rerunActiveChapterReview: () => Promise<void>
  generatePatchForWarning: (warningId: string) => Promise<void>

  // Multi-book Shelf & World Bible
  books: BookProject[]
  activeBookId: string
  worldBible: WorldBible
  loreDocuments: LoreDocument[]
  isBookSwitcherOpen: boolean
  isWorldBibleOpen: boolean
  isTitleBlurbOpen: boolean
  isBatchAuditOpen: boolean

  // Active Book Workspace State
  volumes: VolumeNode[]
  activeChapterId: string
  chapterSkillOverrides: Record<string, Partial<Record<WritingSkillSlot, string | null>>>
  chapterModelProfileId: string | null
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
  outlineHookOptions: HookOption[]
  selectedHookIndex: number | null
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
  hydrateWorkspace: () => Promise<void>
  refreshActiveBook: (bookId?: string, preferredChapterNum?: number) => Promise<void>
  createNextChapter: () => Promise<void>
  renameChapter: (chapterId: string, nextTitle: string) => Promise<void>
  showToast: (message: string, tone?: StudioToast['tone']) => void
  dismissToast: () => void
  selectChapter: (chapterId: string) => void
  setStylePreset: (preset: StylePresetId) => void
  setInstruction: (value: string) => void
  setTargetWordCount: (count: number) => void
  setOutlineText: (text: string) => void
  selectOutlineHook: (index: number | null) => void
  setActiveIssueId: (id: string | null) => void
  updateLiveStats: (wordCount: number, paragraphIndex: number) => void
  updateChapterContent: (chapterId: string, content: string, wordCount: number) => void

  // Bookshelf, World Bible, Lore Import & Full-Book Export Actions
  openBookSwitcher: () => void
  closeBookSwitcher: () => void
  openWorldBible: () => void
  closeWorldBible: () => void
  openTitleBlurb: () => void
  closeTitleBlurb: () => void
  openBatchAudit: () => void
  closeBatchAudit: () => void
  setChapterSkillOverride: (
    chapterId: string,
    slot: WritingSkillSlot,
    skillId: string | null,
    clearIfMatchesDefault?: boolean
  ) => void
  clearChapterSkillOverrides: (chapterId?: string) => void
  setChapterModelProfileId: (profileId: string | null) => void
  applyBatchAuditChapter: (
    chapterId: string,
    revisedContent: string,
    newVersion: number,
    newWordCount: number
  ) => void
  switchBook: (bookId: string) => void
  deleteBook: (bookId: string) => Promise<boolean>
  createNewBook: (params: {
    title: string
    genre: string
    defaultStylePreset: StylePresetId
    targetWords: number
    synopsis: string
    hardConstraints: HardConstraintRule[]
  }) => void
  saveWorldBible: (nextBible: WorldBible) => void
  importLoreDocument: (params: { filename: string; content: string }) => void
  deleteLoreDocument: (docId: string) => void
  exportFullBook: (format: 'md' | 'txt') => void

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
  simulateHistoricalChapterEdit: (chapterId?: string) => void
  reconcileFactSnapshot: () => void
  resyncActiveChapterSnapshot: () => Promise<void>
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

  // Pre-Writing Hub & 3-Tier Outline Studio Actions
  setActiveWorkspaceView: (view: 'studio' | 'prewriting' | 'assets' | 'settings') => void
  openAssetsTab: (tab: 'references' | 'templates' | 'skills') => void
  clearPendingAssetsTab: () => void
  setPendingPrewritingCheckout: (
    item: { kitId: string; blueprint: BookBlueprint } | null
  ) => void
  openOutlineDrawer: () => void
  closeOutlineDrawer: () => void
  setActiveBranchMode: (mode: BranchMode) => void
  registerInstantiatedBook: (params: {
    bookId: string
    title: string
    branchMode: BranchMode
    blueprint?: BookBlueprint
    openOutlineAfter?: boolean
    trendProfileId?: string | null
    trendProfileVersion?: number | null
  }) => Promise<void>
  injectBeatsToWaitConfirm: (
    chapterNum: number,
    renderedOutline: string,
    options?: { startLiveWorkflow?: boolean; chapterTitle?: string }
  ) => Promise<void>
  loadBookTrendProfile: (profileId?: string | null) => Promise<void>
  bindBookTrendProfile: (profileId: string | null) => Promise<void>
  styleRewriteActiveChapter: () => Promise<void>

  // Sidecar Actions
  adoptDeslopDiff: (diffId: string) => boolean
  dismissDeslopDiff: (diffId: string) => void
  dismissGateWarning: (warningId: string) => void
  exemptGateWarningAsHardRule: (warningId: string) => void
  focusIssueInEditor: (paragraphIndex: number, issueId: string) => void
}

function findChapter(volumes: VolumeNode[], chapterId: string): ChapterItem | undefined {
  for (const vol of volumes) {
    const hit = vol.chapters.find((c) => c.id === chapterId)
    if (hit) return hit
  }
  return undefined
}

function syncCurrentBookIntoShelf(state: StudioState): BookProject[] {
  return state.books.map((book) =>
    book.id === state.activeBookId
      ? {
          ...book,
          worldBible: state.worldBible,
          volumes: state.volumes,
          activeChapterId: state.activeChapterId,
          factSnapshot: state.factSnapshot,
          openLoops: state.openLoops,
          loreDocuments: state.loreDocuments,
        }
      : book
  )
}

const initialPrimaryBook = INITIAL_BOOKS[0]

const LIVE_EMPTY_WORLD_BIBLE: WorldBible = {
  title: '加载中…',
  genre: '长篇连载',
  defaultStylePreset: 'fierce_action',
  targetWords: 1000000,
  synopsis: '',
  hardConstraints: [],
  updatedAt: '',
}

const LIVE_EMPTY_SNAPSHOT: FactSnapshot = {
  id: 'snap_loading',
  workspace_id: DEFAULT_WORKSPACE_ID,
  created_by: DEFAULT_WORKSPACE_ID,
  version: 1,
  chapter_id: '',
  chapter_number: 1,
  is_dirty: false,
  updated_at: '正在从数据库同步…',
  dimensions: DEFAULT_15_DIMENSIONS.map((d) => ({ ...d })),
}

const LIVE_EMPTY_BYOK: ByokConfig = {
  provider: 'openai',
  model: 'openai/deepseek-v4.1-flash',
  baseUrl: '',
  maskedKey: null,
  hasKey: false,
  updatedAt: null,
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
        if (pendingAutoConfirmOutline !== null && activeStreamHandle) {
          const confirmedOutline = pendingAutoConfirmOutline
          pendingAutoConfirmOutline = null
          editorBridge?.resetForStreaming()
          set({
            outlineText: confirmedOutline,
            outlineWaitMessage: msg.data.message,
            isOutlineConfirmed: true,
            isStreamingDraft: true,
            workflowStep: 'drafting',
            workflowLabel: '已按大纲节拍确认细纲，正在流式撰写正文…',
            workflowProgress: 55,
            liveWordCount: 0,
          })
          activeStreamHandle.confirmOutline(confirmedOutline)
          break
        }
        set({
          workflowStep: 'wait_confirm',
          outlineText: msg.data.outline_full || get().outlineText,
          outlineWaitMessage: msg.data.message,
          outlineHookOptions: msg.data.hook_options ?? [],
          selectedHookIndex:
            msg.data.hook_options && msg.data.hook_options.length > 0 ? 0 : null,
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
        const hadTempOverrides = Boolean(
          get().chapterSkillOverrides[get().activeChapterId] &&
            Object.keys(get().chapterSkillOverrides[get().activeChapterId] ?? {}).length > 0
        )
        const hadTempModel = Boolean(get().chapterModelProfileId)
        set((s) => {
          const nextOverrides = { ...s.chapterSkillOverrides }
          delete nextOverrides[s.activeChapterId]
          return {
            workflowStep: 'completed',
            workflowLabel: '本章生成并落库完成',
            workflowProgress: 100,
            isStreamingDraft: false,
            lastError: null,
            workflowCheckpoint: null,
            pendingRefreshTick: s.pendingRefreshTick + 1,
            chapterSkillOverrides: nextOverrides,
            chapterModelProfileId: null,
            volumes: s.volumes.map((vol) => ({
              ...vol,
              chapters: vol.chapters.map((ch) =>
                ch.id === s.activeChapterId
                  ? {
                      ...ch,
                      title: msg.data.chapter_title?.trim() || ch.title,
                      word_count: msg.data.total_chars,
                      version: msg.data.version,
                    }
                  : ch
              ),
            })),
          }
        })
        activeStreamHandle = null
        if (hadTempOverrides || hadTempModel) {
          get().showToast(
            hadTempOverrides && hadTempModel
              ? '已按本章临时 Skill 与模型生成，均已恢复默认'
              : hadTempModel
                ? '已按本章临时模型生成，已恢复跟随任务路由'
                : '已按本章临时 Skill 生成，槽位已恢复全书默认',
            'success'
          )
        }
        if (!IS_MOCK_MODE) {
          const st = get()
          const curCh = findChapter(st.volumes, st.activeChapterId)
          void st.refreshActiveBook(st.activeBookId, curCh?.number)
        }
        break
      }
      case 'error': {
        set((s) => {
          const noRetry =
            msg.data.code === 'NETWORK_ERROR' || msg.data.code === 'RETRY_ERROR'
          const candidate = isValidWorkflowId(msg.data.workflow_id)
            ? msg.data.workflow_id
            : !noRetry && isValidWorkflowId(s.workflowId)
              ? s.workflowId
              : null
          const codeUpper = String(msg.data.code || '').toUpperCase()
          const rawStep = String(msg.data.step || '').toLowerCase()
          let failedStep: WorkflowStep
          let backendStep: string
          if (
            rawStep === 'rag_retrieve' ||
            codeUpper === 'RAG_RETRIEVE_ERROR' ||
            s.workflowStep === 'context_retrieval'
          ) {
            failedStep = 'context_retrieval'
            backendStep = 'rag_retrieve'
          } else if (
            rawStep === 'outline_gen' ||
            rawStep === 'outline' ||
            codeUpper === 'OUTLINE_GEN_ERROR' ||
            codeUpper === 'OUTLINE_ERROR'
          ) {
            failedStep = 'outline_generation'
            backendStep = 'outline_gen'
          } else if (
            rawStep === 'chapter_draft' ||
            codeUpper === 'CHAPTER_DRAFT_ERROR'
          ) {
            failedStep = 'drafting'
            backendStep = 'chapter_draft'
          } else if (
            rawStep === 'hard_gates' ||
            rawStep === 'sidecar_semantic_deslop' ||
            rawStep === 'ledger_commit' ||
            codeUpper === 'HARD_GATES_ERROR' ||
            codeUpper === 'SIDECAR_SEMANTIC_DESLOP_ERROR' ||
            codeUpper === 'LEDGER_COMMIT_ERROR'
          ) {
            failedStep = 'sidecar_review'
            backendStep = rawStep || codeUpper.replace(/_ERROR$/, '').toLowerCase()
          } else {
            failedStep = s.isOutlineConfirmed ? 'drafting' : 'outline_generation'
            backendStep = s.isOutlineConfirmed ? 'chapter_draft' : 'outline_gen'
          }
          const savedArtifacts =
            failedStep === 'context_retrieval'
              ? []
              : s.isOutlineConfirmed
                ? ['context_snapshot', 'outline_confirmed']
                : ['context_snapshot']
          return {
            workflowStep: 'error',
            isStreamingDraft: false,
            lastError: `[${msg.data.code}] ${msg.data.message}`,
            workflowCheckpoint: candidate
              ? {
                  workflowId: candidate,
                  failedStep,
                  backendStep,
                  errorCode: msg.data.code,
                  errorMessage: msg.data.message,
                  savedArtifacts,
                  canRetry: true,
                }
              : null,
          }
        })
        activeStreamHandle = null
        break
      }
    }
  }

  return {
    activeWorkspaceView: 'studio',
    pendingAssetsTab: null,
    pendingPrewritingCheckout: null,
    isOutlineDrawerOpen: false,
    activeBranchMode: 'A_gold_first',
    activeTrendProfile: null,
    isStyleRewriting: false,
    chapterReview: null,
    isReviewingChapter: false,
    isPatchingWarningId: null,
    isResyncingSnapshot: false,
    isRollingBackWorkflow: false,
    pendingRefreshTick: 0,

    books: IS_MOCK_MODE ? INITIAL_BOOKS : [],
    activeBookId: IS_MOCK_MODE ? initialPrimaryBook.id : '',
    worldBible: IS_MOCK_MODE ? initialPrimaryBook.worldBible : LIVE_EMPTY_WORLD_BIBLE,
    loreDocuments: IS_MOCK_MODE ? initialPrimaryBook.loreDocuments : [],
    isBookSwitcherOpen: false,
    isWorldBibleOpen: false,
    isTitleBlurbOpen: false,
    isBatchAuditOpen: false,

    volumes: IS_MOCK_MODE ? initialPrimaryBook.volumes : [],
    activeChapterId: IS_MOCK_MODE ? initialPrimaryBook.activeChapterId : '',
    chapterSkillOverrides: {},
    chapterModelProfileId: null,
    factSnapshot: IS_MOCK_MODE ? initialPrimaryBook.factSnapshot : LIVE_EMPTY_SNAPSHOT,
    openLoops: IS_MOCK_MODE ? initialPrimaryBook.openLoops : [],
    stylePreset: IS_MOCK_MODE ? initialPrimaryBook.worldBible.defaultStylePreset : 'fierce_action',
    instruction: IS_MOCK_MODE
      ? '承接第41章毒箭左肩伤势，在石洞深处回收第12章无舌青铜铃伏笔并引出黑风峡内鬼线索'
      : '',
    targetWordCount: 3000,

    byokConfig: IS_MOCK_MODE ? INITIAL_BYOK_CONFIG : LIVE_EMPTY_BYOK,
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
    outlineHookOptions: [],
    selectedHookIndex: null,
    isOutlineConfirmed: false,

    gateWarnings: [],
    deslopDiffs: [],
    activeIssueId: null,

    liveWordCount: 0,
    cursorParagraphIndex: 0,
    actionToast: null,

    hydrateWorkspace: async () => {
      if (IS_MOCK_MODE) return
      try {
        const [bookRows, byokRes] = await Promise.all([
          listBooks(),
          getByokSettingsApi().catch(() => null),
        ])
        const projects = bookRows.map(mapBookSummaryToProject)
        if (byokRes) {
          set({ byokConfig: mapByokSettings(byokRes) })
        }
        if (projects.length === 0) {
          set({
            books: [],
            activeBookId: '',
            worldBible: { ...LIVE_EMPTY_WORLD_BIBLE, title: '尚未创建作品' },
            volumes: [],
            activeChapterId: '',
            openLoops: [],
            loreDocuments: [],
          })
          return
        }
        const savedBookId = window.localStorage.getItem(ACTIVE_BOOK_STORAGE_KEY)
        const targetBook = projects.find((b) => b.id === savedBookId) ?? projects[0]
        const savedChNumRaw = window.localStorage.getItem(ACTIVE_CHAPTER_STORAGE_KEY)
        const savedChNum = savedChNumRaw ? Number(savedChNumRaw) : undefined

        set({
          books: projects,
          activeBookId: targetBook.id,
          worldBible: targetBook.worldBible,
          stylePreset: targetBook.worldBible.defaultStylePreset,
        })
        void get().loadBookTrendProfile(targetBook.trend_profile_id ?? null)
        await get().refreshActiveBook(targetBook.id, Number.isFinite(savedChNum) ? savedChNum : undefined)
      } catch (err) {
        get().showToast(
          `加载工作区数据失败：${err instanceof Error ? err.message : '未知错误'}`,
          'warning'
        )
      }
    },

    refreshActiveBook: async (bookIdOverride?: string, preferredChapterNum?: number) => {
      if (IS_MOCK_MODE) return
      const state = get()
      const bookId = bookIdOverride || state.activeBookId
      if (!bookId) return
      try {
        const [chapters, snapshots, loops, loreDocs] = await Promise.all([
          listChaptersApi(bookId),
          listSnapshotsApi(bookId),
          listOpenLoopsApi(bookId),
          listLoreDocumentsApi(bookId),
        ])
        const volumes = mapChaptersToVolumes(chapters, snapshots)
        const allChapters = volumes[0]?.chapters ?? []
        const chosenChapter =
          (preferredChapterNum != null
            ? allChapters.find((c) => c.number === preferredChapterNum)
            : undefined) ??
          allChapters.find((c) => c.id === get().activeChapterId) ??
          allChapters[allChapters.length - 1]

        const bookMeta = get().books.find((b) => b.id === bookId)
        const wsId = bookMeta?.workspace_id || DEFAULT_WORKSPACE_ID
        const createdBy = bookMeta?.created_by || DEFAULT_WORKSPACE_ID
        const matchingSnapshot =
          snapshots.find((s) => s.chapter_num === chosenChapter?.number) ?? snapshots[0]
        const mappedSnapshot = mapSnapshotSummary(
          matchingSnapshot,
          bookId,
          wsId,
          createdBy,
          chosenChapter?.number ?? 1
        )
        const mappedLoops = mapOpenLoops(loops)
        const mappedLore = mapLoreDocuments(loreDocs)

        set((s) => ({
          activeBookId: bookId,
          volumes,
          activeChapterId: chosenChapter?.id ?? '',
          factSnapshot: mappedSnapshot,
          openLoops: mappedLoops,
          loreDocuments: mappedLore,
          liveWordCount: chosenChapter?.word_count ?? 0,
          books: s.books.map((b) =>
            b.id === bookId
              ? {
                  ...b,
                  volumes,
                  activeChapterId: chosenChapter?.id ?? '',
                  factSnapshot: mappedSnapshot,
                  openLoops: mappedLoops,
                  loreDocuments: mappedLore,
                }
              : b
          ),
        }))
        if (chosenChapter) {
          window.localStorage.setItem(ACTIVE_BOOK_STORAGE_KEY, bookId)
          window.localStorage.setItem(ACTIVE_CHAPTER_STORAGE_KEY, String(chosenChapter.number))
          editorBridge?.loadChapterContent(chosenChapter.content)
          void get().loadChapterReview(bookId, chosenChapter.number)
        } else {
          window.localStorage.setItem(ACTIVE_BOOK_STORAGE_KEY, bookId)
          window.localStorage.setItem(ACTIVE_CHAPTER_STORAGE_KEY, '1')
          editorBridge?.loadChapterContent('')
          set({ chapterReview: null })
        }
      } catch (err) {
        get().showToast(
          `同步作品数据失败：${err instanceof Error ? err.message : '未知错误'}`,
          'warning'
        )
      }
    },

    createNextChapter: async () => {
      const state = get()
      const allChapters = state.volumes.flatMap((v) => v.chapters)
      const nextNum =
        allChapters.length > 0 ? Math.max(...allChapters.map((c) => c.number)) + 1 : 1
      if (IS_MOCK_MODE) {
        const newCh: ChapterItem = {
          id: `ch_mock_${nextNum}`,
          workspace_id: WORKSPACE_META.workspace_id,
          created_by: WORKSPACE_META.created_by,
          version: 1,
          volume_id: state.volumes[0]?.id ?? 'vol_main',
          number: nextNum,
          title: `第${nextNum}章`,
          status: 'writing',
          word_count: 0,
          content: '',
        }
        set((s) => ({
          volumes: s.volumes.map((v, idx) =>
            idx === 0 ? { ...v, chapters: [...v.chapters, newCh] } : v
          ),
          activeChapterId: newCh.id,
          liveWordCount: 0,
        }))
        editorBridge?.loadChapterContent('')
        return
      }
      if (!state.activeBookId) return
      try {
        const created = await createChapterApi(state.activeBookId, {
          num: nextNum,
          title: `第${nextNum}章`,
          content: '',
          status: 'writing',
          is_published: false,
        })
        await get().refreshActiveBook(state.activeBookId, created.num)
        get().showToast(`已新建第 ${created.num} 章`, 'success')
      } catch (err) {
        get().showToast(
          `新建章节失败：${err instanceof Error ? err.message : '未知错误'}`,
          'warning'
        )
      }
    },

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
      if (!IS_MOCK_MODE) {
        window.localStorage.setItem(ACTIVE_CHAPTER_STORAGE_KEY, String(chapter.number))
      }
      const nextOverrides = { ...state.chapterSkillOverrides }
      delete nextOverrides[state.activeChapterId]
      set({
        activeChapterId: chapterId,
        activeIssueId: null,
        liveWordCount: chapter.word_count,
        chapterSkillOverrides: nextOverrides,
        chapterModelProfileId: null,
      })
      editorBridge?.loadChapterContent(chapter.content)
      if (!IS_MOCK_MODE && state.activeBookId) {
        void get().loadChapterReview(state.activeBookId, chapter.number)
        void listSnapshotsApi(state.activeBookId)
          .then((snapshots) => {
            const hit = snapshots.find((s) => s.chapter_num === chapter.number) ?? snapshots[0]
            if (!hit) return
            const bookMeta = get().books.find((b) => b.id === state.activeBookId)
            set({
              factSnapshot: mapSnapshotSummary(
                hit,
                state.activeBookId,
                bookMeta?.workspace_id || DEFAULT_WORKSPACE_ID,
                bookMeta?.created_by || DEFAULT_WORKSPACE_ID,
                chapter.number
              ),
            })
          })
          .catch(() => {})
      }
    },

    renameChapter: async (chapterId, nextTitle) => {
      const cleaned = nextTitle.trim()
      if (!cleaned) return
      const state = get()
      const target = findChapter(state.volumes, chapterId)
      if (!target || target.title === cleaned) return

      if (!IS_MOCK_MODE && state.activeBookId) {
        try {
          const res = await patchChapter(
            state.activeBookId,
            target.number,
            { title: cleaned },
            target.version
          )
          set((s) => ({
            volumes: s.volumes.map((vol) => ({
              ...vol,
              chapters: vol.chapters.map((ch) =>
                ch.id === chapterId
                  ? { ...ch, title: cleaned, version: res.version }
                  : ch
              ),
            })),
          }))
          get().showToast(`已重命名为「第${target.number}章 ${cleaned}」`, 'success')
        } catch (err) {
          get().showToast(
            `改名失败（${err instanceof Error ? err.message : '版本冲突'}）`,
            'warning'
          )
        }
        return
      }

      set((s) => ({
        volumes: s.volumes.map((vol) => ({
          ...vol,
          chapters: vol.chapters.map((ch) =>
            ch.id === chapterId
              ? { ...ch, title: cleaned, version: ch.version + 1 }
              : ch
          ),
        })),
      }))
      get().showToast(`已重命名为「第${target.number}章 ${cleaned}」`, 'success')
    },

    setStylePreset: (preset) => set({ stylePreset: preset }),
    setInstruction: (value) => set({ instruction: value }),
    setTargetWordCount: (count) => set({ targetWordCount: count }),
    setOutlineText: (text) => set({ outlineText: text }),
    selectOutlineHook: (index) => set({ selectedHookIndex: index }),
    setActiveIssueId: (id) => set({ activeIssueId: id }),

    updateLiveStats: (wordCount, paragraphIndex) =>
      set((s) =>
        s.liveWordCount === wordCount && s.cursorParagraphIndex === paragraphIndex
          ? s
          : { liveWordCount: wordCount, cursorParagraphIndex: paragraphIndex }
      ),

    updateChapterContent: (chapterId, content, wordCount) => {
      set((state) => ({
        volumes: state.volumes.map((vol) => ({
          ...vol,
          chapters: vol.chapters.map((ch) =>
            ch.id === chapterId ? { ...ch, content, word_count: wordCount } : ch
          ),
        })),
      }))
      if (IS_MOCK_MODE) return
      if (autosaveTimer !== null) {
        window.clearTimeout(autosaveTimer)
      }
      autosaveTimer = window.setTimeout(() => {
        autosaveTimer = null
        const st = get()
        if (st.isStreamingDraft || !st.activeBookId) return
        const ch = findChapter(st.volumes, chapterId)
        if (!ch) return
        void patchChapter(
          st.activeBookId,
          ch.number,
          { content },
          ch.version
        )
          .then((res) => {
            set((s) => ({
              volumes: s.volumes.map((vol) => ({
                ...vol,
                chapters: vol.chapters.map((item) =>
                  item.id === chapterId ? { ...item, version: res.version } : item
                ),
              })),
            }))
            if (res.downstream_marked_dirty) {
              void get().refreshActiveBook(st.activeBookId, ch.number)
              get().showToast(
                `第 ${ch.number} 章已保存（v${res.version}），已异步重算 lore_chunks 并将后续快照置为 is_dirty=true`,
                'warning'
              )
            }
          })
          .catch(async (err) => {
            if (err instanceof ApiConflictError) {
              try {
                const latest = await getChapterApi(st.activeBookId, ch.number)
                set({
                  optimisticLockConflict: {
                    chapterId: ch.id,
                    chapterNumber: ch.number,
                    chapterTitle: ch.title,
                    localVersion: ch.version,
                    serverVersion: latest.version,
                    serverUpdatedBy: '远端并发写入',
                    serverUpdatedAt: latest.updated_at.slice(0, 19).replace('T', ' '),
                    localContent: content,
                    serverContent: latest.content,
                  },
                })
              } catch {
                get().showToast('保存冲突（HTTP 409），请刷新后重试', 'warning')
              }
            }
          })
      }, 900)
    },

    openBookSwitcher: () => set({ isBookSwitcherOpen: true }),
    closeBookSwitcher: () => set({ isBookSwitcherOpen: false }),
    openWorldBible: () => set({ isWorldBibleOpen: true }),
    closeWorldBible: () => set({ isWorldBibleOpen: false }),
    openTitleBlurb: () => set({ isTitleBlurbOpen: true }),
    closeTitleBlurb: () => set({ isTitleBlurbOpen: false }),
    openBatchAudit: () => set({ isBatchAuditOpen: true }),
    closeBatchAudit: () => set({ isBatchAuditOpen: false }),
    setChapterSkillOverride: (chapterId, slot, skillId, clearIfMatchesDefault = false) => {
      if (!chapterId) return
      set((state) => {
        const prevMap = { ...(state.chapterSkillOverrides[chapterId] ?? {}) }
        if (clearIfMatchesDefault) {
          delete prevMap[slot]
        } else {
          prevMap[slot] = skillId
        }
        const nextAll = { ...state.chapterSkillOverrides }
        if (Object.keys(prevMap).length === 0) {
          delete nextAll[chapterId]
        } else {
          nextAll[chapterId] = prevMap
        }
        return { chapterSkillOverrides: nextAll }
      })
    },
    setChapterModelProfileId: (profileId) =>
      set({ chapterModelProfileId: profileId?.trim() || null }),
    clearChapterSkillOverrides: (chapterId) => {
      if (!chapterId) {
        set({ chapterSkillOverrides: {} })
        return
      }
      set((state) => {
        const nextAll = { ...state.chapterSkillOverrides }
        delete nextAll[chapterId]
        return { chapterSkillOverrides: nextAll }
      })
    },
    applyBatchAuditChapter: (chapterId, revisedContent, newVersion, newWordCount) => {
      const state = get()
      const nextVolumes = state.volumes.map((vol) => ({
        ...vol,
        chapters: vol.chapters.map((ch) =>
          ch.id === chapterId
            ? {
                ...ch,
                content: revisedContent,
                version: newVersion,
                word_count: newWordCount,
              }
            : ch
        ),
      }))
      set({
        volumes: nextVolumes,
        ...(state.activeChapterId === chapterId ? { liveWordCount: newWordCount } : {}),
        books: state.books.map((b) =>
          b.id === state.activeBookId ? { ...b, volumes: nextVolumes } : b
        ),
      })
      if (state.activeChapterId === chapterId) {
        editorBridge?.loadChapterContent(revisedContent)
      }
    },

    switchBook: (bookId) => {
      const state = get()
      if (bookId === state.activeBookId) {
        set({ isBookSwitcherOpen: false })
        return
      }
      if (activeStreamHandle) {
        activeStreamHandle.cancel()
        activeStreamHandle = null
      }
      const syncedBooks = syncCurrentBookIntoShelf(state)
      const target = syncedBooks.find((b) => b.id === bookId)
      if (!target) return

      if (!IS_MOCK_MODE) {
        window.localStorage.setItem(ACTIVE_BOOK_STORAGE_KEY, target.id)
        window.localStorage.removeItem(ACTIVE_CHAPTER_STORAGE_KEY)
        set({
          books: syncedBooks,
          activeBookId: target.id,
          chapterSkillOverrides: {},
          chapterModelProfileId: null,
          worldBible: target.worldBible,
          stylePreset: target.worldBible.defaultStylePreset,
          isBookSwitcherOpen: false,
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
        })
        void get().loadBookTrendProfile(target.trend_profile_id ?? null)
        void get().refreshActiveBook(target.id)
        get().showToast(`已切换至作品《${target.worldBible.title}》`, 'info')
        return
      }

      const targetChapter =
        findChapter(target.volumes, target.activeChapterId) ??
        target.volumes[0]?.chapters[0]

      set({
        books: syncedBooks,
        activeBookId: target.id,
        worldBible: target.worldBible,
        volumes: target.volumes,
        activeChapterId: targetChapter?.id ?? '',
        factSnapshot: target.factSnapshot,
        openLoops: target.openLoops,
        loreDocuments: target.loreDocuments,
        stylePreset: target.worldBible.defaultStylePreset,
        isBookSwitcherOpen: false,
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
        liveWordCount: targetChapter?.word_count ?? 0,
      })
      void get().loadBookTrendProfile(target.trend_profile_id ?? null)

      editorBridge?.loadChapterContent(targetChapter?.content ?? '')
      get().showToast(`已切换至作品《${target.worldBible.title}》`, 'info')
    },

    deleteBook: async (bookId) => {
      const state = get()
      const target = state.books.find((b) => b.id === bookId)
      if (!target) return false
      const deletingActive = state.activeBookId === bookId

      const applyClearedActiveState = (remaining: BookProject[]) => {
        if (!deletingActive) {
          return { books: remaining }
        }
        if (activeStreamHandle) {
          activeStreamHandle.cancel()
          activeStreamHandle = null
        }
        if (!IS_MOCK_MODE) {
          window.localStorage.removeItem(ACTIVE_BOOK_STORAGE_KEY)
          window.localStorage.removeItem(ACTIVE_CHAPTER_STORAGE_KEY)
        }
        editorBridge?.loadChapterContent('')
        return {
          books: remaining,
          activeBookId: '',
          activeChapterId: '',
          volumes: [],
          worldBible: { ...LIVE_EMPTY_WORLD_BIBLE, title: '未选择作品' },
          factSnapshot: { ...LIVE_EMPTY_SNAPSHOT, id: 'snap_empty' },
          openLoops: [],
          loreDocuments: [],
          workflowId: null,
          workflowStep: 'idle' as WorkflowStep,
          workflowLabel: '请从书架选择或新建作品',
          workflowProgress: 0,
          isStreamingDraft: false,
          workflowCheckpoint: null,
          lastError: null,
          outlineText: '',
          outlineWaitMessage: '',
          isOutlineConfirmed: false,
          gateWarnings: [],
          deslopDiffs: [],
          activeIssueId: null,
          chapterReview: null,
          activeTrendProfile: null,
        }
      }

      if (IS_MOCK_MODE) {
        const remaining = state.books.filter((b) => b.id !== bookId)
        set(applyClearedActiveState(remaining))
        get().showToast(
          `已删除作品《${target.worldBible.title}》（立项蓝图已默认保留）`,
          'success'
        )
        return true
      }

      try {
        const res = await deleteBookApi(bookId)
        const latestRows = await listBooks()
        const remaining = latestRows.map((row) => ({
          id: row.id,
          workspace_id: row.workspace_id,
          created_by: row.created_by,
          version: row.version,
          trend_profile_id: row.trend_profile_id ?? null,
          trend_profile_version: row.trend_profile_version ?? null,
          worldBible: {
            title: row.world_bible.title,
            genre: row.world_bible.genre,
            defaultStylePreset: row.world_bible.defaultStylePreset as StylePresetId,
            targetWords: row.world_bible.targetWords,
            synopsis: row.world_bible.synopsis,
            hardConstraints: (row.world_bible.hardConstraints ?? []).map((hc) => ({
              id: hc.id,
              category: hc.category as HardConstraintRule['category'],
              title: hc.title,
              rule: hc.rule,
              strictness: (hc.strictness === 'soft' ? 'soft' : 'hard') as HardConstraintRule['strictness'],
            })),
            updatedAt: row.world_bible.updatedAt,
          },
          volumes: state.books.find((b) => b.id === row.id)?.volumes ?? [],
          activeChapterId: state.books.find((b) => b.id === row.id)?.activeChapterId ?? '',
          factSnapshot: state.books.find((b) => b.id === row.id)?.factSnapshot ?? LIVE_EMPTY_SNAPSHOT,
          openLoops: state.books.find((b) => b.id === row.id)?.openLoops ?? [],
          loreDocuments: state.books.find((b) => b.id === row.id)?.loreDocuments ?? [],
        }))
        set(applyClearedActiveState(remaining))
        get().showToast(
          `已永久删除《${target.worldBible.title}》${res.unlinked_planning_kits > 0 ? `，已保留 ${res.unlinked_planning_kits} 份立项蓝图` : '（立项蓝图默认保留）'}`,
          'success'
        )
        return true
      } catch (err) {
        if (err instanceof ApiConflictError) {
          get().showToast(
            '无法删除：该作品存在进行中的写作任务，请先等待完成或停止后再删书',
            'warning'
          )
        } else {
          get().showToast(
            `删除作品失败：${err instanceof Error ? err.message : '未知错误'}`,
            'warning'
          )
        }
        return false
      }
    },

    createNewBook: ({
      title,
      genre,
      defaultStylePreset,
      targetWords,
      synopsis,
      hardConstraints,
    }) => {
      const state = get()
      if (activeStreamHandle) {
        activeStreamHandle.cancel()
        activeStreamHandle = null
      }
      if (!IS_MOCK_MODE) {
        void createBookApi({
          title: title.trim() || '未命名新书',
          genre: genre.trim() || '玄幻 · 长篇连载',
          description: synopsis.trim() || '新创建的长篇连载作品。',
          author: '',
          target_words: Math.max(50000, targetWords || 1000000),
          default_style_preset: defaultStylePreset,
          hard_constraints: hardConstraints,
        })
          .then(async (created) => {
            const proj = mapBookSummaryToProject(created)
            window.localStorage.setItem(ACTIVE_BOOK_STORAGE_KEY, proj.id)
            window.localStorage.setItem(ACTIVE_CHAPTER_STORAGE_KEY, '1')
            set((s) => ({
              books: [proj, ...s.books],
              activeBookId: proj.id,
              worldBible: proj.worldBible,
              volumes: [],
              activeChapterId: '',
              factSnapshot: LIVE_EMPTY_SNAPSHOT,
              openLoops: [],
              loreDocuments: [],
              stylePreset: defaultStylePreset,
              instruction: '',
              isBookSwitcherOpen: false,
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
            }))
            editorBridge?.loadChapterContent('')
            void get().loadBookTrendProfile(null)
            await get().refreshActiveBook(proj.id, 1)
            get().showToast(`已创建新作品《${proj.worldBible.title}》并落库 PostgreSQL`, 'success')
          })
          .catch((err) => {
            get().showToast(
              `创建作品失败：${err instanceof Error ? err.message : '未知错误'}`,
              'warning'
            )
          })
        return
      }
      const syncedBooks = syncCurrentBookIntoShelf(state)
      const newBookId = makeUuid()
      const firstChapterId = `ch_${newBookId.slice(0, 6)}_1`
      const firstVolId = `vol_${newBookId.slice(0, 6)}_1`

      const rulesSummary =
        hardConstraints.map((r) => `${r.title}：${r.rule}`).join('；') ||
        '遵循世界观圣经核心硬约束'

      const newBible: WorldBible = {
        title: title.trim() || '未命名新书',
        genre: genre.trim() || '玄幻 · 长篇连载',
        defaultStylePreset,
        targetWords: Math.max(50000, targetWords || 1000000),
        synopsis: synopsis.trim() || '新创建的长篇连载作品。',
        hardConstraints,
        updatedAt: '刚刚创建',
      }

      const newBook: BookProject = {
        id: newBookId,
        workspace_id: WORKSPACE_META.workspace_id,
        created_by: WORKSPACE_META.created_by,
        worldBible: newBible,
        volumes: [
          {
            id: firstVolId,
            title: '第一卷 · 启程',
            order: 1,
            chapters: [
              {
                id: firstChapterId,
                workspace_id: WORKSPACE_META.workspace_id,
                created_by: WORKSPACE_META.created_by,
                version: 1,
                volume_id: firstVolId,
                number: 1,
                title: '初章',
                status: 'writing',
                word_count: 0,
                content: '',
              },
            ],
          },
        ],
        activeChapterId: firstChapterId,
        factSnapshot: {
          id: `snap_${firstChapterId}`,
          workspace_id: WORKSPACE_META.workspace_id,
          created_by: WORKSPACE_META.created_by,
          version: 1,
          chapter_id: firstChapterId,
          chapter_number: 1,
          is_dirty: false,
          updated_at: '刚刚初始化',
          dimensions: [
            { key: 'timeline_anchor', label: '01 时间锚点', value: '故事开篇 · 第1日', group: 'scene' },
            { key: 'current_location', label: '02 当前地点', value: '起始场景（待细纲确认）', group: 'scene' },
            { key: 'scene_atmosphere', label: '03 气候与氛围', value: '开篇悬念铺垫', group: 'scene' },
            { key: 'present_characters', label: '04 在场角色', value: '主角（待补充）', group: 'scene' },
            { key: 'previous_chapter_cliffhanger', label: '05 上章章末状态', value: '首章开篇，无前序遗留', group: 'scene' },
            { key: 'protagonist_power_tier', label: '06 主角境界实力', value: '初始阶段', group: 'character' },
            { key: 'protagonist_health_status', label: '07 伤势与体能', value: '状态完好', group: 'character' },
            { key: 'inventory_items', label: '08 核心持有物', value: '随身初始装备', group: 'character' },
            { key: 'resources_assets', label: '09 经济与消耗品', value: '基础盘缠', group: 'character' },
            { key: 'character_relationships', label: '10 关键人际关系', value: '待建立关系网', group: 'character' },
            { key: 'faction_standing', label: '11 阵营与声望', value: '初入局中', group: 'world' },
            { key: 'character_mortality', label: '12 角色生死红线', value: '暂无已亡核心角色', group: 'world' },
            { key: 'active_oaths', label: '13 已生效誓言/禁忌', value: '待立下核心目标', group: 'world' },
            { key: 'world_rules_active', label: '14 世界观硬规则', value: rulesSummary, group: 'world' },
            { key: 'information_asymmetry', label: '15 信息差与秘密', value: '开篇隐藏秘密待埋设', group: 'world' },
          ],
        },
        openLoops: [],
        loreDocuments: [],
      }

      set({
        books: [newBook, ...syncedBooks],
        activeBookId: newBook.id,
        worldBible: newBook.worldBible,
        volumes: newBook.volumes,
        activeChapterId: firstChapterId,
        factSnapshot: newBook.factSnapshot,
        openLoops: [],
        loreDocuments: [],
        stylePreset: defaultStylePreset,
        instruction: `为《${newBible.title}》撰写开篇第1章，建立核心冲突并严格遵守世界观圣经硬约束`,
        isBookSwitcherOpen: false,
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
      })
      void get().loadBookTrendProfile(null)

      editorBridge?.loadChapterContent('')
      get().showToast(`已创建新作品《${newBible.title}》并初始化 15 维状态快照`, 'success')
    },

    saveWorldBible: (nextBible) => {
      const state = get()
      if (!IS_MOCK_MODE && state.activeBookId) {
        const currentBook = state.books.find((b) => b.id === state.activeBookId)
        const version = currentBook?.version ?? 1
        void updateWorldBibleApi(state.activeBookId, version, {
          title: nextBible.title,
          genre: nextBible.genre,
          defaultStylePreset: nextBible.defaultStylePreset,
          targetWords: nextBible.targetWords,
          synopsis: nextBible.synopsis,
          hardConstraints: nextBible.hardConstraints,
        })
          .then((updated) => {
            const mappedBible = mapWorldBible(updated)
            set((s) => ({
              worldBible: mappedBible,
              stylePreset: mappedBible.defaultStylePreset,
              isWorldBibleOpen: false,
    isTitleBlurbOpen: false,
    isBatchAuditOpen: false,
              books: s.books.map((b) =>
                b.id === updated.id
                  ? { ...b, version: updated.version, worldBible: mappedBible }
                  : b
              ),
            }))
            get().showToast(`已保存《${mappedBible.title}》世界观圣经（v${updated.version}）`, 'success')
          })
          .catch((err) => {
            get().showToast(
              `保存世界观失败：${err instanceof Error ? err.message : '未知错误'}`,
              'warning'
            )
          })
        return
      }
      const updatedBible: WorldBible = {
        ...nextBible,
        updatedAt: '刚刚保存',
      }
      const rulesText = updatedBible.hardConstraints
        .map((r) => `${r.title}：${r.rule}`)
        .join('；')

      set((state) => {
        const nextSnapshot: FactSnapshot = rulesText
          ? {
              ...state.factSnapshot,
              version: state.factSnapshot.version + 1,
              dimensions: state.factSnapshot.dimensions.map((d) =>
                d.key === 'world_rules_active' ? { ...d, value: rulesText } : d
              ),
            }
          : state.factSnapshot

        return {
          worldBible: updatedBible,
          stylePreset: updatedBible.defaultStylePreset,
          factSnapshot: nextSnapshot,
          isWorldBibleOpen: false,
    isTitleBlurbOpen: false,
    isBatchAuditOpen: false,
          books: state.books.map((b) =>
            b.id === state.activeBookId
              ? { ...b, worldBible: updatedBible, factSnapshot: nextSnapshot }
              : b
          ),
        }
      })

      get().showToast(
        `已保存《${updatedBible.title}》世界观圣经（${updatedBible.hardConstraints.length} 条硬约束已同步至状态快照）`,
        'success'
      )
    },

    importLoreDocument: ({ filename, content }) => {
      const ext = filename.toLowerCase().endsWith('.txt') ? 'txt' : 'md'
      const tempId = `lore_${Date.now().toString(36)}`
      const sizeBytes = new Blob([content]).size
      const preview = content.trim().slice(0, 110).replace(/\s+/g, ' ') + (content.trim().length > 110 ? '…' : '')

      if (!IS_MOCK_MODE) {
        const bookId = get().activeBookId
        if (!bookId) return
        const pendingDoc: LoreDocument = {
          id: tempId,
          filename,
          format: ext,
          sizeBytes,
          chunkCount: 0,
          status: 'embedding',
          preview,
          uploadedAt: '向量化入库中…',
        }
        set((s) => ({ loreDocuments: [pendingDoc, ...s.loreDocuments] }))
        void uploadLoreDocumentApi(bookId, { filename, content })
          .then((saved) => {
            set((s) => ({
              loreDocuments: s.loreDocuments.map((d) =>
                d.id === tempId
                  ? {
                      id: saved.id,
                      filename: saved.filename,
                      format: saved.format === 'txt' ? 'txt' : 'md',
                      sizeBytes: saved.size_bytes,
                      chunkCount: saved.chunk_count,
                      status: 'indexed',
                      preview: saved.preview,
                      uploadedAt: saved.uploaded_at.slice(0, 16).replace('T', ' '),
                    }
                  : d
              ),
            }))
            get().showToast(
              `《${saved.filename}》已真实切块为 ${saved.chunk_count} 条 lore_chunks（jieba + BGE-M3 1024d 已入库）`,
              'success'
            )
          })
          .catch((err) => {
            set((s) => ({
              loreDocuments: s.loreDocuments.filter((d) => d.id !== tempId),
            }))
            get().showToast(
              `导入设定资料失败：${err instanceof Error ? err.message : '未知错误'}`,
              'warning'
            )
          })
        return
      }

      const docId = tempId
      const estimatedChunks = Math.max(2, Math.ceil(content.replace(/\s+/g, '').length / 180))

      const newDoc: LoreDocument = {
        id: docId,
        filename,
        format: ext,
        sizeBytes,
        chunkCount: 0,
        status: 'parsing',
        preview,
        uploadedAt: '处理中…',
      }

      set((s) => ({ loreDocuments: [newDoc, ...s.loreDocuments] }))

      // 模拟后端切块 -> jieba 分词 -> BGE-M3 1024维向量化入库流水线
      window.setTimeout(() => {
        set((s) => ({
          loreDocuments: s.loreDocuments.map((d) =>
            d.id === docId ? { ...d, status: 'segmenting', chunkCount: estimatedChunks } : d
          ),
        }))
      }, 280)

      window.setTimeout(() => {
        set((s) => ({
          loreDocuments: s.loreDocuments.map((d) =>
            d.id === docId ? { ...d, status: 'embedding' } : d
          ),
        }))
      }, 650)

      window.setTimeout(() => {
        set((s) => ({
          loreDocuments: s.loreDocuments.map((d) =>
            d.id === docId
              ? {
                  ...d,
                  status: 'indexed',
                  chunkCount: estimatedChunks,
                  uploadedAt: '刚刚入库',
                }
              : d
          ),
        }))
        get().showToast(
          `《${filename}》已切块为 ${estimatedChunks} 条 lore_chunks（jieba + BGE-M3 1024d 已入库）`,
          'success'
        )
      }, 1050)
    },

    deleteLoreDocument: (docId) => {
      const state = get()
      const target = state.loreDocuments.find((d) => d.id === docId)
      if (!IS_MOCK_MODE && state.activeBookId) {
        void deleteLoreDocumentApi(state.activeBookId, docId).catch(() => {})
      }
      set((s) => ({
        loreDocuments: s.loreDocuments.filter((d) => d.id !== docId),
      }))
      if (target) {
        get().showToast(`已移除参考设定《${target.filename}》`, 'info')
      }
    },

    exportFullBook: (format) => {
      const state = get()
      const { worldBible, volumes } = state
      const totalChapters = volumes.reduce((sum, v) => sum + v.chapters.length, 0)

      if (format === 'md') {
        const mdLines: string[] = [
          `# 《${worldBible.title}》`,
          '',
          `- **题材**: ${worldBible.genre}`,
          `- **目标字数**: ${worldBible.targetWords.toLocaleString()} 字`,
          `- **简介**: ${worldBible.synopsis}`,
          '',
          '## 世界观核心硬约束',
          ...worldBible.hardConstraints.map(
            (r) => `- **[${r.category} / ${r.strictness === 'hard' ? '红线' : '建议'}]** ${r.title}：${r.rule}`
          ),
          '',
          '---',
          '',
        ]

        for (const vol of volumes) {
          mdLines.push(`## ${vol.title}`, '')
          for (const ch of vol.chapters) {
            mdLines.push(`### 第 ${ch.number} 章 · ${ch.title}`, '')
            mdLines.push(ch.content.trim() || '（本章正文尚未撰写）', '')
          }
        }

        triggerFileDownload(
          `${worldBible.title}.md`,
          mdLines.join('\n'),
          'text/markdown;charset=utf-8'
        )
        get().showToast(
          `已导出《${worldBible.title}.md》（共 ${volumes.length} 卷 ${totalChapters} 章）`,
          'success'
        )
        return
      }

      const txtLines: string[] = [
        `《${worldBible.title}》`,
        `题材：${worldBible.genre}`,
        `简介：${worldBible.synopsis}`,
        '==================================================',
        '',
      ]

      for (const vol of volumes) {
        txtLines.push(`【${vol.title}】`, '')
        for (const ch of vol.chapters) {
          txtLines.push(`第 ${ch.number} 章 ${ch.title}`, '')
          txtLines.push(ch.content.trim() || '（本章正文尚未撰写）', '', '--------------------------------------------------', '')
        }
      }

      triggerFileDownload(
        `${worldBible.title}.txt`,
        txtLines.join('\n'),
        'text/plain;charset=utf-8'
      )
      get().showToast(
        `已导出《${worldBible.title}.txt》（共 ${volumes.length} 卷 ${totalChapters} 章）`,
        'success'
      )
    },

    openByokModal: () => set({ isByokModalOpen: true }),
    closeByokModal: () => set({ isByokModalOpen: false }),

    saveByokConfig: ({ provider, model, baseUrl, rawApiKey }) => {
      if (!IS_MOCK_MODE) {
        void saveByokSettingsApi({
          provider,
          model,
          base_url: baseUrl,
          api_key: rawApiKey || null,
        })
          .then((res) => {
            set({ byokConfig: mapByokSettings(res) })
            get().showToast(
              rawApiKey
                ? `已通过 AES-256-GCM 加密保存 ${res.model}（掩码 ${res.masked_key}）`
                : `已保存模型配置 ${res.model}`,
              'success'
            )
          })
          .catch((err) => {
            get().showToast(
              `保存 BYOK 配置失败：${err instanceof Error ? err.message : '未知错误'}`,
              'warning'
            )
          })
        return
      }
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
      if (!IS_MOCK_MODE) {
        void clearByokKeyApi()
          .then((res) => {
            set({ byokConfig: mapByokSettings(res) })
            get().showToast('已清除工作区加密 BYOK 密钥', 'warning')
          })
          .catch(() => {})
        return
      }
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
      const allChapters = state.volumes.flatMap((v) => v.chapters)
      const target =
        (chapterId ? findChapter(state.volumes, chapterId) : undefined) ??
        (state.activeChapterId
          ? findChapter(state.volumes, state.activeChapterId)
          : undefined) ??
        allChapters.find((c) => c.status === 'published' && c.content.trim().length > 0) ??
        allChapters[0]
      if (!target) {
        get().showToast('当前作品暂无可改写的历史章节', 'warning')
        return
      }
      const targetId = target.id
      if (!IS_MOCK_MODE && state.activeBookId) {
        const revised = target.content.endsWith(' ')
          ? target.content.trimEnd()
          : `${target.content} `
        void patchChapter(
          state.activeBookId,
          target.number,
          { content: revised, is_published: true },
          target.version
        )
          .then(async (res) => {
            await get().refreshActiveBook(state.activeBookId, target.number)
            get().showToast(
              `第 ${target.number} 章已改写（v${res.version}），后端已触发 lore_chunks 重算并将 ${res.downstream_dirty_count ?? 0} 个后续快照标脏`,
              'warning'
            )
          })
          .catch(async (err) => {
            if (err instanceof ApiConflictError) {
              const latest = await getChapterApi(state.activeBookId, target.number)
              set({
                optimisticLockConflict: {
                  chapterId: target.id,
                  chapterNumber: target.number,
                  chapterTitle: target.title,
                  localVersion: target.version,
                  serverVersion: latest.version,
                  serverUpdatedBy: '远端并发写入',
                  serverUpdatedAt: latest.updated_at.slice(0, 19).replace('T', ' '),
                  localContent: revised,
                  serverContent: latest.content,
                },
              })
            } else {
              get().showToast(
                `历史章节改写失败：${err instanceof Error ? err.message : '未知错误'}`,
                'warning'
              )
            }
          })
        return
      }
      set({
        volumes: state.volumes.map((vol) => ({
          ...vol,
          chapters: vol.chapters.map((ch) =>
            ch.id === targetId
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
      const state = get()
      const current = state.factSnapshot
      if (!IS_MOCK_MODE && state.activeBookId) {
        void patchSnapshot(
          state.activeBookId,
          current.chapter_number,
          {
            facts: current.dimensions.map((d) => ({
              key: d.key,
              label: d.label,
              value: d.value,
              group: d.group,
            })),
            is_dirty: false,
          },
          current.version
        )
          .then((res) => {
            set((s) => ({
              factSnapshot: {
                ...s.factSnapshot,
                is_dirty: false,
                dirty_reason: undefined,
                version: res.version,
                updated_at: '刚刚校对同步',
              },
              volumes: s.volumes.map((vol) => ({
                ...vol,
                chapters: vol.chapters.map((ch) =>
                  ch.number === current.chapter_number ? { ...ch, is_dirty: false } : ch
                ),
              })),
            }))
            get().showToast(`已清除脏标记并同步快照（v${res.version}）`, 'success')
          })
          .catch((err) => {
            get().showToast(
              `同步快照失败：${err instanceof Error ? err.message : '请刷新重试'}`,
              'warning'
            )
          })
        return
      }
      const nextVersion = current.version + 1
      set((s) => ({
        factSnapshot: {
          ...s.factSnapshot,
          is_dirty: false,
          dirty_reason: undefined,
          version: nextVersion,
          updated_at: '刚刚校对同步',
        },
        volumes: s.volumes.map((vol) => ({
          ...vol,
          chapters: vol.chapters.map((ch) => ({ ...ch, is_dirty: false })),
        })),
      }))
      get().showToast(`已调用 patchSnapshot 校对同步（v${nextVersion}）`, 'success')
    },

    resyncActiveChapterSnapshot: async () => {
      const state = get()
      const activeChapter = findChapter(state.volumes, state.activeChapterId)
      if (!activeChapter || !activeChapter.content.trim()) {
        get().showToast('当前章节正文为空，无法按正文重新同步快照', 'warning')
        return
      }
      if (IS_MOCK_MODE || !state.activeBookId) {
        get().showToast('Mock 模式下已模拟按当前正文重同步 15 维快照与 RAG 向量', 'success')
        return
      }
      set({ isResyncingSnapshot: true })
      try {
        const res = await resyncChapterSnapshotApi(state.activeBookId, activeChapter.number)
        const bookMeta = get().books.find((b) => b.id === state.activeBookId)
        set((s) => ({
          isResyncingSnapshot: false,
          factSnapshot: mapSnapshotSummary(
            {
              id: s.factSnapshot.id,
              workspace_id: bookMeta?.workspace_id || DEFAULT_WORKSPACE_ID,
              created_by: bookMeta?.created_by || DEFAULT_WORKSPACE_ID,
              book_id: state.activeBookId,
              chapter_num: activeChapter.number,
              facts: res.facts,
              is_dirty: false,
              version: res.version,
              updated_at: new Date().toISOString(),
            },
            state.activeBookId,
            bookMeta?.workspace_id || DEFAULT_WORKSPACE_ID,
            bookMeta?.created_by || DEFAULT_WORKSPACE_ID,
            activeChapter.number
          ),
          volumes: s.volumes.map((vol) => ({
            ...vol,
            chapters: vol.chapters.map((ch) =>
              ch.number === activeChapter.number
                ? { ...ch, is_dirty: false }
                : ch.number > activeChapter.number && res.downstream_dirty_count > 0
                  ? { ...ch, is_dirty: true }
                  : ch
            ),
          })),
        }))
        get().showToast(
          res.rag_reindexed_async
            ? `已按当前正文重同步快照（v${res.version}，提取 ${res.changes_count} 条变更，RAG 向量切片后台重建中）`
            : `已按当前正文重同步快照（v${res.version}，提取 ${res.changes_count} 条变更，重建 ${res.reindexed_chunks} 条 RAG 切片）`,
          'success'
        )
      } catch (err) {
        get().showToast(
          `重同步快照失败：${err instanceof Error ? err.message : '未知错误'}`,
          'warning'
        )
      } finally {
        set({ isResyncingSnapshot: false })
      }
    },

    updateSnapshotDimension: (dimKey, nextValue) => {
      const trimmed = nextValue.trim()
      if (!trimmed) return
      const state = get()
      const current = state.factSnapshot
      const nextDimensions = current.dimensions.map((d) =>
        d.key === dimKey ? { ...d, value: trimmed } : d
      )

      if (!IS_MOCK_MODE && state.activeBookId) {
        void patchSnapshot(
          state.activeBookId,
          current.chapter_number,
          {
            // 按标准 dict 局部 merge 提交，仅传递本次修改的单个维度，严禁整表覆盖 01/04 等未修改字段
            facts: { [dimKey]: trimmed },
            is_dirty: current.is_dirty,
          },
          current.version
        )
          .then((res) => {
            set({
              factSnapshot: {
                ...current,
                dimensions: nextDimensions,
                version: res.version,
                updated_at: '刚刚手动微调',
              },
            })
            get().showToast(`已持久化保存状态维度（v${res.version}）`, 'success')
          })
          .catch((err) => {
            get().showToast(
              `保存状态维度失败（${err instanceof Error ? err.message : '版本冲突'}）`,
              'warning'
            )
          })
        return
      }

      const nextVersion = current.version + 1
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
        void patchOpenLoop(
          target.uuid,
          {
            title: nextHint,
            description: nextSummary,
            status: nextStatus === 'triggered' ? 'open' : nextStatus,
            closed_chapter: closedChapter,
          },
          target.version ?? 1
        )
          .then((res) => {
            set((s) => ({
              openLoops: s.openLoops.map((loop) =>
                loop.id === loopId
                  ? {
                      ...loop,
                      summary: nextSummary,
                      target_hint: nextHint,
                      status: nextStatus,
                      closed_chapter: closedChapter,
                      version: res.version,
                    }
                  : loop
              ),
            }))
            get().showToast(`${loopId} 已持久化更新（v${res.version}）`, 'success')
          })
          .catch((err) => {
            get().showToast(
              `更新伏笔失败：${err instanceof Error ? err.message : '版本冲突'}`,
              'warning'
            )
          })
        return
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
        state.volumes[0]?.chapters[0]
      if (!chapter) return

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
      const state = get()
      const conflict = state.optimisticLockConflict
      if (!conflict) return

      if (!IS_MOCK_MODE && state.activeBookId) {
        void patchChapter(
          state.activeBookId,
          conflict.chapterNumber,
          { content: conflict.localContent },
          conflict.serverVersion
        )
          .then((res) => {
            set((s) => ({
              optimisticLockConflict: null,
              volumes: s.volumes.map((vol) => ({
                ...vol,
                chapters: vol.chapters.map((ch) =>
                  ch.id === conflict.chapterId ? { ...ch, version: res.version } : ch
                ),
              })),
            }))
            get().showToast(
              `已强制覆盖保存本地草稿，乐观锁推进至 v${res.version}`,
              'warning'
            )
          })
          .catch((err) => {
            get().showToast(
              `强制覆盖失败：${err instanceof Error ? err.message : '请刷新重试'}`,
              'warning'
            )
          })
        return
      }

      const nextVersion = conflict.serverVersion + 1
      set((s) => ({
        optimisticLockConflict: null,
        volumes: s.volumes.map((vol) => ({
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
      const fallbackWriting = state.volumes
        .flatMap((v) => v.chapters)
        .find((c) => c.status === 'writing')
      const targetChapter =
        (activeChapter && activeChapter.status === 'writing'
          ? activeChapter
          : fallbackWriting) ?? state.volumes[0]?.chapters[0]
      if (!targetChapter) return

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

      const chapterOverrides = state.chapterSkillOverrides[targetChapter.id]
      activeStreamHandle = startChapterGenerationStream({
        bookId: state.activeBookId,
        chapterId: targetChapter.id,
        chapterNumber: targetChapter.number,
        stylePreset: state.stylePreset,
        targetWordCount: state.targetWordCount,
        instruction: state.instruction,
        skillOverrides:
          chapterOverrides && Object.keys(chapterOverrides).length > 0
            ? chapterOverrides
            : undefined,
        modelProfileId: state.chapterModelProfileId || undefined,
        onEvent: handleWorkflowEvent,
      })
    },

    confirmOutlineAndDraft: () => {
      const state = get()
      if (state.workflowStep !== 'wait_confirm') return
      if (!activeStreamHandle) {
        // 来自三级大纲树直接注入的 wait_confirm：立即拉起工作流并自动确认已微调细纲
        const editedOutline = state.outlineText.trim()
        if (!editedOutline) return
        const activeChapter =
          findChapter(state.volumes, state.activeChapterId) ??
          state.volumes[0]?.chapters[0]
        if (!activeChapter) return

        pendingAutoConfirmOutline = editedOutline
        editorBridge?.resetForStreaming()
        set({
          isOutlineConfirmed: true,
          isStreamingDraft: false,
          workflowStep: 'context_retrieval',
          workflowLabel: `正在以第 ${activeChapter.number} 章精细节拍启动正文生成…`,
          workflowProgress: 20,
          lastError: null,
          workflowCheckpoint: null,
          gateWarnings: [],
          deslopDiffs: [],
          activeIssueId: null,
          liveWordCount: 0,
        })
        const chapterOverrides = state.chapterSkillOverrides[activeChapter.id]
        activeStreamHandle = startChapterGenerationStream({
          bookId: state.activeBookId,
          chapterId: activeChapter.id,
          chapterNumber: activeChapter.number,
          stylePreset: state.stylePreset,
          targetWordCount: state.targetWordCount,
          instruction: state.instruction.trim() || editedOutline.slice(0, 260),
          skillOverrides:
            chapterOverrides && Object.keys(chapterOverrides).length > 0
              ? chapterOverrides
              : undefined,
          modelProfileId: state.chapterModelProfileId || undefined,
          onEvent: handleWorkflowEvent,
        })
        return
      }
      const chosenHook =
        state.selectedHookIndex !== null
          ? state.outlineHookOptions[state.selectedHookIndex]
          : null
      const finalOutlineNote = chosenHook
        ? `${state.outlineText.trim()}\n\n【选定章尾断章钩子（${chosenHook.direction}）】${chosenHook.text}`
        : state.outlineText

      editorBridge?.resetForStreaming()
      set({
        isOutlineConfirmed: true,
        isStreamingDraft: true,
        liveWordCount: 0,
      })
      activeStreamHandle.confirmOutline(finalOutlineNote)
    },

    cancelGeneration: () => {
      pendingAutoConfirmOutline = null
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

      const targetFromStep = cp.backendStep ?? cp.failedStep
      const isDraftRetry = cp.failedStep === 'drafting'
      if (isDraftRetry) {
        editorBridge?.resetForStreaming()
      }
      const initialProgress =
        cp.failedStep === 'context_retrieval'
          ? 15
          : cp.failedStep === 'outline_generation'
            ? 35
            : cp.failedStep === 'sidecar_review'
              ? 88
              : 60

      set({
        workflowStep: cp.failedStep,
        workflowLabel: `正在调用 retryWorkflow 从 ${targetFromStep} 断点续传…`,
        workflowProgress: initialProgress,
        isStreamingDraft: isDraftRetry,
        lastError: null,
        workflowCheckpoint: null,
        gateWarnings: [],
        deslopDiffs: [],
        activeIssueId: null,
        ...(isDraftRetry ? { liveWordCount: 0 } : {}),
      })

      get().showToast(`已触发 retryWorkflow（from_step: ${targetFromStep}）`, 'info')

      activeStreamHandle = resumeWorkflowStream({
        workflowId: cp.workflowId,
        fromStep: targetFromStep,
        onEvent: handleWorkflowEvent,
      })
    },

    setActiveWorkspaceView: (view) => set({ activeWorkspaceView: view }),
    openAssetsTab: (tab) =>
      set({ activeWorkspaceView: 'assets', pendingAssetsTab: tab }),
    clearPendingAssetsTab: () => set({ pendingAssetsTab: null }),
    setPendingPrewritingCheckout: (item) =>
      set({ pendingPrewritingCheckout: item }),
    openOutlineDrawer: () => set({ isOutlineDrawerOpen: true }),
    closeOutlineDrawer: () => set({ isOutlineDrawerOpen: false }),
    setActiveBranchMode: (mode) => set({ activeBranchMode: mode }),

    loadBookTrendProfile: async (profileId) => {
      if (!profileId) {
        set({ activeTrendProfile: null })
        return
      }
      try {
        const prof = await getTrendProfile(profileId)
        set({ activeTrendProfile: prof })
      } catch {
        set({ activeTrendProfile: null })
      }
    },

    bindBookTrendProfile: async (profileId) => {
      const state = get()
      const book = state.books.find((b) => b.id === state.activeBookId)
      if (!book) return
      try {
        const res = await bindBookTrendProfileApi(
          book.id,
          book.version ?? 1,
          profileId
        )
        set((s) => ({
          activeTrendProfile: res.profile ?? null,
          books: s.books.map((b) =>
            b.id === book.id
              ? {
                  ...b,
                  version: res.version,
                  trend_profile_id: res.trend_profile_id ?? null,
                  trend_profile_version: res.trend_profile_version ?? null,
                }
              : b
          ),
        }))
        get().showToast(
          res.profile
            ? `已绑定风向契约《${res.profile.name}》(v${res.profile.version})`
            : '已解除风向契约绑定（兼容模式）',
          'success'
        )
      } catch (err) {
        if (err instanceof ApiConflictError) {
          get().showToast('绑定冲突（HTTP 409），请刷新作品后重试', 'warning')
          return
        }
        get().showToast(
          `绑定风向契约失败：${err instanceof Error ? err.message : '未知错误'}`,
          'warning'
        )
      }
    },

    loadChapterReview: async (bookId, chapterNum) => {
      if (IS_MOCK_MODE || !bookId || !chapterNum) return
      try {
        const review = await getChapterReviewApi(bookId, chapterNum)
        const gateWarnings: GateWarning[] = []
        const violations = review.local_gates?.violations ?? []
        violations.forEach((v, idx) => {
          const isObj = typeof v === 'object' && v !== null
          const rule = isObj ? String(v.rule ?? '门禁提示') : '规则门禁提示'
          const msg = isObj ? String(v.message ?? v.reason ?? '') : String(v)
          if (!msg) return
          const snippet = isObj ? String(v.snippet ?? '').trim() : ''
          const matchText = isObj ? String(v.match_text ?? '').trim() : ''
          const truth = isObj ? String(v.truth ?? '').trim() : ''
          const pIdx =
            isObj && typeof v.paragraph_index === 'number'
              ? v.paragraph_index
              : snippet || matchText
                ? 0
                : -1
          gateWarnings.push({
            id: `rev-local-${chapterNum}-${idx}`,
            paragraph_index: pIdx,
            category:
              rule === 'timeline_regression' || rule === 'counter_regression' || rule === 'state_conflict'
                ? 'state_continuity'
                : 'hard_constraint',
            severity: isObj && v.severity === 'error' ? 'error' : 'warning',
            title: rule,
            excerpt: matchText || snippet,
            reason: msg,
            suggestion: truth
              ? `账本真值：${truth}`
              : '建议结合 15 维快照与文风契约核对对应段落',
            status: 'pending',
            rule_code: rule,
            match_text: matchText || undefined,
            truth: truth || undefined,
          })
        })
        review.sidecar_warnings.forEach((w, idx) => {
          const isObj = typeof w === 'object' && w !== null
          const msg = isObj ? String(w.message ?? w.reason ?? '') : String(w)
          if (!msg) return
          const snippet = isObj ? String(w.snippet ?? '').trim() : ''
          const matchText = isObj ? String(w.match_text ?? '').trim() : ''
          const truth = isObj ? String(w.truth ?? '').trim() : ''
          const isLeak = /knowledge_leak/i.test(msg) || (isObj && String(w.rule ?? '') === 'knowledge_leak')
          const pIdx =
            isObj && typeof w.paragraph_index === 'number'
              ? w.paragraph_index
              : snippet || matchText
                ? 0
                : -1
          gateWarnings.push({
            id: `rev-sidecar-${chapterNum}-${idx}`,
            paragraph_index: pIdx,
            category: 'semantic_consistency',
            severity: 'warning',
            title: isObj ? String(w.rule ?? (isLeak ? 'knowledge_leak' : '语义门禁提示')) : (isLeak ? 'knowledge_leak' : '语义门禁提示'),
            excerpt: matchText || snippet,
            reason: msg,
            suggestion: truth ? `账本真值：${truth}` : '建议微调对应表述以保持事实账本一致',
            status: 'pending',
            rule_code: isLeak ? 'knowledge_leak' : (isObj && w.rule ? String(w.rule) : undefined),
            match_text: matchText || undefined,
            truth: truth || undefined,
          })
        })
        const deslopDiffs: DeslopDiff[] = review.deslop_hits.map((h, idx) => {
          const rule = String(h.rule ?? '')
          const slopType: DeslopDiff['slop_type'] = /summary|trailer|abstract|reasoning/.test(rule)
            ? '总结腔'
            : /parallelism|em-dash|quote|connective/.test(rule)
              ? '翻译腔'
              : '高频套话'
          const paraIdx =
            typeof h.paragraph_index === 'number'
              ? Math.max(0, h.paragraph_index)
              : typeof h.line === 'number'
                ? Math.max(0, h.line - 1)
                : 0
          const exactNeedle = String(h.match_text ?? '').trim() || String(h.snippet ?? '').trim()
          return {
            id: `rev-deslop-${chapterNum}-${idx}`,
            paragraph_index: paraIdx,
            slop_type: slopType,
            original_text: exactNeedle,
            suggested_text: '',
            reason: `[${rule || '去AI味'}] ${String(h.message ?? '去 AI 味提示')}`,
            status: 'pending',
          }
        })
        set((s) => {
          const nextStep =
            review.status === 'reviewed' && s.workflowStep === 'idle'
              ? 'completed'
              : s.workflowStep
          const nextProgress =
            review.status === 'reviewed' && s.workflowStep === 'idle'
              ? 100
              : s.workflowProgress
          const nextLabel =
            review.status === 'reviewed' && s.workflowStep === 'idle'
              ? gateWarnings.length + deslopDiffs.length > 0
                ? `已完成审校 · 发现 ${gateWarnings.length + deslopDiffs.length} 项提示`
                : '已完成审校 · 0 项问题'
              : s.workflowLabel
          return {
            chapterReview: review,
            gateWarnings,
            deslopDiffs,
            workflowStep: nextStep,
            workflowProgress: nextProgress,
            workflowLabel: nextLabel,
          }
        })
      } catch {
        // Keep UI usable even if review lookup fails
      }
    },

    rerunActiveChapterReview: async () => {
      const state = get()
      const activeChapter = findChapter(state.volumes, state.activeChapterId)
      if (!state.activeBookId || !activeChapter) {
        get().showToast('请先选择要审校的章节', 'warning')
        return
      }
      if (IS_MOCK_MODE) {
        get().showToast('MOCK 模式下不支持服务端规则重跑，请切到 LIVE 模式', 'info')
        return
      }
      set({ isReviewingChapter: true })
      try {
        await rerunChapterReviewApi(state.activeBookId, activeChapter.number)
        await get().loadChapterReview(state.activeBookId, activeChapter.number)
        await get().refreshActiveBook(state.activeBookId, activeChapter.number)
        get().bumpPendingRefresh()
        get().showToast(`已完成第 ${activeChapter.number} 章规则门禁与去 AI 味重审`, 'success')
      } catch (err) {
        get().showToast(
          `重新审校失败：${err instanceof Error ? err.message : '未知错误'}`,
          'warning'
        )
      } finally {
        set({ isReviewingChapter: false })
      }
    },

    generatePatchForWarning: async (warningId) => {
      const state = get()
      const activeChapter = findChapter(state.volumes, state.activeChapterId)
      const warning = state.gateWarnings.find((w) => w.id === warningId)
      if (!state.activeBookId || !activeChapter || !warning) return
      const matchText = (warning.match_text || warning.excerpt || '').trim()
      const ruleCode = (warning.rule_code || warning.title || '').trim()
      if (!matchText || !ruleCode) {
        get().showToast('该告警缺少精确片段，无法生成局部 Patch', 'warning')
        return
      }
      if (IS_MOCK_MODE) {
        get().showToast('MOCK 模式下不支持服务端局部 Patch 生成，请切到 LIVE 模式', 'info')
        return
      }
      set({ isPatchingWarningId: warningId })
      try {
        const patch = await requestReviewPatchApi(
          state.activeBookId,
          activeChapter.number,
          {
            paragraph_index: Math.max(0, warning.paragraph_index),
            match_text: matchText,
            rule_code: ruleCode,
            truth: warning.truth ?? '',
            reason: warning.reason,
          }
        )
        const patchId = `patch-${warning.id}`
        set((s) => {
          const exists = s.deslopDiffs.some((d) => d.id === patchId)
          const item: DeslopDiff = {
            id: patchId,
            paragraph_index: patch.paragraph_index,
            slop_type: '高频套话',
            original_text: patch.match_text,
            suggested_text: patch.replacement,
            reason: `[${patch.rule_code}] ${patch.reason}`,
            status: 'pending',
          }
          return {
            deslopDiffs: exists
              ? s.deslopDiffs.map((d) => (d.id === patchId ? item : d))
              : [item, ...s.deslopDiffs],
            activeIssueId: patchId,
          }
        })
        get().focusIssueInEditor(patch.paragraph_index, patchId)
        get().showToast(
          patch.replacement.trim()
            ? '已生成局部 Patch，可在右侧卡片一键采纳替换'
            : '未能生成安全替换文本，请点击「定位」后手工微调',
          patch.replacement.trim() ? 'success' : 'warning'
        )
      } catch (err) {
        get().showToast(
          `局部 Patch 生成失败：${err instanceof Error ? err.message : '未知错误'}`,
          'warning'
        )
      } finally {
        set({ isPatchingWarningId: null })
      }
    },

    styleRewriteActiveChapter: async () => {
      const state = get()
      const chapter = findChapter(state.volumes, state.activeChapterId)
      if (!chapter || !state.activeBookId) return
      set({ isStyleRewriting: true })
      try {
        const res = await styleRewriteChapterApi(
          state.activeBookId,
          chapter.number,
          chapter.version,
          chapter.content
        )
        set((s) => ({
          volumes: s.volumes.map((vol) => ({
            ...vol,
            chapters: vol.chapters.map((ch) =>
              ch.id === chapter.id
                ? {
                    ...ch,
                    content: res.content,
                    word_count: res.word_count,
                    version: res.version,
                    style_dirty: false,
                    style_dirty_reason: '',
                    applied_profile_version: res.applied_profile_version ?? ch.applied_profile_version,
                  }
                : ch
            ),
          })),
          liveWordCount: res.word_count,
        }))
        editorBridge?.loadChapterContent(res.content)
        get().showToast(
          `Ledger-Invariant 润色完成：禁用词命中 ${res.banned_hits_before} → ${res.banned_hits_after}（15维事实账本零漂移）`,
          'success'
        )
      } catch (err) {
        if (err instanceof ApiConflictError) {
          get().showToast('章节版本冲突（HTTP 409），请先同步最新版本再润色', 'warning')
        } else if (err instanceof TrendProfileApiError && err.status === 422) {
          get().showToast(
            `已阻断润色落库（15维账本防漂移保护）：${err.message}`,
            'warning'
          )
        } else {
          get().showToast(
            `去 AI 味风格润色失败：${err instanceof Error ? err.message : '未知错误'}`,
            'warning'
          )
        }
      } finally {
        set({ isStyleRewriting: false })
      }
    },

    registerInstantiatedBook: async ({
      bookId,
      title,
      branchMode,
      blueprint,
      openOutlineAfter,
      trendProfileId,
      trendProfileVersion,
    }) => {
      const state = get()
      pendingAutoConfirmOutline = null
      if (activeStreamHandle) {
        activeStreamHandle.cancel()
        activeStreamHandle = null
      }

      if (!IS_MOCK_MODE) {
        try {
          const bookRows = await listBooks()
          const projects = bookRows.map(mapBookSummaryToProject)
          const target = projects.find((b) => b.id === bookId)
          window.localStorage.setItem(ACTIVE_BOOK_STORAGE_KEY, bookId)
          window.localStorage.setItem(ACTIVE_CHAPTER_STORAGE_KEY, '1')
          set({
            books: projects,
            activeBookId: bookId,
            worldBible: target?.worldBible ?? {
              ...LIVE_EMPTY_WORLD_BIBLE,
              title,
            },
            volumes: [],
            activeChapterId: '',
            factSnapshot: LIVE_EMPTY_SNAPSHOT,
            openLoops: [],
            loreDocuments: [],
            stylePreset: target?.worldBible.defaultStylePreset ?? 'fierce_action',
            activeBranchMode: branchMode,
            activeWorkspaceView: 'studio',
    pendingAssetsTab: null,
    pendingPrewritingCheckout: null,
            isOutlineDrawerOpen: Boolean(openOutlineAfter ?? branchMode === 'B_outline_first'),
            instruction: '',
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
          })
          editorBridge?.loadChapterContent('')
          void get().loadBookTrendProfile(trendProfileId ?? target?.trend_profile_id ?? null)
          await get().refreshActiveBook(bookId, 1)
          get().showToast(
            `已拍板建书《${title}》（${branchMode === 'A_gold_first' ? 'A · 黄金三章先行' : 'B · 三级大纲先行'}）`,
            'success'
          )
        } catch (err) {
          get().showToast(
            `建书后刷新书架失败：${err instanceof Error ? err.message : '未知错误'}`,
            'warning'
          )
        }
        return
      }

      // Mock 模式下同步构造新作品加入书架并切入写作台
      const syncedBooks = syncCurrentBookIntoShelf(state)
      const firstVolId = `vol_${bookId.slice(0, 8)}_1`
      const chapters: ChapterItem[] = [1, 2, 3].map((num) => ({
        id: `ch_${bookId.slice(0, 8)}_${num}`,
        workspace_id: WORKSPACE_META.workspace_id,
        created_by: WORKSPACE_META.created_by,
        version: 1,
        volume_id: firstVolId,
        number: num,
        title: blueprint?.opening_three_chapters?.[num - 1]?.title || `第${num}章`,
        status: num === 1 ? 'writing' : 'draft',
        word_count: 0,
        content: '',
      }))
      const hardConstraints: HardConstraintRule[] = (blueprint?.hard_constraints ?? []).map(
        (c, idx) => ({
          id: c.id || `hc_${bookId.slice(0, 6)}_${idx + 1}`,
          category: c.category,
          title: c.title,
          rule: c.rule,
          strictness: c.strictness,
        })
      )
      const newBible: WorldBible = {
        title,
        genre: blueprint?.genre || '高概念长篇连载',
        defaultStylePreset: blueprint?.default_style_preset || 'fierce_action',
        targetWords: blueprint?.target_words || 1200000,
        synopsis: blueprint?.golden_blurb || blueprint?.logline || '由立项策划台拍板生成的新书蓝图。',
        hardConstraints,
        updatedAt: '立项建书自动导入',
      }
      const newBook: BookProject = {
        id: bookId,
        workspace_id: WORKSPACE_META.workspace_id,
        created_by: WORKSPACE_META.created_by,
        version: 1,
        trend_profile_id: trendProfileId ?? null,
        trend_profile_version: trendProfileVersion ?? null,
        worldBible: newBible,
        volumes: [
          {
            id: firstVolId,
            title: '第一卷',
            order: 1,
            chapters,
          },
        ],
        activeChapterId: chapters[0].id,
        factSnapshot: {
          id: `snap_${chapters[0].id}`,
          workspace_id: WORKSPACE_META.workspace_id,
          created_by: WORKSPACE_META.created_by,
          version: 1,
          chapter_id: chapters[0].id,
          chapter_number: 1,
          is_dirty: false,
          updated_at: '立项初始化',
          dimensions: DEFAULT_15_DIMENSIONS.map((d) =>
            d.key === 'world_rules_active' && hardConstraints.length > 0
              ? { ...d, value: hardConstraints.map((h) => `${h.title}：${h.rule}`).join('；') }
              : { ...d }
          ),
        },
        openLoops: [],
        loreDocuments: [
          {
            id: `lore_bp_${bookId.slice(0, 6)}`,
            filename: `${title}_立项蓝图与节奏规范.md`,
            format: 'md',
            sizeBytes: 3840,
            chunkCount: 18,
            status: 'indexed',
            preview: blueprint?.logline || newBible.synopsis.slice(0, 96),
            uploadedAt: '建书自动入库',
          },
        ],
      }

      set({
        books: [newBook, ...syncedBooks],
        activeBookId: newBook.id,
        worldBible: newBook.worldBible,
        volumes: newBook.volumes,
        activeChapterId: chapters[0].id,
        factSnapshot: newBook.factSnapshot,
        openLoops: [],
        loreDocuments: newBook.loreDocuments,
        stylePreset: newBible.defaultStylePreset,
        activeBranchMode: branchMode,
        activeWorkspaceView: 'studio',
    pendingAssetsTab: null,
    pendingPrewritingCheckout: null,
        isOutlineDrawerOpen: Boolean(openOutlineAfter ?? branchMode === 'B_outline_first'),
        instruction: `严格遵循《${title}》立项蓝图与开篇节奏规范撰写第1章`,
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
      })
      void get().loadBookTrendProfile(trendProfileId ?? null)
      editorBridge?.loadChapterContent('')
      get().showToast(
        `已拍板建书《${title}》，蓝图已向量入库并切换至${branchMode === 'A_gold_first' ? 'A · 黄金三章打样' : 'B · 三级大纲骨架'}`,
        'success'
      )
    },

    injectBeatsToWaitConfirm: async (chapterNum, renderedOutline, options) => {
      const state = get()
      pendingAutoConfirmOutline = null
      if (activeStreamHandle) {
        activeStreamHandle.cancel()
        activeStreamHandle = null
      }

      let allChapters = state.volumes.flatMap((v) => v.chapters)
      let targetChapter = allChapters.find((c) => c.number === chapterNum)

      if (!targetChapter) {
        if (IS_MOCK_MODE) {
          const fallbackVolId = state.volumes[0]?.id ?? 'vol_main'
          const newCh: ChapterItem = {
            id: `ch_outline_${chapterNum}_${Date.now().toString(36)}`,
            workspace_id: WORKSPACE_META.workspace_id,
            created_by: WORKSPACE_META.created_by,
            version: 1,
            volume_id: fallbackVolId,
            number: chapterNum,
            title: options?.chapterTitle || `第${chapterNum}章`,
            status: 'writing',
            word_count: 0,
            content: '',
          }
          set((s) => ({
            volumes:
              s.volumes.length > 0
                ? s.volumes.map((v, idx) =>
                    idx === 0
                      ? {
                          ...v,
                          chapters: [...v.chapters, newCh].sort((a, b) => a.number - b.number),
                        }
                      : v
                  )
                : [{ id: fallbackVolId, title: '正文卷', order: 1, chapters: [newCh] }],
          }))
          targetChapter = newCh
        } else if (state.activeBookId) {
          try {
            await createChapterApi(state.activeBookId, {
              num: chapterNum,
              title: options?.chapterTitle || `第${chapterNum}章`,
              content: '',
              status: 'writing',
              is_published: false,
            })
            await get().refreshActiveBook(state.activeBookId, chapterNum)
            allChapters = get().volumes.flatMap((v) => v.chapters)
            targetChapter = allChapters.find((c) => c.number === chapterNum)
          } catch {
            // 章节可能已存在但尚未刷新
            await get().refreshActiveBook(state.activeBookId, chapterNum)
            allChapters = get().volumes.flatMap((v) => v.chapters)
            targetChapter = allChapters.find((c) => c.number === chapterNum)
          }
        }
      }

      const finalChapter = targetChapter ?? get().volumes[0]?.chapters[0]
      if (!finalChapter) {
        get().showToast('当前作品尚无可用章节，请先创建章节', 'warning')
        return
      }

      if (!IS_MOCK_MODE) {
        window.localStorage.setItem(ACTIVE_CHAPTER_STORAGE_KEY, String(finalChapter.number))
      }

      set({
        activeWorkspaceView: 'studio',
    pendingAssetsTab: null,
    pendingPrewritingCheckout: null,
        isOutlineDrawerOpen: false,
        activeChapterId: finalChapter.id,
        liveWordCount: finalChapter.word_count,
        instruction: `严格按三级大纲第 ${chapterNum} 章结构化节拍撰写正文`,
        outlineText: renderedOutline,
        outlineWaitMessage: `已从三级大纲树注入第 ${chapterNum} 章结构化节拍，可在下方直接微调后点击「确认生成正文」。`,
        workflowStep: 'wait_confirm',
        workflowLabel: `第 ${chapterNum} 章精细节拍已就绪 · 等待人工确认`,
        workflowProgress: 45,
        isStreamingDraft: false,
        isOutlineConfirmed: false,
        lastError: null,
        workflowCheckpoint: null,
        gateWarnings: [],
        deslopDiffs: [],
        activeIssueId: null,
      })
      editorBridge?.loadChapterContent(finalChapter.content)

      if (!IS_MOCK_MODE && options?.startLiveWorkflow) {
        // LIVE 模式下也可直接启动后端工作流，自动读取 chapters.beats 进入 wait_confirm
        get().startGenerateChapter()
        get().showToast(`已切换至第 ${chapterNum} 章并触发工作流载入结构化节拍`, 'success')
        return
      }

      get().showToast(
        `已将第 ${chapterNum} 章精细节拍推入右侧确认卡（wait_confirm），微调后即可生成正文`,
        'success'
      )
    },

    adoptDeslopDiff: (diffId) => {
      const state = get()
      const target = state.deslopDiffs.find((d) => d.id === diffId)
      if (!target || target.status !== 'pending') return false
      if (!target.suggested_text || target.suggested_text.trim().length < 2) {
        get().showToast('该项仅有规则标黄提示，无替代文本，请定位后手动修改', 'warning')
        return false
      }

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

    exemptGateWarningAsHardRule: (warningId) => {
      const state = get()
      const warning = state.gateWarnings.find((w) => w.id === warningId)
      if (!warning) return

      set((s) => ({
        gateWarnings: s.gateWarnings.map((w) =>
          w.id === warningId ? { ...w, status: 'dismissed' } : w
        ),
        activeIssueId: s.activeIssueId === warningId ? null : s.activeIssueId,
      }))

      const categoryMap: Record<string, HardConstraintRule['category']> = {
        hard_constraint: '禁忌铁律',
        state_continuity: '角色红线',
        open_loops: '禁忌铁律',
        semantic_consistency: '力量体系',
      }
      const ruleTitle = `刻意设定豁免：${warning.title}`
      const ruleContent = `【刻意设定豁免】片段「${warning.excerpt || warning.title}」已由作者确认属于刻意设定（原告警：${warning.reason}），后续章节门禁应豁免此类误报。`

      const existing = state.worldBible.hardConstraints
      const isDuplicate = existing.some(
        (item) => item.title === ruleTitle || item.rule === ruleContent
      )
      if (isDuplicate) {
        get().showToast(`已豁免告警，对应规则「${ruleTitle}」已存在于世界观硬约束中`, 'success')
        return
      }

      const newRule: HardConstraintRule = {
        id: `hc_exempt_${Date.now().toString(36)}`,
        category: categoryMap[warning.category] ?? '禁忌铁律',
        title: ruleTitle,
        rule: ruleContent,
        strictness: 'hard',
      }
      get().saveWorldBible({
        ...state.worldBible,
        hardConstraints: [...existing, newRule],
      })
      get().showToast(
        `已标记为刻意设定并沉淀至世界观硬约束（共 ${existing.length + 1} 条），免疫同类门禁误报`,
        'success'
      )
    },

    bumpPendingRefresh: () => {
      set((s) => ({ pendingRefreshTick: s.pendingRefreshTick + 1 }))
    },

    replaceSnippetInEditor: (originalText, replacement, paragraphIndex) => {
      if (!editorBridge || !originalText || !replacement) return false
      return editorBridge.replaceExactText(originalText, replacement, paragraphIndex)
    },

    rollbackActiveWorkflow: async () => {
      const state = get()
      const wfId = state.workflowId
      const bookId = state.activeBookId
      const activeChapter = findChapter(state.volumes, state.activeChapterId)
      if (!bookId || !activeChapter || !wfId || !isValidWorkflowId(wfId)) {
        get().showToast('当前没有可撤销的后端写作轮次', 'warning')
        return false
      }
      if (IS_MOCK_MODE) {
        get().showToast('MOCK 模式下不支持服务端整轮撤销，请切到 LIVE 模式', 'info')
        return false
      }
      set({ isRollingBackWorkflow: true })
      try {
        const res = await rollbackWorkflowApi(bookId, wfId, activeChapter.version)
        set((s) => ({
          workflowStep: 'idle',
          workflowLabel: '已整轮撤销至开写前快照',
          workflowProgress: 0,
          workflowId: null,
          isStreamingDraft: false,
          workflowCheckpoint: null,
          pendingRefreshTick: s.pendingRefreshTick + 1,
          volumes: s.volumes.map((vol) => ({
            ...vol,
            chapters: vol.chapters.map((ch) =>
              ch.id === activeChapter.id
                ? {
                    ...ch,
                    title: res.chapter_title || ch.title,
                    content: res.chapter_content,
                    word_count: res.word_count,
                    version: res.chapter_version,
                  }
                : ch
            ),
          })),
          liveWordCount: res.word_count,
        }))
        editorBridge?.loadChapterContent(res.chapter_content)
        await get().refreshActiveBook(bookId, activeChapter.number)
        get().showToast(
          `已撤销本轮：正文回滚至 v${res.chapter_version}${res.ledger_rolled_back ? '，事实快照已同步回滚' : ''}${res.rejected_pending_count > 0 ? `，已关闭 ${res.rejected_pending_count} 条待确认项` : ''}`,
          'success'
        )
        return true
      } catch (err) {
        if (err instanceof ApiConflictError) {
          get().showToast('章节版本冲突 (HTTP 409)，请先刷新当前章节再执行整轮撤销', 'warning')
        } else {
          get().showToast(
            `整轮撤销失败：${err instanceof Error ? err.message : '未知错误'}`,
            'warning'
          )
        }
        return false
      } finally {
        set({ isRollingBackWorkflow: false })
      }
    },

    focusIssueInEditor: (paragraphIndex, issueId) => {
      set({ activeIssueId: issueId })
      editorBridge?.scrollToParagraph(paragraphIndex, issueId)
    },
  }
})
