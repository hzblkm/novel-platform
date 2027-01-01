import { useEffect, useState } from 'react'
import {
  AlertCircle,
  BookOpenCheck,
  CheckCircle2,
  Code2,
  ListChecks,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { STYLE_PRESETS } from '@/mocks/mockData'
import { useStudioStore } from '@/store/useStudioStore'
import type { HardConstraintRule, StylePresetId } from '@/types/studio'
import { cn } from '@/lib/utils'

const RULE_CATEGORIES: HardConstraintRule['category'][] = [
  '力量体系',
  '地理时空',
  '禁忌铁律',
  '角色红线',
]

export function WorldBiblePageView() {
  const worldBible = useStudioStore((s) => s.worldBible)
  const saveWorldBible = useStudioStore((s) => s.saveWorldBible)

  const [title, setTitle] = useState(worldBible.title)
  const [genre, setGenre] = useState(worldBible.genre)
  const [defaultStylePreset, setDefaultStylePreset] = useState<StylePresetId>(
    worldBible.defaultStylePreset
  )
  const [targetWords, setTargetWords] = useState(worldBible.targetWords)
  const [synopsis, setSynopsis] = useState(worldBible.synopsis)
  const [rules, setRules] = useState<HardConstraintRule[]>(worldBible.hardConstraints)

  const [editorMode, setEditorMode] = useState<'form' | 'json'>('form')
  const [jsonText, setJsonText] = useState(JSON.stringify(worldBible.hardConstraints, null, 2))
  const [jsonError, setJsonError] = useState<string | null>(null)

  useEffect(() => {
    setTitle(worldBible.title)
    setGenre(worldBible.genre)
    setDefaultStylePreset(worldBible.defaultStylePreset)
    setTargetWords(worldBible.targetWords)
    setSynopsis(worldBible.synopsis)
    setRules(worldBible.hardConstraints)
    setJsonText(JSON.stringify(worldBible.hardConstraints, null, 2))
    setJsonError(null)
  }, [worldBible])

  const resetForm = () => {
    setTitle(worldBible.title)
    setGenre(worldBible.genre)
    setDefaultStylePreset(worldBible.defaultStylePreset)
    setTargetWords(worldBible.targetWords)
    setSynopsis(worldBible.synopsis)
    setRules(worldBible.hardConstraints)
    setJsonText(JSON.stringify(worldBible.hardConstraints, null, 2))
    setJsonError(null)
    setEditorMode('form')
  }

  const switchToJson = () => {
    setJsonText(JSON.stringify(rules, null, 2))
    setJsonError(null)
    setEditorMode('json')
  }

  const switchToForm = () => {
    try {
      const parsed = JSON.parse(jsonText)
      if (!Array.isArray(parsed)) {
        setJsonError('核心硬约束 JSON 必须是数组格式')
        return
      }
      setRules(parsed as HardConstraintRule[])
      setJsonError(null)
      setEditorMode('form')
    } catch (err) {
      setJsonError(err instanceof Error ? `JSON 语法错误：${err.message}` : 'JSON 语法错误')
    }
  }

  const addRule = () => {
    const next: HardConstraintRule = {
      id: `rule_${Date.now().toString(36)}`,
      category: '禁忌铁律',
      title: '新增硬约束',
      rule: '',
      strictness: 'hard',
    }
    setRules((prev) => [...prev, next])
  }

  const updateRule = (id: string, patch: Partial<HardConstraintRule>) => {
    setRules((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  }

  const removeRule = (id: string) => {
    setRules((prev) => prev.filter((r) => r.id !== id))
  }

  const handleSave = () => {
    let finalRules = rules
    if (editorMode === 'json') {
      try {
        const parsed = JSON.parse(jsonText)
        if (!Array.isArray(parsed)) {
          setJsonError('核心硬约束 JSON 必须是数组格式')
          return
        }
        finalRules = parsed as HardConstraintRule[]
      } catch (err) {
        setJsonError(err instanceof Error ? `JSON 语法错误：${err.message}` : 'JSON 语法错误')
        return
      }
    }

    saveWorldBible({
      title: title.trim() || worldBible.title,
      genre: genre.trim() || worldBible.genre,
      defaultStylePreset,
      targetWords: Math.max(50000, targetWords || 1000000),
      synopsis: synopsis.trim(),
      hardConstraints: finalRules.filter((r) => r.title.trim() || r.rule.trim()),
      updatedAt: '刚刚保存',
    })
  }

  return (
    <div id="world-bible-page-view" className="min-h-0 flex-1 overflow-y-auto bg-paper-surface">
      <div className="mx-auto max-w-4xl space-y-5 px-6 py-6">
        {/* 页头 */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-5 py-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <BookOpenCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-serif text-lg font-bold text-foreground">
                世界观圣经（World Bible）
              </h1>
              <p className="text-xs text-muted-foreground">
                硬约束规则将直接注入确定性门禁与 15 维状态快照，保障长篇设定不漂移
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden text-[11px] text-muted-foreground sm:inline">
              上次更新：{worldBible.updatedAt || '未记录'}
            </span>
            <Button type="button" variant="outline" size="sm" onClick={resetForm}>
              <RotateCcw className="h-3.5 w-3.5" />
              还原
            </Button>
            <Button id="wb-page-save-btn" type="button" size="sm" onClick={handleSave}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              保存世界观圣经
            </Button>
          </div>
        </div>

        {/* 基本信息 */}
        <section className="space-y-4 rounded-xl border bg-card p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-foreground">作品基础档案</h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="wb-page-title"
                className="mb-1 block text-xs font-medium text-foreground/85"
              >
                作品书名
              </label>
              <input
                id="wb-page-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <div>
              <label
                htmlFor="wb-page-genre"
                className="mb-1 block text-xs font-medium text-foreground/85"
              >
                题材与风格定位
              </label>
              <input
                id="wb-page-genre"
                type="text"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <div>
              <label
                htmlFor="wb-page-style"
                className="mb-1 block text-xs font-medium text-foreground/85"
              >
                默认风格预设
              </label>
              <select
                id="wb-page-style"
                value={defaultStylePreset}
                onChange={(e) => setDefaultStylePreset(e.target.value as StylePresetId)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring/40"
              >
                {STYLE_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}（{p.tagline}）
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="wb-page-target-words"
                className="mb-1 block text-xs font-medium text-foreground/85"
              >
                全书目标字数
              </label>
              <input
                id="wb-page-target-words"
                type="number"
                step={100000}
                min={50000}
                value={targetWords}
                onChange={(e) => setTargetWords(Number(e.target.value) || 1000000)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="wb-page-synopsis"
              className="mb-1 block text-xs font-medium text-foreground/85"
            >
              核心剧情梗概
            </label>
            <textarea
              id="wb-page-synopsis"
              value={synopsis}
              onChange={(e) => setSynopsis(e.target.value)}
              rows={4}
              className="w-full resize-y rounded-md border border-input bg-background p-3 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>
        </section>

        {/* 核心硬约束 */}
        <section className="space-y-3 rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                核心硬约束规则（Hard Constraints）
              </h2>
              <Badge variant="amber" className="font-mono text-[10px]">
                {rules.length} 条
              </Badge>
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-md border bg-muted/50 p-0.5">
                <button
                  id="wb-page-mode-form"
                  type="button"
                  onClick={editorMode === 'json' ? switchToForm : undefined}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium transition-colors',
                    editorMode === 'form'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <ListChecks className="h-3.5 w-3.5" />
                  表单
                </button>
                <button
                  id="wb-page-mode-json"
                  type="button"
                  onClick={editorMode === 'form' ? switchToJson : undefined}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium transition-colors',
                    editorMode === 'json'
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  JSON
                </button>
              </div>

              {editorMode === 'form' && (
                <Button id="wb-page-add-rule" type="button" variant="outline" size="sm" onClick={addRule}>
                  <Plus className="h-3.5 w-3.5" />
                  新增约束
                </Button>
              )}
            </div>
          </div>

          {jsonError && (
            <div className="flex items-center gap-1.5 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{jsonError}</span>
            </div>
          )}

          {editorMode === 'form' ? (
            <div className="space-y-2.5">
              {rules.map((rule) => (
                <div
                  key={rule.id}
                  className="rounded-lg border border-border bg-background/60 p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={rule.category}
                      onChange={(e) =>
                        updateRule(rule.id, {
                          category: e.target.value as HardConstraintRule['category'],
                        })
                      }
                      className="h-8 rounded border border-input bg-card px-2 text-xs font-medium"
                    >
                      {RULE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>

                    <input
                      type="text"
                      value={rule.title}
                      onChange={(e) => updateRule(rule.id, { title: e.target.value })}
                      placeholder="约束名称"
                      className="h-8 min-w-[160px] flex-1 rounded border border-input bg-card px-2.5 text-xs font-medium"
                    />

                    <select
                      value={rule.strictness}
                      onChange={(e) =>
                        updateRule(rule.id, {
                          strictness: e.target.value as 'hard' | 'soft',
                        })
                      }
                      className="h-8 rounded border border-input bg-card px-2 text-xs"
                    >
                      <option value="hard">红线阻断</option>
                      <option value="soft">软预警</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => removeRule(rule.id)}
                      className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      title="删除约束"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <textarea
                    value={rule.rule}
                    onChange={(e) => updateRule(rule.id, { rule: e.target.value })}
                    rows={2}
                    placeholder="填写具体不可违背的世界观或人物红线描述…"
                    className="mt-2 w-full resize-y rounded border border-input bg-card px-3 py-2 text-xs leading-relaxed"
                  />
                </div>
              ))}
              {rules.length === 0 && (
                <p className="rounded-lg border border-dashed py-8 text-center text-xs text-muted-foreground">
                  暂无硬约束，点击右上角「新增约束」添加世界观铁律。
                </p>
              )}
            </div>
          ) : (
            <textarea
              id="wb-page-json-textarea"
              value={jsonText}
              onChange={(e) => {
                setJsonText(e.target.value)
                setJsonError(null)
              }}
              rows={16}
              spellCheck={false}
              className="w-full resize-y rounded-md border border-input bg-stone-950 p-3 font-mono text-xs leading-relaxed text-stone-100 focus:outline-none focus:ring-2 focus:ring-ring/40"
            />
          )}
        </section>
      </div>
    </div>
  )
}
