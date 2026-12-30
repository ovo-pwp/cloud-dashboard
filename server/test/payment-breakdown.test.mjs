import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildPaymentBreakdown } from '../services/paymentBreakdown.js'

const date = '2026-12-28'
const salesperson = '示例销售甲'
const customer = '示例客户甲'

function balance(docNo, amt, overrides = {}) {
  return {
    doc_no: docNo, amt, customer_name: customer, salesperson, department: '示例部门',
    aging_category: '一个月未回款', ...overrides,
  }
}

function invoice(planNo, amount, overrides = {}) {
  return {
    plan_no: planNo, customer, salesperson, invoice_date: '2026-11-08',
    pay_date: date, pay_amount: amount, unpaid_amount: 0,
    invoice_status: '已开票', refund_status: null, ...overrides,
  }
}

function breakdown(input) {
  return buildPaymentBreakdown({ date, hasPrevious: true, previous: [], current: [], invoices: [], ...input })
}

test('当日回款包含同开同回和仍有余额的部分回款，跨日补录单独计数', () => {
  const result = breakdown({
    previous: [balance('DEMO-OLD', 80), balance('DEMO-PART', 150)],
    current: [balance('DEMO-PART', 100)],
    invoices: [
      invoice('DEMO-OLD', 80, { pay_date: '2026-12-27' }),
      invoice('DEMO-NEW', 42.5, { invoice_date: date }),
      invoice('DEMO-PART', 50, { unpaid_amount: 100 }),
    ],
  })
  assert.equal(result.ready, true)
  assert.equal(result.date, date)
  assert.equal(result.hasPrevious, true)
  assert.deepEqual(result.totals.today, { amount: 92.5, count: 2 })
  assert.deepEqual(result.totals.backfill, { amount: 80, count: 1 })
  assert.equal(result.backfill[0].doc_no, 'DEMO-OLD')
  assert.equal(result.backfill[0].payDate, '2026-12-27')
  assert.deepEqual(Object.fromEntries(result.today.map(row => [row.doc_no, row.amt])), {
    'DEMO-NEW': 42.5, 'DEMO-PART': 50,
  })
  assert.equal(result.review.length, 0)
  assert.equal(result.refunds.length, 0)
})

test('无实际回款时按红冲或已退票归类，缺少回款证据的余额减少留待核对', () => {
  const refund = { pay_date: null, refund_status: '退票红冲不重开' }
  const result = breakdown({
    previous: [
      balance('DEMO-R1', 10), balance('DEMO-R2', 20), balance('DEMO-R3', 30),
      balance('DEMO-UNKNOWN', 40), balance('DEMO-NOPAY', 50),
    ],
    invoices: [
      invoice('DEMO-R1', 0, refund),
      invoice('DEMO-R2', 0, { ...refund, invoice_status: '已退票' }),
      invoice('DEMO-R3', 0, { pay_date: null, invoice_status: '已退票' }),
      invoice('DEMO-NOPAY', 0, { pay_date: null }),
    ],
  })
  assert.deepEqual(result.totals.refunds, { amount: 60, count: 3 })
  assert.deepEqual(result.refunds.map(row => row.doc_no).sort(), ['DEMO-R1', 'DEMO-R2', 'DEMO-R3'])
  assert.deepEqual(result.totals.review, { amount: 90, count: 2 })
  assert.deepEqual(result.review.map(row => row.doc_no).sort(), ['DEMO-NOPAY', 'DEMO-UNKNOWN'])
  for (const row of result.review) assert.ok(row.reason)
  assert.deepEqual(result.totals.today, { amount: 0, count: 0 })
  assert.deepEqual(result.totals.backfill, { amount: 0, count: 0 })
})

test('没有上期也能统计当日实收，历史回款不会混入补录', () => {
  const result = breakdown({
    hasPrevious: false,
    invoices: [invoice('DEMO-A', 15), invoice('DEMO-B', 50, { pay_date: '2026-11-30' })],
  })
  assert.equal(result.ready, true)
  assert.equal(result.hasPrevious, false)
  assert.deepEqual(result.totals.today, { amount: 15, count: 1 })
  assert.equal(result.backfill.length, 0)
  assert.equal(result.review.length, 0)
  assert.equal(result.refunds.length, 0)
})

test('按业务员筛选后同号拆行合并为一单，金额按分累加', () => {
  const other = { salesperson: '示例销售乙' }
  const result = breakdown({
    salesperson,
    previous: [balance('DEMO-ONE', 0.1), balance('DEMO-ONE', 0.2), balance('DEMO-TWO', 200, other)],
    invoices: [invoice('DEMO-ONE', 0.1), invoice('DEMO-ONE', 0.2), invoice('DEMO-TWO', 200, other)],
  })
  assert.deepEqual(result.totals.today, { amount: 0.3, count: 1 })
  assert.equal(result.today.length, 1)
  const [row] = result.today
  assert.equal(row.doc_no, 'DEMO-ONE')
  assert.equal(row.customer_name, customer)
  assert.equal(row.salesperson, salesperson)
  assert.equal(row.payDate, date)
  assert.equal(row.amt, 0.3)
  assert.equal(result.review.length, 0)
})
