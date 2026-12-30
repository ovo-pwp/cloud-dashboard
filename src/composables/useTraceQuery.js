import { onScopeDispose, ref, shallowRef } from 'vue'

// 追溯只展示最近一次查询。响应整体替换，长时间线无需逐条创建响应式代理。
export function useTraceQuery(fetchTrace) {
  const result = shallowRef(null)
  const loading = ref(false)
  const failed = ref(false)
  let active = null

  function reset() {
    active?.controller.abort()
    active = null
    loading.value = false
    failed.value = false
    result.value = null
  }

  async function load(key) {
    if (active && active.key === key) return
    reset()
    const controller = new AbortController()
    active = { key, controller }
    loading.value = true
    try {
      const data = await fetchTrace(key, controller.signal)
      if (!controller.signal.aborted) result.value = data
    } catch {
      // 请求层已统一提示网络错误，主动取消不应显示失败。
      if (!controller.signal.aborted) failed.value = true
    } finally {
      if (!controller.signal.aborted) {
        active = null
        loading.value = false
      }
    }
  }

  onScopeDispose(reset)
  return { result, loading, failed, load, reset }
}
