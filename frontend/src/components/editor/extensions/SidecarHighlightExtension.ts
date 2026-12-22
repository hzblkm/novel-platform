import { Extension } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { DeslopDiff, GateWarning } from '@/types/studio'

export interface SidecarHighlightState {
  warnings: GateWarning[]
  deslopDiffs: DeslopDiff[]
  activeIssueId: string | null
  decorations: DecorationSet
}

export interface SidecarHighlightMeta {
  warnings: GateWarning[]
  deslopDiffs: DeslopDiff[]
  activeIssueId: string | null
}

export const sidecarHighlightPluginKey = new PluginKey<SidecarHighlightState>(
  'sidecarHighlight'
)

interface ParagraphSlot {
  index: number
  pos: number
  node: ProseMirrorNode
  text: string
}

function getParagraphSlots(doc: ProseMirrorNode): ParagraphSlot[] {
  const slots: ParagraphSlot[] = []
  let idx = 0
  doc.forEach((node, offset) => {
    slots.push({
      index: idx,
      pos: offset,
      node,
      text: node.textContent,
    })
    idx += 1
  })
  return slots
}

/**
 * 在指定段落节点内精确映射纯文本子串的 ProseMirror [from, to] 坐标
 */
function findRangeInParagraph(
  slot: ParagraphSlot,
  needle: string
): { from: number; to: number } | null {
  const cleaned = needle.trim()
  if (!cleaned) return null
  let matchIdx = slot.text.indexOf(cleaned)
  let matchLen = cleaned.length

  // Fallback 1: normalize whitespace between slot text and needle
  if (matchIdx === -1) {
    const compactNeedle = cleaned.replace(/\s+/g, '')
    if (compactNeedle.length >= 2) {
      const charMap: number[] = []
      let compactSlot = ''
      for (let i = 0; i < slot.text.length; i++) {
        if (!/\s/.test(slot.text[i])) {
          charMap.push(i)
          compactSlot += slot.text[i]
        }
      }
      const cIdx = compactSlot.indexOf(compactNeedle)
      if (cIdx !== -1) {
        const origStart = charMap[cIdx]
        const origEnd = charMap[cIdx + compactNeedle.length - 1] + 1
        matchIdx = origStart
        matchLen = origEnd - origStart
      }
    }
  }

  // Fallback 2: if snippet had surrounding context that crossed sentence/line boundary, try core sub-clause
  if (matchIdx === -1 && cleaned.length >= 8) {
    const parts = cleaned
      .split(/\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 4)
      .sort((a, b) => b.length - a.length)
    for (const part of parts) {
      const idx = slot.text.indexOf(part)
      if (idx !== -1) {
        matchIdx = idx
        matchLen = part.length
        break
      }
    }
  }

  if (matchIdx === -1) return null

  const targetStart = matchIdx
  const targetEnd = matchIdx + matchLen
  let accumulated = 0
  let pmFrom: number | null = null
  let pmTo: number | null = null

  slot.node.descendants((child, childOffset) => {
    if (!child.isText || !child.text) return
    const textStart = accumulated
    const textEnd = accumulated + child.text.length

    if (pmFrom === null && targetStart >= textStart && targetStart < textEnd) {
      pmFrom = slot.pos + 1 + childOffset + (targetStart - textStart)
    }
    if (pmTo === null && targetEnd > textStart && targetEnd <= textEnd) {
      pmTo = slot.pos + 1 + childOffset + (targetEnd - textStart)
    }
    accumulated = textEnd
  })

  if (pmFrom !== null && pmTo !== null && pmTo > pmFrom) {
    return { from: pmFrom, to: pmTo }
  }
  return null
}

/**
 * 在实时 ProseMirror 文档中定位指定文本：
 * 优先查找 paragraphHint 段落，若用户曾增删段落导致偏移，则自动回退扫描全篇，确保高亮与一键替换永不失效。
 */
export function findTextRangeInDoc(
  doc: ProseMirrorNode,
  needle: string,
  paragraphHint?: number
): { from: number; to: number; paragraphIndex: number } | null {
  if (!needle) return null
  const slots = getParagraphSlots(doc)

  if (
    typeof paragraphHint === 'number' &&
    paragraphHint >= 0 &&
    paragraphHint < slots.length
  ) {
    const hinted = findRangeInParagraph(slots[paragraphHint], needle)
    if (hinted) {
      return { ...hinted, paragraphIndex: paragraphHint }
    }
  }

  for (const slot of slots) {
    if (slot.index === paragraphHint) continue
    const found = findRangeInParagraph(slot, needle)
    if (found) {
      return { ...found, paragraphIndex: slot.index }
    }
  }

  return null
}

export function getParagraphPosition(
  doc: ProseMirrorNode,
  paragraphIndex: number
): number | null {
  const slots = getParagraphSlots(doc)
  if (paragraphIndex >= 0 && paragraphIndex < slots.length) {
    return slots[paragraphIndex].pos
  }
  return null
}

function buildDecorations(
  doc: ProseMirrorNode,
  warnings: GateWarning[],
  deslopDiffs: DeslopDiff[],
  activeIssueId: string | null
): DecorationSet {
  const decorations: Decoration[] = []
  const slots = getParagraphSlots(doc)

  // 1. gate_warning：段落级黄色预警 + 精确句段内联标黄（章节级 paragraph_index < 0 不误标第 1 段）
  for (const warning of warnings) {
    if (warning.status !== 'pending') continue
    const isActive = activeIssueId === warning.id

    const excerptHit = warning.excerpt.trim()
      ? findTextRangeInDoc(doc, warning.excerpt, warning.paragraph_index >= 0 ? warning.paragraph_index : undefined)
      : null

    let targetSlot =
      warning.paragraph_index >= 0 ? slots[warning.paragraph_index] : undefined

    if (excerptHit) {
      targetSlot = slots[excerptHit.paragraphIndex]
      decorations.push(
        Decoration.inline(excerptHit.from, excerptHit.to, {
          class: isActive ? 'pm-gate-inline pm-issue-active' : 'pm-gate-inline',
          'data-warning-id': warning.id,
          title: `门禁预警：${warning.title}`,
        })
      )
    }

    if (targetSlot) {
      decorations.push(
        Decoration.node(
          targetSlot.pos,
          targetSlot.pos + targetSlot.node.nodeSize,
          {
            class: isActive
              ? 'pm-gate-warning pm-issue-active'
              : 'pm-gate-warning',
            'data-warning-id': warning.id,
          }
        )
      )
    }
  }

  // 2. deslop_diff：精确原文标黄虚线，点击定位右侧卡片并支持一键采纳替换
  for (const diff of deslopDiffs) {
    if (diff.status !== 'pending') continue
    const hit = findTextRangeInDoc(doc, diff.original_text, diff.paragraph_index)
    if (!hit) continue
    const isActive = activeIssueId === diff.id
    decorations.push(
      Decoration.inline(hit.from, hit.to, {
        class: isActive
          ? 'pm-deslop-highlight pm-issue-active'
          : 'pm-deslop-highlight',
        'data-diff-id': diff.id,
        title: `去 AI 味建议（${diff.slop_type}）：点击定位并可一键采纳替换`,
      })
    )
  }

  return DecorationSet.create(doc, decorations)
}

export interface SidecarHighlightOptions {
  onIssueClick?: (issueId: string) => void
}

export const SidecarHighlightExtension = Extension.create<SidecarHighlightOptions>({
  name: 'sidecarHighlight',

  addOptions() {
    return {
      onIssueClick: undefined,
    }
  },

  addProseMirrorPlugins() {
    const onIssueClick = this.options.onIssueClick

    return [
      new Plugin<SidecarHighlightState>({
        key: sidecarHighlightPluginKey,
        state: {
          init: () => ({
            warnings: [],
            deslopDiffs: [],
            activeIssueId: null,
            decorations: DecorationSet.empty,
          }),
          apply: (tr, prev) => {
            const meta = tr.getMeta(sidecarHighlightPluginKey) as
              | SidecarHighlightMeta
              | undefined

            if (meta) {
              return {
                warnings: meta.warnings,
                deslopDiffs: meta.deslopDiffs,
                activeIssueId: meta.activeIssueId,
                decorations: buildDecorations(
                  tr.doc,
                  meta.warnings,
                  meta.deslopDiffs,
                  meta.activeIssueId
                ),
              }
            }

            if (tr.docChanged) {
              // 关键性能优化：draft_delta 持续在文末流式写入时，仅 O(k) map 既有 Decoration，
              // 严禁每来 3 个字就全篇重建 DecorationSet，确保流式写入与编辑零卡顿
              if (tr.getMeta('isStreamingDelta')) {
                return {
                  ...prev,
                  decorations: prev.decorations.map(tr.mapping, tr.doc),
                }
              }

              return {
                ...prev,
                decorations: buildDecorations(
                  tr.doc,
                  prev.warnings,
                  prev.deslopDiffs,
                  prev.activeIssueId
                ),
              }
            }

            return prev
          },
        },
        props: {
          decorations(state) {
            return sidecarHighlightPluginKey.getState(state)?.decorations ?? DecorationSet.empty
          },
          handleClick(_view, _pos, event) {
            const target = event.target as HTMLElement | null
            if (!target) return false
            const diffEl = target.closest('[data-diff-id]') as HTMLElement | null
            if (diffEl?.dataset.diffId) {
              onIssueClick?.(diffEl.dataset.diffId)
              return false
            }
            const warnEl = target.closest('[data-warning-id]') as HTMLElement | null
            if (warnEl?.dataset.warningId) {
              onIssueClick?.(warnEl.dataset.warningId)
              return false
            }
            return false
          },
        },
      }),
    ]
  },
})
