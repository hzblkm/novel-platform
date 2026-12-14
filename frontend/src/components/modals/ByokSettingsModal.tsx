import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  KeyRound,
  Lock,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { BYOK_PROVIDERS } from '@/mocks/mockData'
import { useStudioStore } from '@/store/useStudioStore'
import type { ByokProviderId } from '@/types/studio'
import { cn } from '@/lib/utils'

export function ByokSettingsModal() {
  const isOpen = useStudioStore((s) => s.isByokModalOpen)
  const byokConfig = useStudioStore((s) => s.byokConfig)
  const closeModal = useStudioStore((s) => s.closeByokModal)
  const saveByokConfig = useStudioStore((s) => s.saveByokConfig)
  const clearByokKey = useStudioStore((s) => s.clearByokKey)

  const [provider, setProvider] = useState<ByokProviderId>(byokConfig.provider)
  const [model, setModel] = useState(byokConfig.model)
  const [baseUrl, setBaseUrl] = useState(byokConfig.baseUrl)
  // Write-only 输入框：打开或保存后始终清空，绝不回显明文 Key
  const [rawApiKey, setRawApiKey] = useState('')

  useEffect(() => {
    if (isOpen) {
      setProvider(byokConfig.provider)
      setModel(byokConfig.model)
      setBaseUrl(byokConfig.baseUrl)
      setRawApiKey('')
    }
  }, [isOpen, byokConfig])

  if (!isOpen) return null

  const currentProvider =
    BYOK_PROVIDERS.find((p) => p.id === provider) ?? BYOK_PROVIDERS[0]

  const handleProviderChange = (nextProvider: ByokProviderId) => {
    setProvider(nextProvider)
    const meta = BYOK_PROVIDERS.find((p) => p.id === nextProvider)
    if (meta) {
      setModel(meta.models[0].id)
      setBaseUrl(meta.defaultBaseUrl)
    }
  }

  const handleSave = () => {
    saveByokConfig({
      provider,
      model,
      baseUrl: baseUrl.trim() || currentProvider.defaultBaseUrl,
      rawApiKey: rawApiKey.trim() || undefined,
    })
    setRawApiKey('')
    closeModal()
  }

  return (
    <div
      id="byok-settings-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="byok-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-[2px]"
      onClick={closeModal}
    >
      <div
        className="w-full max-w-[540px] overflow-hidden rounded-xl border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-stone-900 text-stone-50">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="byok-modal-title"
                className="text-sm font-semibold text-stone-900"
              >
                BYOK 生成模型与密钥设置
              </h2>
              <p className="text-[11px] text-muted-foreground">
                密钥仅以 AES-256-GCM 密文存储于工作区，前端永不回显明文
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

        {/* Body */}
        <div className="space-y-4 px-5 py-4">
          {/* 生成模型供应商选择 */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-stone-800">
              生成模型供应商（经 LiteLLM 统一路由）
            </label>
            <div className="grid grid-cols-3 gap-2">
              {BYOK_PROVIDERS.map((p) => {
                const active = provider === p.id
                return (
                  <button
                    key={p.id}
                    id={`byok-provider-${p.id}`}
                    type="button"
                    onClick={() => handleProviderChange(p.id)}
                    className={cn(
                      'rounded-lg border px-3 py-2 text-left text-xs font-medium transition-all',
                      active
                        ? 'border-stone-900 bg-stone-900 text-stone-50 shadow-sm'
                        : 'border-border bg-background hover:bg-muted/80 text-stone-700'
                    )}
                  >
                    {p.name}
                  </button>
                )
              })}
            </div>
          </div>

          {/* 具体模型 */}
          <div>
            <label
              htmlFor="byok-model-select"
              className="mb-1.5 block text-xs font-medium text-stone-800"
            >
              主力生成模型
            </label>
            <select
              id="byok-model-select"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
            >
              {model && !currentProvider.models.some((m) => m.id === model) && (
                <option value={model}>{model}（当前工作区配置）</option>
              )}
              {currentProvider.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          {/* Base URL */}
          <div>
            <label
              htmlFor="byok-baseurl-input"
              className="mb-1.5 block text-xs font-medium text-stone-800"
            >
              API 网关地址（可选自定义代理）
            </label>
            <input
              id="byok-baseurl-input"
              type="text"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>

          {/* 加密 Key 管理（永不回显明文） */}
          <div className="rounded-lg border border-border/80 bg-background/70 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-stone-800">
                API 密钥（仅写入，永不回显明文）
              </span>
              {byokConfig.hasKey && byokConfig.maskedKey ? (
                <div className="flex items-center gap-1.5">
                  <Badge variant="teal" className="font-mono text-[10.5px]">
                    <ShieldCheck className="h-3 w-3" />
                    已保存：{byokConfig.maskedKey}
                  </Badge>
                  <button
                    type="button"
                    onClick={clearByokKey}
                    title="清除已保存密钥"
                    className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <Badge variant="amber">尚未配置密钥</Badge>
              )}
            </div>

            <input
              id="byok-apikey-input"
              type="password"
              autoComplete="off"
              value={rawApiKey}
              onChange={(e) => setRawApiKey(e.target.value)}
              placeholder={
                byokConfig.hasKey
                  ? '输入新密钥以覆盖当前密文（留空则沿用已保存密钥）'
                  : '请输入 sk-... 密钥（提交后立即加密并仅保留尾号脱敏掩码）'
              }
              className="mt-2 h-9 w-full rounded-md border border-input bg-card px-3 font-mono text-xs text-foreground placeholder:font-sans placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
            />
            {byokConfig.updatedAt && byokConfig.hasKey && (
              <p className="mt-1.5 text-[10.5px] text-muted-foreground">
                最近加密入库：{byokConfig.updatedAt}
              </p>
            )}
          </div>

          {/* Embedding 只读锁定架构提示 */}
          <div
            id="byok-embedding-readonly-notice"
            className="flex items-start gap-2.5 rounded-lg border border-stone-300/90 bg-stone-100/80 px-3.5 py-2.5"
          >
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-stone-700" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-stone-900">
                  向量检索模型已架构级锁定
                </span>
                <Badge variant="outline" className="font-mono text-[10px]">
                  BAAI/bge-m3 · 1024 维 · 只读
                </Badge>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-stone-600">
                统一 Embedding 已锁定 <strong>BGE-M3（1024 维）</strong>
                ，与 BYOK 生成模型完全解耦；随时切换 DeepSeek / OpenAI / Claude
                均<strong>不影响历史向量库</strong>与 pgvector HNSW 索引。
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t bg-muted/30 px-5 py-3">
          <Button variant="outline" onClick={closeModal}>
            取消
          </Button>
          <Button id="btn-save-byok" onClick={handleSave}>
            <CheckCircle2 className="h-3.5 w-3.5" />
            加密保存配置
          </Button>
        </div>
      </div>
    </div>
  )
}
