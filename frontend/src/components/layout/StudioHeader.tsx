import { useState } from 'react'
import { BookOpen, HelpCircle, Radio } from 'lucide-react'
import { GuideMapDrawer } from './GuideMapDrawer'
import { IS_MOCK_MODE } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

const PRIMARY_NAV_ITEMS: Array<{
  id: 'studio' | 'prewriting' | 'assets' | 'settings'
  domId: string
  label: string
}> = [
  { id: 'studio', domId: 'nav-writing-studio', label: '作品' },
  { id: 'prewriting', domId: 'nav-prewriting-hub', label: '立项' },
  { id: 'assets', domId: 'nav-assets-library', label: '资产库' },
  { id: 'settings', domId: 'nav-settings-hub', label: '设置' },
]

export function StudioHeader() {
  const byokConfig = useStudioStore((s) => s.byokConfig)
  const activeWorkspaceView = useStudioStore((s) => s.activeWorkspaceView)
  const setActiveWorkspaceView = useStudioStore((s) => s.setActiveWorkspaceView)
  const [isGuideOpen, setIsGuideOpen] = useState(false)

  const shortModel = byokConfig.model.split('/').pop() ?? byokConfig.model

  return (
    <header
      id="global-topbar"
      className="flex h-12 shrink-0 items-center justify-between gap-4 border-b bg-card px-4"
    >
      <div className="flex min-w-0 items-center gap-4">
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-stone-900 text-stone-50">
            <BookOpen className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-stone-900">
            墨衡
          </span>
        </div>

        {/* 一级全局导航：永远只保留 4 项名词 */}
        <nav
          aria-label="主导航"
          className="flex shrink-0 items-center gap-1"
        >
          {PRIMARY_NAV_ITEMS.map((item) => {
            const active = activeWorkspaceView === item.id
            return (
              <button
                key={item.id}
                id={item.domId}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveWorkspaceView(item.id)}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'bg-stone-900 text-stone-50 shadow-sm'
                    : 'text-stone-600 hover:bg-muted hover:text-stone-900'
                )}
              >
                {item.label}
              </button>
            )
          })}
        </nav>
      </div>

      {/* 右侧模型状态胶囊 + 低调「? 创作地图」入口 */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          id="btn-topbar-model-status"
          type="button"
          onClick={() => setActiveWorkspaceView('settings')}
          title="点击进入设置 · 模型与密钥配置"
          className={cn(
            'inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors',
            activeWorkspaceView === 'settings'
              ? 'border-stone-800 bg-stone-900 text-stone-50'
              : IS_MOCK_MODE
                ? 'border-teal-300 bg-teal-50/70 text-teal-900 hover:bg-teal-100/80'
                : 'border-border bg-background text-stone-700 hover:bg-muted'
          )}
        >
          <Radio
            className={cn(
              'h-3 w-3',
              activeWorkspaceView === 'settings'
                ? 'text-teal-300'
                : IS_MOCK_MODE
                  ? 'text-teal-700'
                  : 'text-emerald-600'
            )}
          />
          <span className="max-w-[160px] truncate font-mono">{shortModel}</span>
          <span
            className={cn(
              'rounded px-1 py-0.5 font-mono text-[9.5px] leading-none',
              activeWorkspaceView === 'settings'
                ? 'bg-stone-700 text-stone-200'
                : IS_MOCK_MODE
                  ? 'bg-teal-200/70 text-teal-950'
                  : 'bg-emerald-100 text-emerald-900'
            )}
          >
            {IS_MOCK_MODE ? 'MOCK' : 'LIVE'}
          </span>
        </button>

        <button
          id="btn-open-guide-map"
          type="button"
          onClick={() => setIsGuideOpen(true)}
          title="墨衡 4 步创作地图"
          aria-label="打开墨衡 4 步创作地图"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-background text-stone-500 transition-colors hover:bg-muted hover:text-stone-900"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>
      </div>

      <GuideMapDrawer open={isGuideOpen} onClose={() => setIsGuideOpen(false)} />
    </header>
  )
}
