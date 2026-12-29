(() => {
  const PENDING_DRAFTS_KEY = 'moheng_pending_drafts'
  const AUTO_FILL_KEY = 'moheng_auto_fill'
  const PANEL_ID = 'moheng-writer-draft-panel'
  const FORBIDDEN_BTN_RE = /(发布|定时|提交|审核)/
  const SAVE_DRAFT_EXACT_SET = new Set(['存草稿', '保存草稿'])

  let lastAutoFilledKey = ''

  /**
   * Split raw chapter title such as "第1章 初章" / "第 12 章：风起" into
   * { chapterNumber: "1", cleanTitle: "初章" } to prevent duplicate chapter prefixes.
   */
  function splitChapterTitle(rawTitle, fallbackNumber) {
    const fallbackNum = fallbackNumber != null ? String(fallbackNumber).trim() : ''
    const text = String(rawTitle || '').trim()
    if (!text) {
      return { chapterNumber: fallbackNum, cleanTitle: '' }
    }
    const match = text.match(/^第\s*(\d+)\s*章[\s:：·—\-_.]*(.*)$/)
    if (match) {
      return {
        chapterNumber: match[1] || fallbackNum,
        cleanTitle: (match[2] || '').trim(),
      }
    }
    return {
      chapterNumber: fallbackNum,
      cleanTitle: text,
    }
  }

  function dispatchControlledEvents(el, text) {
    try {
      el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: text || '' }))
    } catch (_err) {
      // Ignore environments without CompositionEvent constructor
    }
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
    dispatchControlledEvents(el, value)
  }

  function isVisible(el) {
    if (!el) return false
    const style = window.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') return false
    return el.offsetParent !== null || el.getClientRects().length > 0
  }

  function isBetweenDiAndZhang(el) {
    if (!el) return false
    const prevText = (
      (el.previousSibling?.textContent || '') +
      (el.previousElementSibling?.textContent || '')
    ).replace(/\s+/g, '')
    const nextText = (
      (el.nextSibling?.textContent || '') +
      (el.nextElementSibling?.textContent || '')
    ).replace(/\s+/g, '')
    return prevText.includes('第') && nextText.includes('章')
  }

  function findChapterNumberInput(titleEl) {
    const selectors = [
      'input[placeholder*="章节号"]',
      'input[placeholder*="章号"]',
      'input[placeholder*="序号"]',
      'input[placeholder*="数字"]',
      'input[aria-label*="章号"]',
      'input[aria-label*="章节号"]',
      'input[aria-label*="数字"]',
      'input[name*="chapterNum" i]',
      'input[name*="chapter_num" i]',
      '.chapter-index input',
      '[class*="chapter-num"] input',
    ]
    for (const sel of selectors) {
      const el = document.querySelector(sel)
      if (el && el !== titleEl && isVisible(el)) return el
    }

    // Heuristic for Fanqie's dual-input header: "第 [chap-num] 章" + "[title 0/30]"
    const containers = []
    if (titleEl?.parentElement) containers.push(titleEl.parentElement)
    if (titleEl?.parentElement?.parentElement) containers.push(titleEl.parentElement.parentElement)

    for (const container of containers) {
      const containerText = (container.textContent || '').replace(/\s+/g, '')
      const inputs = Array.from(container.querySelectorAll('input')).filter(
        (el) => el !== titleEl && isVisible(el)
      )
      for (const el of inputs) {
        if (titleEl && !(el.compareDocumentPosition(titleEl) & Node.DOCUMENT_POSITION_FOLLOWING)) {
          continue
        }
        const meta = `${el.getAttribute('placeholder') || ''} ${el.getAttribute('aria-label') || ''}`
        const rectWidth = el.getBoundingClientRect ? el.getBoundingClientRect().width : 0
        const hasLabelHint = /(章号|章节号|序号|数字)/.test(meta)
        const hasDiZhangWrap = isBetweenDiAndZhang(el)
        const isNarrowInDiZhangRow =
          rectWidth > 0 && rectWidth <= 140 && containerText.includes('第') && containerText.includes('章')
        if (hasDiZhangWrap || hasLabelHint || isNarrowInDiZhangRow) {
          return el
        }
      }
    }
    return null
  }

  function isLikelyChapterNumberInput(el) {
    if (!el) return false
    const meta = `${el.getAttribute('placeholder') || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('name') || ''}`
    if (/(章号|章节号|序号|数字|chapterNum|chapter_num)/i.test(meta)) return true
    return isBetweenDiAndZhang(el)
  }

  function findTitleInput() {
    const selectors = [
      'input[placeholder*="标题"]',
      'input[placeholder*="章节名"]',
      'input[name*="title" i]',
      'input[maxlength="30"]',
      '.chapter-title input',
      '[class*="title"] input',
    ]
    for (const sel of selectors) {
      const candidates = Array.from(document.querySelectorAll(sel)).filter(
        (el) => isVisible(el) && !isLikelyChapterNumberInput(el)
      )
      if (candidates.length === 1) return candidates[0]
      if (candidates.length > 1) {
        candidates.sort((a, b) => {
          const wa = a.getBoundingClientRect ? a.getBoundingClientRect().width : 0
          const wb = b.getBoundingClientRect ? b.getBoundingClientRect().width : 0
          return wb - wa
        })
        return candidates[0]
      }
    }
    return null
  }

  function hasChapterPrefixBeforeTitle(titleEl) {
    if (!titleEl) return false
    const parent = titleEl.parentElement
    if (!parent) return false
    const text = (parent.textContent || '').replace(/\s+/g, '')
    if (/第\d*章/.test(text)) return true
    const prevText = (titleEl.previousElementSibling?.textContent || '').replace(/\s+/g, '')
    return /第\d*章/.test(prevText)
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
      if (isVisible(el)) return el
    }
    return null
  }

  function isEditorPage() {
    const url = window.location.href.toLowerCase()
    if (/(chapter|publish|editor)/.test(url)) return true
    return Boolean(findBodyEditor())
  }

  /**
   * Strictly match ONLY "存草稿" / "保存草稿" buttons while blacklisting ANY button
   * containing 发布 / 定时 / 提交 / 审核.
   */
  function findSafeSaveDraftButton() {
    const candidates = Array.from(document.querySelectorAll('button, [role="button"]'))
    for (const el of candidates) {
      if (!isVisible(el) || el.disabled) continue
      const text = (el.textContent || '').replace(/\s+/g, '').trim()
      if (!text) continue
      if (FORBIDDEN_BTN_RE.test(text)) continue
      if (SAVE_DRAFT_EXACT_SET.has(text)) {
        return el
      }
    }
    return null
  }

  function findMatchingBookCard(bookTitle) {
    const cleanTarget = String(bookTitle || '').replace(/[《》\s]+/g, '').trim()
    if (!cleanTarget || cleanTarget.length < 2) return null
    const cards = Array.from(
      document.querySelectorAll('[class*="book-item"], [class*="book-card"], [class*="work-item"], article, li')
    )
    for (const card of cards) {
      if (!isVisible(card)) continue
      const text = (card.textContent || '').replace(/[《》\s]+/g, '')
      if (text.includes(cleanTarget)) {
        return card
      }
    }
    return null
  }

  function findCreateChapterButton(card) {
    if (!card) return null
    const btns = Array.from(card.querySelectorAll('button, a, [role="button"]'))
    for (const btn of btns) {
      const text = (btn.textContent || '').replace(/\s+/g, '').trim()
      if (FORBIDDEN_BTN_RE.test(text)) continue
      if (text.includes('创建章节') || text.includes('新建章节')) {
        return btn
      }
    }
    return null
  }

  function fillDraftIntoEditor(chapter) {
    const titleEl = findTitleInput()
    const numEl = findChapterNumberInput(titleEl)
    const bodyEl = findBodyEditor()
    const { chapterNumber, cleanTitle } = splitChapterTitle(chapter.title, chapter.chapter_number)

    let filledChapterNum = false
    let filledTitle = false
    let filledBody = false

    if (numEl && chapterNumber) {
      numEl.focus()
      setNativeValue(numEl, chapterNumber)
      filledChapterNum = true
    }

    if (titleEl) {
      const useShortTitle = Boolean(numEl) || hasChapterPrefixBeforeTitle(titleEl)
      const finalTitle = useShortTitle
        ? cleanTitle
        : chapter.title || (chapterNumber ? `第${chapterNumber}章` : '')
      titleEl.focus()
      setNativeValue(titleEl, finalTitle)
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
        dispatchControlledEvents(bodyEl, chapter.content)
      }
      filledBody = true
    }

    return {
      filledChapterNum,
      filledTitle,
      filledBody,
      split: { chapterNumber, cleanTitle },
    }
  }

  // Expose pure helpers for automated testing
  window.__MOHENG_PUBLISHER_UTILS__ = {
    splitChapterTitle,
    findSafeSaveDraftButton,
    fillDraftIntoEditor,
  }

  function bindCurrentPageUrl(state, onDone) {
    if (!state?.book_id) {
      onDone({ ok: false, error: '当前草稿未携带 book_id，请从墨衡作品内推送' })
      return
    }
    const targetUrl = window.location.href
    chrome.runtime.sendMessage(
      {
        type: 'MOHENG_BIND_CHAPTER_URL',
        payload: {
          book_id: state.book_id,
          platform: state.platform || 'fanqie',
          target_url: targetUrl,
        },
      },
      (resp) => {
        if (resp && resp.ok) {
          chrome.storage.local.set({
            [PENDING_DRAFTS_KEY]: { ...state, target_chapter_url: targetUrl },
          })
        }
        onDone(resp || { ok: false, error: '绑定请求无响应' })
      }
    )
  }

  function removePanel() {
    const existing = document.getElementById(PANEL_ID)
    if (existing) existing.remove()
  }

  function renderPanel(state, autoFillEnabled) {
    const chapters = Array.isArray(state?.chapters) ? state.chapters : []
    if (!chapters.length) {
      removePanel()
      return
    }
    const idx = Math.max(0, Math.min(chapters.length - 1, Number(state.current_index) || 0))
    const current = chapters[idx]
    const onEditor = isEditorPage()

    removePanel()
    const panel = document.createElement('div')
    panel.id = PANEL_ID
    panel.style.cssText = [
      'position:fixed',
      'top:16px',
      'right:16px',
      'z-index:2147483647',
      'width:360px',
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
    toggleBtn.style.cssText =
      'background:transparent;color:#fff;border:none;font-size:11px;cursor:pointer;white-space:nowrap;'
    header.appendChild(toggleBtn)

    const body = document.createElement('div')
    body.style.cssText = 'padding:10px 12px;display:flex;flex-direction:column;gap:8px;'

    const titleLine = document.createElement('div')
    titleLine.style.cssText =
      'font-weight:600;color:#1c1917;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
    titleLine.textContent = current.title || '（无标题）'

    const statusLine = document.createElement('div')
    statusLine.style.cssText = 'font-size:11.5px;color:#57534e;'
    statusLine.textContent = '严格安全模式：仅填充标题与正文/点「存草稿」，绝不自动发布。'

    // Auto-fill toggle
    const autoRow = document.createElement('label')
    autoRow.style.cssText =
      'display:flex;align-items:center;gap:6px;font-size:11.5px;color:#44403c;cursor:pointer;'
    const autoChk = document.createElement('input')
    autoChk.type = 'checkbox'
    autoChk.checked = Boolean(autoFillEnabled)
    autoChk.addEventListener('change', () => {
      chrome.storage.local.set({ [AUTO_FILL_KEY]: autoChk.checked })
    })
    const autoTxt = document.createElement('span')
    autoTxt.textContent = '进入写章页自动填充当前章（推荐）'
    autoRow.append(autoChk, autoTxt)

    // Writer home matching shortcut
    if (!onEditor && state.book_title) {
      const matchedCard = findMatchingBookCard(state.book_title)
      if (matchedCard) {
        matchedCard.style.outline = '2px solid #0f766e'
        matchedCard.style.borderRadius = '8px'
        const createBtn = findCreateChapterButton(matchedCard)
        if (createBtn) {
          const jumpBtn = document.createElement('button')
          jumpBtn.type = 'button'
          jumpBtn.textContent = `打开《${state.book_title}》创建章节`
          jumpBtn.style.cssText =
            'background:#f0fdfa;color:#0f766e;border:1px solid #5eead4;border-radius:6px;padding:6px 10px;font-weight:600;cursor:pointer;'
          jumpBtn.addEventListener('click', () => {
            createBtn.click()
          })
          body.appendChild(jumpBtn)
        }
      }
    }

    const fillBtn = document.createElement('button')
    fillBtn.type = 'button'
    fillBtn.textContent = '一键填充到当前编辑器'
    fillBtn.style.cssText =
      'background:#0f766e;color:#ffffff;border:none;border-radius:6px;padding:7px 10px;font-weight:600;cursor:pointer;'
    fillBtn.addEventListener('click', () => {
      const res = fillDraftIntoEditor(current)
      if (res.filledTitle || res.filledBody) {
        statusLine.style.color = '#0f766e'
        statusLine.textContent = '已填充草稿（已自动防重复章号），请核对后手动保存/发布。'
        if (state.book_id && !state.target_chapter_url && onEditor) {
          bindCurrentPageUrl(state, (bRes) => {
            if (bRes?.ok) {
              statusLine.textContent = '已填充草稿并记住本书写章入口，下次推送直达本页。'
            }
          })
        }
      } else {
        statusLine.style.color = '#b91c1c'
        statusLine.textContent = '未检测到编辑器输入框，请先打开「新建章节」页面。'
      }
    })

    const saveAndNextBtn = document.createElement('button')
    saveAndNextBtn.type = 'button'
    saveAndNextBtn.textContent =
      idx < chapters.length - 1 ? '存草稿并切下一章' : '安全存草稿（不发布）'
    saveAndNextBtn.style.cssText =
      'background:#ffffff;color:#0f766e;border:1px solid #0f766e;border-radius:6px;padding:6px 10px;font-weight:600;cursor:pointer;'
    saveAndNextBtn.addEventListener('click', () => {
      const safeBtn = findSafeSaveDraftButton()
      if (!safeBtn) {
        statusLine.style.color = '#b45309'
        statusLine.textContent = '未找到「存草稿 / 保存草稿」按钮，请手动点击存草稿（不会触碰发布按钮）。'
        return
      }
      safeBtn.click()
      if (idx < chapters.length - 1) {
        const nextIdx = idx + 1
        const nextChapter = chapters[nextIdx]
        chrome.storage.local.set({
          [PENDING_DRAFTS_KEY]: { ...state, current_index: nextIdx },
        })
        statusLine.style.color = '#0f766e'
        statusLine.textContent = `第 ${current.chapter_number} 章已存草稿，点击创建新章后将自动填充第 ${nextChapter.chapter_number} 章。`
      } else {
        statusLine.style.color = '#0f766e'
        statusLine.textContent = `第 ${current.chapter_number} 章已存草稿，队列已全部处理完毕。`
      }
    })

    if (onEditor && state.book_id) {
      const bindBtn = document.createElement('button')
      bindBtn.type = 'button'
      bindBtn.textContent = state.target_chapter_url ? '更新本书写章直达入口' : '记住此页为本书写章入口'
      bindBtn.style.cssText =
        'background:#fafaf9;color:#44403c;border:1px solid #d6d3d1;border-radius:6px;padding:5px 8px;font-size:11.5px;cursor:pointer;'
      bindBtn.addEventListener('click', () => {
        bindCurrentPageUrl(state, (res) => {
          if (res?.ok) {
            statusLine.style.color = '#0f766e'
            statusLine.textContent = '已记住此页为本书写章入口，下次推送直接一步直达！'
            bindBtn.textContent = '更新本书写章直达入口'
          } else {
            statusLine.style.color = '#b91c1c'
            statusLine.textContent = res?.error || '记住入口失败'
          }
        })
      })
      body.appendChild(bindBtn)
    }

    const navRow = document.createElement('div')
    navRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;'
    if (chapters.length > 1) {
      const prevBtn = document.createElement('button')
      prevBtn.type = 'button'
      prevBtn.textContent = '上一章'
      prevBtn.disabled = idx === 0
      prevBtn.style.cssText =
        'flex:1;padding:5px;border:1px solid #d6d3d1;border-radius:6px;background:#fafaf9;cursor:pointer;'
      prevBtn.addEventListener('click', () => {
        chrome.storage.local.set({ [PENDING_DRAFTS_KEY]: { ...state, current_index: idx - 1 } })
      })

      const nextBtn = document.createElement('button')
      nextBtn.type = 'button'
      nextBtn.textContent = '下一章'
      nextBtn.disabled = idx >= chapters.length - 1
      nextBtn.style.cssText =
        'flex:1;padding:5px;border:1px solid #d6d3d1;border-radius:6px;background:#fafaf9;cursor:pointer;'
      nextBtn.addEventListener('click', () => {
        chrome.storage.local.set({ [PENDING_DRAFTS_KEY]: { ...state, current_index: idx + 1 } })
      })
      navRow.append(prevBtn, nextBtn)
    }

    const clearBtn = document.createElement('button')
    clearBtn.type = 'button'
    clearBtn.textContent = '清空队列'
    clearBtn.style.cssText =
      'padding:5px 8px;border:1px solid #fecaca;border-radius:6px;background:#fef2f2;color:#b91c1c;cursor:pointer;font-size:11.5px;'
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

    body.append(titleLine, statusLine, autoRow, fillBtn, saveAndNextBtn, navRow)
    panel.append(header, body)
    document.body.appendChild(panel)

    // Auto-fill once per chapter when on editor page and toggle is enabled
    const fillKey = `${state.draft_token || 'local'}:${idx}:${window.location.href}`
    if (autoFillEnabled && onEditor && fillKey !== lastAutoFilledKey) {
      const res = fillDraftIntoEditor(current)
      if (res.filledTitle || res.filledBody) {
        lastAutoFilledKey = fillKey
        statusLine.style.color = '#0f766e'
        statusLine.textContent = '已自动填充当前章（防重复章号），核对后请手动保存/发布。'
      }
    }
  }

  function loadAndRender() {
    chrome.storage.local.get([PENDING_DRAFTS_KEY, AUTO_FILL_KEY], (res) => {
      const autoFillEnabled = res && res[AUTO_FILL_KEY] !== undefined ? Boolean(res[AUTO_FILL_KEY]) : true
      if (res && res[PENDING_DRAFTS_KEY]) {
        renderPanel(res[PENDING_DRAFTS_KEY], autoFillEnabled)
      } else {
        removePanel()
      }
    })
  }

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && (changes[PENDING_DRAFTS_KEY] || changes[AUTO_FILL_KEY])) {
        loadAndRender()
      }
    })
  }

  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    loadAndRender()
  }
})()
