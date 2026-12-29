(() => {
  const BANNER_ID = 'moheng-rank-sync-banner'
  const MOHENG_URL = 'http://127.0.0.1:5173'

  function shouldShowBanner() {
    const hash = window.location.hash || ''
    const path = window.location.pathname || ''
    return hash.includes('moheng_sync=1') || path.includes('/rank')
  }

  function cleanText(el) {
    return (el?.textContent || '').replace(/\s+/g, ' ').trim()
  }

  function parseReadingText(raw) {
    const m = (raw || '').match(/(\d+(?:\.\d+)?\s*[亿万wWkK]?\s*(?:在读|热度)?)/)
    return m ? m[1].replace(/\s+/g, '') : ''
  }

  function detectCategoryFromPage() {
    const active = document.querySelector(
      '.rank-tab-item.active, .category-item.active, [class*="tab"][class*="active"]'
    )
    const text = cleanText(active)
    if (text && text.length <= 20) return text
    return '未分类'
  }

  function detectChannel() {
    const url = window.location.href
    const path = window.location.pathname
    if (url.includes('girl') || path.includes('girl') || document.title.includes('女频')) {
      return 'female_new'
    }
    return 'male_new'
  }

  function scrapeRankItems() {
    const selectors = [
      '.rank-book-item',
      '.muye-rank-book-item',
      '[class*="rank-book-item"]',
      '[class*="book-item"]',
      'a[href*="/page/"]',
    ]

    let nodes = []
    for (const sel of selectors) {
      const found = Array.from(document.querySelectorAll(sel))
      if (found.length >= 3) {
        nodes = found
        break
      }
    }

    const defaultCategory = detectCategoryFromPage()
    const items = []
    const seen = new Set()

    nodes.forEach((node, idx) => {
      const card = node.closest('[class*="item"], li, tr, article') || node
      const linkEl = card.matches('a[href*="/page/"]')
        ? card
        : card.querySelector('a[href*="/page/"]')
      const url = linkEl ? new URL(linkEl.getAttribute('href'), window.location.origin).href : ''

      const titleEl = card.querySelector(
        '.title, .book-name, [class*="title"], [class*="book-name"], h2, h3, a[href*="/page/"]'
      )
      const title = cleanText(titleEl)
      if (!title || title.length > 80 || seen.has(title)) return
      seen.add(title)

      const authorEl = card.querySelector('.author, [class*="author"]')
      const catEl = card.querySelector('.category, .tag, [class*="category"], [class*="sub-genre"]')
      const descEl = card.querySelector('.desc, .abstract, .summary, [class*="desc"], [class*="abstract"]')
      const readEl = card.querySelector(
        '[class*="read"], [class*="heat"], [class*="count"], [class*="status"]'
      )
      const rankEl = card.querySelector('.rank-num, .num, [class*="rank-num"], [class*="index"]')

      const fullText = cleanText(card)
      const readingText = parseReadingText(cleanText(readEl) || fullText)
      const rankNum = parseInt(cleanText(rankEl), 10)

      items.push({
        rank: Number.isFinite(rankNum) && rankNum > 0 ? rankNum : items.length + 1,
        title,
        author: cleanText(authorEl).replace(/^作者[:：]\s*/, ''),
        category: cleanText(catEl) || defaultCategory,
        reading_count: readingText,
        reading_text: readingText,
        summary: cleanText(descEl).slice(0, 300),
        url,
      })
    })

    return items.slice(0, 200)
  }

  function pushCurrentRank(onStatus) {
    const items = scrapeRankItems()
    if (!items.length) {
      onStatus({ ok: false, error: '当前页面暂未识别到榜单条目，请确认榜单列表已加载完成后重试。' })
      return
    }
    const today = new Date().toISOString().slice(0, 10)
    chrome.runtime.sendMessage(
      {
        type: 'MOHENG_PUSH_RANK_SNAPSHOT',
        payload: {
          source: 'fanqie',
          snapshot_date: today,
          channel: detectChannel(),
          items,
        },
      },
      (resp) => {
        if (chrome.runtime.lastError) {
          onStatus({ ok: false, error: chrome.runtime.lastError.message })
          return
        }
        if (resp && resp.ok) {
          onStatus({
            ok: true,
            count: resp.data?.total_count ?? items.length,
            date: resp.data?.snapshot_date ?? today,
          })
        } else {
          onStatus({ ok: false, error: resp?.error || '推送失败，请检查墨衡后端是否启动（8000）。' })
        }
      }
    )
  }

  function mountBanner() {
    if (document.getElementById(BANNER_ID)) return
    const bar = document.createElement('div')
    bar.id = BANNER_ID
    bar.style.cssText = [
      'position:fixed',
      'top:16px',
      'right:16px',
      'z-index:2147483647',
      'display:flex',
      'align-items:center',
      'gap:8px',
      'background:#0f766e',
      'color:#ffffff',
      'padding:10px 14px',
      'border-radius:10px',
      'box-shadow:0 8px 24px rgba(0,0,0,0.2)',
      'font:13px/1.4 system-ui,-apple-system,sans-serif',
      'max-width:460px',
    ].join(';')

    const msg = document.createElement('span')
    msg.textContent = '已连接墨衡 · 点击一键采集当前榜单并推送到墨衡'
    msg.style.flex = '1'

    const syncBtn = document.createElement('button')
    syncBtn.type = 'button'
    syncBtn.textContent = '一键采集并推送'
    syncBtn.style.cssText = [
      'background:#ffffff',
      'color:#0f766e',
      'border:none',
      'border-radius:6px',
      'padding:5px 10px',
      'font-weight:600',
      'font-size:12px',
      'cursor:pointer',
      'white-space:nowrap',
    ].join(';')

    const backBtn = document.createElement('a')
    backBtn.href = MOHENG_URL
    backBtn.target = '_blank'
    backBtn.rel = 'noopener noreferrer'
    backBtn.textContent = '返回墨衡查看'
    backBtn.style.cssText = [
      'display:none',
      'background:rgba(255,255,255,0.18)',
      'color:#ffffff',
      'border:1px solid rgba(255,255,255,0.45)',
      'border-radius:6px',
      'padding:4px 9px',
      'font-size:12px',
      'text-decoration:none',
      'white-space:nowrap',
    ].join(';')

    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.textContent = '×'
    closeBtn.title = '关闭提示条'
    closeBtn.style.cssText = [
      'background:transparent',
      'color:#ffffff',
      'border:none',
      'font-size:16px',
      'line-height:1',
      'cursor:pointer',
      'padding:0 2px',
    ].join(';')

    closeBtn.addEventListener('click', () => bar.remove())

    syncBtn.addEventListener('click', () => {
      syncBtn.disabled = true
      syncBtn.textContent = '采集中…'
      pushCurrentRank((res) => {
        syncBtn.disabled = false
        if (res.ok) {
          msg.textContent = `已推送 ${res.count} 本到墨衡（${res.date}）`
          syncBtn.textContent = '重新采集'
          backBtn.style.display = 'inline-block'
        } else {
          msg.textContent = res.error
          syncBtn.textContent = '重试采集'
        }
      })
    })

    bar.append(msg, syncBtn, backBtn, closeBtn)
    document.body.appendChild(bar)
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'MOHENG_TRIGGER_SCRAPE') {
      pushCurrentRank((res) => sendResponse(res))
      return true
    }
    return false
  })

  if (shouldShowBanner()) {
    mountBanner()
  }
  window.addEventListener('hashchange', () => {
    if (shouldShowBanner()) mountBanner()
  })
})()
