/**
 * 严格遵循 AGENTS.md SSE 事件契约：
 * 仅允许使用以下 8 个标准事件名。
 */
export type SSEEventName =
  | 'step_change'
  | 'outline_delta'
  | 'wait_confirm'
  | 'draft_delta'
  | 'gate_warning'
  | 'deslop_diff'
  | 'completed'
  | 'error'

export type WorkflowStep =
  | 'idle'
  | 'context_retrieval'
  | 'outline_generation'
  | 'wait_confirm'
  | 'drafting'
  | 'sidecar_review'
  | 'completed'
  | 'error'

export type StylePresetId = 'fierce_action' | 'dark_mystery' | 'classical_elegance'

export interface StylePreset {
  id: StylePresetId
  name: string
  tagline: string
  description: string
  badge: string
}

export type ConsistencyCategory =
  | 'hard_constraint'
  | 'open_loops'
  | 'state_continuity'
  | 'semantic_consistency'
  | 'deslop_quality'

export interface OpenLoop {
  id: string
  /** 对应后端 contracts/schema.sql open_loops.id (UUID) */
  uuid: string
  summary: string
  planted_chapter: number
  target_hint: string
  status: 'open' | 'triggered' | 'resolved' | 'abandoned'
  closed_chapter?: number | null
  urgency: 'high' | 'medium' | 'low'
  version?: number
}

export type ByokProviderId = 'deepseek' | 'openai' | 'anthropic'

export interface ByokConfig {
  provider: ByokProviderId
  model: string
  baseUrl: string
  /** 仅保存脱敏掩码（如 sk-****9e4b），前端永不保留或回显明文 Key */
  maskedKey: string | null
  hasKey: boolean
  updatedAt: string | null
}

export interface OptimisticLockConflict {
  chapterId: string
  chapterNumber: number
  chapterTitle: string
  localVersion: number
  serverVersion: number
  serverUpdatedBy: string
  serverUpdatedAt: string
  localContent: string
  serverContent: string
}

export interface WorkflowCheckpoint {
  workflowId: string
  failedStep: WorkflowStep
  backendStep?: string
  errorCode: string
  errorMessage: string
  savedArtifacts: string[]
  canRetry: boolean
}

export interface HardConstraintRule {
  id: string
  category: '力量体系' | '地理时空' | '禁忌铁律' | '角色红线'
  title: string
  rule: string
  strictness: 'hard' | 'soft'
}

export interface WorldBible {
  title: string
  genre: string
  defaultStylePreset: StylePresetId
  targetWords: number
  synopsis: string
  hardConstraints: HardConstraintRule[]
  updatedAt: string
}

export interface LoreDocument {
  id: string
  filename: string
  format: 'md' | 'txt'
  sizeBytes: number
  chunkCount: number
  status: 'parsing' | 'segmenting' | 'embedding' | 'indexed'
  preview: string
  uploadedAt: string
}

export interface BookProject {
  id: string
  workspace_id: string
  created_by: string
  version?: number
  trend_profile_id?: string | null
  trend_profile_version?: number | null
  worldBible: WorldBible
  volumes: VolumeNode[]
  activeChapterId: string
  factSnapshot: FactSnapshot
  openLoops: OpenLoop[]
  loreDocuments: LoreDocument[]
}

export interface SnapshotDimensionItem {
  key: string
  label: string
  value: string
  group: 'scene' | 'character' | 'world'
}

export interface FactSnapshot {
  id: string
  workspace_id: string
  created_by: string
  version: number
  chapter_id: string
  chapter_number: number
  is_dirty: boolean
  dirty_reason?: string
  updated_at: string
  /** 15 维状态快照 */
  dimensions: SnapshotDimensionItem[]
}

export interface ChapterItem {
  id: string
  workspace_id: string
  created_by: string
  version: number
  volume_id: string
  number: number
  title: string
  status: 'published' | 'draft' | 'writing'
  word_count: number
  content: string
  is_dirty?: boolean
  style_dirty?: boolean
  style_dirty_reason?: string
  applied_profile_version?: number | null
}

export interface VolumeNode {
  id: string
  title: string
  order: number
  chapters: ChapterItem[]
}

export interface GateWarning {
  id: string
  paragraph_index: number
  category: Exclude<ConsistencyCategory, 'deslop_quality'>
  severity: 'error' | 'warning'
  title: string
  excerpt: string
  reason: string
  suggestion: string
  status: 'pending' | 'resolved' | 'dismissed'
  rule_code?: string
  match_text?: string
  truth?: string
}

export interface DeslopDiff {
  id: string
  paragraph_index: number
  slop_type: '高频套话' | '翻译腔' | '总结腔'
  original_text: string
  suggested_text: string
  reason: string
  status: 'pending' | 'adopted' | 'dismissed'
}

// ==================== 8 种标准 SSE 事件载荷 ====================
export interface StepChangePayload {
  workflow_id: string
  step: WorkflowStep
  label: string
  progress: number
}

export interface OutlineDeltaPayload {
  workflow_id: string
  delta: string
}

export interface HookOption {
  direction: string
  title: string
  text: string
}

export interface WaitConfirmPayload {
  workflow_id: string
  outline_full: string
  message: string
  hook_options?: HookOption[]
  chapter_title?: string
}

export interface DraftDeltaPayload {
  workflow_id: string
  delta: string
  paragraph_index: number
}

export interface GateWarningPayload {
  workflow_id: string
  warning: Omit<GateWarning, 'status'>
}

export interface DeslopDiffPayload {
  workflow_id: string
  diff: Omit<DeslopDiff, 'status'>
}

export interface CompletedPayload {
  workflow_id: string
  total_chars: number
  warnings_count: number
  deslop_count: number
  version: number
  chapter_title?: string
}

export interface ErrorPayload {
  workflow_id: string
  code: string
  step?: string
  message: string
}

export type SSEEventMessage =
  | { event: 'step_change'; data: StepChangePayload }
  | { event: 'outline_delta'; data: OutlineDeltaPayload }
  | { event: 'wait_confirm'; data: WaitConfirmPayload }
  | { event: 'draft_delta'; data: DraftDeltaPayload }
  | { event: 'gate_warning'; data: GateWarningPayload }
  | { event: 'deslop_diff'; data: DeslopDiffPayload }
  | { event: 'completed'; data: CompletedPayload }
  | { event: 'error'; data: ErrorPayload }
