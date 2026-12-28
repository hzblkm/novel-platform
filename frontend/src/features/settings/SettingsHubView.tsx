import { useState } from 'react'
import {
  AlertOctagon,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  Plug,
  Server,
  ShieldCheck,
  Trash2,
  ZapOff,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PluginRegistryModal } from '@/features/prewriting/PluginRegistryModal'
import { ModelRoutingPanel } from './ModelRoutingPanel'
import { BYOK_PROVIDERS } from '@/mocks/mockData'
import { DEFAULT_WORKSPACE_ID, IS_MOCK_MODE } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'
import type { ByokProviderId } from '@/types/studio'
import { cn } from '@/lib/utils'

type SettingsTab = 'models' | 'plugins' | 'mcp'

function getMcpEndpoint(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000').trim()
  const origin = raw.replace(/\/api\/v1\/?$/, '').replace(/\/+$/, '')
  return `${origin}/mcp/`
}

export function SettingsHubView() {
  const byokConfig = useStudioStore((s) => s.byokConfig)
  const saveByokConfig = useStudioStore((s) => s.saveByokConfig)
  const clearByokKey = useStudioStore((s) => s.clearByokKey)
  const showToast = useStudioStore((s) => s.showToast)
  const triggerMock409Conflict = useStudioStore((s) => s.triggerMock409Conflict)
  const triggerMockWorkflowFailure = useStudioStore(
    (s) => s.triggerMockWorkflowFailure
  )

  const [activeTab, setActiveTab] = useState<SettingsTab>('models')
  const [provider, setProvider] = useState<ByokProviderId>(byokConfig.provider)
  const [model, setModel] = useState(byokConfig.model)
  const [baseUrl, setBaseUrl] = useState(byokConfig.baseUrl)
  const [rawApiKey, setRawApiKey] = useState('')
  const [isPluginModalOpen, setIsPluginModalOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  const currentProvider =
    BYOK_PROVIDERS.find((p) => p.id === provider) ?? BYOK_PROVIDERS[0]

  const mcpEndpoint = getMcpEndpoint()
  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'novel-platform': {
          url: mcpEndpoint,
          headers: {
            'X-Workspace-ID': DEFAULT_WORKSPACE_ID,
          },
        },
      },
    },
    null,
    2
  )

  const handleProviderChange = (nextProvider: ByokProviderId) => {
    setProvider(nextProvider)
    const meta = BYOK_PROVIDERS.find((p) => p.id === nextProvider)
    if (meta) {
      setModel(meta.models[0].id)
      setBaseUrl(meta.defaultBaseUrl)
    }
  }

  const handleSaveByok = () => {
    saveByokConfig({
      provider,
      model,
      baseUrl: baseUrl.trim() || currentProvider.defaultBaseUrl,
      rawApiKey: rawApiKey.trim() || undefined,
    })
    setRawApiKey('')
    showToast('模型设置已保存（API Key 仅以密文存储）', 'success')
  }

  const handleCopyMcp = async () => {
    try {
      await navigator.clipboard.writeText(mcpSnippet)
      setCopied(true)
      showToast('已复制 MCP 客户端配置 JSON', 'success')
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      showToast('复制失败，请手动选中复制', 'warning')
    }
  }

  return (
    <div
      id="settings-hub-view"
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background"
    >
      {/* 「设置」域二级 Tab 栏 */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b bg-card/90 px-6">
        <div className="flex items-center gap-1">
          <button
            id="tab-settings-models"
            type="button"
            onClick={() => setActiveTab('models')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors',
              activeTab === 'models'
                ? 'bg-stone-900 text-stone-50 shadow-sm'
                : 'text-stone-600 hover:bg-muted hover:text-stone-900'
            )}
          >
            <KeyRound className="h-3.5 w-3.5" />
            模型设置
          </button>
          <button
            id="tab-settings-plugins"
            type="button"
            onClick={() => setActiveTab('plugins')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors',
              activeTab === 'plugins'
                ? 'bg-stone-900 text-stone-50 shadow-sm'
                : 'text-stone-600 hover:bg-muted hover:text-stone-900'
            )}
          >
            <Plug className="h-3.5 w-3.5" />
            插件市场与安全沙箱
          </button>
          <button
            id="tab-settings-mcp"
            type="button"
            onClick={() => setActiveTab('mcp')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors',
              activeTab === 'mcp'
                ? 'bg-stone-900 text-stone-50 shadow-sm'
                : 'text-stone-600 hover:bg-muted hover:text-stone-900'
            )}
          >
            <Server className="h-3.5 w-3.5" />
            MCP 鉴权联动
          </button>
        </div>

        <span className="hidden text-[11px] text-muted-foreground sm:inline">
          低频工程配置统一收口
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-[960px] space-y-5">
          {/* 1. 模型设置（BYOK + 多模型档位与任务路由） */}
          {activeTab === 'models' && (
            <div className="space-y-4">
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-stone-900">
                    BYOK 生成模型与密钥设置
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    密钥仅以 AES-256-GCM 密文存储于工作区，前端永不回显明文；Embedding 固定 BGE-M3（1024 维）。
                  </p>
                </div>
                <Badge variant={byokConfig.hasKey ? 'teal' : 'amber'} className="text-[10px]">
                  {byokConfig.hasKey
                    ? `已配置 ${byokConfig.maskedKey ?? '****'}`
                    : '未配置 Key'}
                </Badge>
              </div>

              <div className="mt-4 space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-stone-700">
                    模型供应商（Provider）
                  </label>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {BYOK_PROVIDERS.map((item) => {
                      const active = provider === item.id
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleProviderChange(item.id)}
                          className={cn(
                            'rounded-lg border px-3 py-2 text-left text-xs transition-all',
                            active
                              ? 'border-stone-900 bg-stone-900 text-stone-50 shadow-sm'
                              : 'border-border bg-background hover:border-stone-400'
                          )}
                        >
                          <div className="font-semibold">{item.name}</div>
                          <div
                            className={cn(
                              'mt-0.5 font-mono text-[10px]',
                              active ? 'text-stone-300' : 'text-muted-foreground'
                            )}
                          >
                            {item.models.length} 个模型可选
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      默认模型
                    </label>
                    <select
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      className="h-9 w-full rounded-md border border-input bg-background px-2.5 font-mono text-xs"
                    >
                      {currentProvider.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} ({m.id})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      API Base URL
                    </label>
                    <input
                      type="text"
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder={currentProvider.defaultBaseUrl}
                      className="h-9 w-full rounded-md border border-input bg-background px-2.5 font-mono text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">
                    API Key（Write-Only，留空表示保留原密钥）
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <input
                      type="password"
                      value={rawApiKey}
                      onChange={(e) => setRawApiKey(e.target.value)}
                      placeholder="sk-..."
                      autoComplete="off"
                      className="h-9 w-full rounded-md border border-input bg-background pl-8 pr-3 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={!byokConfig.hasKey}
                    onClick={clearByokKey}
                    className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    清除已存密钥
                  </Button>
                  <Button type="button" size="sm" onClick={handleSaveByok}>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    保存模型配置
                  </Button>
                </div>
              </div>
            </div>
            <ModelRoutingPanel />
            </div>
          )}

          {/* 2. 插件市场与 Manifest 安全沙箱 */}
          {activeTab === 'plugins' && (
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-stone-900">
                    插件市场与 Manifest 安全沙箱
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    管理 builtin_skill、mcp_tool 与 HTTPS Webhook 插件，并通过后端 Manifest 安全沙箱拦截 SSRF 与高危地址。
                  </p>
                </div>
                <Button
                  id="btn-open-plugin-registry"
                  variant="teal"
                  size="sm"
                  onClick={() => setIsPluginModalOpen(true)}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  打开插件注册与沙箱控制台
                </Button>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[
                  { title: '内置技能（builtin_skill）', desc: '扫榜、拆书、熔炉、抽卡等随平台内置的策划能力。' },
                  { title: 'MCP 工具（mcp_tool）', desc: '通过官方 Python MCP SDK 异步/同步桥接外部 Agent。' },
                  { title: 'HTTPS Webhook', desc: '仅允许公网 HTTPS 端点，内网回环地址由沙箱强制拦截。' },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="rounded-lg border bg-background/70 p-3"
                  >
                    <div className="text-xs font-semibold text-stone-900">
                      {item.title}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                      {item.desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 3. MCP 鉴权联动 */}
          {activeTab === 'mcp' && (
            <div className="space-y-4">
              <div className="rounded-xl border bg-card p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-stone-900">
                      MCP 鉴权与外部 Agent 联动
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      长耗时工具（create_book_outline / write_next_chapter）异步返回 workflow_id，配合 get_workflow_status 轮询；短工具同步返回。
                    </p>
                  </div>
                  <Badge variant={IS_MOCK_MODE ? 'teal' : 'outline'} className="font-mono text-[10px]">
                    {IS_MOCK_MODE ? 'MOCK 模式' : 'LIVE 模式'}
                  </Badge>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border bg-background/70 p-3">
                    <div className="text-[11px] font-medium text-muted-foreground">
                      MCP 端点地址
                    </div>
                    <div className="mt-1 break-all font-mono text-xs text-stone-900">
                      {mcpEndpoint}
                    </div>
                  </div>
                  <div className="rounded-lg border bg-background/70 p-3">
                    <div className="text-[11px] font-medium text-muted-foreground">
                      默认租户 Header（X-Workspace-ID）
                    </div>
                    <div className="mt-1 break-all font-mono text-xs text-stone-900">
                      {DEFAULT_WORKSPACE_ID}
                    </div>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-medium text-stone-700">
                      客户端配置示例（JSON）
                    </span>
                    <Button variant="outline" size="sm" onClick={() => void handleCopyMcp()}>
                      {copied ? (
                        <Check className="h-3.5 w-3.5 text-teal-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copied ? '已复制' : '复制配置'}
                    </Button>
                  </div>
                  <pre className="overflow-x-auto rounded-lg border bg-stone-950 p-3 font-mono text-[11px] leading-relaxed text-stone-100">
                    {mcpSnippet}
                  </pre>
                </div>
              </div>

              {IS_MOCK_MODE && (
                <div className="rounded-xl border border-dashed border-stone-300 bg-card/80 p-4">
                  <div className="text-xs font-semibold text-stone-900">
                    Mock 调试工具（仅开发模式可见）
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    原顶栏调试按钮已收口于此，保持全局顶栏简洁。
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      id="btn-simulate-409"
                      variant="outline"
                      size="sm"
                      onClick={triggerMock409Conflict}
                    >
                      <AlertOctagon className="h-3.5 w-3.5 text-amber-600" />
                      触发 409 冲突弹窗
                    </Button>
                    <Button
                      id="btn-simulate-workflow-error"
                      variant="outline"
                      size="sm"
                      onClick={triggerMockWorkflowFailure}
                    >
                      <ZapOff className="h-3.5 w-3.5 text-red-600" />
                      模拟工作流中断
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <PluginRegistryModal
        open={isPluginModalOpen}
        onClose={() => setIsPluginModalOpen(false)}
      />
    </div>
  )
}
