import { useState } from 'react'
import { BookMarked, X } from 'lucide-react'
import type { DeconstructAssetCard } from '@/api/prewriting'
import { createTemplateFromKit, type TemplateSourceType } from '@/api/templates'
import type { PlatformTarget } from '@/api/trendProfile'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'

interface SaveTemplateModalProps {
  open: boolean
  kitId: string | null
  defaultName: string
  defaultSubgenre: string
  defaultEvidence: string
  sourceType?: TemplateSourceType
  selectedCards?: DeconstructAssetCard[]
  onClose: () => void
  onSaved?: () => void
}

export function SaveTemplateModal({
  open,
  kitId,
  defaultName,
  defaultSubgenre,
  defaultEvidence,
  sourceType = 'deconstruct_verified',
  selectedCards,
  onClose,
  onSaved,
}: SaveTemplateModalProps) {
  const showToast = useStudioStore((s) => s.showToast)

  const [name, setName] = useState(defaultName)
  const [subgenre, setSubgenre] = useState(defaultSubgenre)
  const [platformTarget, setPlatformTarget] = useState<PlatformTarget>('fanqie')
  const [evidenceSummary, setEvidenceSummary] = useState(defaultEvidence)
  const [submitting, setSubmitting] = useState(false)

  if (!open || !kitId) return null

  const handleSave = async () => {
    if (!name.trim() || !subgenre.trim() || !evidenceSummary.trim()) {
      showToast('模板名称、细分赛道与实证依据摘要均不能为空', 'warning')
      return
    }
    setSubmitting(true)
    try {
      await createTemplateFromKit(kitId, {
        name: name.trim(),
        subgenre: subgenre.trim(),
        platform_target: platformTarget,
        source_type: sourceType,
        evidence_summary: evidenceSummary.trim(),
        default_profile_preset:
          platformTarget === 'qidian' ? 'qidian_longform_v1' : 'fanqie_gaowu_v1',
        selected_cards:
          selectedCards && selectedCards.length > 0 ? selectedCards : undefined,
      })
      showToast(`已将「${name.trim()}」沉淀为实证模板并上架至模板库`, 'success')
      onSaved?.()
      onClose()
    } catch (err) {
      showToast(`沉淀模板失败：${err instanceof Error ? err.message : '未知错误'}`, 'warning')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border bg-card p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2">
            <BookMarked className="h-4 w-4 text-teal-700" />
            <h3 className="text-sm font-semibold text-stone-900">沉淀为我的实证模板</h3>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="关闭弹窗">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label className="text-[11px] font-medium text-stone-700">模板名称</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-medium text-stone-700">细分赛道</label>
              <input
                type="text"
                value={subgenre}
                onChange={(e) => setSubgenre(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-700">目标平台</label>
              <select
                value={platformTarget}
                onChange={(e) => setPlatformTarget(e.target.value as PlatformTarget)}
                className="mt-1 w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
              >
                <option value="fanqie">番茄留存</option>
                <option value="qidian">起点长篇</option>
              </select>
            </div>
          </div>
          <div>
            <label className="text-[11px] font-medium text-stone-700">
              实证依据摘要（必填 · 严禁无出处模板）
            </label>
            <textarea
              rows={3}
              value={evidenceSummary}
              onChange={(e) => setEvidenceSummary(e.target.value)}
              placeholder="例如：基于对标书《XXX》前 3 章拆书提炼，含节奏规范与文风指纹。"
              className="mt-1 w-full rounded-md border border-input bg-background p-2.5 text-xs"
            />
          </div>
        </div>

        <div className="mt-4 flex justify-end gap-2 border-t pt-3">
          <Button variant="outline" size="sm" onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button variant="teal" size="sm" disabled={submitting} onClick={() => void handleSave()}>
            {submitting ? '上架中…' : '确认沉淀并上架模板库'}
          </Button>
        </div>
      </div>
    </div>
  )
}
