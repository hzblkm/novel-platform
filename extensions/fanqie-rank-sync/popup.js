const statusEl = document.getElementById('status')
const scrapeBtn = document.getElementById('btn-scrape')
const openMohengBtn = document.getElementById('btn-open-moheng')

function setStatus(text, isError = false) {
  statusEl.textContent = text
  statusEl.style.color = isError ? '#b91c1c' : '#0f766e'
}

scrapeBtn.addEventListener('click', async () => {
  setStatus('正在识别当前页面…')
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab || !tab.id || !tab.url || !tab.url.startsWith('https://fanqienovel.com/')) {
      setStatus('请先切换到番茄小说榜单页（fanqienovel.com/rank）', true)
      return
    }
    chrome.tabs.sendMessage(tab.id, { type: 'MOHENG_TRIGGER_SCRAPE' }, (resp) => {
      if (chrome.runtime.lastError) {
        setStatus('请刷新番茄页面后重试（' + chrome.runtime.lastError.message + '）', true)
        return
      }
      if (resp && resp.ok) {
        setStatus(`已推送 ${resp.count} 本到墨衡（${resp.date}）`)
      } else {
        setStatus(resp?.error || '推送失败', true)
      }
    })
  } catch (err) {
    setStatus(err instanceof Error ? err.message : '操作失败', true)
  }
})

openMohengBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: 'http://127.0.0.1:5173' })
})
