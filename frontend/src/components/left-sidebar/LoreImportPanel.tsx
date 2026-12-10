import { useRef } from 'react'
import {
  CheckCircle2,
  FileCode2,
  FileText,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SAMPLE_LORE_IMPORT_FILE } from '@/mocks/mockData'
import { useStudioStore } from '@/store/useStudioStore'
import type { LoreDocument } from '@/types/studio'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

function renderStatusBadge(status: LoreDocument['status'], chunks: number) {
  switch (status) {
    case 'parsing':
      return (
        <Badge variant="muted" className="text-[10px]">
          <Loader2 className="h-2.5 w-2.5 animate-spin" />
          解析文本…
        </Badge>
      )
    case 'segmenting':
      return (
        <Badge variant="amber" className="text-[10px]">
          <Loader2 className="h-2.5 w-2.5 animate-spin" />
          jieba 分词 ({chunks} 块)…
        </Badge>
      )
    case 'embedding':
      return (
        <Badge variant="amber" className="text-[10px]">
          <Loader2 className="h-2.5 w-2.5 animate-spin" />
          BGE-M3 1024d 向量化…
        </Badge>
      )
    case 'indexed':
      return (
        <Badge variant="teal" className="text-[10px]">
          <CheckCircle2 className="h-2.5 w-2.5" />
          {chunks} chunks · 已入库
        </Badge>
      )
  }
}

export function LoreImportPanel() {
  const loreDocuments = useStudioStore((s) => s.loreDocuments)
  const importLoreDocument = useStudioStore((s) => s.importLoreDocument)
  const deleteLoreDocument = useStudioStore((s) => s.deleteLoreDocument)

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : ''
      if (content.trim()) {
        importLoreDocument({ filename: file.name, content })
      }
    }
    reader.readAsText(file, 'utf-8')
    e.target.value = ''
  }

  return (
    <div className="space-y-2.5">
      {/* 上传触发区 */}
      <div className="rounded-lg border border-dashed border-stone-300 bg-background/80 p-3 text-center">
        <input
          ref={fileInputRef}
          id="lore-file-input"
          type="file"
          accept=".txt,.md,text/plain,text/markdown"
          onChange={handleFileChange}
          className="hidden"
        />
        <Upload className="mx-auto h-4 w-4 text-stone-500" />
        <p className="mt-1 text-[11.5px] font-medium text-stone-800">
          导入参考设定资料（.txt / .md）
        </p>
        <p className="mt-0.5 text-[10.5px] text-muted-foreground">
          自动切块 → jieba 分词 → BGE-M3 (1024 维) 写入 lore_chunks
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
          <Button
            id="btn-upload-lore-file"
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-[11px]"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3 w-3" />
            选择本地文件
          </Button>
          <Button
            id="btn-import-sample-lore"
            type="button"
            variant="secondary"
            size="sm"
            className="h-7 text-[11px]"
            onClick={() => importLoreDocument(SAMPLE_LORE_IMPORT_FILE)}
          >
            <Sparkles className="h-3 w-3 text-amber-700" />
            导入示例设定 (.md)
          </Button>
        </div>
      </div>

      {/* 已入库资料列表 */}
      <div className="space-y-2">
        {loreDocuments.map((doc) => (
          <div
            key={doc.id}
            id={`lore-doc-${doc.id}`}
            className="group rounded-lg border border-border/80 bg-background/80 p-2.5"
          >
            <div className="flex items-start justify-between gap-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                {doc.format === 'md' ? (
                  <FileCode2 className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                ) : (
                  <FileText className="h-3.5 w-3.5 shrink-0 text-stone-500" />
                )}
                <span
                  className="truncate text-[11.5px] font-medium text-stone-900"
                  title={doc.filename}
                >
                  {doc.filename}
                </span>
              </div>
              <button
                type="button"
                onClick={() => deleteLoreDocument(doc.id)}
                title="移除该设定资料"
                className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-red-50 hover:text-red-700 group-hover:opacity-100"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1">
              {renderStatusBadge(doc.status, doc.chunkCount)}
              <span className="font-mono text-[10px] text-muted-foreground">
                {formatBytes(doc.sizeBytes)} · {doc.uploadedAt}
              </span>
            </div>

            <p className="mt-1.5 line-clamp-2 text-[10.5px] leading-relaxed text-muted-foreground">
              {doc.preview}
            </p>
          </div>
        ))}

        {loreDocuments.length === 0 && (
          <p className="py-4 text-center text-[11px] text-muted-foreground">
            尚未导入参考设定资料，可上传人物小传、宗门设定或地理考据。
          </p>
        )}
      </div>
    </div>
  )
}
