import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Network, Plus, RefreshCw, X } from 'lucide-react'
import { fetchStoryBible, saveStoryBibleFacts } from '@/api/storyBible'
import { ApiConflictError } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'

interface EdgeEditState {
  source: string
  target: string
  score: number
}

function relationLabel(score: number): string {
  if (score >= 60) return `死忠/挚友 (${score > 0 ? `+${score}` : score})`
  if (score > 0) return `盟友/友好 (+${score})`
  if (score === 0) return `中立 (0)`
  if (score > -60) return `戒备/敌意 (${score})`
  return `死敌 (${score})`
}

function relationColor(score: number): string {
  if (score > 0) return '#0f766e' // 青绿盟友
  if (score < 0) return '#be123c' // 朱砂敌对
  return '#78716c' // 中立石色
}

function buildHopSubgraph(
  allNames: string[],
  adj: Map<string, Set<string>>,
  focus: string,
  hops: number
): Set<string> {
  if (!focus || !allNames.includes(focus)) return new Set(allNames)
  const visited = new Set<string>([focus])
  let frontier = [focus]
  for (let d = 0; d < hops; d++) {
    const next: string[] = []
    for (const u of frontier) {
      const neighbors = adj.get(u)
      if (!neighbors) continue
      for (const v of neighbors) {
        if (!visited.has(v)) {
          visited.add(v)
          next.push(v)
        }
      }
    }
    frontier = next
  }
  return visited
}

export function RelationshipGraphView() {
  const activeBookId = useStudioStore((s) => s.activeBookId)
  const queryClient = useQueryClient()

  const [focusChar, setFocusChar] = useState<string>('')
  const [hops, setHops] = useState<1 | 2>(1)
  const [editingEdge, setEditingEdge] = useState<EdgeEditState | null>(null)
  const [showAddModal, setShowAddModal] = useState(false)
  const [newSource, setNewSource] = useState('')
  const [newTarget, setNewTarget] = useState('')
  const [newScore, setNewScore] = useState(30)
  const [saving, setSaving] = useState(false)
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

  const { nodes, edges, characterNames } = useMemo(() => {
    if (!data) return { nodes: [] as Node[], edges: [] as Edge[], characterNames: [] as string[] }
    const charStates = data.latest_snapshot?.facts?.character_states ?? {}
    const staticChars = data.static_profiles?.characters ?? {}

    const nameSet = new Set<string>([...Object.keys(charStates), ...Object.keys(staticChars)])
    for (const st of Object.values(charStates)) {
      for (const target of Object.keys(st?.relations ?? {})) {
        nameSet.add(target)
      }
    }
    const allNames = Array.from(nameSet)

    const adj = new Map<string, Set<string>>()
    for (const n of allNames) adj.set(n, new Set())
    for (const [src, st] of Object.entries(charStates)) {
      for (const tgt of Object.keys(st?.relations ?? {})) {
        adj.get(src)?.add(tgt)
        adj.get(tgt)?.add(src)
      }
    }

    const visibleSet = focusChar ? buildHopSubgraph(allNames, adj, focusChar, hops) : new Set(allNames)
    const visibleNames = allNames.filter((n) => visibleSet.has(n))

    const centerX = 360
    const centerY = 260
    const radius = Math.max(170, Math.min(270, visibleNames.length * 42))

    const graphNodes: Node[] = visibleNames.map((name, idx) => {
      const isCenter = focusChar === name
      const angle = (2 * Math.PI * idx) / Math.max(1, visibleNames.length) - Math.PI / 2
      const x = isCenter ? centerX : centerX + Math.cos(angle) * radius
      const y = isCenter ? centerY : centerY + Math.sin(angle) * radius
      const st = charStates[name]
      const sp = staticChars[name]
      const isLocked = Boolean(data.locked_entities?.[name]?.locked)

      return {
        id: name,
        position: { x, y },
        data: {
          label: (
            <div className="min-w-[116px] text-center">
              <div className="flex items-center justify-center gap-1 text-xs font-semibold text-foreground">
                <span>{name}</span>
                {isLocked && <span className="text-[10px] text-primary">●</span>}
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-1">
                {st?.realm && (
                  <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-secondary-foreground">
                    {st.realm}
                  </span>
                )}
                {sp?.faction && (
                  <span className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    {sp.faction}
                  </span>
                )}
              </div>
            </div>
          ),
        },
        style: {
          background: 'hsl(var(--card))',
          color: 'hsl(var(--card-foreground))',
          border: isCenter ? '2px solid hsl(var(--primary))' : '1px solid hsl(var(--border))',
          borderRadius: '10px',
          padding: '8px 10px',
          boxShadow: isCenter ? '0 4px 14px rgba(0,0,0,0.12)' : '0 2px 6px rgba(0,0,0,0.06)',
        },
      }
    })

    const graphEdges: Edge[] = []
    for (const [src, st] of Object.entries(charStates)) {
      if (!visibleSet.has(src)) continue
      for (const [tgt, score] of Object.entries(st?.relations ?? {})) {
        if (!visibleSet.has(tgt) || src === tgt) continue
        const color = relationColor(score)
        graphEdges.push({
          id: `${src}-->${tgt}`,
          source: src,
          target: tgt,
          label: score > 0 ? `+${score}` : String(score),
          animated: Math.abs(score) >= 75,
          markerEnd: { type: MarkerType.ArrowClosed, color },
          style: { stroke: color, strokeWidth: Math.abs(score) >= 60 ? 2.4 : 1.6 },
          labelStyle: { fill: color, fontWeight: 700, fontSize: 11 },
          labelBgStyle: { fill: 'hsl(var(--card))', fillOpacity: 0.92 },
          labelBgPadding: [4, 2],
          labelBgBorderRadius: 4,
          data: { score },
        })
      }
    }

    return { nodes: graphNodes, edges: graphEdges, characterNames: allNames }
  }, [data, focusChar, hops])

  const saveRelationScore = async (source: string, target: string, score: number) => {
    if (!data) return
    if (!source || !target || source === target) {
      showToast('err', '请选择两位不同的角色')
      return
    }
    setSaving(true)
    try {
      const prevSrc = data.latest_snapshot.facts.character_states?.[source] ?? {
        realm: '',
        abilities: [],
        psychological: '',
        relations: {},
        key_event: '',
      }
      await saveStoryBibleFacts(
        activeBookId,
        data.latest_snapshot.chapter_num,
        data.latest_snapshot.version,
        {
          character_states: {
            [source]: {
              ...prevSrc,
              relations: {
                ...(prevSrc.relations ?? {}),
                [target]: Math.max(-100, Math.min(100, Math.round(score))),
              },
            },
          },
        }
      )
      showToast('ok', `已更新关系：${source} → ${target}（${score > 0 ? `+${score}` : score}）`)
      setEditingEdge(null)
      setShowAddModal(false)
      queryClient.invalidateQueries({ queryKey: ['story-bible', activeBookId] })
    } catch (err) {
      if (err instanceof ApiConflictError) {
        showToast('err', '快照版本冲突（409），正在刷新最新图谱…')
        queryClient.invalidateQueries({ queryKey: ['story-bible', activeBookId] })
      } else {
        showToast('err', err instanceof Error ? err.message : '保存关系失败')
      }
    } finally {
      setSaving(false)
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
            <Network className="h-5 w-5 text-primary" />
            <h1 className="text-lg font-semibold tracking-tight">关系图谱</h1>
            <span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">
              {nodes.length} 角色 · {edges.length} 条关系
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            青绿=盟友，朱砂=敌对，石色=中立；点击任意连线可直接调整好感度并写回快照。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={focusChar}
            onChange={(e) => setFocusChar(e.target.value)}
            className="rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
          >
            <option value="">显示全部人物</option>
            {characterNames.map((n) => (
              <option key={n} value={n}>
                以「{n}」为中心
              </option>
            ))}
          </select>

          {focusChar && (
            <div className="inline-flex rounded-md border border-border bg-background p-0.5">
              {([1, 2] as const).map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => setHops(h)}
                  className={`rounded px-2 py-1 text-[11px] font-medium ${
                    hops === h
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {h} 跳
                </button>
              ))}
            </div>
          )}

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
            onClick={() => {
              setNewSource(characterNames[0] ?? '')
              setNewTarget(characterNames[1] ?? '')
              setNewScore(30)
              setShowAddModal(true)
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            新增关系
          </button>
        </div>
      </div>

      {/* Canvas */}
      <div className="relative h-full min-h-[520px] flex-1 bg-background">
        {isLoading ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            正在构建关系网络…
          </div>
        ) : isError ? (
          <div className="p-6 text-xs text-destructive">
            加载失败：{error instanceof Error ? error.message : '未知错误'}
          </div>
        ) : (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            onEdgeClick={(_, edge) => {
              const score = Number((edge.data as { score?: number } | undefined)?.score ?? 0)
              setEditingEdge({ source: edge.source, target: edge.target, score })
            }}
          >
            <Background gap={18} size={1} />
            <Controls />
            <MiniMap
              nodeColor={() => 'hsl(var(--primary))'}
              maskColor="rgba(0,0,0,0.08)"
              style={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))' }}
            />
          </ReactFlow>
        )}

        {/* Legend */}
        <div className="pointer-events-none absolute left-4 top-4 flex items-center gap-3 rounded-md border border-border bg-card/90 px-3 py-1.5 text-[11px] backdrop-blur">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ background: '#0f766e' }} /> 盟友 (&gt;0)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ background: '#78716c' }} /> 中立 (0)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ background: '#be123c' }} /> 敌对 (&lt;0)
          </span>
        </div>

        {/* Edge Editor Popover */}
        {editingEdge && (
          <div className="absolute right-4 top-4 z-30 w-72 rounded-lg border border-border bg-card p-4 shadow-lg">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-foreground">编辑关系好感度</h3>
              <button
                type="button"
                onClick={() => setEditingEdge(null)}
                className="rounded p-0.5 text-muted-foreground hover:bg-accent"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {editingEdge.source} → {editingEdge.target}
            </p>
            <div className="mt-3">
              <div className="mb-1 flex items-center justify-between text-xs">
                <span style={{ color: relationColor(editingEdge.score) }} className="font-semibold">
                  {relationLabel(editingEdge.score)}
                </span>
              </div>
              <input
                type="range"
                min={-100}
                max={100}
                step={5}
                value={editingEdge.score}
                onChange={(e) => setEditingEdge({ ...editingEdge, score: Number(e.target.value) })}
                className="w-full"
              />
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingEdge(null)}
                className="rounded border border-border px-2.5 py-1 text-xs hover:bg-accent"
              >
                取消
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  saveRelationScore(editingEdge.source, editingEdge.target, editingEdge.score)
                }
                className="rounded bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {saving ? '保存中…' : '保存写回快照'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add Relation Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-lg border border-border bg-card p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">新增两人关系</h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded p-1 text-muted-foreground hover:bg-accent"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">发起角色 (A)</label>
                <input
                  list="rel-char-list"
                  value={newSource}
                  onChange={(e) => setNewSource(e.target.value)}
                  className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">目标角色 (B)</label>
                <input
                  list="rel-char-list"
                  value={newTarget}
                  onChange={(e) => setNewTarget(e.target.value)}
                  className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
                />
              </div>
              <datalist id="rel-char-list">
                {characterNames.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  好感度：<span className="font-semibold" style={{ color: relationColor(newScore) }}>{relationLabel(newScore)}</span>
                </label>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  step={5}
                  value={newScore}
                  onChange={(e) => setNewScore(Number(e.target.value))}
                  className="w-full"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded border border-border px-3 py-1.5 text-xs hover:bg-accent"
              >
                取消
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => saveRelationScore(newSource.trim(), newTarget.trim(), newScore)}
                className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {saving ? '保存中…' : '确认添加'}
              </button>
            </div>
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
