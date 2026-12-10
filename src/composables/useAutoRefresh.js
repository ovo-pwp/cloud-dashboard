import { onMounted, onBeforeUnmount } from 'vue'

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
    schedule()
  })
  onBeforeUnmount(() => {
    active = false
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', schedule)
  })
}
