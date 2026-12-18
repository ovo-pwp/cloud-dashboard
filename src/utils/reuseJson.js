import { toRaw } from 'vue'

/** Keep the old reference when a polled JSON payload has identical content. */
export function reuseJson(current, incoming) {
  if (Object.is(current, incoming)) return current
  return JSON.stringify(toRaw(current)) === JSON.stringify(incoming) ? current : incoming
}
