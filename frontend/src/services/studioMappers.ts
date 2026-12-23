import type {
  BookProject,
  ByokConfig,
  ByokProviderId,
  ChapterItem,
  FactSnapshot,
  HardConstraintRule,
  LoreDocument,
  OpenLoop,
  SnapshotDimensionItem,
  StylePresetId,
  VolumeNode,
  WorldBible,
} from '@/types/studio'
import type {
  BookSummary,
  ByokSettingsResponse,
  ChapterSummary,
  LoreDocumentSummary,
  OpenLoopSummary,
  SnapshotSummary,
} from './workflowClient'

export const DEFAULT_15_DIMENSIONS: SnapshotDimensionItem[] = [
  { key: 'timeline_anchor', label: '01 时间锚点', value: '待记录', group: 'scene' },
  { key: 'current_location', label: '02 当前地点', value: '待记录', group: 'scene' },
  { key: 'scene_atmosphere', label: '03 气候与氛围', value: '待记录', group: 'scene' },
  { key: 'present_characters', label: '04 在场角色', value: '待记录', group: 'scene' },
  { key: 'previous_chapter_cliffhanger', label: '05 上章章末状态', value: '待记录', group: 'scene' },
  { key: 'protagonist_power_tier', label: '06 主角境界实力', value: '待记录', group: 'character' },
  { key: 'protagonist_health_status', label: '07 伤势与体能', value: '状态完好', group: 'character' },
  { key: 'inventory_items', label: '08 核心持有物', value: '待记录', group: 'character' },
  { key: 'resources_assets', label: '09 经济与消耗品', value: '待记录', group: 'character' },
  { key: 'character_relationships', label: '10 关键人际关系', value: '待记录', group: 'character' },
  { key: 'faction_standing', label: '11 阵营与声望', value: '待记录', group: 'world' },
  { key: 'character_mortality', label: '12 角色生死红线', value: '暂无已亡核心角色', group: 'world' },
  { key: 'active_oaths', label: '13 已生效誓言/禁忌', value: '待记录', group: 'world' },
  { key: 'world_rules_active', label: '14 世界观硬规则', value: '遵循世界观圣经硬约束', group: 'world' },
  { key: 'information_asymmetry', label: '15 信息差与秘密', value: '待记录', group: 'world' },
]

function summarizeJsonValue(val: unknown): string {
  if (val == null) return '暂无'
  if (typeof val === 'string') return val.trim() || '暂无'
  if (Array.isArray(val)) {
    if (val.length === 0) return '暂无'
    return val
      .slice(0, 4)
      .map((item) => (typeof item === 'string' ? item : JSON.stringify(item)))
      .join('；')
  }
  if (typeof val === 'object') {
    const entries = Object.entries(val as Record<string, unknown>)
    if (entries.length === 0) return '暂无'
    return entries
      .slice(0, 4)
      .map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
      .join('；')
  }
  return String(val)
}

export function mapSnapshotSummary(
  row: SnapshotSummary | undefined,
  bookId: string,
  workspaceId: string,
  createdBy: string,
  fallbackChapterNum = 1
): FactSnapshot {
  if (!row) {
    return {
      id: `snap_empty_${bookId}`,
      workspace_id: workspaceId,
      created_by: createdBy,
      version: 1,
      chapter_id: `ch_${fallbackChapterNum}`,
      chapter_number: fallbackChapterNum,
      is_dirty: false,
      updated_at: '尚未生成快照',
      dimensions: DEFAULT_15_DIMENSIONS.map((d) => ({ ...d })),
    }
  }

  let dimensions: SnapshotDimensionItem[]
  if (Array.isArray(row.facts)) {
    const byKey = new Map<string, Record<string, unknown>>()
    for (const item of row.facts) {
      if (item && typeof item === 'object' && 'key' in item) {
        byKey.set(String((item as Record<string, unknown>).key), item as Record<string, unknown>)
      }
    }
    dimensions = DEFAULT_15_DIMENSIONS.map((tpl) => {
      const hit = byKey.get(tpl.key)
      return {
        ...tpl,
        value: hit ? String(hit.value ?? tpl.value) : tpl.value,
      }
    })
  } else if (row.facts && typeof row.facts === 'object') {
    const obj = row.facts as Record<string, unknown>
    const asRecord = (v: unknown): Record<string, unknown> | null =>
      v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
    const readNestedStr = (
      dimKey: string,
      entryKey: string,
      prop: string
    ): string | null => {
      const dim = asRecord(obj[dimKey])
      const entry = dim ? asRecord(dim[entryKey]) : null
      const val = entry?.[prop]
      return typeof val === 'string' && val.trim() ? val.trim() : null
    }
    const resolveProtagonist = (): Record<string, unknown> | null => {
      const chars = asRecord(obj.character_states)
      if (!chars) return null
      if (asRecord(chars['主角'])) return asRecord(chars['主角'])
      const entries = Object.values(chars)
        .map((v) => asRecord(v))
        .filter((v): v is Record<string, unknown> => v !== null)
      const hit = entries.find((c) => {
        const blob = `${String(c.realm ?? '')} ${String(c.key_event ?? '')} ${String(c.psychological ?? '')}`
        return /重生|主角|面板|金手指|系统/.test(blob)
      })
      if (hit) return hit
      const awake = entries.find((c) => String(c.psychological ?? '').trim() !== '昏迷')
      return awake ?? entries[0] ?? null
    }
    const prot = resolveProtagonist()

    const mapField = (candidateKeys: string[], fallback: string): string => {
      for (const ck of candidateKeys) {
        if (ck in obj && obj[ck] != null) {
          const text = summarizeJsonValue(obj[ck])
          if (text && text !== '暂无') return text
        }
      }
      return fallback
    }
    const formatTimeline = (): string | null => {
      const tl = obj.timeline
      if (!Array.isArray(tl) || tl.length === 0) return null
      const latest = asRecord(tl[tl.length - 1])
      if (!latest) return null
      const ch = latest.chapter_num != null ? `第${latest.chapter_num}章` : ''
      const period = typeof latest.period === 'string' ? latest.period.trim() : ''
      const elapsed = typeof latest.elapsed === 'string' ? latest.elapsed.trim() : ''
      let eventTxt = typeof latest.event === 'string' ? latest.event.trim() : ''
      // Unwrap accidental legacy nested JSON in display too
      if (eventTxt.startsWith('{')) {
        try {
          const inner = JSON.parse(eventTxt) as Record<string, unknown>
          if (typeof inner.event === 'string') eventTxt = inner.event.trim()
        } catch {
          // keep raw
        }
      }
      const head = [ch, period].filter(Boolean).join(' · ')
      const segments = [head, elapsed ? `历经${elapsed}` : '', eventTxt].filter(Boolean)
      return segments.length > 0 ? segments.join('｜') : null
    }

    const cleanPsychText = (rawPsych: string): string => {
      const s = rawPsych.trim()
      if (!s) return ''
      // Handle Python dict repr or JSON string like {'before': '...', 'after': '...'}
      if (s.startsWith('{') && s.endsWith('}')) {
        const mAfter = s.match(/['"]after['"]\s*:\s*['"]([^'"]+)['"]/)
        const mBefore = s.match(/['"]before['"]\s*:\s*['"]([^'"]+)['"]/)
        if (mAfter && mBefore) return `${mBefore[1]} → ${mAfter[1]}`
        if (mAfter) return mAfter[1]
        if (mBefore) return mBefore[1]
        try {
          const parsed = JSON.parse(s) as Record<string, unknown>
          const b = typeof parsed.before === 'string' ? parsed.before.trim() : ''
          const a = typeof parsed.after === 'string' ? parsed.after.trim() : ''
          if (b && a) return `${b} → ${a}`
          if (a || b) return a || b
        } catch {
          // fall through
        }
        return s.replace(/[{}'"]/g, '').trim()
      }
      return s
    }

    const formatLocationFeatures = (): string | null => {
      const feats = asRecord(obj.location_features)
      if (!feats) return null
      // Prefer structured entries over the legacy serialized "环境氛围" blob containing JSON braces
      const entries = Object.entries(feats).filter(([name]) => name !== '环境氛围')
      if (entries.length > 0) {
        const parts = entries.slice(0, 4).map(([name, val]) => {
          const rec = asRecord(val)
          if (!rec) return name
          const desc = typeof rec.description === 'string' ? rec.description.trim() : ''
          const envArr = Array.isArray(rec.environment)
            ? rec.environment.map((x) => String(x).trim()).filter(Boolean)
            : []
          const envTxt = envArr.length > 0 ? ` [${envArr.slice(0, 3).join('、')}]` : ''
          return desc ? `${name}：${desc}${envTxt}` : `${name}${envTxt}`
        })
        return parts.join('；')
      }
      const legacyDesc = readNestedStr('location_features', '环境氛围', 'description')
      if (!legacyDesc) return null
      if (legacyDesc.includes('{') && legacyDesc.includes('"description"')) {
        const segs = legacyDesc
          .split('；')
          .map((seg) => {
            const idx = seg.indexOf(':')
            if (idx === -1) return seg.trim()
            const place = seg.slice(0, idx).trim()
            const rest = seg.slice(idx + 1).trim()
            if (rest.startsWith('{')) {
              try {
                const parsed = JSON.parse(rest) as Record<string, unknown>
                const d = typeof parsed.description === 'string' ? parsed.description.trim() : ''
                const e = Array.isArray(parsed.environment)
                  ? parsed.environment.map((x) => String(x).trim()).filter(Boolean)
                  : []
                const envTxt = e.length > 0 ? ` [${e.slice(0, 3).join('、')}]` : ''
                return d ? `${place}：${d}${envTxt}` : `${place}${envTxt}`
              } catch {
                return place
              }
            }
            return `${place}：${rest}`
          })
          .filter(Boolean)
        if (segs.length > 0) return segs.slice(0, 4).join('；')
      }
      return legacyDesc
    }

    const formatCharacters = (): string | null => {
      const chars = asRecord(obj.character_states)
      if (!chars) return null
      // Skip corrupted legacy keys that contain JSON fragments
      const entries = Object.entries(chars).filter(
        ([name]) => name.trim() && !name.includes('{') && !name.includes('"') && !name.includes('relations')
      )
      if (entries.length === 0) return null
      const parts = entries.slice(0, 6).map(([name, val]) => {
        const rec = asRecord(val)
        if (!rec) return name
        const realm = typeof rec.realm === 'string' ? rec.realm.trim() : ''
        const psych = typeof rec.psychological === 'string' ? cleanPsychText(rec.psychological) : ''
        const tags = [realm, psych].filter(Boolean)
        const evt = typeof rec.key_event === 'string' ? rec.key_event.trim() : ''
        const label = tags.length > 0 ? `${name}（${tags.join('｜')}）` : name
        return evt && !evt.startsWith('{') ? `${label}：${evt}` : label
      })
      return parts.join('；')
    }

    const extractAfterOnly = (rawVal: unknown): string => {
      if (rawVal == null) return ''
      if (typeof rawVal === 'object' && !Array.isArray(rawVal)) {
        const rec = rawVal as Record<string, unknown>
        const after = typeof rec.after === 'string' ? rec.after.trim() : ''
        const before = typeof rec.before === 'string' ? rec.before.trim() : ''
        return after || before
      }
      const s = String(rawVal).trim()
      if (!s) return ''
      if (s.startsWith('{') && s.endsWith('}')) {
        const mAfter = s.match(/['"]after['"]\s*:\s*['"]([^'"]+)['"]/)
        if (mAfter) return mAfter[1].trim()
        const mBefore = s.match(/['"]before['"]\s*:\s*['"]([^'"]+)['"]/)
        if (mBefore) return mBefore[1].trim()
        try {
          const parsed = JSON.parse(s) as Record<string, unknown>
          const a = typeof parsed.after === 'string' ? parsed.after.trim() : ''
          const b = typeof parsed.before === 'string' ? parsed.before.trim() : ''
          if (a || b) return a || b
        } catch {
          // fall through
        }
        return s.replace(/[{}'"]/g, '').trim()
      }
      return s
    }

    const formatPlotNodes = (): string => {
      const direct = readNestedStr('plot_nodes', 'chapter_end_state', 'summary')
      if (direct && !direct.startsWith('{')) return direct
      const nodes = asRecord(obj.plot_nodes)
      if (!nodes) return '暂无'
      const parts: string[] = []
      for (const [k, v] of Object.entries(nodes)) {
        const rec = asRecord(v)
        if (!rec) continue
        const summary = typeof rec.summary === 'string' ? rec.summary.trim() : ''
        const storyline = typeof rec.storyline === 'string' ? rec.storyline.trim() : ''
        if (!summary && !storyline) continue
        if (/^N\d+/i.test(k) && !summary && !storyline) continue
        const text = summary || storyline
        if (text && !text.startsWith('{')) {
          parts.push(k === 'chapter_end_state' || /^N\d+/i.test(k) ? text : `${k}：${text}`)
        }
      }
      return parts.length > 0 ? parts.slice(0, 3).join('；') : '暂无'
    }

    const formatHealth = (): string => {
      const raw = prot?.psychological
      const cleaned = extractAfterOnly(raw)
      if (cleaned) return cleaned
      const fallback = mapField(['protagonist_health_status', 'injuries', 'health'], '状态完好')
      return extractAfterOnly(fallback) || '状态完好'
    }

    const formatFactions = (): string | null => {
      const facs = asRecord(obj.faction_states)
      if (!facs) return null
      const entries = Object.entries(facs)
      if (entries.length === 0) return null
      const placeholderSet = new Set(['changed', 'active', 'pending', 'open', 'none', 'unknown', ''])
      const parts: string[] = []
      for (const [name, val] of entries) {
        const rec = asRecord(val)
        if (!rec) continue
        const status = typeof rec.status === 'string' ? rec.status.trim() : ''
        const trigger = typeof rec.trigger_event === 'string' ? rec.trigger_event.trim() : ''
        if (name === '阵营与声望' && status && !placeholderSet.has(status.toLowerCase())) {
          parts.push(status)
          continue
        }
        const statusMeaningful = status && !placeholderSet.has(status.toLowerCase())
        const triggerMeaningful = trigger && !placeholderSet.has(trigger.toLowerCase())
        // Filter out bare FAC* placeholder objects whose trigger_event is empty or "changed"
        if (/^FAC\d+/i.test(name) && !triggerMeaningful) continue
        if (!statusMeaningful && !triggerMeaningful) continue
        const detail = [statusMeaningful ? status : '', triggerMeaningful ? trigger : '']
          .filter(Boolean)
          .join('：')
        parts.push(detail ? `${name}（${detail}）` : name)
      }
      return parts.length > 0 ? parts.slice(0, 4).join('；') : null
    }

    const formatOathsAndDeadlines = (): string | null => {
      const placeholderSet = new Set(['active', 'changed', 'pending', 'open', 'none', 'triggered', ''])
      const parts: string[] = []
      const oaths = asRecord(obj.oath_constraints)
      if (oaths) {
        for (const [k, v] of Object.entries(oaths)) {
          const rec = asRecord(v)
          if (!rec) continue
          const cond = typeof rec.conditions === 'string' ? rec.conditions.trim() : ''
          const status = typeof rec.status === 'string' ? rec.status.trim() : 'active'
          // Drop bare ID placeholders like O24（active）：active or O23（active）：changed
          if (!cond || placeholderSet.has(cond.toLowerCase())) continue
          parts.push(k === 'active' ? cond : `${k}（${status}）：${cond}`)
        }
      }
      const deadlines = asRecord(obj.deadline_constraints)
      if (deadlines) {
        for (const [k, v] of Object.entries(deadlines)) {
          const rec = asRecord(v)
          if (!rec) continue
          const status = typeof rec.status === 'string' ? rec.status.trim() : 'active'
          if (status === 'expired' && !rec.overdue) continue
          const due = typeof rec.due_at === 'string' ? rec.due_at.trim() : ''
          const trig = typeof rec.trigger === 'string' ? rec.trigger.trim() : ''
          const dueMeaningful = due && !placeholderSet.has(due.toLowerCase())
          const trigMeaningful = trig && !placeholderSet.has(trig.toLowerCase())
          // Drop bare ID placeholders like D16（active）
          if (!rec.overdue && !dueMeaningful && !trigMeaningful) continue
          const statusTag = rec.overdue ? '已逾期' : dueMeaningful ? due : status
          parts.push(`${k}（${statusTag}${trigMeaningful ? `：${trig}` : ''}）`)
        }
      }
      return parts.length > 0 ? parts.slice(0, 5).join('；') : null
    }

    const formatSecrets = (): string => {
      const secrets = asRecord(obj.secret_states)
      if (!secrets) {
        const fb = mapField(['information_asymmetry', 'secrets', 'clues'], '暂无')
        return fb.startsWith('{') ? '暂无' : fb
      }
      const parts: string[] = []
      for (const [key, val] of Object.entries(secrets)) {
        const rec = asRecord(val)
        if (!rec) continue
        let method = typeof rec.method === 'string' ? rec.method.trim() : ''
        if (method.includes('{') && method.includes('"method"')) {
          const mJson = method.match(/\{[\s\S]*\}/)
          if (mJson) {
            try {
              const inner = JSON.parse(mJson[0]) as Record<string, unknown>
              if (typeof inner.method === 'string' && inner.method.trim()) {
                method = inner.method.trim()
              }
            } catch {
              method = method.replace(/[{}"]/g, '').trim()
            }
          }
        }
        const knownBy = Array.isArray(rec.known_by)
          ? rec.known_by.map((x) => String(x).trim()).filter(Boolean)
          : []
        if (!method && knownBy.length === 0) continue
        const label = key === 'main_secret' || /^S\d+/i.test(key) ? '' : `${key}：`
        const knownTxt = knownBy.length > 0 ? `（已知：${knownBy.join('、')}）` : ''
        parts.push(`${label}${method || '未公开秘密'}${knownTxt}`)
      }
      return parts.length > 0 ? parts.slice(0, 4).join('；') : '暂无'
    }

    const formatLocations = (): string | null => {
      const direct = readNestedStr('location_states', '当前地点', 'status')
      if (direct) return direct
      const locs = asRecord(obj.location_states)
      if (locs) {
        const names = Object.keys(locs)
        if (names.length > 0) {
          return names
            .slice(0, 3)
            .map((k) => {
              const rec = asRecord(locs[k])
              const trig = typeof rec?.trigger_event === 'string' ? rec.trigger_event.trim() : ''
              return trig ? `${k}（${trig}）` : k
            })
            .join('；')
        }
      }
      return null
    }

    const formatItems = (): string | null => {
      const direct = readNestedStr('item_states', '核心持有物', 'status')
      if (direct) return direct
      const items = asRecord(obj.item_states)
      if (!items) return null
      const names = Object.keys(items).filter((k) => k !== '经济与消耗品')
      if (names.length === 0) return null
      return names
        .slice(0, 6)
        .map((k) => {
          const rec = asRecord(items[k])
          const holder = typeof rec?.holder === 'string' ? rec.holder.trim() : ''
          return holder ? `${k}（${holder}）` : k
        })
        .join('、')
    }

    const formatHardConstraints = (): string | null => {
      const rules = obj.world_hard_constraints
      if (Array.isArray(rules) && rules.length > 0) {
        const texts = rules
          .map((r) => (asRecord(r)?.rule ? String(asRecord(r)?.rule).trim() : ''))
          .filter(Boolean)
        if (texts.length > 0) return texts.join('；')
      }
      return null
    }

    dimensions = [
      {
        ...DEFAULT_15_DIMENSIONS[0],
        value:
          formatTimeline() ??
          mapField(['timeline_anchor', 'time', 'timeline'], `第 ${row.chapter_num} 章`),
      },
      {
        ...DEFAULT_15_DIMENSIONS[1],
        value:
          formatLocations() ??
          mapField(['current_location', 'location_states', 'character_locations', 'location', 'locations'], '待记录'),
      },
      {
        ...DEFAULT_15_DIMENSIONS[2],
        value:
          formatLocationFeatures() ??
          mapField(['scene_atmosphere', 'location_features', 'atmosphere', 'mood'], '待记录'),
      },
      {
        ...DEFAULT_15_DIMENSIONS[3],
        value:
          formatCharacters() ??
          mapField(['present_characters', 'character_states', 'characters', 'character_locations'], '待记录'),
      },
      {
        ...DEFAULT_15_DIMENSIONS[4],
        value: formatPlotNodes(),
      },
      {
        ...DEFAULT_15_DIMENSIONS[5],
        value:
          (typeof prot?.realm === 'string' && prot.realm.trim()) ||
          mapField(['protagonist_power_tier', 'power_tiers', 'realm'], '待记录'),
      },
      {
        ...DEFAULT_15_DIMENSIONS[6],
        value: formatHealth(),
      },
      {
        ...DEFAULT_15_DIMENSIONS[7],
        value:
          formatItems() ??
          mapField(['inventory_items', 'item_states', 'items', 'inventory'], '待记录'),
      },
      {
        ...DEFAULT_15_DIMENSIONS[8],
        value:
          readNestedStr('item_states', '经济与消耗品', 'status') ??
          mapField(['resources_assets', 'resources', 'economy'], '待记录'),
      },
      {
        ...DEFAULT_15_DIMENSIONS[9],
        value:
          readNestedStr('conflict_progress', '关键人际关系', 'progress_event') ??
          mapField(['character_relationships', 'relationships', 'relations'], '待记录'),
      },
      {
        ...DEFAULT_15_DIMENSIONS[10],
        value: formatFactions() ?? '暂无',
      },
      {
        ...DEFAULT_15_DIMENSIONS[11],
        value:
          readNestedStr('conflict_progress', '角色生死红线', 'progress_event') ??
          mapField(['character_mortality', 'deceased', 'dead_characters'], '暂无已亡核心角色'),
      },
      {
        ...DEFAULT_15_DIMENSIONS[12],
        value: formatOathsAndDeadlines() ?? '暂无',
      },
      {
        ...DEFAULT_15_DIMENSIONS[13],
        value:
          formatHardConstraints() ??
          mapField(['world_rules_active', 'world_rules', 'rules'], '遵循世界观圣经硬约束'),
      },
      {
        ...DEFAULT_15_DIMENSIONS[14],
        value: formatSecrets(),
      },
    ]
  } else {
    dimensions = DEFAULT_15_DIMENSIONS.map((d) => ({ ...d }))
  }

  return {
    id: row.id,
    workspace_id: row.workspace_id,
    created_by: row.created_by,
    version: row.version,
    chapter_id: `ch_${row.chapter_num}`,
    chapter_number: row.chapter_num,
    is_dirty: row.is_dirty,
    dirty_reason: row.is_dirty
      ? `前序已发布章节发生修改，第 ${row.chapter_num} 章快照已标记 is_dirty=true，请校对并同步。`
      : undefined,
    updated_at: row.updated_at ? row.updated_at.slice(0, 19).replace('T', ' ') : '已同步',
    dimensions,
  }
}

export function mapChaptersToVolumes(
  chapters: ChapterSummary[],
  snapshots: SnapshotSummary[]
): VolumeNode[] {
  const dirtySet = new Set(snapshots.filter((s) => s.is_dirty).map((s) => s.chapter_num))
  const mapped: ChapterItem[] = chapters.map((ch) => ({
    id: ch.id,
    workspace_id: ch.workspace_id,
    created_by: ch.created_by,
    version: ch.version,
    volume_id: 'vol_main',
    number: ch.num,
    title: ch.title || `第${ch.num}章`,
    status: ch.is_published ? 'published' : ch.status === 'draft' ? 'draft' : 'writing',
    word_count: ch.word_count,
    content: ch.content,
    is_dirty: dirtySet.has(ch.num),
    style_dirty: Boolean((ch as ChapterSummary & { style_dirty?: boolean }).style_dirty),
    style_dirty_reason: String(
      (ch as ChapterSummary & { style_dirty_reason?: string }).style_dirty_reason ?? ''
    ),
    applied_profile_version:
      (ch as ChapterSummary & { applied_profile_version?: number | null })
        .applied_profile_version ?? null,
  }))

  return [
    {
      id: 'vol_main',
      title: '正文卷',
      order: 1,
      chapters: mapped,
    },
  ]
}

export function mapOpenLoops(rows: OpenLoopSummary[]): OpenLoop[] {
  return rows.map((r) => {
    const status =
      r.status === 'resolved' || r.status === 'abandoned' || r.status === 'triggered'
        ? r.status
        : 'open'
    return {
      id: r.code || r.id.slice(0, 8),
      uuid: r.id,
      summary: r.description || r.title || r.code,
      planted_chapter: r.opened_chapter ?? 1,
      target_hint: r.title && r.description ? r.title : '待后续章节推进回收',
      status,
      closed_chapter: r.closed_chapter ?? null,
      urgency: status === 'open' ? 'high' : 'low',
      version: r.version,
    }
  })
}

export function mapLoreDocuments(rows: LoreDocumentSummary[]): LoreDocument[] {
  return rows.map((r) => ({
    id: r.id,
    filename: r.filename,
    format: r.format === 'txt' ? 'txt' : 'md',
    sizeBytes: r.size_bytes,
    chunkCount: r.chunk_count,
    status: 'indexed',
    preview: r.preview,
    uploadedAt: r.uploaded_at ? r.uploaded_at.slice(0, 16).replace('T', ' ') : '已入库',
  }))
}

export function mapWorldBible(book: BookSummary): WorldBible {
  const wb = book.world_bible
  const preset = (wb?.defaultStylePreset || 'fierce_action') as StylePresetId
  const hardConstraints: HardConstraintRule[] = (wb?.hardConstraints || []).map((c) => ({
    id: c.id,
    category: (c.category as HardConstraintRule['category']) || '力量体系',
    title: c.title,
    rule: c.rule,
    strictness: c.strictness === 'soft' ? 'soft' : 'hard',
  }))
  return {
    title: wb?.title || book.title,
    genre: wb?.genre || book.genre || '玄幻 · 长篇连载',
    defaultStylePreset: preset,
    targetWords: wb?.targetWords || book.target_words || 1000000,
    synopsis: wb?.synopsis || book.description || '',
    hardConstraints,
    updatedAt: wb?.updatedAt ? wb.updatedAt.slice(0, 19).replace('T', ' ') : '已同步',
  }
}

export function mapBookSummaryToProject(book: BookSummary): BookProject {
  const extended = book as BookSummary & {
    trend_profile_id?: string | null
    trend_profile_version?: number | null
  }
  return {
    id: book.id,
    workspace_id: book.workspace_id,
    created_by: book.created_by,
    version: book.version,
    trend_profile_id: extended.trend_profile_id ?? null,
    trend_profile_version: extended.trend_profile_version ?? null,
    worldBible: mapWorldBible(book),
    volumes: [],
    activeChapterId: '',
    factSnapshot: mapSnapshotSummary(undefined, book.id, book.workspace_id, book.created_by),
    openLoops: [],
    loreDocuments: [],
  }
}

export function mapByokSettings(res: ByokSettingsResponse): ByokConfig {
  const provider: ByokProviderId =
    res.provider === 'deepseek' || res.provider === 'anthropic' ? res.provider : 'openai'
  return {
    provider,
    model: res.model,
    baseUrl: res.base_url,
    maskedKey: res.masked_key ?? null,
    hasKey: res.has_key,
    updatedAt: res.updated_at ? res.updated_at.slice(0, 19).replace('T', ' ') : null,
  }
}
