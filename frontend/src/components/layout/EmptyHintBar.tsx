import { useState, type ReactNode } from 'react'
import { Lightbulb, X } from 'lucide-react'

const STORAGE_PREFIX = 'moheng_empty_hint_dismissed:'

interface EmptyHintBarProps {
  hintKey: string
  message: string
  actions?: ReactNode
}

export function EmptyHintBar({ hintKey, message, actions }: EmptyHintBarProps) {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(`${STORAGE_PREFIX}${hintKey}`) === '1'
    } catch {
      return false
    }
  })

  if (dismissed) return null

  const handleDismiss = () => {
    setDismissed(true)
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}${hintKey}`, '1')
    } catch {
      // ignore storage quota / privacy errors
    }
  }

  return (
    <div
      id={`empty-hint-${hintKey}`}
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/90 bg-amber-50/70 px-3 py-1.5 text-[11px] text-amber-950"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <Lightbulb className="h-3.5 w-3.5 shrink-0 text-amber-600" />
        <span className="leading-snug">{message}</span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {actions}
        <button
          type="button"
          onClick={handleDismiss}
          title="不再提示"
          aria-label="关闭引导提示"
          className="rounded p-0.5 text-amber-700/70 transition-colors hover:bg-amber-200/60 hover:text-amber-950"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}
