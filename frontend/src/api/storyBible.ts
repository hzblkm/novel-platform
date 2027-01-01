import {
  updateEntityArchivePinApi,
  updateLoopArchivePinApi,
} from '@/api/archive'
import { toggleEntityLockApi } from '@/api/pending'
import {
  ApiConflictError,
  DEFAULT_WORKSPACE_ID,
  IS_MOCK_MODE,
  patchOpenLoop,
  patchSnapshot,
} from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'

export interface StaticCharacterProfile {
  role?: string
  faction?: string
  origin?: string
  bio?: string
  appearance?: string
  tags?: string[]
}

export interface StaticFactionProfile {
  leader?: string
  territory?: string
  stance?: string
  overview?: string
  tags?: string[]
}

export interface StoryBibleStaticProfiles {
  characters: Record<string, StaticCharacterProfile>
  factions: Record<string, StaticFactionProfile>
}

export interface DynamicCharacterState {
  realm: string
  abilities: string[]
  psychological: string
  relations: Record<string, number>
  key_event: string
}

export interface DynamicCharacterLocation {
  current: string
  origin: string
  destination: string
}

export interface DynamicFactionState {
  status: string
  trigger_event: string
}

export interface DynamicItemState {
  holder: string
  status: string
}

export interface StoryBibleFacts {
  character_states: Record<string, DynamicCharacterState>
  character_locations: Record<string, DynamicCharacterLocation>
  character_appearances: Record<string, Record<string, unknown>>
  conflict_progress: Record<string, { status: string; progress_event: string }>
  foreshadowing: Record<string, Record<string, unknown>>
  plot_nodes: Record<string, Record<string, unknown>>
  location_states: Record<string, { status: string; trigger_event: string }>
  location_features: Record<string, { description: string; environment: string[] }>
  faction_states: Record<string, DynamicFactionState>
  timeline: Array<{ chapter_num: number; period: string; elapsed: string; event: string }>
  item_states: Record<string, DynamicItemState>
  world_hard_constraints: Array<{ rule: string; scope: string; locked?: boolean; locked_at?: string | null }>
  secret_states: Record<string, Record<string, unknown>>
  oath_constraints: Record<string, Record<string, unknown>>
  deadline_constraints: Record<string, Record<string, unknown>>
}

export interface StoryBibleLoopItem {
  id: string
  code: string
  title: string
  description: string
  status: 'open' | 'triggered' | 'resolved' | 'abandoned'
  opened_chapter: number | null
  closed_chapter: number | null
  archived: boolean
  pinned: boolean
  version: number
}

export interface StoryBibleSnapshotMeta {
  chapter_num: number
  version: number
  is_dirty: boolean
  facts: StoryBibleFacts
}

export interface StoryBibleResponse {
  book_id: string
  book_version: number
  latest_snapshot: StoryBibleSnapshotMeta
  static_profiles: StoryBibleStaticProfiles
  open_loops: StoryBibleLoopItem[]
  locked_entities: Record<string, { locked?: boolean; label?: string; dimension?: string; locked_at?: string }>
  archived_entities: string[]
  pinned_entities: string[]
}

export interface StoryBibleProfilesUpdatePayload {
  characters?: Record<string, StaticCharacterProfile>
  factions?: Record<string, StaticFactionProfile>
}

export interface CreateOpenLoopPayload {
  code?: string
  title: string
  description?: string
  status?: 'open' | 'triggered' | 'resolved' | 'abandoned'
  opened_chapter?: number | null
}

function getApiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').trim()
  return raw.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Workspace-ID': DEFAULT_WORKSPACE_ID,
      ...(init?.headers ?? {}),
    },
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    if (res.status === 409) {
      throw new ApiConflictError(detail || '乐观锁版本冲突 (HTTP 409)')
    }
    throw new Error(`HTTP ${res.status}${detail ? `: ${detail}` : ''}`)
  }
  return (await res.json()) as T
}

export function emptyStoryBibleFacts(): StoryBibleFacts {
  return {
    character_states: {},
    character_locations: {},
    character_appearances: {},
    conflict_progress: {},
    foreshadowing: {},
    plot_nodes: {},
    location_states: {},
    location_features: {},
    faction_states: {},
    timeline: [],
    item_states: {},
    world_hard_constraints: [],
    secret_states: {},
    oath_constraints: {},
    deadline_constraints: {},
  }
}

// ==================== Raw REST APIs ====================

export async function getStoryBibleApi(bookId: string): Promise<StoryBibleResponse> {
  return apiJson<StoryBibleResponse>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/story-bible`
  )
}

export async function updateStoryBibleProfilesApi(
  bookId: string,
  bookVersion: number,
  payload: StoryBibleProfilesUpdatePayload
): Promise<{ book_id: string; version: number; static_profiles: StoryBibleStaticProfiles }> {
  return apiJson(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/story-bible/profiles`,
    {
      method: 'PUT',
      headers: { 'If-Match': String(bookVersion) },
      body: JSON.stringify(payload),
    }
  )
}

export async function createOpenLoopApi(
  bookId: string,
  payload: CreateOpenLoopPayload
): Promise<StoryBibleLoopItem> {
  return apiJson<StoryBibleLoopItem>(
    `${getApiOrigin()}/api/v1/books/${encodeURIComponent(bookId)}/open-loops`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  )
}

// ==================== In-memory Mock Store (only used when IS_MOCK_MODE=true) ====================

const mockStore = new Map<string, StoryBibleResponse>()

function buildDefaultMockStoryBible(bookId: string): StoryBibleResponse {
  const studio = useStudioStore.getState()
  const book = studio.books.find((b) => b.id === bookId)
  const snap = book?.factSnapshot
  const currentCh = snap?.chapter_number ?? 12

  const loopsFromBook: StoryBibleLoopItem[] = (book?.openLoops ?? []).map((lp, idx) => ({
    id: lp.uuid || lp.id || `mock-loop-${idx + 1}`,
    code: `LOOP-${String(idx + 1).padStart(3, '0')}`,
    title: lp.summary.slice(0, 26) || `伏笔 #${idx + 1}`,
    description: lp.summary + (lp.target_hint ? `\n\n回收提示：${lp.target_hint}` : ''),
    status: lp.status || 'open',
    opened_chapter: lp.planted_chapter || 1,
    closed_chapter: lp.closed_chapter ?? null,
    archived: false,
    pinned: idx === 0,
    version: lp.version ?? 1,
  }))

  // Add an overdue sample loop if none exceed 30 chapters
  if (loopsFromBook.length > 0 && !loopsFromBook.some((l) => l.status === 'open' && currentCh - (l.opened_chapter ?? 1) > 30)) {
    loopsFromBook.push({
      id: 'mock-loop-overdue',
      code: 'LOOP-099',
      title: '北境残碑与无舌铃共振之谜',
      description: '开篇遗留的古老碑文与青铜铃纹路吻合，跨越 30 章尚未正面揭晓。',
      status: 'open',
      opened_chapter: Math.max(1, currentCh - 36),
      closed_chapter: null,
      archived: false,
      pinned: false,
      version: 1,
    })
  }

  return {
    book_id: bookId,
    book_version: book?.version ?? 1,
    latest_snapshot: {
      chapter_num: Math.max(1, currentCh),
      version: snap?.version ?? 1,
      is_dirty: snap?.is_dirty ?? false,
      facts: {
        ...emptyStoryBibleFacts(),
        character_states: {
          林渊: {
            realm: '筑基后期',
            abilities: ['太虚观星术', '惊鸿剑诀', '青铜镇魂'],
            psychological: '冷静戒备，暗中追查师门灭门真相',
            relations: { 苏婉: 72, 沈玄机: 35, 赵无咎: -85, 夜鸦: -20 },
            key_event: '在黑雨驿站夺回无舌青铜铃',
          },
          苏婉: {
            realm: '筑基中期',
            abilities: ['丹青引灵', '玄霜袖箭'],
            psychological: '外冷内热，对青州司天监存有疑虑',
            relations: { 林渊: 75, 沈玄机: -15, 赵无咎: -60 },
            key_event: '暗中替林渊封锁了驿站后门',
          },
          沈玄机: {
            realm: '金丹初期',
            abilities: ['星罗棋阵', '借命符'],
            psychological: '老谋深算，似在借主角破局',
            relations: { 林渊: 30, 苏婉: -10, 赵无咎: -45 },
            key_event: '留下一枚刻有“丙戌”二字的玉筹',
          },
          赵无咎: {
            realm: '金丹中期',
            abilities: ['血河煞印', '锁魂钩'],
            psychological: '多疑狠辣，势必夺回青铜铃',
            relations: { 林渊: -90, 苏婉: -65, 夜鸦: 40 },
            key_event: '下令封锁青州西市并悬赏追捕',
          },
          夜鸦: {
            realm: '筑基巅峰',
            abilities: ['影遁术', '无声弩'],
            psychological: '唯利是图，情报网遍布三州',
            relations: { 林渊: 5, 赵无咎: 35, 沈玄机: 0 },
            key_event: '在地下拍卖行放出真假难辨的铃铎线索',
          },
        },
        character_locations: {
          林渊: { current: '青州城 · 黑雨驿站', origin: '落霞镇', destination: '司天监旧址' },
          苏婉: { current: '青州城 · 听雨阁', origin: '白鹭书院', destination: '司天监旧址' },
          沈玄机: { current: '司天监观星台', origin: '京师', destination: '未知' },
          赵无咎: { current: '血煞堂分舵', origin: '北境', destination: '青州城' },
          夜鸦: { current: '西市鬼市暗巷', origin: '未知', destination: '南疆' },
        },
        faction_states: {
          司天监: { status: '内部分裂，暗流涌动', trigger_event: '无舌青铜铃重现青州' },
          血煞堂: { status: '全面戒备，大肆搜捕', trigger_event: '黑雨驿站刺杀失利' },
          白鹭书院: { status: '表面中立，暗中护短', trigger_event: '苏婉私下调动院中密探' },
          鬼市夜行会: { status: '待价而沽，左右逢源', trigger_event: '拍卖会放出残卷拓本' },
        },
        item_states: {
          无舌青铜铃: { holder: '林渊', status: '封印松动，遇阴气微鸣' },
          丙戌玉筹: { holder: '林渊', status: '未激活，似为旧址信物' },
          玄霜短笛: { holder: '苏婉', status: '随身携带，完好' },
          血河令: { holder: '赵无咎', status: '已下发全城通缉' },
        },
      },
    },
    static_profiles: {
      characters: {
        林渊: {
          role: '主角 · 散修遗孤',
          faction: '司天监',
          origin: '青州落霞镇',
          bio: '昔年青州观星世家幸存者，身负残破太虚图与无舌青铜铃，行事慎密，擅长以小博大。',
          appearance: '身形修长，常着玄青旧衫，眉宇微冷，左手腕系暗红旧绳。',
          tags: ['主角', '剑修', '智谋'],
        },
        苏婉: {
          role: '女主 · 书院画师',
          faction: '白鹭书院',
          origin: '江左世家',
          bio: '表面是白鹭书院丹青弟子，实则掌管青州暗桩密档，精于追踪与阵图破译。',
          appearance: '素白长裙外罩黛色披风，眉眼清冽，腰悬玄霜短笛。',
          tags: ['盟友', '情报', '丹青'],
        },
        沈玄机: {
          role: '关键配角 · 监正残部',
          faction: '司天监',
          origin: '京师钦天阁',
          bio: '执掌青州观星台三十余载，深知二十年前旧案隐情，但因掣肘不敢明言。',
          appearance: '须发半白，着藏蓝鹤氅，手指常年沾有朱砂星墨。',
          tags: ['前辈', '谜团', '阵师'],
        },
        赵无咎: {
          role: '主要反派 · 堂主',
          faction: '血煞堂',
          origin: '北境魔宗',
          bio: '奉命在青州搜罗古镇魂器，性情阴鸷多疑，曾亲自参与落霞镇灭门之夜。',
          appearance: '面容枯瘦，左颊有一道灼烧旧疤，常着暗绛皮甲。',
          tags: ['反派', '仇敌', '追捕'],
        },
        夜鸦: {
          role: '中立角色 · 情报贩子',
          faction: '鬼市夜行会',
          origin: '来历不明',
          bio: '西市地下暗网实际操盘手，只要筹码足够，正邪两道的情报皆可交易。',
          appearance: '常戴半截玄铁鸦面，声音低哑，指尖转着一枚旧铜钱。',
          tags: ['中立', '黑市', '变数'],
        },
      },
      factions: {
        司天监: {
          leader: '沈玄机（青州代理）',
          territory: '青州东麓 · 观星台',
          stance: '守序 / 暗裂',
          overview: '朝廷设于九州的镇邪与观星机构，如今高层派系林立，青州分监已被架空大半。',
          tags: ['官方', '正道', '核心势力'],
        },
        血煞堂: {
          leader: '赵无咎',
          territory: '北境与青州西郊',
          stance: '敌对 / 邪修',
          overview: '暗中收集上古镇魂器的地下势力，在官府与江湖间皆有暗子渗透。',
          tags: ['敌对', '暗线', '追杀'],
        },
        白鹭书院: {
          leader: '顾山长',
          territory: '青州南郊白鹭洲',
          stance: '中立偏正',
          overview: '百年清流文修书院，门生遍布州府衙门，暗中保留着部分旧朝禁档。',
          tags: ['盟友', '书院', '情报网'],
        },
        鬼市夜行会: {
          leader: '夜鸦（青州掌柜）',
          territory: '青州西市地下暗巷',
          stance: '绝对中立',
          overview: '只认灵石与筹码的地下交易组织，三教九流混杂，消息灵通但信用有限。',
          tags: ['黑市', '中立', '交易'],
        },
      },
    },
    open_loops: loopsFromBook.length > 0
      ? loopsFromBook
      : [
          {
            id: 'mock-loop-1',
            code: 'LOOP-001',
            title: '无舌青铜铃的真实来历',
            description: '青铜铃虽无舌却能在阴气汇聚时震鸣，铃底篆字与太虚图残页吻合。',
            status: 'open',
            opened_chapter: 1,
            closed_chapter: null,
            archived: false,
            pinned: true,
            version: 1,
          },
          {
            id: 'mock-loop-2',
            code: 'LOOP-002',
            title: '“丙戌”玉筹暗指的密室',
            description: '沈玄机留下的玉筹温度偏低，疑似开启司天监旧址地宫的钥匙之一。',
            status: 'triggered',
            opened_chapter: 8,
            closed_chapter: null,
            archived: false,
            pinned: false,
            version: 1,
          },
          {
            id: 'mock-loop-3',
            code: 'LOOP-003',
            title: '黑雨驿站内鬼身份',
            description: '第 10 章驿站掌柜的账册破绽已引出赵无咎线人，线索回收。',
            status: 'resolved',
            opened_chapter: 6,
            closed_chapter: 11,
            archived: false,
            pinned: false,
            version: 2,
          },
        ],
    locked_entities: {
      林渊: { locked: true, label: '林渊', dimension: 'character' },
      无舌青铜铃: { locked: true, label: '无舌青铜铃', dimension: 'item' },
    },
    archived_entities: [],
    pinned_entities: ['林渊', '苏婉'],
  }
}

export async function fetchStoryBible(bookId: string): Promise<StoryBibleResponse> {
  if (IS_MOCK_MODE) {
    let existing = mockStore.get(bookId)
    if (!existing) {
      existing = buildDefaultMockStoryBible(bookId)
      mockStore.set(bookId, existing)
    }
    return JSON.parse(JSON.stringify(existing)) as StoryBibleResponse
  }
  return getStoryBibleApi(bookId)
}

export async function saveStoryBibleProfiles(
  bookId: string,
  bookVersion: number,
  payload: StoryBibleProfilesUpdatePayload
): Promise<{ book_id: string; version: number; static_profiles: StoryBibleStaticProfiles }> {
  if (IS_MOCK_MODE) {
    const cur = await fetchStoryBible(bookId)
    const nextChars = { ...cur.static_profiles.characters }
    if (payload.characters) {
      for (const [k, v] of Object.entries(payload.characters)) {
        nextChars[k] = { ...(nextChars[k] ?? {}), ...v }
      }
    }
    const nextFactions = { ...cur.static_profiles.factions }
    if (payload.factions) {
      for (const [k, v] of Object.entries(payload.factions)) {
        nextFactions[k] = { ...(nextFactions[k] ?? {}), ...v }
      }
    }
    const nextVersion = cur.book_version + 1
    const updated: StoryBibleResponse = {
      ...cur,
      book_version: nextVersion,
      static_profiles: { characters: nextChars, factions: nextFactions },
    }
    mockStore.set(bookId, updated)
    return { book_id: bookId, version: nextVersion, static_profiles: updated.static_profiles }
  }
  return updateStoryBibleProfilesApi(bookId, bookVersion, payload)
}

export async function saveStoryBibleFacts(
  bookId: string,
  chapterNum: number,
  snapshotVersion: number,
  factsPatch: Partial<StoryBibleFacts>
): Promise<{ version: number }> {
  if (IS_MOCK_MODE) {
    const cur = await fetchStoryBible(bookId)
    const prevFacts = cur.latest_snapshot.facts
    const merged: StoryBibleFacts = {
      ...prevFacts,
      ...factsPatch,
      character_states: factsPatch.character_states
        ? { ...prevFacts.character_states, ...factsPatch.character_states }
        : prevFacts.character_states,
      character_locations: factsPatch.character_locations
        ? { ...prevFacts.character_locations, ...factsPatch.character_locations }
        : prevFacts.character_locations,
      faction_states: factsPatch.faction_states
        ? { ...prevFacts.faction_states, ...factsPatch.faction_states }
        : prevFacts.faction_states,
      item_states: factsPatch.item_states
        ? { ...prevFacts.item_states, ...factsPatch.item_states }
        : prevFacts.item_states,
    }
    const nextVer = cur.latest_snapshot.version + 1
    mockStore.set(bookId, {
      ...cur,
      latest_snapshot: {
        ...cur.latest_snapshot,
        version: nextVer,
        facts: merged,
      },
    })
    return { version: nextVer }
  }
  const res = await patchSnapshot(bookId, chapterNum, { facts: factsPatch }, snapshotVersion)
  return { version: res.version }
}

export async function toggleStoryBibleEntityLock(
  bookId: string,
  entityId: string,
  bookVersion: number,
  payload: { locked: boolean; label?: string; dimension?: string }
): Promise<{ version: number; locked: boolean }> {
  if (IS_MOCK_MODE) {
    const cur = await fetchStoryBible(bookId)
    const nextLocked = { ...cur.locked_entities }
    if (payload.locked) {
      nextLocked[entityId] = {
        locked: true,
        label: payload.label || entityId,
        dimension: payload.dimension || 'character',
        locked_at: new Date().toISOString(),
      }
    } else {
      delete nextLocked[entityId]
    }
    const nextVer = cur.book_version + 1
    mockStore.set(bookId, { ...cur, book_version: nextVer, locked_entities: nextLocked })
    return { version: nextVer, locked: payload.locked }
  }
  const res = await toggleEntityLockApi(bookId, entityId, bookVersion, payload)
  return { version: res.version, locked: res.locked }
}

export async function updateStoryBibleEntityArchivePin(
  bookId: string,
  entityId: string,
  bookVersion: number,
  payload: { archived?: boolean; pinned?: boolean }
): Promise<{ version: number; archived: boolean; pinned: boolean }> {
  if (IS_MOCK_MODE) {
    const cur = await fetchStoryBible(bookId)
    const archivedSet = new Set(cur.archived_entities)
    const pinnedSet = new Set(cur.pinned_entities)
    if (payload.archived !== undefined) {
      if (payload.archived) {
        archivedSet.add(entityId)
        if (!payload.pinned) pinnedSet.delete(entityId)
      } else {
        archivedSet.delete(entityId)
      }
    }
    if (payload.pinned !== undefined) {
      if (payload.pinned) {
        pinnedSet.add(entityId)
        archivedSet.delete(entityId)
      } else {
        pinnedSet.delete(entityId)
      }
    }
    const nextVer = cur.book_version + 1
    mockStore.set(bookId, {
      ...cur,
      book_version: nextVer,
      archived_entities: Array.from(archivedSet),
      pinned_entities: Array.from(pinnedSet),
    })
    return {
      version: nextVer,
      archived: archivedSet.has(entityId),
      pinned: pinnedSet.has(entityId),
    }
  }
  const res = await updateEntityArchivePinApi(bookId, entityId, bookVersion, payload)
  return { version: res.version, archived: res.archived, pinned: res.pinned }
}

export async function createStoryBibleOpenLoop(
  bookId: string,
  payload: CreateOpenLoopPayload
): Promise<StoryBibleLoopItem> {
  if (IS_MOCK_MODE) {
    const cur = await fetchStoryBible(bookId)
    const nextIdx = cur.open_loops.length + 1
    const item: StoryBibleLoopItem = {
      id: `mock-loop-${Date.now()}`,
      code: payload.code?.trim() || `LOOP-${String(nextIdx).padStart(3, '0')}`,
      title: payload.title.trim(),
      description: payload.description?.trim() || '',
      status: payload.status || 'open',
      opened_chapter: payload.opened_chapter ?? cur.latest_snapshot.chapter_num,
      closed_chapter: null,
      archived: false,
      pinned: false,
      version: 1,
    }
    mockStore.set(bookId, { ...cur, open_loops: [...cur.open_loops, item] })
    return item
  }
  return createOpenLoopApi(bookId, payload)
}

export async function patchStoryBibleOpenLoop(
  bookId: string,
  loopId: string,
  payload: { title?: string; description?: string; status?: string; closed_chapter?: number | null },
  version: number
): Promise<{ version: number }> {
  if (IS_MOCK_MODE) {
    const cur = await fetchStoryBible(bookId)
    const nextLoops = cur.open_loops.map((lp) => {
      if (lp.id !== loopId) return lp
      return {
        ...lp,
        title: payload.title ?? lp.title,
        description: payload.description ?? lp.description,
        status: (payload.status as StoryBibleLoopItem['status']) ?? lp.status,
        closed_chapter: payload.closed_chapter !== undefined ? payload.closed_chapter : lp.closed_chapter,
        version: lp.version + 1,
      }
    })
    mockStore.set(bookId, { ...cur, open_loops: nextLoops })
    return { version: version + 1 }
  }
  const res = await patchOpenLoop(loopId, payload, version)
  return { version: res.version }
}

export async function updateStoryBibleLoopArchivePin(
  bookId: string,
  loopId: string,
  loopVersion: number,
  payload: { archived?: boolean; pinned?: boolean }
): Promise<{ version: number; archived: boolean; pinned: boolean }> {
  if (IS_MOCK_MODE) {
    const cur = await fetchStoryBible(bookId)
    let result = { version: loopVersion + 1, archived: false, pinned: false }
    const nextLoops = cur.open_loops.map((lp) => {
      if (lp.id !== loopId) return lp
      const archived = payload.archived !== undefined ? payload.archived : lp.archived
      const pinned = payload.pinned !== undefined ? payload.pinned : (payload.archived ? false : lp.pinned)
      result = { version: lp.version + 1, archived, pinned }
      return { ...lp, archived, pinned, version: lp.version + 1 }
    })
    mockStore.set(bookId, { ...cur, open_loops: nextLoops })
    return result
  }
  const res = await updateLoopArchivePinApi(bookId, loopId, loopVersion, payload)
  return { version: res.version, archived: res.archived, pinned: res.pinned }
}
