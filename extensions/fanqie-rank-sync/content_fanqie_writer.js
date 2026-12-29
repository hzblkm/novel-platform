(() => {
  const PENDING_DRAFTS_KEY = 'moheng_pending_drafts'
  const PANEL_ID = 'moheng-writer-draft-panel'

  function dispatchReactEvents(el) {
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }

  function setNativeValue(el, value) {
    const proto =
      el.tagName === 'TEXTAREA'
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
    if (setter) {
      setter.call(el, value)
    } else {
      el.value = value
    }
    dispatchReactEvents(el)
  }

  function findTitleInput() {
    const selectors = [
      'input[placeholder*="标题"]',
      'input[placeholder*="章节名"]',
      'input[name*="title" i]',
      '.chapter-title input',
      '[class*="title"] input',
    ]
    for (const sel of selectors) {
      const el = document.querySelector(sel)
      if (el && el.offsetParent !== null) return el
    }
    return null
  }

  function findBodyEditor() {
    const selectors = [
      '.ProseMirror[contenteditable="true"]',
      '[contenteditable="true"][role="textbox"]',
      '[contenteditable="true"]',
      'textarea[placeholder*="正文"]',
      'textarea[placeholder*="请输入"]',
      'textarea',
    ]
    for (const sel of selectors) {
      const el = document.querySelector(sel)
      if (el && el.offsetParent !== null) return el
    }
    return null
  }

  function fillDraftIntoEditor(chapter) {
    const titleEl = findTitleInput()
    const bodyEl = findBodyEditor()
    let filledTitle = false
    let filledBody = false

    if (titleEl && chapter.title) {
      titleEl.focus()
      setNativeValue(titleEl, chapter.title)
      filledTitle = true
    }

    if (bodyEl && typeof chapter.content === 'string') {
      bodyEl.focus()
      if (bodyEl.tagName === 'TEXTAREA' || bodyEl.tagName === 'INPUT') {
        setNativeValue(bodyEl, chapter.content)
      } else {
        const lines = chapter.content.split('\n')
        bodyEl.innerHTML = lines
          .map((line) => {
            const safe = line
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
            return `<p>${safe || '<br>'}</p>`
          })
          .join('')
        dispatchReactEvents(bodyEl)
      }
      filledBody = true
    }

    return { filledTitle, filledBody }
  }

  function removePanel() {
    const existing = document.getElementById(PANEL_ID)
    if (existing) existing.remove()
  }

  function renderPanel(state) {
    const chapters = Array.isArray(state?.chapters) ? state.chapters : []
    if (!chapters.length) {
      removePanel()
      return
    }
    const idx = Math.max(0, Math.min(chapters.length - 1, Number(state.current_index) || 0))
    const current = chapters[idx]

    removePanel()
    const panel = document.createElement('div')
    panel.id = PANEL_ID
    panel.style.cssText = [
      'position:fixed',
      'top:16px',
      'right:16px',
      'z-index:2147483647',
      'width:340px',
      'background:#ffffff',
      'color:#1c1917',
      'border:1px solid #0f766e',
      'border-radius:10px',
      'box-shadow:0 10px 30px rgba(0,0,0,0.18)',
      'font:12.5px/1.5 system-ui,-apple-system,sans-serif',
      'overflow:hidden',
    ].join(';')

    const header = document.createElement('div')
    header.style.cssText = [
      'display:flex',
      'align-items:center',
      'justify-content:space-between',
      'gap:8px',
      'background:#0f766e',
      'color:#ffffff',
      'padding:8px 12px',
      'font-weight:600',
    ].join(';')
    header.textContent = `墨衡待发草稿（第 ${current.chapter_number} 章 · ${current.word_count || 0} 字 · 共 ${chapters.length} 章）`

    const toggleBtn = document.createElement('button')
    toggleBtn.type = 'button'
    toggleBtn.textContent = '收起'
    toggleBtn.style.cssText = 'background:transparent;color:#fff;border:none;font-size:11px;cursor:pointer;white-space:nowrap;'
    header.appendChild(toggleBtn)

    const body = document.createElement('div')
    body.style.cssText = 'padding:10px 12px;display:flex;flex-direction:column;gap:8px;'

    const titleLine = document.createElement('div')
    titleLine.style.cssText = 'font-weight:600;color:#1c1917;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
    titleLine.textContent = current.title || '（无标题）'

    const statusLine = document.createElement('div')
    statusLine.style.cssText = 'font-size:11.5px;color:#57534e;'
    statusLine.textContent = '点击下方按钮仅填充标题与正文，绝不自动点击发布。'

    const fillBtn = document.createElement('button')
    fillBtn.type = 'button'
    fillBtn.textContent = '一键填充到当前编辑器'
    fillBtn.style.cssText = [
      'background:#0f766e',
      'color:#ffffff',
      'border:none',
      'border-radius:6px',
      'padding:7px 10px',
      'font-weight:600',
      'cursor:pointer',
    ].join(';')
    fillBtn.addEventListener('click', () => {
      const res = fillDraftIntoEditor(current)
      if (res.filledTitle || res.filledBody) {
        const parts = []
        if (res.filledTitle) parts.push('标题')
        if (res.filledBody) parts.push('正文')
        statusLine.style.color = '#0f766e'
        statusLine.textContent = `已填充${parts.join('与')}草稿，请核对后手动保存/发布。`
      } else {
        statusLine.style.color = '#b91c1c'
        statusLine.textContent = '未检测到编辑器输入框，请先点击「新建章节」后再试。'
      }
    })

    const navRow = document.createElement('div')
    navRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;'

    if (chapters.length > 1) {
      const prevBtn = document.createElement('button')
      prevBtn.type = 'button'
      prevBtn.textContent = '上一章'
      prevBtn.disabled = idx === 0
      prevBtn.style.cssText = 'flex:1;padding:5px;border:1px solid #d6d3d1;border-radius:6px;background:#fafaf9;cursor:pointer;'
      prevBtn.addEventListener('click', () => {
        chrome.storage.local.set({ [PENDING_DRAFTS_KEY]: { ...state, current_index: idx - 1 } })
      })

      const nextBtn = document.createElement('button')
      nextBtn.type = 'button'
      nextBtn.textContent = '下一章'
      nextBtn.disabled = idx >= chapters.length - 1
      nextBtn.style.cssText = 'flex:1;padding:5px;border:1px solid #d6d3d1;border-radius:6px;background:#fafaf9;cursor:pointer;'
      nextBtn.addEventListener('click', () => {
        chrome.storage.local.set({ [PENDING_DRAFTS_KEY]: { ...state, current_index: idx + 1 } })
      })

      navRow.append(prevBtn, nextBtn)
    }

    const clearBtn = document.createElement('button')
    clearBtn.type = 'button'
    clearBtn.textContent = '清空队列'
    clearBtn.style.cssText = 'padding:5px 8px;border:1px solid #fecaca;border-radius:6px;background:#fef2f2;color:#b91c1c;cursor:pointer;font-size:11.5px;'
    clearBtn.addEventListener('click', () => {
      chrome.storage.local.remove(PENDING_DRAFTS_KEY, removePanel)
    })
    navRow.appendChild(clearBtn)

    let collapsed = false
    toggleBtn.addEventListener('click', () => {
      collapsed = !collapsed
      body.style.display = collapsed ? 'none' : 'flex'
      toggleBtn.textContent = collapsed ? '展开' : '收起'
    })

    body.append(titleLine, statusLine, fillBtn, navRow)
    panel.append(header, body)
    document.body.appendChild(panel)
  }

  function loadAndRender() {
    chrome.storage.local.get(PENDING_DRAFTS_KEY, (res) => {
      if (res && res[PENDING_DRAFTS_KEY]) {
        renderPanel(res[PENDING_DRAFTS_KEY])
      } else {
        removePanel()
      }
    })
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[PENDING_DRAFTS_KEY]) {
      if (changes[PENDING_DRAFTS_KEY].newValue) {
        renderPanel(changes[PENDING_DRAFTS_KEY].newValue)
      } else {
        removePanel()
      }
    }
  })

  loadAndRender()
})()
