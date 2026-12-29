const DEFAULT_API_BASE = 'http://127.0.0.1:8000'
const FALLBACK_API_BASE = 'http://localhost:8000'

async function postSnapshot(payload) {
  const endpoints = [
    `${DEFAULT_API_BASE}/api/v1/plugins/rank-snapshots/import`,
    `${FALLBACK_API_BASE}/api/v1/plugins/rank-snapshots/import`,
  ]
  let lastError = null

  for (const url of endpoints) {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) {
        const msg = data?.error?.message || data?.detail || `HTTP ${resp.status}`
        throw new Error(msg)
      }
      return { ok: true, data, endpoint: url }
    } catch (err) {
      lastError = err
    }
  }

  return {
    ok: false,
    error: lastError instanceof Error ? lastError.message : '无法连接本地墨衡后端（8000 端口）',
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== 'MOHENG_PUSH_RANK_SNAPSHOT') {
    return false
  }
  postSnapshot(message.payload)
    .then((result) => sendResponse(result))
    .catch((err) =>
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : '推送失败',
      })
    )
  return true
})
