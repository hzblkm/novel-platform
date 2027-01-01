import React, { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Flag,
  Lock,
  MapPin,
  Plus,
  RefreshCw,
  Shield,
  Unlock,
  Users,
  X,
} from 'lucide-react'
import {
  fetchStoryBible,
  saveStoryBibleFacts,
  saveStoryBibleProfiles,
  toggleStoryBibleEntityLock,
  type DynamicFactionState,
  type StaticFactionProfile,
} from '@/api/storyBible'
import { ApiConflictError } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'

interface MergedFactionCard {
  name: string
  staticProfile: StaticFactionProfile
  dynamicState: DynamicFactionState
  members: string[]
  isLocked: boolean
}

export function FactionsView() {
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const queryClient = useQueryClient()

  const [selectedName, setSelectedName] = useState<string | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [staticForm, setStaticForm] = useState<StaticFactionProfile>({})
  const [tagsText, setTagsText] = useState('')
  const [dynamicForm, setDynamicForm] = useState<DynamicFactionState>({ status: '', trigger_event: '' })
  const [savingStatic, setSavingStatic] = useState(false)
  const [savingDynamic, setSavingDynamic] = useState(false)
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text })
    window.setTimeout(() => setToast(null), 3200)
  }

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['story-bible', activeBookId],
    queryFn: () => fetchStoryBible(activeBookId),
    enabled: Boolean(activeBookId),
  })

  const factions = useMemo<MergedFactionCard[]>(() => {
    if (!data) return []
    const staticFactions = data.static_profiles?.factions ?? {}
    const dynFactions = data.latest_snapshot?.facts?.faction_states ?? {}
    const staticChars = data.static_profiles?.characters ?? {}
    const lockedMap = data.locked_entities ?? {}

    const names = new Set<string>([
      ...Object.keys(staticFactions),
      ...Object.keys(dynFactions),
    ])

    const list: MergedFactionCard[] = []
    for (const name of names) {
      const members = Object.entries(staticChars)
        .filter(([, prof]) => prof?.faction?.trim() === name)
        .map(([charName]) => charName)
      list.push({
        name,
        staticProfile: staticFactions[name] ?? {},
        dynamicState: dynFactions[name] ?? { status: '', trigger_event: '' },
        members,
        isLocked: Boolean(lockedMap[name]?.locked || lockedMap[`faction:${name}`]?.locked),
      })
    }

    return list.sort((a, b) => {
      if (a.isLocked !== b.isLocked) return a.isLocked ? -1 : 1
      return a.name.localeCompare(b.name, 'zh-CN')
    })
  }, [data])

  const openEdit = (card: MergedFactionCard) => {
    setIsCreating(false)
    setSelectedName(card.name)
    setDraftName(card.name)
    setStaticForm({
      leader: card.staticProfile.leader ?? '',
      territory: card.staticProfile.territory ?? '',
      stance: card.staticProfile.stance ?? '',
      overview: card.staticProfile.overview ?? '',
      tags: card.staticProfile.tags ?? [],
    })
    setTagsText((card.staticProfile.tags ?? []).join('、'))
    setDynamicForm({
      status: card.dynamicState.status ?? '',
      trigger_event: card.dynamicState.trigger_event ?? '',
    })
  }

  const openCreate = () => {
    setIsCreating(true)
    setSelectedName('__new__')
    setDraftName('')
    setStaticForm({ leader: '', territory: '', stance: '', overview: '', tags: [] })
    setTagsText('')
    setDynamicForm({ status: '', trigger_event: '' })
  }

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['story-bible', activeBookId] })
  }

  const handleToggleLock = async (card: MergedFactionCard, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!data) return
    try {
      await toggleStoryBibleEntityLock(activeBookId, card.name, data.book_version, {
        locked: !card.isLocked,
        label: card.name,
        dimension: 'faction',
      })
      showToast('ok', card.isLocked ? `已解锁势力「${card.name}」` : `已锁定核心势力「${card.name}」`)
      invalidate()
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '操作失败')
    }
  }

  const handleSaveStatic = async () => {
    if (!data) return
    const name = draftName.trim()
    if (!name) {
      showToast('err', '请填写势力名称')
      return
    }
    setSavingStatic(true)
    try {
      const tags = tagsText
        .split(/[、,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
      await saveStoryBibleProfiles(activeBookId, data.book_version, {
        factions: {
          [name]: {
            leader: staticForm.leader?.trim() ?? '',
            territory: staticForm.territory?.trim() ?? '',
            stance: staticForm.stance?.trim() ?? '',
            overview: staticForm.overview?.trim() ?? '',
            tags,
          },
        },
      })
      showToast('ok', `已保存势力「${name}」静态底稿`)
      if (isCreating) {
        setIsCreating(false)
        setSelectedName(name)
      }
      invalidate()
    } catch (err) {
      if (err instanceof ApiConflictError) {
        showToast('err', '版本冲突（409），正在刷新…')
        invalidate()
      } else {
        showToast('err', err instanceof Error ? err.message : '保存失败')
      }
    } finally {
      setSavingStatic(false)
    }
  }

  const handleSaveDynamic = async () => {
    if (!data) return
    const name = draftName.trim()
    if (!name) {
      showToast('err', '请填写势力名称')
      return
    }
    setSavingDynamic(true)
    try {
      await saveStoryBibleFacts(
        activeBookId,
        data.latest_snapshot.chapter_num,
        data.latest_snapshot.version,
        {
          faction_states: {
            [name]: {
              status: dynamicForm.status.trim(),
              trigger_event: dynamicForm.trigger_event.trim(),
            },
          },
        }
      )
      showToast('ok', `已同步势力「${name}」动态局势`)
      if (isCreating) {
        setIsCreating(false)
        setSelectedName(name)
      }
      invalidate()
    } catch (err) {
      if (err instanceof ApiConflictError) {
        showToast('err', '快照版本冲突（409），正在刷新…')
        invalidate()
      } else {
        showToast('err', err instanceof Error ? err.message : '保存失败')
      }
    } finally {
      setSavingDynamic(false)
    }
  }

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
            <Shield className="h-5 w-5 text-primary" />
            <h1 className="text-lg font-semibold tracking-tight">组织势力</h1>
            <span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">
              {factions.length} 个势力
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            融合势力静态底稿（领袖/领地/立场）与快照动态局势（当前状态/触发事件）及隶属人物。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            刷新
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            新建势力
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-6">
        {isLoading ? (
          <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
            正在加载势力分布…
          </div>
        ) : isError ? (
          <div className="rounded-lg border border-destructive/40 bg-card p-4 text-xs text-destructive">
            加载失败：{error instanceof Error ? error.message : '未知错误'}
          </div>
        ) : factions.length === 0 ? (
          <div className="flex h-56 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 p-6 text-center">
            <Shield className="mb-2 h-8 w-8 text-muted-foreground/60" />
            <p className="text-sm font-medium">暂无组织势力</p>
            <p className="mt-1 text-xs text-muted-foreground">
              点击右上角「新建势力」构建宗门、朝廷、商会或暗网结构。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {factions.map((fac) => (
              <div
                key={fac.name}
                onClick={() => openEdit(fac)}
                className={`cursor-pointer rounded-lg border bg-card p-5 transition-all hover:border-primary/50 hover:shadow-sm ${
                  selectedName === fac.name ? 'ring-2 ring-primary/40' : 'border-border'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-semibold text-foreground">{fac.name}</h3>
                      {fac.isLocked && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                          <Lock className="h-2.5 w-2.5" /> 核心
                        </span>
                      )}
                      {fac.staticProfile.stance && (
                        <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-secondary-foreground">
                          {fac.staticProfile.stance}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Flag className="h-3 w-3" /> 领袖：{fac.staticProfile.leader || '未指定'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3" /> {fac.staticProfile.territory || '领地未定'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleToggleLock(fac, e)}
                    title={fac.isLocked ? '解锁势力' : '锁定核心势力'}
                    className={`rounded-md border p-1.5 ${
                      fac.isLocked
                        ? 'border-primary/40 bg-primary/10 text-primary'
                        : 'border-border bg-background text-muted-foreground hover:bg-accent'
                    }`}
                  >
                    {fac.isLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                  </button>
                </div>

                <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                  {fac.staticProfile.overview || '暂无势力简介，点击卡片补充背景与利益诉求。'}
                </p>

                {/* Dynamic State */}
                <div className="mt-3 rounded-md bg-muted/60 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-muted-foreground">当前动态局势</span>
                    <span className="text-[10px] text-muted-foreground">
                      第 {data?.latest_snapshot.chapter_num ?? 1} 章
                    </span>
                  </div>
                  <div className="mt-1 font-medium text-foreground">
                    {fac.dynamicState.status || '尚无动态记录'}
                  </div>
                  {fac.dynamicState.trigger_event && (
                    <div className="mt-1 text-[11px] text-muted-foreground">
                      触发事件：{fac.dynamicState.trigger_event}
                    </div>
                  )}
                </div>

                {/* Members */}
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Users className="h-3 w-3" /> 隶属：
                  </span>
                  {fac.members.length > 0 ? (
                    fac.members.map((m) => (
                      <span
                        key={m}
                        className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] text-foreground"
                      >
                        {m}
                      </span>
                    ))
                  ) : (
                    <span className="text-[11px] text-muted-foreground/70">暂无关联角色</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Edit / Create Drawer */}
      {selectedName && (
        <div className="absolute inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-border bg-card shadow-xl">
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <h2 className="text-sm font-semibold">
              {isCreating ? '新建组织势力' : `编辑势力 · ${draftName}`}
            </h2>
            <button
              type="button"
              onClick={() => {
                setSelectedName(null)
                setIsCreating(false)
              }}
              className="rounded p-1 text-muted-foreground hover:bg-accent"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
            <div>
              <label className="mb-1 block text-xs font-medium">势力名称</label>
              <input
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                disabled={!isCreating}
                placeholder="例如：青云宗"
                className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs disabled:opacity-60"
              />
            </div>

            <section className="space-y-3 rounded-lg border border-border bg-background/60 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold">静态底稿</h3>
                <button
                  type="button"
                  disabled={savingStatic}
                  onClick={handleSaveStatic}
                  className="rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                >
                  {savingStatic ? '保存中…' : '保存底稿'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">领袖 / 掌权者</label>
                  <input
                    value={staticForm.leader ?? ''}
                    onChange={(e) => setStaticForm({ ...staticForm, leader: e.target.value })}
                    className="w-full rounded border border-input bg-card px-2.5 py-1 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">阵营立场</label>
                  <input
                    value={staticForm.stance ?? ''}
                    onChange={(e) => setStaticForm({ ...staticForm, stance: e.target.value })}
                    placeholder="正道 / 敌对 / 中立"
                    className="w-full rounded border border-input bg-card px-2.5 py-1 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">领地 / 据点</label>
                <input
                  value={staticForm.territory ?? ''}
                  onChange={(e) => setStaticForm({ ...staticForm, territory: e.target.value })}
                  className="w-full rounded border border-input bg-card px-2.5 py-1 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">势力简介</label>
                <textarea
                  rows={3}
                  value={staticForm.overview ?? ''}
                  onChange={(e) => setStaticForm({ ...staticForm, overview: e.target.value })}
                  className="w-full resize-none rounded border border-input bg-card px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">标签</label>
                <input
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="官方、正道、核心势力"
                  className="w-full rounded border border-input bg-card px-2.5 py-1 text-xs"
                />
              </div>
            </section>

            <section className="space-y-3 rounded-lg border border-border bg-background/60 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold">动态局势（快照）</h3>
                <button
                  type="button"
                  disabled={savingDynamic}
                  onClick={handleSaveDynamic}
                  className="rounded bg-secondary px-2.5 py-1 text-[11px] font-medium text-secondary-foreground hover:bg-accent disabled:opacity-50"
                >
                  {savingDynamic ? '同步中…' : '保存局势'}
                </button>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">当前状态</label>
                <input
                  value={dynamicForm.status}
                  onChange={(e) => setDynamicForm({ ...dynamicForm, status: e.target.value })}
                  placeholder="内部分裂，暗流涌动"
                  className="w-full rounded border border-input bg-card px-2.5 py-1 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">触发事件</label>
                <textarea
                  rows={2}
                  value={dynamicForm.trigger_event}
                  onChange={(e) => setDynamicForm({ ...dynamicForm, trigger_event: e.target.value })}
                  className="w-full resize-none rounded border border-input bg-card px-2.5 py-1.5 text-xs"
                />
              </div>
            </section>
          </div>
        </div>
      )}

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
