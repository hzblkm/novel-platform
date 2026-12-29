import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Download, Puzzle, Upload, X } from 'lucide-react'
import {
  getExtensionZipDownloadUrl,
  importRankSnapshotFile,
  type RankSnapshotSummary,
} from '@/api/rankRadar'
import { Button } from '@/components/ui/button'
import { useStudioStore } from '@/store/useStudioStore'

interface RankSyncInstallModalProps {
  isOpen: boolean
  onClose: () => void
  onImported?: (snapshot: RankSnapshotSummary) => void
  mode?: 'rank' | 'publisher'
}

const EXTENSION_REL_PATH = 'extensions/fanqie-rank-sync'

export function RankSyncInstallModal({
  isOpen,
  onClose,
  onImported,
  mode = 'rank',
}: RankSyncInstallModalProps) {
  const showToast = useStudioStore((s) => s.showToast)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [copied, setCopied] = useState(false)
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(EXTENSION_REL_PATH)
      setCopied(true)
      showToast(`已复制扩展目录路径：${EXTENSION_REL_PATH}`, 'success')
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      showToast(`请手动复制路径：${EXTENSION_REL_PATH}`, 'info')
    }
  }

  const handleDownloadZip = () => {
    const url = getExtensionZipDownloadUrl()
    const a = document.createElement('a')
    a.href = url
    a.download = 'fanqie-rank-sync.zip'
    document.body.appendChild(a)
    a.click()
    a.remove()
    showToast('已开始下载 fanqie-rank-sync.zip', 'success')
  }

  const handleUploadSnapshot = async (file: File) => {
    setUploading(true)
    try {
      const summary = await importRankSnapshotFile(file)
      showToast(
        `已导入榜单快照 ${summary.snapshot_date}（共 ${summary.total_count} 本）`,
        'success'
      )
      onImported?.(summary)
      onClose()
    } catch (err) {
      showToast(
        `导入快照失败：${err instanceof Error ? err.message : '未知错误'}`,
        'warning'
      )
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  return (
    <div
      id="rank-sync-install-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="w-full max-w-lg rounded-xl border bg-card p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700 ring-1 ring-teal-200">
              <Puzzle className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-stone-900">
                {mode === 'publisher'
                  ? '安装 / 升级「墨衡创作助手 v1.1.0」扩展'
                  : '安装「墨衡 · 番茄榜单采集助手」扩展'}
              </h3>
              <p className="text-[11px] text-muted-foreground">
                {mode === 'publisher'
                  ? '推送草稿箱需 v1.1.0 双能力扩展（仅填充标题与正文，绝不自动点击发布）'
                  : '本地 MV3 扩展，在浏览器端一键采集并直推 127.0.0.1:8000，无跨域问题'}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="关闭弹窗"
            onClick={onClose}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            id="btn-download-rank-extension"
            type="button"
            variant="teal"
            size="sm"
            onClick={handleDownloadZip}
          >
            <Download className="h-3.5 w-3.5" />
            一键下载扩展压缩包
          </Button>
          <Button
            id="btn-copy-extension-path"
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleCopyPath()}
          >
            {copied ? <Check className="h-3.5 w-3.5 text-teal-700" /> : <Copy className="h-3.5 w-3.5" />}
            复制扩展目录：{EXTENSION_REL_PATH}
          </Button>
        </div>

        <ol className="mt-4 space-y-2 rounded-lg border bg-muted/40 p-3.5 text-xs leading-relaxed text-stone-700">
          <li>
            <strong className="text-stone-900">第 1 步：</strong>
            打开 Chrome / Edge 地址栏输入{' '}
            <code className="rounded bg-card px-1 py-0.5 font-mono text-[11px] ring-1 ring-border">
              chrome://extensions
            </code>
            ，开启右上角「<strong>开发者模式</strong>」。
          </li>
          <li>
            <strong className="text-stone-900">第 2 步：</strong>
            点击「<strong>加载已解压的扩展程序</strong>」，选择仓库目录{' '}
            <code className="rounded bg-card px-1 py-0.5 font-mono text-[11px] ring-1 ring-border">
              {EXTENSION_REL_PATH}
            </code>
            （或刚下载并解压后的文件夹）。
          </li>
          <li>
            <strong className="text-stone-900">第 3 步：</strong>
            回到本页刷新，按钮会自动切为绿色「<strong>插件就绪</strong>」态，点击即可打开番茄榜单页一键推送。
          </li>
        </ol>

        {mode === 'rank' && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <div className="text-[11px] text-muted-foreground">
              暂时不想装插件？也可以直接上传本地榜单 JSON 快照：
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                id="input-upload-rank-snapshot"
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void handleUploadSnapshot(file)
                }}
              />
              <Button
                id="btn-upload-rank-snapshot"
                type="button"
                variant="outline"
                size="sm"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                {uploading ? '导入中…' : '上传本地 JSON 快照'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
