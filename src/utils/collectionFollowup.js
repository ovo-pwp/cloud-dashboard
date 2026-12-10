const shanghaiDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
})
const nameOrder = new Intl.Collator('zh-CN')

function dayNumber(date) {
  if (!date || !Number.isFinite(new Date(date).getTime())) return NaN
  const parts = Object.fromEntries(shanghaiDate.formatToParts(new Date(date)).map(({ type, value }) => [type, value]))
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / 86_400_000
}

export function classifyCollectionFollowup(row, now, days) {
  if (!(Number(row.unpaid_amount) > 0)) return null
  if (!String(row.board_note || '').trim()) return 'missing'
  if (row.note_biz_type !== 'billed_unpaid') return 'review'
  const age = dayNumber(now) - dayNumber(row.board_note_at)
  if (!Number.isFinite(age) || age < 0) return 'review'
  return age > days ? 'stale' : 'recent'
}

export function summarizeCollectionFollowup(rows, now, days) {
  const bySalesperson = new Map()
  for (const row of rows) {
    const status = classifyCollectionFollowup(row, now, days)
    if (!status) continue
    const name = row.salesperson || ''
    if (!bySalesperson.has(name)) {
      bySalesperson.set(name, { name, total: 0, filled: 0, missing: 0, stale: 0, review: 0, recent: 0, pending: 0 })
    }
    const person = bySalesperson.get(name)
    person.total += 1
    person.filled += Number(status !== 'missing' && row.note_biz_type === 'billed_unpaid')
    person[status] += 1
    person.pending += Number(status !== 'recent')
  }
  return [...bySalesperson.values()].sort((a, b) => b.pending - a.pending || b.total - a.total || nameOrder.compare(a.name, b.name))
}
