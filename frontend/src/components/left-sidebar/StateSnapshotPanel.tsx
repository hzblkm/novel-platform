import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  Database,
  RefreshCw,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useStudioStore } from '@/store/useStudioStore'
import type { SnapshotDimensionItem } from '@/types/studio'

const GROUP_META: Record<SnapshotDimensionItem['group'], string> = {
  scene: '场景与承接 (01–05)',
  character: '角色与持有物 (06–10)',
  world: '阵营与世界红线 (11–15)',
}

export function StateSnapshotPanel() {
  const factSnapshot = useStudioStore((s) => s.factSnapshot)
  const openLoops = useStudioStore((s) => s.openLoops)
  const reconcileFactSnapshot = useStudioStore((s) => s.reconcileFactSnapshot)

  const groupedDimensions = (['scene', 'character', 'world'] as const).map(
    (group) => ({
      group,
      title: GROUP_META[group],
      items: factSnapshot.dimensions.filter((d) => d.group === group),
    })
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-card">
      {/* 历史改写保护：is_dirty=true 醒目黄色预警横幅 */}
      {factSnapshot.is_dirty && (
        <div
          id="dirty-snapshot-banner"
          role="alert"
          className="mx-3 mt-3 shrink-0 rounded-lg border border-amber-400/90 bg-amber-50 px-3 py-2.5 shadow-sm"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-amber-950">
                  前文已改，需校对快照
                </p>
                <span className="rounded bg-amber-200/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-900">
                  is_dirty=true
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-amber-900/90">
                {factSnapshot.dirty_reason ??
                  '前序已发布章节发生修改，本章 15 维状态快照可能已滞后，请先校对同步。'}
              </p>
              <div className="mt-2 flex items-center justify-between">
                <span className="font-mono text-[10px] text-amber-700">
                  Snapshot v{factSnapshot.version}
                </span>
                <Button
                  id="btn-reconcile-snapshot"
                  variant="amber"
                  size="sm"
                  onClick={reconcileFactSnapshot}
                  className="h-6 px-2 text-[11px]"
                >
                  <RefreshCw className="h-3 w-3" />
                  校对并同步快照
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 15维状态快照 & 未闭合伏笔 Tabs */}
      <Tabs defaultValue="snapshot" className="flex min-h-0 flex-1 flex-col px-3 pt-3">
        <TabsList className="grid w-full shrink-0 grid-cols-2">
          <TabsTrigger value="snapshot" className="text-[11px]">
            <Database className="h-3 w-3" />
            15维状态快照
          </TabsTrigger>
          <TabsTrigger value="loops" className="text-[11px]">
            <Bookmark className="h-3 w-3" />
            未闭合伏笔
            <span className="rounded bg-stone-200/80 px-1 font-mono text-[10px] text-stone-700">
              {openLoops.length}
            </span>
          </TabsTrigger>
        </TabsList>

        <TabsContent
          value="snapshot"
          className="mt-2.5 flex-1 overflow-y-auto pb-4 pr-0.5"
        >
          <div className="mb-2 flex items-center justify-between px-0.5">
            <span className="text-[11px] text-muted-foreground">
              第 {factSnapshot.chapter_number} 章事实锚点
            </span>
            {factSnapshot.is_dirty ? (
              <Badge variant="amber">待校对</Badge>
            ) : (
              <Badge variant="teal">
                <CheckCircle2 className="h-3 w-3" />
                已同步 v{factSnapshot.version}
              </Badge>
            )}
          </div>

          <div className="space-y-3">
            {groupedDimensions.map((section) => (
              <div key={section.group}>
                <div className="mb-1.5 px-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {section.title}
                </div>
                <div className="space-y-1.5">
                  {section.items.map((dim) => (
                    <div
                      key={dim.key}
                      className="rounded-md border border-border/70 bg-background/70 px-2.5 py-2"
                    >
                      <div className="text-[10px] font-medium text-muted-foreground">
                        {dim.label}
                      </div>
                      <div className="mt-0.5 text-[11.5px] leading-snug text-stone-800">
                        {dim.value}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </TabsContent>

        <TabsContent
          value="loops"
          className="mt-2.5 flex-1 overflow-y-auto pb-4 pr-0.5"
        >
          <div className="space-y-2">
            {openLoops.map((loop) => {
              const distance = Math.max(
                1,
                factSnapshot.chapter_number - loop.planted_chapter
              )
              return (
                <div
                  key={loop.id}
                  className="rounded-lg border border-border/80 bg-background/80 p-2.5"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-mono text-[10px] font-semibold text-stone-600">
                      {loop.id}
                    </span>
                    <div className="flex items-center gap-1">
                      <Badge variant="muted" className="font-mono text-[10px]">
                        第{loop.planted_chapter}章埋设 · 跨{distance}章
                      </Badge>
                      {loop.urgency === 'high' && (
                        <Badge variant="amber" className="text-[10px]">
                          本章呼应
                        </Badge>
                      )}
                    </div>
                  </div>
                  <p className="mt-1.5 text-[11.5px] leading-relaxed text-stone-800">
                    {loop.summary}
                  </p>
                  <p className="mt-1.5 border-t border-border/60 pt-1.5 text-[10.5px] text-teal-800">
                    回收提示：{loop.target_hint}
                  </p>
                </div>
              )
            })}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
