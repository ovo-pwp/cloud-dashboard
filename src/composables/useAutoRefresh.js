import { onMounted, onBeforeUnmount } from 'vue'

const syncEvent = 'finance:sync-complete'
const channelName = 'finance-sync'

export function notifySyncComplete(runId) {
  window.dispatchEvent(new CustomEvent(syncEvent, { detail: { runId } }))
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(channelName)
  channel.postMessage({ runId })
  channel.close()
}

/**
 * 可见页面定期静默刷新；隐藏期间暂停，返回后补一次到期的刷新。
 * @param {(silent: boolean) => Promise<unknown>|void} loader 数据加载函数
 * @param {number} intervalMs 轮询间隔
 */
export function useAutoRefresh(loader, intervalMs = 30000) {
  let timer = null
  let active = false
  let refreshing = false
  let nextAt = 0
  let channel
  let notifiedRun

  function refreshAfterSync(event) {
    const runId = event.data?.runId ?? event.detail?.runId
    if (runId != null && runId === notifiedRun) return
    notifiedRun = runId
    nextAt = Date.now()
    schedule()
  }

  function schedule() {
    clearTimeout(timer)
    if (active && !document.hidden && !refreshing) {
      timer = setTimeout(refresh, Math.max(0, nextAt - Date.now()))
    }
  }

  async function refresh() {
    if (!active || document.hidden) return
    refreshing = true
    nextAt = Date.now() + intervalMs
    try {
      await loader(true)
    } catch (err) {
      console.error('[后台刷新]', err)
    } finally {
      refreshing = false
      schedule()
    }
  }

  onMounted(() => {
    active = true
    nextAt = Date.now() + intervalMs
    document.addEventListener('visibilitychange', schedule)
    window.addEventListener(syncEvent, refreshAfterSync)
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(channelName)
      channel.onmessage = refreshAfterSync
    }
    schedule()
  })
  onBeforeUnmount(() => {
    active = false
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', schedule)
    window.removeEventListener(syncEvent, refreshAfterSync)
    channel?.close()
  })
}
