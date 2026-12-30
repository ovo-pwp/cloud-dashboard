const cents = value => Math.round(Number(value || 0) * 100)

// 旧的单据提示有时会作为客户备注保存。仅在 WPS 已确认同一笔红冲时省略这行提示。
export function isSupersededRefundNote(note, row, refunds) {
  const match = note?.trim().match(/^(\S+)\s+(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?\s+无回款记录$/)
  if (!match || !refunds?.length) return false
  const [, doc, whole, fraction = ''] = match
  const amount = cents(whole.replaceAll(',', '') + fraction)
  return refunds.some(item =>
    item.reason?.trim() === '退票红冲不重开' &&
    item.doc_no === doc &&
    item.department?.trim() === row.salesperson &&
    item.customer_name?.trim() === row.customer_name &&
    cents(item.amt) === amount
  )
}

export function agingRank(s) {
  if (/以上/.test(s)) return 0
  if (/3个月|三个月/.test(s)) return 1
  if (/2个月|两个月/.test(s)) return 2
  if (/1个月|一个月/.test(s)) return 3
  return /当月/.test(s) ? 4 : 9
}

function noteLabel(kind, row, date) {
  if (kind === 'backfill') {
    const paid = row.payDate || ''
    const sameYear = !date || paid.slice(0, 4) === date.slice(0, 4)
    return '补录 ' + (sameYear ? paid.slice(5) : paid).replaceAll('-', '/')
  }
  if (kind === 'refunds') {
    const reason = row.reason?.trim()
    if (!reason) return '退票红冲'
    return /退票|红冲/.test(reason) ? reason : '退票红冲 · ' + reason
  }
  if (kind === 'review') return row.reason ? '待核对 · ' + row.reason : '待核对'
  return row.reason
}

// 同一客户的实收、补录、红冲和待核对分行，金额和单数对应本行的业务类型。
// 部门和客户仍按当日实收排序。表头和表尾的实收合计来自 WPS 的 today 分类。
export function paymentReportRows(breakdown) {
  const departments = new Map()
  for (const kind of ['today', 'backfill', 'refunds', 'review']) {
    for (const item of breakdown[kind] || []) {
      const dept = item.department?.trim() || '未分类'
      const name = item.customer_name?.trim() || '未知客户'
      const age = item.aging_category?.trim() || '—'
      if (!departments.has(dept)) departments.set(dept, { name: dept, total: 0, customers: new Map() })
      const department = departments.get(dept)
      if (!department.customers.has(name)) {
        department.customers.set(name, { name, total: 0, lines: new Map() })
      }
      const customer = department.customers.get(name)
      const label = noteLabel(kind, item, breakdown.date)
      const lineKey = JSON.stringify([kind, age, item.payDate, label])
      if (!customer.lines.has(lineKey)) {
        customer.lines.set(lineKey, {
          salesperson: dept, customer_name: name, aging_category: age, kind, lineKey, label,
          amt: 0, count: 0, docs: [],
        })
      }
      const row = customer.lines.get(lineKey)
      if (item.doc_no && !row.docs.includes(item.doc_no)) row.docs.push(item.doc_no)
      const amount = cents(item.amt)
      row.amt += amount
      row.count++
      if (kind === 'today') {
        customer.total += amount
        department.total += amount
      }
    }
  }
  const byTotal = (a, b) => b.total - a.total || a.name.localeCompare(b.name, 'zh-Hans-CN')
  const result = []
  for (const department of [...departments.values()].sort(byTotal)) {
    for (const customer of [...department.customers.values()].sort(byTotal)) {
      const rows = [...customer.lines.values()].sort((a, b) => agingRank(a.aging_category) - agingRank(b.aging_category))
      for (const [index, row] of rows.entries()) {
        const { kind, label, count, docs } = row
        const doc = count === 1 && docs.length && kind !== 'today' ? docs[0] + ' ' : ''
        const notes = label ? [{ kind, text: doc + label }] : []
        result.push({ ...row, amt: row.amt / 100, notes, firstForCustomer: index === 0 })
      }
    }
  }
  return result
}
