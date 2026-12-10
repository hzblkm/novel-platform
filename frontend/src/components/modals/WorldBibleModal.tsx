import { useEffect, useState } from 'react'
import {
  AlertCircle,
  BookOpenCheck,
  CheckCircle2,
  Code2,
  ListChecks,
  Plus,
  Trash2,
  X,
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

export function WorldBibleModal() {
  const isOpen = useStudioStore((s) => s.isWorldBibleOpen)
  const worldBible = useStudioStore((s) => s.worldBible)
  const closeModal = useStudioStore((s) => s.closeWorldBible)
  const saveWorldBible = useStudioStore((s) => s.saveWorldBible)

  const [title, setTitle] = useState(worldBible.title)
  const [genre, setGenre] = useState(worldBible.genre)
  const [defaultStylePreset, setDefaultStylePreset] = useState<StylePresetId>(
    worldBible.defaultStylePreset
  )
  const [targetWords, setTargetWords] = useState(worldBible.targetWords)
  const [synopsis, setSynopsis] = useState(worldBible.synopsis)
  const [rules, setRules] = useState<HardConstraintRule[]>(
    worldBible.hardConstraints
  )

  const [editorMode, setEditorMode] = useState<'form' | 'json'>('form')
  const [jsonText, setJsonText] = useState('')
  const [jsonError, setJsonError] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen) {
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
  }, [isOpen, worldBible])

  if (!isOpen) return null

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

  const updateRule = (
    id: string,
    patch: Partial<HardConstraintRule>
  ) => {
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
    <div
      id="world-bible-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="world-bible-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-[2px]"
      onClick={closeModal}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-[680px] flex-col overflow-hidden rounded-xl border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b px-5 py-3.5">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-stone-900 text-stone-50">
              <BookOpenCheck className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="world-bible-title"
                className="text-sm font-semibold text-stone-900"
              >
                世界观圣经（World Bible）配置
              </h2>
              <p className="text-[11px] text-muted-foreground">
                硬约束规则将直接注入确定性门禁与 15 维状态快照，保障长篇设定不漂移
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="关闭弹窗"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* 基本信息 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="wb-title"
                className="mb-1 block text-xs font-medium text-stone-800"
              >
                作品书名
              </label>
              <input
                id="wb-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <div>
              <label
                htmlFor="wb-genre"
                className="mb-1 block text-xs font-medium text-stone-800"
              >
                题材与风格定位
              </label>
              <input
                id="wb-genre"
                type="text"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="wb-style"
                className="mb-1 block text-xs font-medium text-stone-800"
              >
                默认风格预设
              </label>
              <select
                id="wb-style"
                value={defaultStylePreset}
                onChange={(e) =>
                  setDefaultStylePreset(e.target.value as StylePresetId)
                }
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
                htmlFor="wb-target-words"
                className="mb-1 block text-xs font-medium text-stone-800"
              >
                全书目标字数
              </label>
              <input
                id="wb-target-words"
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
              htmlFor="wb-synopsis"
              className="mb-1 block text-xs font-medium text-stone-800"
            >
              核心剧情梗概
            </label>
            <textarea
              id="wb-synopsis"
              value={synopsis}
              onChange={(e) => setSynopsis(e.target.value)}
              rows={2}
              className="w-full resize-none rounded-md border border-input bg-background p-2.5 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>

          {/* 核心硬约束（表单 / JSON 双模式） */}
          <div className="rounded-lg border border-border/80 bg-background/60 p-3.5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-stone-900">
                  核心硬约束规则（Hard Constraints）
                </span>
                <Badge variant="amber" className="font-mono text-[10px]">
                  {rules.length} 条
                </Badge>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-md border bg-card p-0.5">
                  <button
                    id="wb-mode-form"
                    type="button"
                    onClick={editorMode === 'json' ? switchToForm : undefined}
                    className={cn(
                      'inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                      editorMode === 'form'
                        ? 'bg-stone-900 text-stone-50'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <ListChecks className="h-3 w-3" />
                    表单
                  </button>
                  <button
                    id="wb-mode-json"
                    type="button"
                    onClick={editorMode === 'form' ? switchToJson : undefined}
                    className={cn(
                      'inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                      editorMode === 'json'
                        ? 'bg-stone-900 text-stone-50'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <Code2 className="h-3 w-3" />
                    JSON
                  </button>
                </div>

                {editorMode === 'form' && (
                  <Button
                    id="btn-add-hard-rule"
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addRule}
                  >
                    <Plus className="h-3 w-3" />
                    新增约束
                  </Button>
                )}
              </div>
            </div>

            {jsonError && (
              <div className="mb-2.5 flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{jsonError}</span>
              </div>
            )}

            {editorMode === 'form' ? (
              <div className="space-y-2.5">
                {rules.map((rule) => (
                  <div
                    key={rule.id}
                    className="rounded-md border border-border bg-card p-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={rule.category}
                        onChange={(e) =>
                          updateRule(rule.id, {
                            category: e.target
                              .value as HardConstraintRule['category'],
                          })
                        }
                        className="h-7 rounded border border-input bg-background px-2 text-[11px] font-medium"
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
                        onChange={(e) =>
                          updateRule(rule.id, { title: e.target.value })
                        }
                        placeholder="约束名称"
                        className="h-7 min-w-[140px] flex-1 rounded border border-input bg-background px-2 text-xs font-medium"
                      />

                      <select
                        value={rule.strictness}
                        onChange={(e) =>
                          updateRule(rule.id, {
                            strictness: e.target.value as 'hard' | 'soft',
                          })
                        }
                        className="h-7 rounded border border-input bg-background px-2 text-[11px]"
                      >
                        <option value="hard">红线阻断</option>
                        <option value="soft">软预警</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => removeRule(rule.id)}
                        className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-red-700"
                        title="删除约束"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <textarea
                      value={rule.rule}
                      onChange={(e) =>
                        updateRule(rule.id, { rule: e.target.value })
                      }
                      rows={2}
                      placeholder="填写具体不可违背的世界观或人物红线描述…"
                      className="mt-2 w-full resize-none rounded border border-input bg-background px-2.5 py-1.5 text-[11.5px] leading-relaxed"
                    />
                  </div>
                ))}
                {rules.length === 0 && (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    暂无硬约束，点击上方「新增约束」添加世界观铁律。
                  </p>
                )}
              </div>
            ) : (
              <textarea
                id="wb-json-textarea"
                value={jsonText}
                onChange={(e) => {
                  setJsonText(e.target.value)
                  setJsonError(null)
                }}
                rows={11}
                spellCheck={false}
                className="w-full resize-y rounded-md border border-input bg-stone-950 p-3 font-mono text-[11.5px] leading-relaxed text-stone-100 focus:outline-none focus:ring-2 focus:ring-ring/40"
              />
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between border-t bg-muted/30 px-5 py-3">
          <span className="text-[11px] text-muted-foreground">
            上次更新：{worldBible.updatedAt}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={closeModal}>
              取消
            </Button>
            <Button id="btn-save-world-bible" onClick={handleSave}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              保存世界观圣经
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
