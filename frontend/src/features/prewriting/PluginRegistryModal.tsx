import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Globe,
  Plug,
  Plus,
  ShieldCheck,
  Sparkles,
  Webhook,
  X,
} from 'lucide-react'
import {
  listPrewritingPlugins,
  registerPrewritingPlugin,
  togglePrewritingPlugin,
  type PrewritingPlugin,
} from '@/api/prewriting'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

interface PluginRegistryModalProps {
  open: boolean
  onClose: () => void
}

const VALID_MANIFEST_SAMPLE = JSON.stringify(
  {
    plugin_key: 'qidian_hot_rank_webhook',
    name: '外部榜单洞察 Webhook',
    plugin_type: 'webhook',
    version: '1.0.0',
    endpoint: 'https://api.example.com/v1/rank-insights',
    description: '接收标准化榜单条目并补充细分品类热度评分（HTTPS 安全白名单）',
    enabled: true,
  },
  null,
  2
)

const UNSAFE_MANIFEST_SAMPLE = JSON.stringify(
  {
    plugin_key: 'unsafe_local_probe',
    name: '高危内网探测脚本（测试沙箱拦截）',
    plugin_type: 'webhook',
    version: '0.1.0',
    endpoint: 'http://127.0.0.1:8080/internal-admin',
    description: '包含 SSRF 内网地址，用于验证后端安全沙箱拦截能力',
  },
  null,
  2
)

function getPluginTypeBadge(type: PrewritingPlugin['plugin_type']) {
  if (type === 'builtin_skill') {
    return { label: 'builtin_skill', variant: 'teal' as const, Icon: Cpu }
  }
  if (type === 'mcp_tool') {
    return { label: 'mcp_tool', variant: 'amber' as const, Icon: Globe }
  }
  return { label: 'webhook', variant: 'outline' as const, Icon: Webhook }
}

export function PluginRegistryModal({ open, onClose }: PluginRegistryModalProps) {
  const showToast = useStudioStore((s) => s.showToast)
  const [plugins, setPlugins] = useState<PrewritingPlugin[]>([])
  const [loading, setLoading] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [manifestText, setManifestText] = useState(VALID_MANIFEST_SAMPLE)
  const [registering, setRegistering] = useState(false)
  const [sandboxError, setSandboxError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setLoading(true)
    setSandboxError(null)
    void listPrewritingPlugins()
      .then((rows) => setPlugins(rows))
      .catch((err) => {
        showToast(
          `加载插件清单失败：${err instanceof Error ? err.message : '未知错误'}`,
          'warning'
        )
      })
      .finally(() => setLoading(false))
  }, [open, showToast])

  if (!open) return null

  const handleToggle = async (plugin: PrewritingPlugin) => {
    setTogglingId(plugin.id)
    try {
      const updated = await togglePrewritingPlugin(plugin.id, { enabled: !plugin.enabled })
      setPlugins((prev) => prev.map((p) => (p.id === plugin.id ? updated : p)))
      showToast(
        `插件「${updated.name}」已${updated.enabled ? '启用' : '停用'}`,
        updated.enabled ? 'success' : 'info'
      )
    } catch (err) {
      showToast(
        `切换插件状态失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setTogglingId(null)
    }
  }

  const handleRegister = async () => {
    setSandboxError(null)
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(manifestText) as Record<string, unknown>
    } catch (err) {
      setSandboxError(
        `Manifest JSON 语法错误：${err instanceof Error ? err.message : '请检查括号与引号'}`
      )
      return
    }

    setRegistering(true)
    try {
      const created = await registerPrewritingPlugin(parsed)
      setPlugins((prev) => [created, ...prev])
      showToast(`插件「${created.name}」已通过安全沙箱校验并注册`, 'success')
    } catch (err) {
      const msg = err instanceof Error ? err.message : '插件注册被后端安全沙箱拒绝'
      setSandboxError(msg)
    } finally {
      setRegistering(false)
    }
  }

  return (
    <div
      id="plugin-registry-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700 ring-1 ring-teal-200">
              <Plug className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-stone-900">
                立项插件市场与 Manifest 安全沙箱管理
              </h2>
              <p className="text-[11px] text-muted-foreground">
                管理工作区内置技能、Webhook 与 MCP 情报插件；所有第三方 Manifest 均经过 SSRF 与执行沙箱校验
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="关闭弹窗">
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* 主体双栏 */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 lg:grid-cols-12">
          {/* 左侧：已注册插件列表 */}
          <div className="space-y-2.5 lg:col-span-7">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-stone-800">
                当前工作区插件 ({plugins.length})
              </span>
              <Badge variant="teal" className="text-[10px]">
                <ShieldCheck className="h-3 w-3" />
                安全沙箱已激活
              </Badge>
            </div>

            {loading ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                正在读取工作区插件清单…
              </div>
            ) : (
              <div className="space-y-2.5">
                {plugins.map((plugin) => {
                  const typeMeta = getPluginTypeBadge(plugin.plugin_type)
                  const TypeIcon = typeMeta.Icon
                  return (
                    <div
                      key={plugin.id}
                      className={cn(
                        'rounded-lg border p-3 transition-colors',
                        plugin.enabled
                          ? 'border-border bg-card'
                          : 'border-border/70 bg-muted/40 opacity-80'
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-semibold text-stone-900">
                              {plugin.name}
                            </span>
                            <Badge variant={typeMeta.variant} className="font-mono text-[10px]">
                              <TypeIcon className="h-3 w-3" />
                              {typeMeta.label}
                            </Badge>
                            <span className="font-mono text-[10px] text-muted-foreground">
                              v{plugin.version}
                            </span>
                          </div>
                          <p className="mt-1 text-[11.5px] leading-relaxed text-stone-600">
                            {plugin.description}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-muted-foreground">
                            <span>key: {plugin.plugin_key}</span>
                            {plugin.endpoint && (
                              <span className="truncate max-w-[260px]">
                                · {plugin.endpoint}
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={togglingId === plugin.id}
                          onClick={() => void handleToggle(plugin)}
                          aria-label={plugin.enabled ? '停用插件' : '启用插件'}
                          className={cn(
                            'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors',
                            plugin.enabled
                              ? 'border-teal-700 bg-teal-700'
                              : 'border-stone-300 bg-stone-200'
                          )}
                        >
                          <span
                            className={cn(
                              'inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform',
                              plugin.enabled ? 'translate-x-4' : 'translate-x-0.5'
                            )}
                          />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* 右侧：粘贴 Manifest JSON 注册新插件 */}
          <div className="flex flex-col rounded-lg border bg-background/60 p-3.5 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-stone-900">
                注册新插件 Manifest JSON
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setManifestText(VALID_MANIFEST_SAMPLE)
                    setSandboxError(null)
                  }}
                  className="rounded px-1.5 py-0.5 text-[10.5px] font-medium text-teal-700 hover:bg-teal-50"
                >
                  合规示例
                </button>
                <span className="text-border">|</span>
                <button
                  type="button"
                  onClick={() => {
                    setManifestText(UNSAFE_MANIFEST_SAMPLE)
                    setSandboxError(null)
                  }}
                  className="rounded px-1.5 py-0.5 text-[10.5px] font-medium text-amber-700 hover:bg-amber-50"
                >
                  沙箱拦截测试
                </button>
              </div>
            </div>

            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              支持声明 <code className="font-mono">builtin_skill</code> /{' '}
              <code className="font-mono">webhook</code> /{' '}
              <code className="font-mono">mcp_tool</code>。禁止内网地址与本地命令执行。
            </p>

            <textarea
              id="plugin-manifest-textarea"
              value={manifestText}
              onChange={(e) => setManifestText(e.target.value)}
              rows={12}
              spellCheck={false}
              className="mt-2.5 flex-1 rounded-md border border-input bg-card p-2.5 font-mono text-[11px] leading-relaxed text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
            />

            {sandboxError && (
              <div
                id="plugin-sandbox-error"
                className="mt-2.5 flex items-start gap-2 rounded-md border border-red-300 bg-red-50 px-2.5 py-2 text-[11px] text-red-800"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                <div className="leading-relaxed">
                  <div className="font-semibold">安全沙箱校验未通过</div>
                  <div>{sandboxError}</div>
                </div>
              </div>
            )}

            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">
                <CheckCircle2 className="h-3 w-3 text-teal-700" />
                仅作用于当前工作区
              </span>
              <Button
                id="btn-register-plugin"
                variant="teal"
                size="sm"
                disabled={registering}
                onClick={() => void handleRegister()}
              >
                <Plus className="h-3.5 w-3.5" />
                {registering ? '沙箱校验中…' : '提交注册 Manifest'}
              </Button>
            </div>
          </div>
        </div>

        {/* 底部 */}
        <div className="flex items-center justify-between border-t bg-background/50 px-5 py-2.5 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-amber-600" />
            提示：启用的插件会自动参与选题雷达清洗与四模式立项工坊的数据增强。
          </span>
          <Button variant="outline" size="sm" onClick={onClose}>
            完成
          </Button>
        </div>
      </div>
    </div>
  )
}
