const API_BASES = ['http://127.0.0.1:8000', 'http://localhost:8000']
const PENDING_DRAFTS_KEY = 'moheng_pending_drafts'

async function postSnapshot(payload) {
  let lastError = null
  for (const base of API_BASES) {
    try {
      const resp = await fetch(`${base}/api/v1/plugins/rank-snapshots/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) {
        throw new Error(data?.error?.message || data?.detail || `HTTP ${resp.status}`)
      }
      return { ok: true, data, endpoint: `${base}/api/v1/plugins/rank-snapshots/import` }
    } catch (err) {
      lastError = err
    }
  }
  return {
    ok: false,
    error: lastError instanceof Error ? lastError.message : '无法连接本地墨衡后端（8000 端口）',
  }
}

async function pullAndOpenDrafts(draftToken, fallbackTargetUrl) {
  let lastError = null
  for (const base of API_BASES) {
    try {
      const resp = await fetch(`${base}/api/v1/plugins/publisher/payload/${encodeURIComponent(draftToken)}`)
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) {
        throw new Error(data?.error?.message || data?.detail || `HTTP ${resp.status}`)
      }
      await chrome.storage.local.set({
        [PENDING_DRAFTS_KEY]: {
          ...data,
          current_index: 0,
          pulled_at: Date.now(),
        },
      })
      const targetUrl =
        data.target_chapter_url ||
        data.target_url ||
        fallbackTargetUrl ||
        'https://fanqienovel.com/main/writer/'
      const existingTabs = await chrome.tabs.query({ url: `${targetUrl}*` })
      if (existingTabs && existingTabs.length > 0 && existingTabs[0].id) {
        await chrome.tabs.update(existingTabs[0].id, { active: true })
        await chrome.tabs.reload(existingTabs[0].id)
      } else {
        await chrome.tabs.create({ url: targetUrl })
      }
      return {
        ok: true,
        count: data.chapter_count || (data.chapters || []).length,
        targetUrl,
      }
    } catch (err) {
      lastError = err
    }
  }
  return {
    ok: false,
    error: lastError instanceof Error ? lastError.message : '拉取待发草稿失败，请检查墨衡后端（8000）',
  }
}

async function bindChapterUrl(payload) {
  let lastError = null
  for (const base of API_BASES) {
    try {
      const resp = await fetch(`${base}/api/v1/plugins/publisher/bind-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) {
        throw new Error(data?.error?.message || data?.detail || `HTTP ${resp.status}`)
      }
      return { ok: true, data }
    } catch (err) {
      lastError = err
    }
  }
  return {
    ok: false,
    error: lastError instanceof Error ? lastError.message : '绑定写章入口失败',
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) return false

  if (message.type === 'MOHENG_PUSH_RANK_SNAPSHOT') {
    postSnapshot(message.payload)
      .then((result) => sendResponse(result))
      .catch((err) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : '推送失败' })
      )
    return true
  }

  if (message.type === 'MOHENG_PUBLISH_DRAFT' && message.draft_token) {
    pullAndOpenDrafts(message.draft_token, message.target_url)
      .then((result) => sendResponse(result))
      .catch((err) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : '草稿拉取失败' })
      )
    return true
  }

  if (message.type === 'MOHENG_BIND_CHAPTER_URL' && message.payload) {
    bindChapterUrl(message.payload)
      .then((result) => sendResponse(result))
      .catch((err) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : '绑定失败' })
      )
    return true
  }

  return false
})
