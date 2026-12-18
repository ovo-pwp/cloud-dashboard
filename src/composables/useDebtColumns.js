import { computed, onUnmounted, ref, watch } from 'vue'

function readPreference(key) {
  try {
    const prefs = JSON.parse(localStorage.getItem(key))
    return prefs && typeof prefs === 'object' ? prefs : {}
  } catch {
    return {}
  }
}

function savePreference(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* 本次会话内继续使用 */ }
}

export function rememberDebtFilters(user, fields) {
  const key = 'finance:debt:filters:' + user
  const saved = readPreference(key)
  for (const [field, model] of Object.entries(fields)) {
    const value = saved[field]
    if (typeof model.value === 'string' && typeof value === 'string') model.value = value
    else if (Array.isArray(value) && value.every(item => typeof item === 'string')) model.value = value
  }
  watch(Object.values(fields), () => {
    savePreference(key, Object.fromEntries(Object.entries(fields).map(([field, model]) => [field, model.value])))
  }, { deep: true })
}

export function defaultColumnPrefs() {
  return { order: [], hidden: [], widths: {}, left: true, right: true }
}

export function orderedDebtColumns(columns, keys) {
  const order = new Map(keys.map((key, i) => [key, i]))
  const middle = columns.slice(1, -1).sort((a, b) => (order.get(a.key) ?? Infinity) - (order.get(b.key) ?? Infinity))
  return [columns[0], ...middle, columns.at(-1)]
}

export function useDebtColumns(user, defaults, compact, container) {
  const storageKey = 'finance:debt:columns:' + user
  const prefs = ref(defaultColumnPrefs())
  const saved = readPreference(storageKey)
  if (Array.isArray(saved.order) && Array.isArray(saved.hidden) && saved.widths && typeof saved.widths === 'object') {
    prefs.value = { ...defaultColumnPrefs(), ...saved }
  }
  const allColumns = computed(() => orderedDebtColumns(defaults.value, prefs.value.order))
  const tableColumns = computed(() => allColumns.value
    .filter(c => !prefs.value.hidden.includes(c.key) || c.key === 'customer_name')
    .map(c => {
      const width = Number(prefs.value.widths[c.key]) || c.width
      const adjusted = Math.min(480, Math.max(c.width, width))
      return { ...c, width: compact.value ? c.width : adjusted }
    }))
  let stopResize = null
  function resizeColumn(event, column) {
    if (event.button !== 0 || compact.value) return
    stopResize?.()
    const start = event.clientX
    const min = defaults.value.find(item => item.key === column.key).width
    const handle = event.currentTarget
    const grid = container.value
    const col = grid.querySelectorAll('col')[handle.parentElement.cellIndex]
    const gridWidth = tableColumns.value.reduce((sum, item) => sum + item.width, 0)
    let width = column.width
    const reverse = column.key === 'feedback' && prefs.value.right
    let frame = 0
    function paint() {
      frame = 0
      col.style.width = width + 'px'
      grid.style.setProperty('--debt-table-width', gridWidth + width - column.width + 'px')
    }
    function move(e) {
      const next = Math.min(480, Math.max(min, column.width + (e.clientX - start) * (reverse ? -1 : 1)))
      if (next === width) return
      width = next
      if (!frame) frame = requestAnimationFrame(paint)
    }
    function finish(event) {
      if (event?.type === 'pointerup') move(event)
      if (frame) {
        cancelAnimationFrame(frame)
        paint()
      }
      if (width !== column.width) prefs.value.widths[column.key] = width
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      window.removeEventListener('blur', finish)
      stopResize = null
    }
    stopResize = finish
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    window.addEventListener('blur', finish)
  }
  onUnmounted(() => stopResize?.())
  watch(prefs, value => savePreference(storageKey, value), { deep: true })
  return { prefs, tableColumns, resizeColumn }
}
