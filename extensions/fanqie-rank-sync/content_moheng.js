(() => {
  const VERSION = '1.0.0'
  document.documentElement.dataset.mohengRankSync = VERSION

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return
    if (event.data.type === 'MOHENG_RANK_SYNC_PING') {
      window.postMessage(
        {
          type: 'MOHENG_RANK_SYNC_PONG',
          version: VERSION,
        },
        '*'
      )
    }
  })
})()
