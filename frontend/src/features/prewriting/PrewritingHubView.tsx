import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  Database,
  Plug,
  Radar,
  Sparkles,
  X,
} from 'lucide-react'
import {
  generateBlueprint,
  getPrewritingKit,
  listPrewritingKits,
  type BlueprintGenerateExtra,
  type BlueprintGenerateMode,
  type BookBlueprint,
  type CandidateConcept,
  type PrewritingKitSummary,
} from '@/api/prewriting'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'
import { IdeationWorkshopTab } from './IdeationWorkshopTab'
import { MarketRadarTab } from './MarketRadarTab'
import { PluginRegistryModal } from './PluginRegistryModal'

export function PrewritingHubView() {
  const setActiveWorkspaceView = useStudioStore((s) => s.setActiveWorkspaceView)
  const showToast = useStudioStore((s) => s.showToast)

  const [activeTab, setActiveTab] = useState<'radar' | 'workshop'>('radar')
  const [workshopInitialMode, setWorkshopInitialMode] =
    useState<BlueprintGenerateMode | 'quick_free'>('quick_free')
  const [seedConcept, setSeedConcept] = useState<CandidateConcept | null>(null)
  const [seedKitId, setSeedKitId] = useState<string | null>(null)
  const [externalCheckout, setExternalCheckout] = useState<{
    kitId: string
    blueprint: BookBlueprint
    extra?: BlueprintGenerateExtra
  } | null>(null)

  const [isPluginModalOpen, setIsPluginModalOpen] = useState(false)
  const [isPoolDrawerOpen, setIsPoolDrawerOpen] = useState(false)
  const [blueprintKits, setBlueprintKits] = useState<PrewritingKitSummary[]>([])
  const [busyDirectGen, setBusyDirectGen] = useState(false)

  const refreshBlueprintKits = async () => {
    try {
      const rows = await listPrewritingKits()
      setBlueprintKits(rows.filter((r) => r.has_blueprint))
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void refreshBlueprintKits()
  }, [activeTab])

  const handleOpenKitForBook = async (kitId: string) => {
    try {
      const detail = await getPrewritingKit(kitId)
      if (!detail.blueprint) {
        showToast('该档案尚未生成蓝图，请先在工坊中孵化蓝图', 'warning')
        return
      }
      setExternalCheckout({
        kitId: detail.kit_id,
        blueprint: detail.blueprint,
        extra: detail.extra ?? undefined,
      })
      setActiveTab('workshop')
      setIsPoolDrawerOpen(false)
      showToast(`已载入蓝图《${detail.blueprint.title}》，确认后即可一键开书`, 'info')
    } catch (err) {
      showToast(
        `加载蓝图失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    }
  }

  const handleSendConceptToWorkshop = (
    concept: CandidateConcept,
    kitId: string | null
  ) => {
    setSeedConcept(concept)
    setSeedKitId(kitId)
    setWorkshopInitialMode('forge_remix')
    setActiveTab('workshop')
    showToast(`已将脑洞《${concept.title}》带入立项工坊`, 'info')
  }

  const handleDirectGenerateBlueprint = async (
    concept: CandidateConcept,
    kitId: string | null
  ) => {
    if (busyDirectGen) return
    setBusyDirectGen(true)
    try {
      const res = await generateBlueprint({
        mode: 'market_radar',
        kit_id: kitId ?? undefined,
        payload: {
          title: concept.title,
          genre: concept.genre,
          tags: concept.tags,
          logline: concept.logline,
          golden_finger: concept.golden_finger,
          opening_hook: concept.opening_hook,
        },
      })
      setExternalCheckout({
        kitId: res.kit_id,
        blueprint: res.blueprint,
        extra: res.extra,
      })
      setActiveTab('workshop')
      void refreshBlueprintKits()
      showToast(`已生成蓝图《${res.blueprint.title}》，请在下方核对设定并一键建书`, 'success')
    } catch (err) {
      showToast(
        `直推蓝图生成失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setBusyDirectGen(false)
    }
  }

  return (
    <div
      id="prewriting-hub-view"
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background"
    >
      {/* 策划台次级顶栏 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-card/85 px-6 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-teal-700" />
            <span className="text-sm font-semibold text-stone-900">
              独立立项策划台 · Pre-Writing Hub
            </span>
          </div>

          <div className="flex items-center rounded-lg border bg-muted/60 p-0.5">
            <button
              id="tab-prewriting-radar"
              type="button"
              onClick={() => setActiveTab('radar')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors',
                activeTab === 'radar'
                  ? 'bg-card text-stone-900 shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Radar className="h-3.5 w-3.5 text-teal-700" />
              选题雷达
            </button>
            <button
              id="tab-prewriting-workshop"
              type="button"
              onClick={() => setActiveTab('workshop')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors',
                activeTab === 'workshop'
                  ? 'bg-card text-stone-900 shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-600" />
              四模式立项工坊
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            id="btn-open-blueprint-pool-drawer"
            variant="outline"
            size="sm"
            onClick={() => {
              void refreshBlueprintKits()
              setIsPoolDrawerOpen(true)
            }}
          >
            <Database className="h-3.5 w-3.5 text-teal-700" />
            灵感池 / 已成蓝图 ({blueprintKits.length})
          </Button>
          <Button
            id="btn-open-plugin-registry"
            variant="outline"
            size="sm"
            onClick={() => setIsPluginModalOpen(true)}
          >
            <Plug className="h-3.5 w-3.5 text-teal-700" />
            插件市场
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setActiveWorkspaceView('studio')}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回写作台
          </Button>
        </div>
      </div>

      {/* 主滚动画布（双 Tab 保活，切换不丢输入草稿） */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-[1440px]">
          <div className={activeTab === 'radar' ? undefined : 'hidden'}>
            <MarketRadarTab
              onSendConceptToWorkshop={handleSendConceptToWorkshop}
              onDirectGenerateBlueprint={(concept, kitId) => {
                void handleDirectGenerateBlueprint(concept, kitId)
              }}
              onOpenKitForBook={(kitId) => {
                void handleOpenKitForBook(kitId)
              }}
            />
          </div>
          <div className={activeTab === 'workshop' ? undefined : 'hidden'}>
            <IdeationWorkshopTab
              initialMode={workshopInitialMode}
              seedConcept={seedConcept}
              seedKitId={seedKitId}
              externalCheckout={externalCheckout}
            />
          </div>
        </div>
      </div>

      {/* 轻量「灵感池 / 已成蓝图」侧滑抽屉 */}
      {isPoolDrawerOpen && (
        <div
          id="blueprint-pool-drawer"
          className="fixed inset-0 z-50 flex justify-end bg-stone-950/35 backdrop-blur-[1px]"
          onClick={() => setIsPoolDrawerOpen(false)}
        >
          <div
            className="flex h-full w-full max-w-md flex-col border-l bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-teal-700" />
                <span className="text-sm font-semibold text-stone-900">
                  已成蓝图档案 ({blueprintKits.length})
                </span>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setIsPoolDrawerOpen(false)}
                aria-label="关闭灵感池抽屉"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
              {blueprintKits.length === 0 ? (
                <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                  暂无已成蓝图档案。可在「极速自由开书 / 三书熔炉 / 九宫格抽卡 / 市场雷达直推」中生成。
                </div>
              ) : (
                blueprintKits.map((kit) => (
                  <div
                    key={kit.kit_id}
                    className="rounded-xl border bg-background/70 p-3 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-stone-900">
                        {kit.title}
                      </span>
                      <Badge variant="teal" className="shrink-0 text-[9.5px]">
                        已成蓝图
                      </Badge>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10.5px] text-muted-foreground">
                      <span>{kit.source_platform}</span>
                      <span className="font-mono">{kit.captured_at}</span>
                    </div>
                    <div className="mt-2.5 flex justify-end">
                      <Button
                        variant="teal"
                        size="sm"
                        onClick={() => void handleOpenKitForBook(kit.kit_id)}
                      >
                        以此开书
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 插件市场弹窗 */}
      <PluginRegistryModal
        open={isPluginModalOpen}
        onClose={() => setIsPluginModalOpen(false)}
      />
    </div>
  )
}
