import { useState } from 'react'
import {
  ArrowLeft,
  Compass,
  Plug,
  Radar,
  Sparkles,
} from 'lucide-react'
import {
  generateBlueprint,
  type BlueprintGenerateMode,
  type BookBlueprint,
  type CandidateConcept,
} from '@/api/prewriting'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'
import { IdeationWorkshopTab } from './IdeationWorkshopTab'
import { InstantiateBookModal } from './InstantiateBookModal'
import { MarketRadarTab } from './MarketRadarTab'
import { PluginRegistryModal } from './PluginRegistryModal'

export function PrewritingHubView() {
  const setActiveWorkspaceView = useStudioStore((s) => s.setActiveWorkspaceView)
  const showToast = useStudioStore((s) => s.showToast)

  const [activeTab, setActiveTab] = useState<'radar' | 'workshop'>('radar')
  const [workshopInitialMode, setWorkshopInitialMode] =
    useState<BlueprintGenerateMode>('single_deconstruct')
  const [seedConcept, setSeedConcept] = useState<CandidateConcept | null>(null)
  const [seedKitId, setSeedKitId] = useState<string | null>(null)

  const [isPluginModalOpen, setIsPluginModalOpen] = useState(false)
  const [instantiateState, setInstantiateState] = useState<{
    open: boolean
    kitId: string | null
    blueprint: BookBlueprint | null
  }>({ open: false, kitId: null, blueprint: null })
  const [busyDirectGen, setBusyDirectGen] = useState(false)

  const handleSendConceptToWorkshop = (
    concept: CandidateConcept,
    kitId: string | null
  ) => {
    setSeedConcept(concept)
    setSeedKitId(kitId)
    setWorkshopInitialMode('forge_remix')
    setActiveTab('workshop')
    showToast(`已将脑洞《${concept.title}》带入四模式立项工坊`, 'info')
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
      setInstantiateState({
        open: true,
        kitId: res.kit_id,
        blueprint: res.blueprint,
      })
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
            <Badge variant="teal" className="text-[10px]">
              前置市场分析 & 蓝图孵化
            </Badge>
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
            id="btn-open-plugin-registry"
            variant="outline"
            size="sm"
            onClick={() => setIsPluginModalOpen(true)}
          >
            <Plug className="h-3.5 w-3.5 text-teal-700" />
            插件市场 Manifest
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setActiveWorkspaceView('studio')}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回写作工作台
          </Button>
        </div>
      </div>

      {/* 主滚动画布 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-[1440px]">
          {activeTab === 'radar' ? (
            <MarketRadarTab
              onSendConceptToWorkshop={handleSendConceptToWorkshop}
              onDirectGenerateBlueprint={(concept, kitId) => {
                void handleDirectGenerateBlueprint(concept, kitId)
              }}
            />
          ) : (
            <IdeationWorkshopTab
              initialMode={workshopInitialMode}
              seedConcept={seedConcept}
              seedKitId={seedKitId}
              onOpenInstantiate={(kitId, blueprint) =>
                setInstantiateState({ open: true, kitId, blueprint })
              }
            />
          )}
        </div>
      </div>

      {/* 插件市场弹窗 */}
      <PluginRegistryModal
        open={isPluginModalOpen}
        onClose={() => setIsPluginModalOpen(false)}
      />

      {/* 拍板建书弹窗 */}
      <InstantiateBookModal
        open={instantiateState.open}
        kitId={instantiateState.kitId}
        blueprint={instantiateState.blueprint}
        onClose={() =>
          setInstantiateState((prev) => ({ ...prev, open: false }))
        }
      />
    </div>
  )
}
