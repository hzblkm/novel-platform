import React, { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  Lock,
  MapPin,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Unlock,
  User,
  X,
} from 'lucide-react'
import {
  fetchStoryBible,
  saveStoryBibleFacts,
  saveStoryBibleProfiles,
  toggleStoryBibleEntityLock,
  updateStoryBibleEntityArchivePin,
  type DynamicCharacterState,
  type StaticCharacterProfile,
} from '@/api/storyBible'
import { ApiConflictError } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'

type FilterTab = 'all' | 'active' | 'locked' | 'archived'

interface MergedCharacterCard {
  name: string
  staticProfile: StaticCharacterProfile
  dynamicState: DynamicCharacterState
  location: string
  items: string[]
  isLocked: boolean
  isArchived: boolean
  isPinned: boolean
}

const EMPTY_DYNAMIC: DynamicCharacterState = {
  realm: '',
  abilities: [],
  psychological: '',
  relations: {},
  key_event: '',
}

export function CharacterCardsView() {
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const queryClient = useQueryClient()

  const [search, setSearch] = useState('')
  const [filterTab, setFilterTab] = useState<FilterTab>('all')
  const [selectedName, setSelectedName] = useState<string | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [savingStatic, setSavingStatic] = useState(false)
  const [savingDynamic, setSavingDynamic] = useState(false)
  const [busyEntity, setBusyEntity] = useState<string | null>(null)

  // Drawer form states
  const [draftName, setDraftName] = useState('')
  const [staticForm, setStaticForm] = useState<StaticCharacterProfile>({})
  const [staticTagsText, setStaticTagsText] = useState('')
  const [dynamicForm, setDynamicForm] = useState<DynamicCharacterState>(EMPTY_DYNAMIC)
  const [abilitiesText, setAbilitiesText] = useState('')
  const [locationText, setLocationText] = useState('')

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text })
    window.setTimeout(() => setToast(null), 3200)
  }

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['story-bible', activeBookId],
    queryFn: () => fetchStoryBible(activeBookId),
    enabled: Boolean(activeBookId),
  })

  const cards = useMemo<MergedCharacterCard[]>(() => {
    if (!data) return []
    const staticMap = data.static_profiles?.characters ?? {}
    const dynMap = data.latest_snapshot?.facts?.character_states ?? {}
    const locMap = data.latest_snapshot?.facts?.character_locations ?? {}
    const itemMap = data.latest_snapshot?.facts?.item_states ?? {}
    const lockedMap = data.locked_entities ?? {}
    const archivedSet = new Set(data.archived_entities ?? [])
    const pinnedSet = new Set(data.pinned_entities ?? [])

    const names = new Set<string>([...Object.keys(staticMap), ...Object.keys(dynMap)])
    const list: MergedCharacterCard[] = []

    for (const name of names) {
      const heldItems = Object.entries(itemMap)
        .filter(([, st]) => st?.holder === name)
        .map(([itemName]) => itemName)
      const isLocked = Boolean(lockedMap[name]?.locked || lockedMap[`entity:${name}`]?.locked)
      list.push({
        name,
        staticProfile: staticMap[name] ?? {},
        dynamicState: dynMap[name] ?? EMPTY_DYNAMIC,
        location: locMap[name]?.current ?? '',
        items: heldItems,
        isLocked,
        isArchived: archivedSet.has(name),
        isPinned: pinnedSet.has(name),
      })
    }

    return list.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1
      if (a.isLocked !== b.isLocked) return a.isLocked ? -1 : 1
      if (a.isArchived !== b.isArchived) return a.isArchived ? 1 : -1
      return a.name.localeCompare(b.name, 'zh-CN')
    })
  }, [data])

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase()
    return cards.filter((c) => {
      if (filterTab === 'active' && c.isArchived) return false
      if (filterTab === 'locked' && !c.isLocked) return false
      if (filterTab === 'archived' && !c.isArchived) return false
      if (!q) return true
      const blob = [
        c.name,
        c.staticProfile.role,
        c.staticProfile.faction,
        c.staticProfile.origin,
        c.staticProfile.bio,
        c.dynamicState.realm,
        c.location,
        ...(c.staticProfile.tags ?? []),
        ...(c.dynamicState.abilities ?? []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return blob.includes(q)
    })
  }, [cards, filterTab, search])

  const openEditDrawer = (card: MergedCharacterCard) => {
    setIsCreating(false)
    setSelectedName(card.name)
    setDraftName(card.name)
    setStaticForm({
      role: card.staticProfile.role ?? '',
      faction: card.staticProfile.faction ?? '',
      origin: card.staticProfile.origin ?? '',
      bio: card.staticProfile.bio ?? '',
      appearance: card.staticProfile.appearance ?? '',
      tags: card.staticProfile.tags ?? [],
    })
    setStaticTagsText((card.staticProfile.tags ?? []).join('、'))
    setDynamicForm({
      realm: card.dynamicState.realm ?? '',
      abilities: card.dynamicState.abilities ?? [],
      psychological: card.dynamicState.psychological ?? '',
      relations: card.dynamicState.relations ?? {},
      key_event: card.dynamicState.key_event ?? '',
    })
    setAbilitiesText((card.dynamicState.abilities ?? []).join('、'))
    setLocationText(card.location)
  }

  const openCreateDrawer = () => {
    setIsCreating(true)
    setSelectedName('__new__')
    setDraftName('')
    setStaticForm({ role: '', faction: '', origin: '', bio: '', appearance: '', tags: [] })
    setStaticTagsText('')
    setDynamicForm(EMPTY_DYNAMIC)
    setAbilitiesText('')
    setLocationText('')
  }

  const closeDrawer = () => {
    setSelectedName(null)
    setIsCreating(false)
  }

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['story-bible', activeBookId] })
  }

  const handleToggleLock = async (card: MergedCharacterCard, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!data || busyEntity) return
    setBusyEntity(card.name)
    try {
      await toggleStoryBibleEntityLock(activeBookId, card.name, data.book_version, {
        locked: !card.isLocked,
        label: card.name,
        dimension: 'character',
      })
      showToast('ok', card.isLocked ? `已解锁「${card.name}」` : `已锁定核心卡「${card.name}」`)
      invalidate()
    } catch (err) {
      if (err instanceof ApiConflictError) {
        showToast('err', '书籍版本已更新（409），正在自动刷新…')
        invalidate()
      } else {
        showToast('err', err instanceof Error ? err.message : '锁定操作失败')
      }
    } finally {
      setBusyEntity(null)
    }
  }

  const handleArchivePin = async (
    card: MergedCharacterCard,
    payload: { archived?: boolean; pinned?: boolean },
    e: React.MouseEvent
  ) => {
    e.stopPropagation()
    if (!data || busyEntity) return
    setBusyEntity(card.name)
    try {
      await updateStoryBibleEntityArchivePin(activeBookId, card.name, data.book_version, payload)
      if (payload.archived === true) showToast('ok', `已归档「${card.name}」`)
      else if (payload.archived === false) showToast('ok', `已恢复「${card.name}」`)
      else if (payload.pinned === true) showToast('ok', `已调回并置顶「${card.name}」`)
      else showToast('ok', `已取消置顶「${card.name}」`)
      invalidate()
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '归档/调回操作失败')
    } finally {
      setBusyEntity(null)
    }
  }

  const handleSaveStatic = async () => {
    if (!data) return
    const name = draftName.trim()
    if (!name) {
      showToast('err', '请先填写角色姓名')
      return
    }
    setSavingStatic(true)
    try {
      const tags = staticTagsText
        .split(/[、,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
      await saveStoryBibleProfiles(activeBookId, data.book_version, {
        characters: {
          [name]: {
            role: staticForm.role?.trim() ?? '',
            faction: staticForm.faction?.trim() ?? '',
            origin: staticForm.origin?.trim() ?? '',
            bio: staticForm.bio?.trim() ?? '',
            appearance: staticForm.appearance?.trim() ?? '',
            tags,
          },
        },
      })
      showToast('ok', `已保存「${name}」静态底稿`)
      if (isCreating) {
        setIsCreating(false)
        setSelectedName(name)
      }
      invalidate()
    } catch (err) {
      if (err instanceof ApiConflictError) {
        showToast('err', '乐观锁冲突（409），请刷新后重试')
        invalidate()
      } else {
        showToast('err', err instanceof Error ? err.message : '保存静态底稿失败')
      }
    } finally {
      setSavingStatic(false)
    }
  }

  const handleSaveDynamic = async () => {
    if (!data) return
    const name = draftName.trim()
    if (!name) {
      showToast('err', '请先填写角色姓名')
      return
    }
    setSavingDynamic(true)
    try {
      const abilities = abilitiesText
        .split(/[、,，]+/)
        .map((t) => t.trim())
        .filter(Boolean)
      const prevLoc = data.latest_snapshot.facts.character_locations?.[name]
      const prevRelations = data.latest_snapshot.facts.character_states?.[name]?.relations ?? dynamicForm.relations ?? {}
      await saveStoryBibleFacts(
        activeBookId,
        data.latest_snapshot.chapter_num,
        data.latest_snapshot.version,
        {
          character_states: {
            [name]: {
              realm: dynamicForm.realm.trim(),
              abilities,
              psychological: dynamicForm.psychological.trim(),
              relations: prevRelations,
              key_event: dynamicForm.key_event.trim(),
            },
          },
          character_locations: {
            [name]: {
              current: locationText.trim(),
              origin: prevLoc?.origin ?? '',
              destination: prevLoc?.destination ?? '',
            },
          },
        }
      )
      showToast('ok', `已同步「${name}」动态实时状态（第 ${data.latest_snapshot.chapter_num} 章快照）`)
      if (isCreating) {
        setIsCreating(false)
        setSelectedName(name)
      }
      invalidate()
    } catch (err) {
      if (err instanceof ApiConflictError) {
        showToast('err', '快照版本冲突（409），请刷新后重试')
        invalidate()
      } else {
        showToast('err', err instanceof Error ? err.message : '保存动态状态失败')
      }
    } finally {
      setSavingDynamic(false)
    }
  }

  const activeCard = !isCreating && selectedName ? cards.find((c) => c.name === selectedName) : null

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
            <User className="h-5 w-5 text-primary" />
            <h1 className="text-lg font-semibold tracking-tight">人物卡片</h1>
            {data && (
              <span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">
                快照 v{data.latest_snapshot.version} · 第 {data.latest_snapshot.chapter_num} 章
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            双层混合架构：静态底稿存设定库，动态境界/心理/位置/道具实时绑定 15 维事实快照。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            刷新
          </button>
          <button
            type="button"
            onClick={openCreateDrawer}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            新建人物
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card/60 px-6 py-2.5">
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'all', label: `全部 (${cards.length})` },
              { id: 'active', label: `在场 (${cards.filter((c) => !c.isArchived).length})` },
              { id: 'locked', label: `已锁定 (${cards.filter((c) => c.isLocked).length})` },
              { id: 'archived', label: `已归档 (${cards.filter((c) => c.isArchived).length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                filterTab === tab.id
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-64 max-w-full">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索角色、阵营、境界、能力…"
            className="w-full rounded-md border border-input bg-background py-1.5 pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
      </div>

      {/* Toast */}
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

      {/* Card Grid */}
      <div className="flex-1 overflow-y-auto p-6">
        {isLoading ? (
          <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
            正在加载人物资产…
          </div>
        ) : isError ? (
          <div className="rounded-lg border border-destructive/40 bg-card p-4 text-xs text-destructive">
            加载失败：{error instanceof Error ? error.message : '未知错误'}
          </div>
        ) : filteredCards.length === 0 ? (
          <div className="flex h-56 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 p-6 text-center">
            <User className="mb-2 h-8 w-8 text-muted-foreground/60" />
            <p className="text-sm font-medium text-foreground">暂无匹配的人物卡片</p>
            <p className="mt-1 text-xs text-muted-foreground">
              点击右上角「新建人物」即可在第 0 章预建角色底稿。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredCards.map((card) => (
              <div
                key={card.name}
                onClick={() => openEditDrawer(card)}
                className={`group flex cursor-pointer flex-col rounded-lg border bg-card p-4 transition-all hover:border-primary/50 hover:shadow-sm ${
                  card.isArchived ? 'opacity-70' : ''
                } ${selectedName === card.name ? 'ring-2 ring-primary/40' : 'border-border'}`}
              >
                {/* Card Top */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="truncate text-base font-semibold text-foreground">
                        {card.name}
                      </h3>
                      {card.isPinned && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                          <Pin className="h-2.5 w-2.5" /> 置顶
                        </span>
                      )}
                      {card.isLocked && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                          <Lock className="h-2.5 w-2.5" /> 核心
                        </span>
                      )}
                      {card.isArchived && (
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          已归档
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span>{card.staticProfile.role || '定位待补'}</span>
                      {card.staticProfile.faction && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 text-foreground/80">
                            <Shield className="h-3 w-3" />
                            {card.staticProfile.faction}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Quick Actions */}
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={busyEntity === card.name}
                      title={card.isLocked ? '解锁核心卡' : '锁定核心卡（防归档/防改写）'}
                      onClick={(e) => handleToggleLock(card, e)}
                      className={`rounded-md border p-1.5 text-xs transition-colors ${
                        card.isLocked
                          ? 'border-primary/40 bg-primary/10 text-primary'
                          : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'
                      }`}
                    >
                      {card.isLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                    </button>
                    {card.isArchived ? (
                      <button
                        type="button"
                        disabled={busyEntity === card.name}
                        title="调回并置顶"
                        onClick={(e) => handleArchivePin(card, { archived: false, pinned: true }, e)}
                        className="rounded-md border border-border bg-background p-1.5 text-xs text-amber-600 transition-colors hover:bg-accent"
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyEntity === card.name || card.isLocked}
                        title={card.isLocked ? '已锁定角色不可归档' : '归档降噪'}
                        onClick={(e) => handleArchivePin(card, { archived: true }, e)}
                        className="rounded-md border border-border bg-background p-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Static Bio */}
                <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                  {card.staticProfile.bio || '暂未填写静态小传，点击卡片补充出身与人设底稿。'}
                </p>

                {/* Dynamic Realm & Location */}
                <div className="mt-3 grid grid-cols-2 gap-2 rounded-md bg-muted/60 p-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="text-[10px] text-muted-foreground">当前境界</div>
                    <div className="truncate font-medium text-foreground">
                      {card.dynamicState.realm || '未记录'}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                      <MapPin className="h-2.5 w-2.5" /> 当前位置
                    </div>
                    <div className="truncate font-medium text-foreground">
                      {card.location || '未记录'}
                    </div>
                  </div>
                  <div className="col-span-2 min-w-0">
                    <div className="text-[10px] text-muted-foreground">心理 / 状态</div>
                    <div className="truncate text-foreground/90">
                      {card.dynamicState.psychological || '未记录'}
                    </div>
                  </div>
                </div>

                {/* Abilities & Items */}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(card.dynamicState.abilities ?? []).slice(0, 4).map((ab) => (
                    <span
                      key={ab}
                      className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] text-secondary-foreground"
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                      {ab}
                    </span>
                  ))}
                  {card.items.slice(0, 3).map((it) => (
                    <span
                      key={it}
                      className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-800 dark:text-amber-300"
                    >
                      道具 · {it}
                    </span>
                  ))}
                  {(card.staticProfile.tags ?? []).slice(0, 3).map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Edit / Create Side Drawer */}
      {selectedName && (
        <div className="absolute inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-border bg-card shadow-xl">
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                {isCreating ? '新建人物卡片' : `编辑人物 · ${activeCard?.name ?? draftName}`}
              </h2>
              <p className="text-[11px] text-muted-foreground">
                静态底稿与动态快照独立保存，互不覆盖。
              </p>
            </div>
            <button
              type="button"
              onClick={closeDrawer}
              className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
            {/* Character Name */}
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">角色姓名</label>
              <input
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                disabled={!isCreating}
                placeholder="例如：林渊"
                className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs text-foreground disabled:opacity-60"
              />
            </div>

            {/* Section 1: Static Profile */}
            <section className="space-y-3 rounded-lg border border-border bg-background/60 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-foreground">静态底稿（开书设定层）</h3>
                <button
                  type="button"
                  disabled={savingStatic}
                  onClick={handleSaveStatic}
                  className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                >
                  {savingStatic ? '保存中…' : '保存静态底稿'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">角色定位</label>
                  <input
                    value={staticForm.role ?? ''}
                    onChange={(e) => setStaticForm({ ...staticForm, role: e.target.value })}
                    placeholder="主角 / 盟友 / 反派"
                    className="w-full rounded border border-input bg-card px-2.5 py-1 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">所属阵营</label>
                  <input
                    value={staticForm.faction ?? ''}
                    onChange={(e) => setStaticForm({ ...staticForm, faction: e.target.value })}
                    placeholder="司天监 / 散修"
                    className="w-full rounded border border-input bg-card px-2.5 py-1 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">出身 / 来历</label>
                <input
                  value={staticForm.origin ?? ''}
                  onChange={(e) => setStaticForm({ ...staticForm, origin: e.target.value })}
                  placeholder="青州落霞镇"
                  className="w-full rounded border border-input bg-card px-2.5 py-1 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">外貌底稿</label>
                <input
                  value={staticForm.appearance ?? ''}
                  onChange={(e) => setStaticForm({ ...staticForm, appearance: e.target.value })}
                  placeholder="眉宇微冷，常着玄青旧衫"
                  className="w-full rounded border border-input bg-card px-2.5 py-1 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">人物小传</label>
                <textarea
                  rows={3}
                  value={staticForm.bio ?? ''}
                  onChange={(e) => setStaticForm({ ...staticForm, bio: e.target.value })}
                  placeholder="角色核心经历、性格底色与长期动机…"
                  className="w-full resize-none rounded border border-input bg-card px-2.5 py-1.5 text-xs leading-relaxed"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">标签（顿号或逗号分隔）</label>
                <input
                  value={staticTagsText}
                  onChange={(e) => setStaticTagsText(e.target.value)}
                  placeholder="主角、剑修、智谋"
                  className="w-full rounded border border-input bg-card px-2.5 py-1 text-xs"
                />
              </div>
            </section>

            {/* Section 2: Dynamic Live State */}
            <section className="space-y-3 rounded-lg border border-border bg-background/60 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-foreground">
                  动态实时状态（第 {data?.latest_snapshot.chapter_num ?? 1} 章快照）
                </h3>
                <button
                  type="button"
                  disabled={savingDynamic}
                  onClick={handleSaveDynamic}
                  className="rounded-md bg-secondary px-2.5 py-1 text-[11px] font-medium text-secondary-foreground hover:bg-accent disabled:opacity-50"
                >
                  {savingDynamic ? '同步中…' : '保存动态状态'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">当前境界 / 实力</label>
                  <input
                    value={dynamicForm.realm}
                    onChange={(e) => setDynamicForm({ ...dynamicForm, realm: e.target.value })}
                    placeholder="筑基后期"
                    className="w-full rounded border border-input bg-card px-2.5 py-1 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">当前位置</label>
                  <input
                    value={locationText}
                    onChange={(e) => setLocationText(e.target.value)}
                    placeholder="青州城 · 黑雨驿站"
                    className="w-full rounded border border-input bg-card px-2.5 py-1 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">能力 / 功法（顿号或逗号分隔）</label>
                <input
                  value={abilitiesText}
                  onChange={(e) => setAbilitiesText(e.target.value)}
                  placeholder="惊鸿剑诀、太虚观星术"
                  className="w-full rounded border border-input bg-card px-2.5 py-1 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">当前心理 / 状态</label>
                <input
                  value={dynamicForm.psychological}
                  onChange={(e) => setDynamicForm({ ...dynamicForm, psychological: e.target.value })}
                  placeholder="冷静戒备，暗中追查真相"
                  className="w-full rounded border border-input bg-card px-2.5 py-1 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">最近关键事件</label>
                <textarea
                  rows={2}
                  value={dynamicForm.key_event}
                  onChange={(e) => setDynamicForm({ ...dynamicForm, key_event: e.target.value })}
                  placeholder="在黑雨驿站夺回无舌青铜铃"
                  className="w-full resize-none rounded border border-input bg-card px-2.5 py-1.5 text-xs"
                />
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  )
}
