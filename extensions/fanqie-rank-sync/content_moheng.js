(() => {
  const VERSION = '1.2.0'
  document.documentElement.dataset.mohengRankSync = VERSION
  document.documentElement.dataset.mohengPublisher = VERSION

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return
    if (event.data.type === 'MOHENG_RANK_SYNC_PING') {
      window.postMessage(
        {
          type: 'MOHENG_RANK_SYNC_PONG',
          version: VERSION,
          capabilities: ['rank_sync', 'publisher_draft', 'smart_fill'],
        },
        '*'
      )
      return
    }
    if (event.data.type === 'MOHENG_PUBLISH_DRAFT' && event.data.draft_token) {
      chrome.runtime.sendMessage(
        {
          type: 'MOHENG_PUBLISH_DRAFT',
          draft_token: event.data.draft_token,
          platform: event.data.platform || 'fanqie',
          target_url: event.data.target_url || 'https://fanqienovel.com/main/writer/',
        },
        (resp) => {
          window.postMessage(
            {
              type: 'MOHENG_PUBLISH_DRAFT_ACK',
              draft_token: event.data.draft_token,
              ok: Boolean(resp && resp.ok),
              error: resp?.error || null,
            },
            '*'
          )
        }
      )
    }
  })
})()
