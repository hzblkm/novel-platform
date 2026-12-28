import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Layers, Plus, Trash2 } from 'lucide-react'
import {
  getModelRoutingApi,
  LLM_TASK_TYPE_OPTIONS,
  saveModelRoutingApi,
  type LlmTaskType,
  type ModelProfileSaveInput,
} from '@/api/modelRouting'
import { EmptyHintBar } from '@/components/layout/EmptyHintBar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'

interface EditableProfile extends ModelProfileSaveInput {
  _localKey: string
  has_api_key: boolean
  masked_key: string | null
}

export function ModelRoutingPanel() {
  const showToast = useStudioStore((s) => s.showToast)
  const queryClient = useQueryClient()

  const { data } = useQuery({
    queryKey: ['settings-model-routing'],
    queryFn: getModelRoutingApi,
  })

  const [profiles, setProfiles] = useState<EditableProfile[]>([])
  const [routing, setRouting] = useState<Record<LlmTaskType, string | null>>({
    outline_plan: null,
    draft_bulk: null,
    polish_climax: null,
  })
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!data) return
    setProfiles(
      data.model_profiles.map((p) => ({
        _localKey: p.id,
        id: p.id,
        name: p.name,
        model: p.model,
        base_url: p.base_url ?? '',
        api_key: '',
        inherit_default: p.inherit_default,
        has_api_key: p.has_api_key,
        masked_key: p.masked_key,
      }))
    )
    setRouting({
      outline_plan: data.task_routing.outline_plan ?? null,
      draft_bulk: data.task_routing.draft_bulk ?? null,
      polish_climax: data.task_routing.polish_climax ?? null,
    })
  }, [data])

  const handleAddProfile = () => {
    if (profiles.length >= (data?.max_profiles ?? 12)) {
      showToast('模型档位已达上限（12 个）', 'warning')
      return
    }
    const uid = `p_${Date.now().toString(36)}`
    setProfiles((prev) => [
      ...prev,
      {
        _localKey: uid,
        id: uid,
        name: '',
        model: '',
        base_url: '',
        api_key: '',
        inherit_default: true,
        has_api_key: false,
        masked_key: null,
      },
    ])
  }

  const handleRemoveProfile = (localKey: string, profileId?: string) => {
    setProfiles((prev) => prev.filter((p) => p._localKey !== localKey))
    if (profileId) {
      setRouting((prev) => ({
        outline_plan: prev.outline_plan === profileId ? null : prev.outline_plan,
        draft_bulk: prev.draft_bulk === profileId ? null : prev.draft_bulk,
        polish_climax: prev.polish_climax === profileId ? null : prev.polish_climax,
      }))
    }
  }

  const handleUpdateProfile = (localKey: string, patch: Partial<EditableProfile>) => {
    setProfiles((prev) =>
      prev.map((p) => (p._localKey === localKey ? { ...p, ...patch } : p))
    )
  }

  const handleSave = async () => {
    for (const p of profiles) {
      if (!p.name.trim() || !p.model.trim()) {
        showToast('每个模型档位均需填写档位名称与 LiteLLM 模型名', 'warning')
        return
      }
    }
    setSaving(true)
    try {
      const saved = await saveModelRoutingApi({
        model_profiles: profiles.map((p) => ({
          id: p.id,
          name: p.name.trim(),
          model: p.model.trim(),
          inherit_default: p.inherit_default,
          base_url: p.inherit_default ? null : (p.base_url?.trim() || null),
          api_key: p.inherit_default ? null : (p.api_key?.trim() || null),
        })),
        task_routing: routing,
      })
      queryClient.setQueryData(['settings-model-routing'], saved)
      showToast('模型档位与分任务路由已保存（密钥仅以密文存储）', 'success')
    } catch (err) {
      showToast(
        `保存模型路由失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div id="panel-model-routing" className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-teal-700" />
            <h2 className="text-sm font-semibold text-stone-900">
              模型档位与任务路由
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            同一聚合中转站可勾选「继承默认 Base URL / API Key」，仅需填档位名与模型名；也可为特定档位配置独立接口与密钥。
          </p>
        </div>
        <Button
          id="btn-add-model-profile"
          type="button"
          variant="outline"
          size="sm"
          onClick={handleAddProfile}
        >
          <Plus className="h-3.5 w-3.5" />
          新增档位
        </Button>
      </div>

      {/* 档位列表 */}
      <div className="mt-4 space-y-2.5">
        {profiles.length === 0 ? (
          <div className="space-y-2.5">
            <EmptyHintBar
              hintKey="model-profiles-empty"
              message="可按大纲/初稿/精修配 3 个模型档位，同一聚合站勾选继承默认 URL/Key 即可。"
            />
            <div className="rounded-lg border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">
              尚未添加自定义模型档位，当前所有任务默认跟随上方 BYOK 配置。点击「新增档位」开始配置。
            </div>
          </div>
        ) : (
          profiles.map((p, idx) => (
            <div
              key={p._localKey}
              id={`model-profile-row-${idx}`}
              className="space-y-2 rounded-lg border bg-background/70 p-3"
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-4">
                  <label className="text-[10.5px] font-medium text-stone-700">
                    档位名称 *
                  </label>
                  <input
                    type="text"
                    value={p.name}
                    onChange={(e) =>
                      handleUpdateProfile(p._localKey, { name: e.target.value })
                    }
                    placeholder="如：策划档 · Gemini 4"
                    className="mt-1 h-8 w-full rounded-md border border-input bg-card px-2.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-6">
                  <label className="text-[10.5px] font-medium text-stone-700">
                    模型名（LiteLLM）*
                  </label>
                  <input
                    type="text"
                    value={p.model}
                    onChange={(e) =>
                      handleUpdateProfile(p._localKey, { model: e.target.value })
                    }
                    placeholder="如：openai/gemini-4-carbon"
                    className="mt-1 h-8 w-full rounded-md border border-input bg-card px-2.5 font-mono text-xs"
                  />
                </div>
                <div className="flex justify-end sm:col-span-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleRemoveProfile(p._localKey, p.id)}
                    className="h-8 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-stone-700">
                  <input
                    type="checkbox"
                    checked={p.inherit_default}
                    onChange={(e) =>
                      handleUpdateProfile(p._localKey, {
                        inherit_default: e.target.checked,
                      })
                    }
                    className="h-3.5 w-3.5 rounded border-stone-300 text-teal-700"
                  />
                  <span>继承默认 Base URL / API Key</span>
                </label>
                {!p.inherit_default && p.has_api_key && (
                  <Badge variant="teal" className="font-mono text-[9.5px]">
                    已存密钥：{p.masked_key}
                  </Badge>
                )}
              </div>

              {!p.inherit_default && (
                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  <div>
                    <label className="text-[10.5px] font-medium text-stone-600">
                      独立 Base URL
                    </label>
                    <input
                      type="text"
                      value={p.base_url ?? ''}
                      onChange={(e) =>
                        handleUpdateProfile(p._localKey, {
                          base_url: e.target.value,
                        })
                      }
                      placeholder="https://api.example.com/v1"
                      className="mt-1 h-8 w-full rounded-md border border-input bg-card px-2.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10.5px] font-medium text-stone-600">
                      独立 API Key（留空保持原密钥）
                    </label>
                    <input
                      type="password"
                      value={p.api_key ?? ''}
                      onChange={(e) =>
                        handleUpdateProfile(p._localKey, {
                          api_key: e.target.value,
                        })
                      }
                      placeholder={p.masked_key || 'sk-...'}
                      autoComplete="off"
                      className="mt-1 h-8 w-full rounded-md border border-input bg-card px-2.5 font-mono text-xs"
                    />
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* 3 类任务路由下拉 */}
      <div className="mt-5 border-t pt-4">
        <div className="mb-2.5 text-xs font-semibold text-stone-900">
          分任务默认路由
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {LLM_TASK_TYPE_OPTIONS.map((task) => (
            <div key={task.id} className="space-y-1">
              <label
                htmlFor={`select-route-${task.id}`}
                className="block text-[11px] font-medium text-stone-800"
              >
                {task.label}
              </label>
              <select
                id={`select-route-${task.id}`}
                value={routing[task.id] ?? ''}
                onChange={(e) =>
                  setRouting((prev) => ({
                    ...prev,
                    [task.id]: e.target.value || null,
                  }))
                }
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-stone-900"
              >
                <option value="">跟随默认 BYOK</option>
                {profiles.map((p) => (
                  <option key={p._localKey} value={p.id}>
                    {p.name || p.model || p.id}
                  </option>
                ))}
              </select>
              <p className="text-[10px] leading-relaxed text-muted-foreground">
                {task.hint}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 flex justify-end border-t pt-3">
        <Button
          id="btn-save-model-routing"
          type="button"
          variant="teal"
          size="sm"
          disabled={saving}
          onClick={() => void handleSave()}
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          {saving ? '保存中…' : '保存档位与路由'}
        </Button>
      </div>
    </div>
  )
}
