const calendar = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
})

export function collectionDate(value) {
  if (!value) return ''
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? calendar.format(date) : ''
}

export function collectionCustomerKey(customer, salesperson) {
  return JSON.stringify([customer || '', salesperson || ''])
}

function emptyGroup() {
  return {
    total: 0, amount: 0, filled: 0, filledAmount: 0, pending: 0, pendingAmount: 0,
    missing: 0, missingAmount: 0, recent: 0, recentAmount: 0, stale: 0, staleAmount: 0,
    review: 0, reviewAmount: 0, overdue: 0, overdueAmount: 0,
    customerCount: 0, completeCustomers: 0, missingCustomers: 0, partialCustomers: 0,
  }
}

// During aggregation all amounts are held in cents. Promise breaches can overlap
// a missing or stale note, but every outstanding document contributes only once.
function addDocument(group, doc) {
  const cents = Math.round(doc.amountTotal * 100)
  group.amount += cents
  group.total++
  group[doc.status]++
  group[doc.status + 'Amount'] += cents
  for (const key of ['pending', 'overdue', 'filled']) {
    if (!doc[key]) continue
    group[key]++
    group[key + 'Amount'] += cents
  }
}

function finishGroup(group) {
  group.coverage = group.total ? group.filled / group.total : 0
  group.timeliness = group.total ? group.recent / group.total : 0
  for (const key of Object.keys(group)) {
    if (key === 'amount' || key.endsWith('Amount')) group[key] /= 100
  }
}

export function collectionMetrics(records, days = 7, now = new Date()) {
  const today = collectionDate(now)
  const people = new Map()
  const customerMap = new Map()
  const documents = []
  const totals = { name: '全部销售', ...emptyGroup() }
  for (const record of records) {
    const amountTotal = Number(record.amountTotal)
    if (!Number.isFinite(amountTotal) || amountTotal <= 0) continue
    const salesperson = record.salesperson || ''
    const customer = record.customer || ''
    const key = collectionCustomerKey(customer, salesperson)
    if (!people.has(salesperson)) people.set(salesperson, { name: salesperson, ...emptyGroup() })
    if (!customerMap.has(key)) {
      customerMap.set(key, {
        customer, salesperson, department: record.department, sourceCustomerName: record.sourceCustomerName,
        ...emptyGroup(),
      })
    }

    const filled = Boolean(record.note?.trim())
    const updated = filled ? collectionDate(record.updatedAt) : ''
    const daysSince = updated && updated <= today ? (Date.parse(today) - Date.parse(updated)) / 86400000 : null
    let status = 'missing'
    if (filled) {
      if (daysSince === null) status = 'review'
      else status = daysSince > days ? 'stale' : 'recent'
    }
    const promisedDate = collectionDate(record.promisedDate)
    const overdue = Boolean(promisedDate && promisedDate < today)
    const pending = overdue || status !== 'recent'
    const doc = { ...record, amountTotal, salesperson, customer, filled, daysSince, status, overdue, pending }
    documents.push(doc)
    addDocument(people.get(salesperson), doc)
    addDocument(customerMap.get(key), doc)
    addDocument(totals, doc)
  }

  const customers = [...customerMap.values()]
  for (const customer of customers) {
    customer.coverageStatus = customer.filled === 0 ? 'missing' : customer.filled === customer.total ? 'complete' : 'partial'
    for (const group of [people.get(customer.salesperson), totals]) {
      group.customerCount++
      group[customer.coverageStatus + 'Customers']++
    }
    finishGroup(customer)
  }
  for (const doc of documents) {
    doc.coverageStatus = customerMap.get(collectionCustomerKey(doc.customer, doc.salesperson)).coverageStatus
  }
  const salespeople = [...people.values()]
  salespeople.forEach(finishGroup)
  finishGroup(totals)
  return { salespeople, totals, documents, customers, customerMap }
}

export function matchesCollectionStatus(doc, filter) {
  if (filter === 'all') return true
  if (filter === 'uncovered') return doc.coverageStatus === 'missing'
  if (filter === 'complete' || filter === 'partial') return doc.coverageStatus === filter
  if (filter === 'pending' || filter === 'overdue' || filter === 'filled') return doc[filter]
  return doc.status === filter
}
