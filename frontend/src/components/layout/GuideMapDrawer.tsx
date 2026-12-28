import { useEffect } from 'react'
import { ArrowRight, BookMarked, Compass, Cpu, PenSquare, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'

interface GuideMapDrawerProps {
  open: boolean
  onClose: () => void
}

export function GuideMapDrawer({ open, onClose }: GuideMapDrawerProps) {
  const setActiveWorkspaceView = useStudioStore((s) => s.setActiveWorkspaceView)
  const openAssetsTab = useStudioStore((s) => s.openAssetsTab)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const go = (action: () => void) => {
    action()
    onClose()
  }

  return (
    <div
      id="guide-map-drawer-overlay"
      className="fixed inset-0 z-50 flex justify-end bg-stone-950/40 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        id="guide-map-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="墨衡 4 步创作地图"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-[440px] flex-col border-l bg-card shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-muted/30 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-teal-700" />
            <div>
              <h2 className="text-sm font-semibold text-stone-900">
                墨衡 4 步创作地图
              </h2>
              <p className="text-[11px] text-muted-foreground">
                按「配模型 → 攒技法 → 立项开书 → 连载质检」顺流推进
              </p>
            </div>
          </div>
          <Button
            id="btn-close-guide-map"
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="关闭创作地图"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {/* 第 1 步 */}
          <div className="rounded-xl border bg-background/70 p-3.5">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-stone-900 font-mono text-[10.5px] font-semibold text-stone-50">
                1
              </span>
              <Cpu className="h-3.5 w-3.5 text-teal-700" />
              <h3 className="text-xs font-semibold text-stone-900">
                第 1 步：配好三档模型路由（设置 → 模型档位与任务路由）
              </h3>
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-stone-600">
              大纲/卷纲/拆书（outline_plan）、日常初稿/旁路消痕（draft_bulk）、精修/去 AI 味（polish_climax）按任务自动分流；同一聚合中转站可勾选继承默认 URL/Key。
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <Button
                id="btn-guide-go-settings-routing"
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => go(() => setActiveWorkspaceView('settings'))}
              >
                前往设置模型路由
                <ArrowRight className="h-3 w-3" />
              </Button>
            </div>
          </div>

          {/* 第 2 步 */}
          <div className="rounded-xl border bg-background/70 p-3.5">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-stone-900 font-mono text-[10.5px] font-semibold text-stone-50">
                2
              </span>
              <Sparkles className="h-3.5 w-3.5 text-amber-600" />
              <h3 className="text-xs font-semibold text-stone-900">
                第 2 步：资产库拆书 & 沉淀技法（资产库 → 参考库 / Skill 库）
              </h3>
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-stone-600">
              在参考库导入 100 章+ 拆书 ZIP 包，按需勾选 5 类脱敏卡片（文风指纹 / 开篇公式 / 悬念钩子 / 人物框架 / 爽点节拍），一键沉淀为带 #标签 的 Writing Skill；也可在 Skill 库页内直编。
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <Button
                id="btn-guide-go-references"
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => go(() => openAssetsTab('references'))}
              >
                去参考库导拆书包
                <ArrowRight className="h-3 w-3" />
              </Button>
              <Button
                id="btn-guide-go-skills"
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => go(() => openAssetsTab('skills'))}
              >
                去 Skill 库
                <ArrowRight className="h-3 w-3" />
              </Button>
            </div>
          </div>

          {/* 第 3 步 */}
          <div className="rounded-xl border bg-background/70 p-3.5">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-stone-900 font-mono text-[10.5px] font-semibold text-stone-50">
                3
              </span>
              <BookMarked className="h-3.5 w-3.5 text-teal-700" />
              <h3 className="text-xs font-semibold text-stone-900">
                第 3 步：选骨架立项开书（资产库 → 模板库 / 立项）
              </h3>
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-stone-600">
              在模板库点「套用此模板开书」带着实证蓝图进立项，或在「立项 → 进阶工坊」做 ≤30 章单本拆书，微调后一键建书进创作台。
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <Button
                id="btn-guide-go-templates"
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => go(() => openAssetsTab('templates'))}
              >
                去模板库选骨架
                <ArrowRight className="h-3 w-3" />
              </Button>
              <Button
                id="btn-guide-go-prewriting"
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => go(() => setActiveWorkspaceView('prewriting'))}
              >
                去立项建书
                <ArrowRight className="h-3 w-3" />
              </Button>
            </div>
          </div>

          {/* 第 4 步 */}
          <div className="rounded-xl border bg-background/70 p-3.5">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-stone-900 font-mono text-[10.5px] font-semibold text-stone-50">
                4
              </span>
              <PenSquare className="h-3.5 w-3.5 text-amber-600" />
              <h3 className="text-xs font-semibold text-stone-900">
                第 4 步：创作台连载、防漂移与发书质检（作品 → 创作台）
              </h3>
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-stone-600">
              中栏挂全书 3 槽位 Skill，高潮章可用「本章临时 Skill / 本章临时切模型」单次覆盖；右栏 15 维快照支持锁定核心卡、待确认队列审批、完卷归档降噪与版本回滚；发书前用「批量去 AI 味审计」双栏 Diff 改写并导出 TXT。
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <Button
                id="btn-guide-go-studio"
                type="button"
                variant="teal"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => go(() => setActiveWorkspaceView('studio'))}
              >
                前往作品创作台
                <ArrowRight className="h-3 w-3" />
              </Button>
            </div>
          </div>
        </div>

        <div className="shrink-0 border-t bg-muted/20 px-5 py-2.5 text-center text-[11px] text-muted-foreground">
          点击右上角「?」随时重新打开本指引。
        </div>
      </aside>
    </div>
  )
}
