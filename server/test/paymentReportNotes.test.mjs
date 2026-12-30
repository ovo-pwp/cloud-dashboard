import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isSupersededRefundNote, paymentReportRows } from '../../src/utils/paymentReportNotes.js'

function entry(docNo, amt, overrides = {}) {
  return {
    department: '测试甲部', customer_name: '示例客户', aging_category: '一个月未回款',
    doc_no: docNo, amt, payDate: '2026-12-28', reason: '正常回款', ...overrides,
  }
}

function report(groups) {
  return paymentReportRows({ today: [], backfill: [], refunds: [], review: [], ...groups })
}

function checkRow(rows, kind, docs, amount) {
  const row = rows.find(item => item.kind === kind && item.docs.includes(docs[0]))
  assert.ok(row, `缺少 ${kind} 单据 ${docs[0]}`)
  assert.deepEqual([...row.docs].sort(), [...docs].sort())
  assert.equal(row.amt, amount)
  assert.equal(row.count, docs.length)
  assert.ok(Array.isArray(row.notes))
  assert.ok(row.notes.every(note => note.kind === kind))
  const text = row.notes.map(note => note.text).join(' ')
  assert.doesNotMatch(text, /\d+\s*(笔|单|元)|(?:金额|合计)[：:]?\s*\d|\d+\.\d+/)
  if (docs.length > 1) {
    for (const doc of docs) assert.ok(!text.includes(doc))
  } else if (kind !== 'today') {
    assert.ok(text.includes(docs[0]))
  }
  return text
}

test('同部门客户同账龄按类型和补录日期分行，金额和单数只进数据列', () => {
  const old = { payDate: '2026-11-30', reason: '补录回款' }
  const reversal = { payDate: null, reason: '退票红冲不重开' }
  const rows = report({
    today: [entry('A1', 20), entry('A2', 30)],
    backfill: [
      entry('B1', 123.45, old), entry('B2', 10.55, old),
      entry('B3', 246.8, { ...old, payDate: '2026-12-27' }),
    ],
    refunds: [entry('R1', 124, reversal), entry('R2', 75, reversal)],
  })
  assert.equal(rows.length, 4)
  assert.equal(checkRow(rows, 'today', ['A1', 'A2'], 50), '正常回款')
  const november = checkRow(rows, 'backfill', ['B1', 'B2'], 134)
  assert.match(november, /补录/)
  assert.match(november, /11\/30/)
  assert.doesNotMatch(november, /134|12\/27/)
  const december = checkRow(rows, 'backfill', ['B3'], 246.8)
  assert.match(december, /补录/)
  assert.match(december, /12\/27/)
  assert.doesNotMatch(december, /11\/30/)
  const refunds = checkRow(rows, 'refunds', ['R1', 'R2'], 199)
  assert.equal(refunds, '退票红冲不重开')
  assert.doesNotMatch(refunds, /199/)
})

test('只有调整也显示各自金额和单数，不生成当日实收行', () => {
  const rows = report({
    refunds: [entry('R1', 200, { payDate: null, reason: '退票红冲不重开' })],
    review: [entry('R2', 55, { payDate: null, reason: '未匹配开票明细' })],
  })
  assert.equal(rows.length, 2)
  const refund = checkRow(rows, 'refunds', ['R1'], 200)
  const review = checkRow(rows, 'review', ['R2'], 55)
  assert.match(refund, /退票|红冲/)
  assert.doesNotMatch(refund, /200/)
  assert.match(review, /待核对.*未匹配开票明细/)
  assert.doesNotMatch(review, /55/)
  assert.ok(!rows.some(row => row.kind === 'today'))
})

test('同一客户、同一账龄的不同退票说明各自对应正确的金额和单号', () => {
  const rows = report({
    refunds: [
      entry('T1', 12, { payDate: null, reason: '已重开' }),
      entry('T2', 35, { payDate: null, reason: '退票红冲不重开' }),
    ],
  })
  assert.equal(rows.length, 2)
  assert.match(checkRow(rows, 'refunds', ['T1'], 12), /退票红冲.*已重开/)
  assert.match(checkRow(rows, 'refunds', ['T2'], 35), /退票红冲不重开/)
})

test('同单部分回款与调整分行，按实收类型合计时保留负数并排除调整', () => {
  const rows = report({
    today: [entry('M1', 75, { reason: '部分回款' }), entry('M2', -37.26)],
    review: [entry('M1', 25, { payDate: null, reason: '回款日期或金额待核对' })],
  })
  assert.equal(rows.length, 3)
  assert.match(checkRow(rows, 'today', ['M1'], 75), /部分回款/)
  checkRow(rows, 'today', ['M2'], -37.26)
  checkRow(rows, 'review', ['M1'], 25)
  const today = rows.filter(row => row.kind === 'today')
  assert.equal(today.reduce((sum, row) => sum + Math.round(row.amt * 100), 0), 3774)
  assert.equal(today.reduce((sum, row) => sum + row.count, 0), 2)
})

test('同名客户跨部门、跨账龄分组，其他客户单独展示', () => {
  const today = [
    entry('A1', 20), entry('A2', 80, { aging_category: '两个月未回款' }),
    entry('A3', 60, { customer_name: '另一示例客户' }),
    entry('B1', 70, { department: '测试乙部' }),
  ]
  const rows = report({ today })
  assert.equal(rows.length, 4)
  for (const source of today) {
    checkRow(rows, 'today', [source.doc_no], source.amt)
    const row = rows.find(item => item.docs.includes(source.doc_no))
    assert.equal(row.salesperson, source.department)
    assert.equal(row.customer_name, source.customer_name)
    assert.equal(row.aging_category, source.aging_category)
  }
})

test('两张红冲单合并时只按原单号和单笔金额识别旧备注', () => {
  const reversal = { payDate: null, reason: '退票红冲不重开' }
  const refunds = [entry('2099-901', 1234.56, reversal), entry('2099-902', 50, reversal)]
  const [row] = report({ refunds })
  assert.equal(row.count, 2)
  assert.equal(isSupersededRefundNote('2099-901 1,234.56 无回款记录', row, refunds), true)
  assert.equal(isSupersededRefundNote('2099-902 50 无回款记录', row, refunds), true)
  for (const note of ['已与客户沟通', '2099-901 1,234.56 无回款记录，待复核',
    '2099-999 1,234.56 无回款记录', '2099-901 1,284.56 无回款记录', '2099-901 50 无回款记录']) {
    assert.equal(isSupersededRefundNote(note, row, refunds), false, note)
  }
})

test('同单号同金额但部门、客户或退票原因不符时保留原备注', () => {
  const refund = entry('2099-903', 2100, { payDate: null, reason: '退票红冲不重开' })
  const [row] = report({ refunds: [refund] })
  for (const change of [{ department: '测试乙部' }, { customer_name: '另一示例客户' }, { reason: '已重开' }]) {
    assert.equal(isSupersededRefundNote('2099-903 2,100 无回款记录', row, [{ ...refund, ...change }]), false)
  }
})
