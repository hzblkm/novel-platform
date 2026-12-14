import { create } from 'zustand'
import {
  INITIAL_BOOKS,
  INITIAL_BYOK_CONFIG,
  WORKSPACE_META,
} from '@/mocks/mockData'
import {
  IS_MOCK_MODE,
  isValidWorkflowId,
  patchChapter,
  patchOpenLoop,
  patchSnapshot,
  resumeWorkflowStream,
  startChapterGenerationStream,
  type WorkflowStreamHandle,
} from '@/services/workflowClient'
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
    books: INITIAL_BOOKS,
    activeBookId: initialPrimaryBook.id,
    worldBible: initialPrimaryBook.worldBible,
    loreDocuments: initialPrimaryBook.loreDocuments,
    isBookSwitcherOpen: false,
    isWorldBibleOpen: false,

    volumes: initialPrimaryBook.volumes,
    activeChapterId: initialPrimaryBook.activeChapterId,
    factSnapshot: initialPrimaryBook.factSnapshot,
    openLoops: initialPrimaryBook.openLoops,
    stylePreset: initialPrimaryBook.worldBible.defaultStylePreset,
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
      const docId = `lore_${Date.now().toString(36)}`
      const sizeBytes = new Blob([content]).size
      const estimatedChunks = Math.max(2, Math.ceil(content.replace(/\s+/g, '').length / 180))
      const preview = content.trim().slice(0, 110).replace(/\s+/g, ' ') + (content.trim().length > 110 ? '…' : '')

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
      const target = get().loreDocuments.find((d) => d.id === docId)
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
      const state = get()
      const current = state.factSnapshot
      const nextVersion = current.version + 1
      if (!IS_MOCK_MODE) {
        void patchSnapshot(state.activeBookId, current.chapter_number, {
          facts: current.dimensions.map((d) => ({
            key: d.key,
            label: d.label,
            value: d.value,
          })),
          is_dirty: false,
        }).catch(() => {})
      }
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
      const nextVersion = current.version + 1

      if (!IS_MOCK_MODE) {
        void patchSnapshot(state.activeBookId, current.chapter_number, {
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
      const nextVersion = conflict.serverVersion + 1

      if (!IS_MOCK_MODE) {
        void patchChapter(state.activeBookId, conflict.chapterNumber, {
          content: conflict.localContent,
        }).catch(() => {})
      }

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
