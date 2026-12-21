import { useState } from 'react'
import {
  ArrowRight,
  CheckCircle2,
  Flame,
  Layers,
  Zap,
} from 'lucide-react'
import {
  generateBlueprint,
  instantiateBookFromKit,
  type BookBlueprint,
  type BranchMode,
} from '@/api/prewriting'
import {
  bindBookTrendProfile,
  createTrendProfileApi,
  type PlatformTarget,
} from '@/api/trendProfile'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { createBookApi, IS_MOCK_MODE } from '@/services/workflowClient'
import { useStudioStore } from '@/store/useStudioStore'
import { cn } from '@/lib/utils'

interface QuickFreeStartPanelProps {
  onQuickStarted?: () => void
}

export function QuickFreeStartPanel({ onQuickStarted }: QuickFreeStartPanelProps) {
  const registerInstantiatedBook = useStudioStore((s) => s.registerInstantiatedBook)
  const showToast = useStudioStore((s) => s.showToast)

  const [title, setTitle] = useState('')
  const [platformTarget, setPlatformTarget] = useState<PlatformTarget>('fanqie')
  const [branchMode, setBranchMode] = useState<BranchMode>('A_gold_first')
  const [genre, setGenre] = useState('都市高武')
  const [pitch, setPitch] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleQuickCreate = async () => {
    const cleanPitch = pitch.trim()
    if (!cleanPitch) {
      showToast('请先输入一句话梗、主角设定或自备大纲/细纲', 'warning')
      return
    }
    const resolvedTitle =
      title.trim() ||
      cleanPitch.replace(/[《》\s，。！？：；、,.!?;:]+/g, '').slice(0, 12) ||
      '未命名新作'
    const resolvedGenre =
      genre.trim() || (platformTarget === 'qidian' ? '玄幻仙侠' : '都市高武')
    const presetKey =
      platformTarget === 'qidian' ? 'qidian_longform_v1' : 'fanqie_gaowu_v1'

    setSubmitting(true)
    try {
      if (!IS_MOCK_MODE) {
        // 零 LLM 纯落库秒建直通：POST /books → POST /trend-profiles → PUT /books/{id}/trend-profile
        const createdBook = await createBookApi({
          title: resolvedTitle,
          genre: resolvedGenre,
          description: cleanPitch,
          author: '',
          target_words: 1000000,
          default_style_preset: 'fierce_action',
          hard_constraints: [],
        })

        let boundProfileId: string | null = null
        let boundProfileVersion: number | null = null
        try {
          const profile = await createTrendProfileApi({
            name: `${resolvedTitle} · ${platformTarget === 'qidian' ? '起点契约' : '番茄契约'}`,
            preset_key: presetKey,
            platform_target: platformTarget,
          })
          const binding = await bindBookTrendProfile(
            createdBook.id,
            createdBook.version,
            profile.profile_id
          )
          boundProfileId = binding.trend_profile_id ?? profile.profile_id
          boundProfileVersion = binding.trend_profile_version ?? profile.version
        } catch (profileErr) {
          showToast(
            `新书已创建，但自动绑定默认契约失败：${
              profileErr instanceof Error ? profileErr.message : '未知错误'
            }`,
            'warning'
          )
        }

        await registerInstantiatedBook({
          bookId: createdBook.id,
          title: createdBook.title,
          branchMode,
          openOutlineAfter: branchMode === 'B_outline_first',
          trendProfileId: boundProfileId,
          trendProfileVersion: boundProfileVersion,
        })
        showToast(`已秒建新书《${createdBook.title}》并进入写作台`, 'success')
        onQuickStarted?.()
        return
      }

      // Mock 模式本地直通
      const genRes = await generateBlueprint({
        mode: 'spark_card',
        payload: {
          title: resolvedTitle,
          genre: resolvedGenre,
          channel: '男频',
          tags: [resolvedGenre, platformTarget === 'qidian' ? '长线蓄势' : '快节奏'],
          logline: cleanPitch,
          synopsis: cleanPitch,
          opening_hook: cleanPitch.slice(0, 180),
          finalize: true,
        },
      })
      const mergedBlueprint: BookBlueprint = {
        ...genRes.blueprint,
        title: resolvedTitle,
        genre: resolvedGenre,
        logline: cleanPitch,
        golden_blurb: cleanPitch,
      }
      const instRes = await instantiateBookFromKit(
        genRes.kit_id,
        {
          branch_mode: branchMode,
          title_override: resolvedTitle,
          platform_target: platformTarget,
        },
        mergedBlueprint
      )
      await registerInstantiatedBook({
        bookId: instRes.book_id,
        title: instRes.title,
        branchMode: instRes.branch_mode,
        blueprint: { ...mergedBlueprint, title: instRes.title },
        openOutlineAfter: instRes.branch_mode === 'B_outline_first',
        trendProfileId: instRes.trend_profile_id ?? null,
        trendProfileVersion: instRes.trend_profile_version ?? null,
      })
      showToast(`已创建新书《${instRes.title}》并进入写作台`, 'success')
      onQuickStarted?.()
    } catch (err) {
      showToast(
        `极速建书失败：${err instanceof Error ? err.message : '请检查后端服务'}`,
        'warning'
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section
      id="quick-free-start-panel"
      className="space-y-4 rounded-xl border border-teal-200/80 bg-card p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-stone-900">
              极速自由开书（10 秒建书开写）
            </h3>
            <Badge variant="teal" className="text-[10px]">
              零 LLM 秒建 · 自动挂载默认契约
            </Badge>
          </div>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            已有明确想法或自备大纲时，直接落库并绑定平台预设契约，1 秒直达三栏写作工作台
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
        <div className="sm:col-span-5">
          <label className="text-[11px] font-medium text-stone-700">
            书名（可选，留空自动从简介截取）
          </label>
          <input
            id="input-quick-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例：暴雨夜我提前看见了规则死局"
            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-1.5 font-serif text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
          />
        </div>
        <div className="sm:col-span-3">
          <label className="text-[11px] font-medium text-stone-700">核心题材</label>
          <input
            id="input-quick-genre"
            type="text"
            value={genre}
            onChange={(e) => setGenre(e.target.value)}
            placeholder="都市高武 / 规则求生"
            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
          />
        </div>
        <div className="sm:col-span-4">
          <label className="text-[11px] font-medium text-stone-700">
            目标平台风向预设（自动绑定 Profile）
          </label>
          <div className="mt-1 grid grid-cols-2 gap-1.5">
            {[
              { id: 'fanqie' as const, label: '番茄留存预设' },
              { id: 'qidian' as const, label: '起点长篇预设' },
            ].map((plat) => (
              <button
                key={plat.id}
                id={`btn-quick-platform-${plat.id}`}
                type="button"
                onClick={() => setPlatformTarget(plat.id)}
                className={cn(
                  'inline-flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors',
                  platformTarget === plat.id
                    ? 'border-teal-600 bg-teal-50 text-teal-900'
                    : 'border-input bg-background text-stone-700 hover:bg-muted'
                )}
              >
                {platformTarget === plat.id && <CheckCircle2 className="h-3.5 w-3.5" />}
                {plat.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div>
        <label className="text-[11px] font-medium text-stone-700">
          一句话梗 / 自备大纲 / 细纲 <span className="text-rose-600">*</span>
        </label>
        <textarea
          id="textarea-quick-pitch"
          rows={5}
          value={pitch}
          onChange={(e) => setPitch(e.target.value)}
          placeholder="粘贴你的核心脑洞、金手指代价、主角人设或第 1–3 章细纲。建书时将自动同步至世界观圣经并写入初始快照。"
          className="mt-1 w-full rounded-md border border-input bg-background p-3 font-serif text-xs leading-relaxed text-stone-800 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium text-stone-700">开书起点：</span>
          <button
            id="btn-quick-branch-a"
            type="button"
            onClick={() => setBranchMode('A_gold_first')}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
              branchMode === 'A_gold_first'
                ? 'border-amber-500 bg-amber-50 text-amber-900'
                : 'border-border bg-background text-stone-600 hover:border-amber-300'
            )}
          >
            <Flame className="h-3 w-3 text-amber-600" />
            A · 黄金三章直写
          </button>
          <button
            id="btn-quick-branch-b"
            type="button"
            onClick={() => setBranchMode('B_outline_first')}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
              branchMode === 'B_outline_first'
                ? 'border-teal-600 bg-teal-50 text-teal-900'
                : 'border-border bg-background text-stone-600 hover:border-teal-300'
            )}
          >
            <Layers className="h-3 w-3 text-teal-700" />
            B · 先展开三级大纲
          </button>
        </div>

        <Button
          id="btn-quick-free-start-submit"
          variant="teal"
          size="lg"
          disabled={submitting || !pitch.trim()}
          onClick={() => void handleQuickCreate()}
        >
          <Zap className="h-4 w-4" />
          {submitting ? '正在秒建新书…' : '立即建书并进入写作台'}
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </section>
  )
}
