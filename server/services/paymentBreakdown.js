import { normalizeDept, aliasSalesman } from '../constants/dept.js'
import { normalizeCustomerName } from '../utils/customerName.js'

const cents = value => Math.round(Number(value || 0) * 100)
const trim = value => String(value || '').trim()
const customerKey = value => normalizeCustomerName(trim(value)).name
const documentKey = (doc, customer) => JSON.stringify([trim(doc), customerKey(customer)])
const paymentBuckets = ['today', 'backfill', 'refunds', 'review']

function balances(rows) {
  const result = new Map()
  for (const row of rows) {
    const key = documentKey(row.doc_no, row.customer_name)
    if (!result.has(key)) result.set(key, { ...row, cents: 0 })
    result.get(key).cents += cents(row.amt)
  }
  return result
}

function aging(invoiceDate, payDate) {
  if (!invoiceDate || !payDate || invoiceDate > payDate) return '—'
  const months = value => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7))
  return ['当月未回款', '一个月未回款', '两个月未回款', '三个月未回款'][months(payDate) - months(invoiceDate)] || '三个月以上未回款'
}

// 实收直接取 WPS。只有追溯以前日期的补录、红冲及其他调整时才使用快照差额。
export function buildPaymentBreakdown({ date, hasPrevious, invoices, previous, current, salesperson }) {
  const old = balances(previous)
  const active = balances(current)
  const byDoc = new Map()
  const groups = { today: [], backfill: [], refunds: [], review: [] }
  const seller = trim(salesperson)
  function add(bucket, row, amount, payDate, reason) {
    const who = aliasSalesman(row.salesperson)
    if (seller && who !== seller) return
    groups[bucket].push({
      doc_no: trim(row.doc_no), customer_name: row.customer_name, salesperson: who,
      department: normalizeDept(row.department, who) || '未分类',
      aging_category: row.aging_category || '—', amt: amount / 100, payDate, reason,
    })
  }
  for (const row of invoices) {
    const key = documentKey(row.plan_no, row.customer)
    if (!byDoc.has(key)) byDoc.set(key, [])
    byDoc.get(key).push(row)
  }

  // 包含同日开票同日到账、部分回款，按单号合并同客户拆行。保留 WPS 金额的正负号。
  const todayAmounts = new Map()
  for (const [key, rows] of byDoc) {
    const matched = rows.filter(r => r.pay_date === date && cents(r.pay_amount) !== 0 &&
      (!seller || aliasSalesman(r.salesperson) === seller))
    if (!matched.length) continue
    const amount = matched.reduce((sum, r) => sum + cents(r.pay_amount), 0)
    const entry = matched[0]
    const reference = active.get(key) || old.get(key)
    const who = aliasSalesman(entry.salesperson) || reference?.salesperson
    const sameDay = entry.invoice_date === date
    const partial = matched.some(r => cents(r.unpaid_amount) > 0)
    add('today', {
      doc_no: entry.plan_no, customer_name: reference?.customer_name || entry.customer, salesperson: who,
      department: reference?.department, aging_category: reference?.aging_category || aging(entry.invoice_date, date),
    }, amount, date, partial ? '部分回款' : sameDay ? '当日开票回款' : '正常回款')
    todayAmounts.set(key, amount)
  }

  if (hasPrevious) {
    for (const [key, row] of old) {
      const reduction = row.cents - (active.get(key)?.cents || 0)
      if (reduction <= 0) continue
      const residual = reduction - Math.max(0, todayAmounts.get(key) || 0)
      if (residual <= 0) continue
      const records = byDoc.get(key) || []
      if (!records.length) {
        add('review', row, residual, null, '未匹配开票明细')
        continue
      }
      const reversal = records.find(r => /红冲|退票/.test(r.refund_status || '') || r.invoice_status === '已退票')
      const paid = records.filter(r => cents(r.pay_amount) !== 0)
      if (reversal && !paid.length && records.every(r => cents(r.unpaid_amount) === 0)) {
        add('refunds', row, residual, null, reversal.refund_status || reversal.invoice_status)
        continue
      }
      const prior = paid.filter(r => r.pay_date && r.pay_date < date)
      const dates = new Set(prior.map(r => r.pay_date))
      const priorAmount = prior.reduce((sum, r) => sum + cents(r.pay_amount), 0)
      // 不用历史累计收款推断本次发生额。证据不一致的差额单独列出。
      if (dates.size === 1 && priorAmount === residual &&
          records.reduce((sum, r) => sum + cents(r.unpaid_amount), 0) === (active.get(key)?.cents || 0)) {
        add('backfill', row, priorAmount, prior[0].pay_date, '补录回款')
      } else {
        add('review', row, residual, null, !paid.length ? '无回款或退票记录' : '回款日期或金额待核对')
      }
    }
  }
  const totals = Object.fromEntries(paymentBuckets.map(key => [key, {
    amount: groups[key].reduce((sum, r) => sum + cents(r.amt), 0) / 100,
    count: groups[key].length,
  }]))
  return { ready: true, date, hasPrevious, ...groups, totals }
}

export async function readPaymentBreakdown(query, { batch, previous, current, hasPrevious, salesperson }) {
  const date = batch?.d
  const unavailable = { ready: false, date, hasPrevious }
  if (!date || !(await query("SELECT to_regclass('customer_invoice') IS NOT NULL AS present")).rows[0].present) {
    return unavailable
  }
  // 两张表同一事务写入，imported_at 均由 PostgreSQL 的 now() 生成。
  const { rows: [check] } = await query(`
    SELECT count(*) > 0 AND bool_and(i.imported_at IS NOT DISTINCT FROM b.imported_at) AS aligned
    FROM customer_invoice i CROSS JOIN import_batch b WHERE b.id=$1`, [batch.id])
  if (!check.aligned) return unavailable
  const { rows: invoices } = await query(`
    SELECT trim(plan_no) AS plan_no, customer, salesperson, to_char(invoice_date,'YYYY-MM-DD') AS invoice_date,
           to_char(pay_date,'YYYY-MM-DD') AS pay_date, pay_amount, unpaid_amount, invoice_status, refund_status
      FROM customer_invoice
     WHERE pay_date=$1::date OR trim(plan_no)=ANY($2::text[])`,
  [date, previous.map(r => trim(r.doc_no))])
  return buildPaymentBreakdown({ date, hasPrevious, invoices, previous, current, salesperson })
}
