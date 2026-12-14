import { create } from 'zustand'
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
  deleteLoreDocumentApi,
  getByokSettingsApi,
  getChapterApi,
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
  resumeWorkflowStream,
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
  // Multi-book Shelf & World Bible
  books: BookProject[]
  activeBookId: string
  worldBible: WorldBible
  loreDocuments: LoreDocument[]
  isBookSwitcherOpen: boolean
  isWorldBibleOpen: boolean

  // Active Book Workspace State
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
  hydrateWorkspace: () => Promise<void>
  refreshActiveBook: (bookId?: string, preferredChapterNum?: number) => Promise<void>
  createNextChapter: () => Promise<void>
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

  // Bookshelf, World Bible, Lore Import & Full-Book Export Actions
  openBookSwitcher: () => void
  closeBookSwitcher: () => void
  openWorldBible: () => void
  closeWorldBible: () => void
  switchBook: (bookId: string) => void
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
          return {
            workflowStep: 'error',
            isStreamingDraft: false,
            lastError: `[${msg.data.code}] ${msg.data.message}`,
            workflowCheckpoint: candidate
              ? {
                  workflowId: candidate,
                  failedStep: s.isOutlineConfirmed ? 'drafting' : 'outline_generation',
                  errorCode: msg.data.code,
                  errorMessage: msg.data.message,
                  savedArtifacts: s.isOutlineConfirmed
                    ? ['context_snapshot', 'outline_confirmed']
                    : ['context_snapshot'],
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
    books: IS_MOCK_MODE ? INITIAL_BOOKS : [],
    activeBookId: IS_MOCK_MODE ? initialPrimaryBook.id : '',
    worldBible: IS_MOCK_MODE ? initialPrimaryBook.worldBible : LIVE_EMPTY_WORLD_BIBLE,
    loreDocuments: IS_MOCK_MODE ? initialPrimaryBook.loreDocuments : [],
    isBookSwitcherOpen: false,
    isWorldBibleOpen: false,

    volumes: IS_MOCK_MODE ? initialPrimaryBook.volumes : [],
    activeChapterId: IS_MOCK_MODE ? initialPrimaryBook.activeChapterId : '',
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
      set({
        activeChapterId: chapterId,
        activeIssueId: null,
        liveWordCount: chapter.word_count,
      })
      editorBridge?.loadChapterContent(chapter.content)
      if (!IS_MOCK_MODE && state.activeBookId) {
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

      editorBridge?.loadChapterContent(targetChapter?.content ?? '')
      get().showToast(`已切换至作品《${target.worldBible.title}》`, 'info')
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
              stylePreset: defaultStylePreset,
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
            }))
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
      const target = findChapter(state.volumes, chapterId)
      if (!target) return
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
            facts: nextDimensions.map((d) => ({
              key: d.key,
              label: d.label,
              value: d.value,
              group: d.group,
            })),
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

      activeStreamHandle = startChapterGenerationStream({
        bookId: state.activeBookId,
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
