import { AlertTriangle, RefreshCw, ShieldAlert, UploadCloud, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'

export function OptimisticLockModal() {
  const conflict = useStudioStore((s) => s.optimisticLockConflict)
  const dismiss = useStudioStore((s) => s.dismissConflictModal)
  const resolveRefresh = useStudioStore((s) => s.resolveConflictRefresh)
  const resolveForce = useStudioStore((s) => s.resolveConflictForceOverwrite)

  if (!conflict) return null

  return (
    <div
      id="optimistic-lock-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-409-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4 backdrop-blur-[2px]"
      onClick={dismiss}
    >
      <div
        className="w-full max-w-[600px] overflow-hidden rounded-xl border border-amber-300 bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-amber-200 bg-amber-50/80 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-amber-600 text-white">
              <ShieldAlert className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id="conflict-409-title"
                  className="text-sm font-semibold text-amber-950"
                >
                  章节保存失败：检测到乐观锁版本冲突
                </h2>
                <Badge variant="danger" className="font-mono text-[10px]">
                  HTTP 409 Conflict
                </Badge>
              </div>
              <p className="mt-0.5 text-[11px] text-amber-900/85">
                第 {conflict.chapterNumber} 章《{conflict.chapterTitle}》已被「
                {conflict.serverUpdatedBy}」于 {conflict.serverUpdatedAt} 更新为{' '}
                <code className="font-mono font-semibold">v{conflict.serverVersion}</code>
                （当前编辑基线为 <code className="font-mono">v{conflict.localVersion}</code>）。
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={dismiss}
            className="rounded-md p-1 text-amber-800 hover:bg-amber-100"
            aria-label="关闭弹窗"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body: 对比视图 */}
        <div className="space-y-3 px-5 py-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-background/70 p-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-stone-700">
                  本地未提交版本
                </span>
                <Badge variant="muted" className="font-mono text-[10px]">
                  v{conflict.localVersion}
                </Badge>
              </div>
              <p className="max-h-[140px] overflow-y-auto whitespace-pre-wrap font-serif text-[11.5px] leading-relaxed text-stone-700">
                {conflict.localContent}
              </p>
            </div>

            <div className="rounded-lg border border-teal-300/80 bg-teal-50/40 p-3">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-teal-900">
                  远端最新已保存版本
                </span>
                <Badge variant="teal" className="font-mono text-[10px]">
                  v{conflict.serverVersion} · 最新
                </Badge>
              </div>
              <p className="max-h-[140px] overflow-y-auto whitespace-pre-wrap font-serif text-[11.5px] leading-relaxed text-teal-950">
                {conflict.serverContent}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-md border border-amber-200/80 bg-amber-50/60 px-3 py-2 text-[11px] text-amber-900">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span>
              为避免覆盖协作改动，系统已拒绝本次旧版本写入。建议优先「刷新最新内容」；若确认以本地草稿为准，可选择「强制覆盖保存」（将推进版本至{' '}
              <code className="font-mono font-semibold">v{conflict.serverVersion + 1}</code>
              ）。
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-5 py-3">
          <Button variant="ghost" size="sm" onClick={dismiss}>
            稍后处理
          </Button>
          <div className="flex items-center gap-2">
            <Button
              id="btn-conflict-refresh"
              variant="outline"
              onClick={resolveRefresh}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              刷新最新内容 (v{conflict.serverVersion})
            </Button>
            <Button
              id="btn-conflict-force"
              variant="amber"
              onClick={resolveForce}
            >
              <UploadCloud className="h-3.5 w-3.5" />
              强制覆盖保存 (→ v{conflict.serverVersion + 1})
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
