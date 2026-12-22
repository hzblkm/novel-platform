import { useEffect, useRef } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import Placeholder from '@tiptap/extension-placeholder'
import StarterKit from '@tiptap/starter-kit'
import { countChineseWords } from '@/lib/utils'
import {
  registerEditorBridge,
  useStudioStore,
} from '@/store/useStudioStore'
import {
  findTextRangeInDoc,
  getParagraphPosition,
  SidecarHighlightExtension,
  sidecarHighlightPluginKey,
} from './extensions/SidecarHighlightExtension'

function plainTextToHtml(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n').trim()
  if (!normalized) return '<p></p>'
  const paras = normalized
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
  if (paras.length === 0) return '<p></p>'
  return paras
    .map((p) => {
      const escaped = p
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
      return `<p>${escaped}</p>`
    })
    .join('')
}

function formatChapterHeading(num: number, title: string): string {
  const t = (title || '').trim()
  if (!t || t === `第${num}章` || t === `第 ${num} 章`) {
    return `第 ${num} 章`
  }
  const stripped = t.replace(new RegExp(`^第\\s*${num}\\s*章[\\s·:：\\-—]*`), '').trim()
  return stripped ? `第 ${num} 章 · ${stripped}` : `第 ${num} 章`
}

function getParagraphIndexAtPos(doc: import('@tiptap/pm/model').Node, pos: number): number {
  let idx = 0
  let current = 0
  doc.forEach((node, offset) => {
    if (pos >= offset && pos <= offset + node.nodeSize) {
      current = idx
    }
    idx += 1
  })
  return current
}

export function NovelEditor() {
  const activeChapterId = useStudioStore((s) => s.activeChapterId)
  const volumes = useStudioStore((s) => s.volumes)
  const gateWarnings = useStudioStore((s) => s.gateWarnings)
  const deslopDiffs = useStudioStore((s) => s.deslopDiffs)
  const activeIssueId = useStudioStore((s) => s.activeIssueId)
  const isStreamingDraft = useStudioStore((s) => s.isStreamingDraft)
  const setActiveIssueId = useStudioStore((s) => s.setActiveIssueId)
  const updateLiveStats = useStudioStore((s) => s.updateLiveStats)
  const updateChapterContent = useStudioStore((s) => s.updateChapterContent)

  const statsTimerRef = useRef<number | null>(null)
  const activeChapterRef = useRef(activeChapterId)
  activeChapterRef.current = activeChapterId

  const initialChapter = volumes
    .flatMap((v) => v.chapters)
    .find((c) => c.id === activeChapterId)

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        codeBlock: false,
        blockquote: false,
        bulletList: false,
        orderedList: false,
        horizontalRule: false,
      }),
      Placeholder.configure({
        placeholder:
          '在此直接撰写章节正文，或点击底部「生成本章」体验流式细纲 → 人工确认 → 无阻塞流式正文与旁路标黄替换…',
      }),
      SidecarHighlightExtension.configure({
        onIssueClick: (issueId) => {
          setActiveIssueId(issueId)
        },
      }),
    ],
    content: plainTextToHtml(initialChapter?.content ?? ''),
    editorProps: {
      attributes: {
        class: 'font-serif focus:outline-none',
        spellcheck: 'false',
      },
    },
    onSelectionUpdate: ({ editor: ed }) => {
      const pIdx = getParagraphIndexAtPos(ed.state.doc, ed.state.selection.from)
      const wc = countChineseWords(ed.state.doc.textBetween(0, ed.state.doc.content.size, '\n\n'))
      updateLiveStats(wc, pIdx)
    },
    onUpdate: ({ editor: ed, transaction }) => {
      // 流式写入期间使用节流同步字数，避免每 28ms 触发全树重渲染
      const isStreaming = Boolean(transaction.getMeta('isStreamingDelta'))
      if (isStreaming) {
        if (statsTimerRef.current === null) {
          statsTimerRef.current = window.setTimeout(() => {
            statsTimerRef.current = null
            if (!ed.isDestroyed) {
              const plain = ed.state.doc.textBetween(0, ed.state.doc.content.size, '\n\n')
              const pIdx = getParagraphIndexAtPos(ed.state.doc, ed.state.selection.from)
              updateLiveStats(countChineseWords(plain), pIdx)
            }
          }, 160)
        }
        return
      }

      const plain = ed.state.doc.textBetween(0, ed.state.doc.content.size, '\n\n')
      const wc = countChineseWords(plain)
      const pIdx = getParagraphIndexAtPos(ed.state.doc, ed.state.selection.from)
      updateLiveStats(wc, pIdx)
      updateChapterContent(activeChapterRef.current, plain, wc)
    },
  })

  // 将旁路 gate_warning / deslop_diff / activeIssueId 同步至 ProseMirror Decoration 插件
  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    const tr = editor.view.state.tr.setMeta(sidecarHighlightPluginKey, {
      warnings: gateWarnings,
      deslopDiffs,
      activeIssueId,
    })
    tr.setMeta('addToHistory', false)
    editor.view.dispatch(tr)
  }, [editor, gateWarnings, deslopDiffs, activeIssueId])

  // 注册命令式编辑器桥接（流式增量写入 + 一键采纳替换 + 段落滚动）
  useEffect(() => {
    if (!editor) return

    registerEditorBridge({
      resetForStreaming: () => {
        if (editor.isDestroyed) return
        const { state } = editor.view
        const emptyPara = state.schema.nodes.paragraph.create()
        const tr = state.tr.replaceWith(0, state.doc.content.size, emptyPara)
        tr.setMeta('addToHistory', false)
        tr.setMeta('isStreamingDelta', true)
        editor.view.dispatch(tr)
      },

      appendDraftDelta: (delta: string) => {
        if (editor.isDestroyed || !delta) return
        const { view } = editor
        const { state } = view
        const prevSelection = state.selection
        const prevTailPos = Math.max(1, state.doc.content.size - 1)
        const userEditingEarlier =
          view.hasFocus() && prevSelection.from < prevTailPos

        let tr = state.tr
        const normalizedDelta = delta.replace(/\r\n/g, '\n')
        const segments = normalizedDelta.split(/\n+/)

        for (let i = 0; i < segments.length; i++) {
          const seg = segments[i]
          if (i > 0) {
            const lastChild = tr.doc.lastChild
            const lastEmpty = lastChild ? lastChild.textContent.trim().length === 0 : false
            if (!lastEmpty) {
              const splitPos = Math.max(1, tr.doc.content.size - 1)
              tr = tr.split(splitPos)
            }
          }
          if (seg.length > 0) {
            const insertPos = Math.max(1, tr.doc.content.size - 1)
            tr = tr.insertText(seg, insertPos)
          }
        }

        // 零光标跳动核心保障：
        // 1) 若作者正在上方某段落点击或修改，通过 mapping 精准锁定原光标位置
        // 2) 若焦点不在编辑器（如在右侧点击旁路按钮），绝不抢占焦点或强行滚动
        if (userEditingEarlier) {
          tr = tr.setSelection(prevSelection.map(tr.doc, tr.mapping))
        } else if (!view.hasFocus()) {
          tr = tr.setSelection(prevSelection.map(tr.doc, tr.mapping))
        }

        tr.setMeta('addToHistory', false)
        tr.setMeta('isStreamingDelta', true)
        view.dispatch(tr)
      },

      replaceExactText: (
        originalText: string,
        suggestedText: string,
        paragraphHint?: number
      ) => {
        if (editor.isDestroyed) return false
        const { view } = editor
        const { state } = view
        const hit = findTextRangeInDoc(state.doc, originalText, paragraphHint)
        if (!hit) return false

        const prevSelection = state.selection
        let tr = state.tr.insertText(suggestedText, hit.from, hit.to)

        // 若作者光标不在替换区间内，保持原光标不动，避免采纳后光标乱跳
        if (prevSelection.to < hit.from || prevSelection.from > hit.to) {
          tr = tr.setSelection(prevSelection.map(tr.doc, tr.mapping))
        }

        view.dispatch(tr)
        return true
      },

      scrollToParagraph: (paragraphIndex: number, issueId?: string) => {
        if (editor.isDestroyed) return
        const scrollToDom = () => {
          if (issueId) {
            const escaped =
              typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
                ? CSS.escape(issueId)
                : issueId.replace(/"/g, '\\"')
            const inlineEl = editor.view.dom.querySelector(
              `[data-diff-id="${escaped}"], [data-warning-id="${escaped}"]`
            )
            if (inlineEl instanceof HTMLElement) {
              inlineEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
              return
            }
          }
          let resolvedIdx = paragraphIndex
          if (issueId) {
            const st = useStudioStore.getState()
            const diffHit = st.deslopDiffs.find((d) => d.id === issueId)
            const warnHit = st.gateWarnings.find((w) => w.id === issueId)
            const needle = diffHit?.original_text || warnHit?.excerpt || ''
            if (needle) {
              const found = findTextRangeInDoc(
                editor.view.state.doc,
                needle,
                paragraphIndex >= 0 ? paragraphIndex : undefined
              )
              if (found) {
                resolvedIdx = found.paragraphIndex
              }
            }
          }
          if (resolvedIdx < 0) return
          const pos = getParagraphPosition(editor.view.state.doc, resolvedIdx)
          if (pos === null) return
          const dom = editor.view.nodeDOM(pos)
          if (dom instanceof HTMLElement) {
            dom.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }
        }
        window.requestAnimationFrame(scrollToDom)
      },

      loadChapterContent: (plainText: string) => {
        if (editor.isDestroyed) return
        // 流式结束后若编辑器正文与落库文本一致，跳过整篇重写以防抖动
        const currentCompact = editor.state.doc
          .textBetween(0, editor.state.doc.content.size, '\n')
          .replace(/\s+/g, '')
        const incomingCompact = (plainText || '').replace(/\s+/g, '')
        if (currentCompact && currentCompact === incomingCompact) {
          return
        }
        editor.commands.setContent(plainTextToHtml(plainText), false)
      },
    })

    return () => {
      registerEditorBridge(null)
      if (statsTimerRef.current !== null) {
        window.clearTimeout(statsTimerRef.current)
      }
    }
  }, [editor])

  return (
    <div className="relative flex-1 overflow-y-auto bg-paper-surface">
      <div className="mx-auto max-w-[760px] px-8 py-8 sm:px-12">
        {/* 章节标题头 */}
        <div className="mb-6 border-b border-border/70 pb-4">
          <div className="flex items-center justify-between gap-3">
            <h1 className="font-serif text-xl font-semibold tracking-wide text-stone-900">
              {initialChapter
                ? formatChapterHeading(initialChapter.number, initialChapter.title)
                : '未选择章节'}
            </h1>
            {isStreamingDraft && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-medium text-teal-800">
                <span className="streaming-dot h-1.5 w-1.5 rounded-full bg-teal-600" />
                正文流式写入中 · 可随时编辑上方段落或采纳旁路建议
              </span>
            )}
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            提示：流式写入期间可自由在上方段落落光标改字，或点击
            <span className="mx-1 rounded bg-amber-100 px-1 py-0.5 text-amber-900">
              门禁标黄
            </span>
            /
            <span className="mx-1 rounded border-b border-dashed border-teal-700 bg-yellow-100 px-1 py-0.5 text-stone-800">
              去 AI 味虚线高亮
            </span>
            实现无抖动一键替换。
          </p>
        </div>

        {/* TipTap ProseMirror 编辑器正文区域 */}
        <div className="novel-editor-content rounded-lg border border-border/60 bg-paper px-7 py-7 shadow-[0_1px_3px_rgba(28,25,23,0.04)]">
          <EditorContent editor={editor} />
        </div>
      </div>
    </div>
  )
}
