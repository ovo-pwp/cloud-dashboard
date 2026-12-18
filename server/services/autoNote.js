/**
 * 「当日回款」按上一批有、本批不再挂账的单号统计。
 * 使用同一事务入库的 WPS 客户开票明细识别真实回款与补录。
 * 只维护自动备注，保留同一部门、客户的人工备注。
 */
import { pool as db } from '../db/pool.js'
import { withImportTransaction } from './importTransaction.js'
import { normalizeDept } from '../constants/dept.js'
import { normalizeCustomerName } from '../utils/customerName.js'

const cents = amount => Math.round(Number(amount || 0) * 100)
const money = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const fmt = amount => money.format(amount / 100)

function paymentKind(row, day) {
  // 客户开票明细剔除了无日期和部分特殊记录，没查到时不能断定 WPS 已删单。
  if (!row.plan_no) return '未匹配开票明细，待核对'
  if (row.customers !== 1 || !row.customer ||
      normalizeCustomerName(row.customer).name !== normalizeCustomerName(row.customer_name).name) {
    return '回款客户待核对'
  }
  const paid = cents(row.paid)
  const due = cents(row.amount)
  if (row.date_count > 1) return '多次回款，日期待核对'
  if (!row.paid_on) return paid > 0 ? '回款日期待核对' : '无回款记录'
  if (row.paid_on > day) return '回款日期异常'
  if (paid <= 0) return '回款金额异常'
  if (paid < due) return `只回 ${fmt(paid)}，差 ${fmt(due - paid)}`
  if (cents(row.unpaid) > 0) return '尚有未回款余额，待核对'
  if (row.paid_on < day) return '补录 ' + row.paid_on.slice(5).replace('-', '/')
  return '正常回款'
}

function composeNote(kinds) {
  return [...kinds].map(([kind, item]) => {
    if (kind === '正常回款' || item.count > 1) return `${kind} ${item.count} 笔 ${fmt(item.amount)}`
    return `${item.first} ${fmt(item.amount)} ${kind}`
  }).join('；').slice(0, 500)
}

export async function paymentNotePlan(client) {
  // PostgreSQL 的 now() 在同一事务内固定。直接在库内比较，避免丢失微秒精度。
  const { rows: batches } = await client.query(`
    SELECT b.id, to_char(b.snapshot_date, 'YYYY-MM-DD') AS day,
           (SELECT count(*) > 0 AND count(*) FILTER (WHERE i.imported_at IS DISTINCT FROM b.imported_at) = 0
              FROM customer_invoice i) AS aligned
      FROM import_batch b WHERE b.biz_type = 'billed_unpaid'
     ORDER BY b.snapshot_date DESC, b.id DESC LIMIT 2`)
  if (batches.length < 2) return { skipped: true, reason: '缺少上期快照' }
  const [cur, prev] = batches
  if (!cur.aligned) return { skipped: true, reason: '开票明细与未回款未同批更新，保留已有备注' }

  // 先按单号汇总再关联，避免同号多行相乘，或用其他客户的回款确认本单。
  const { rows } = await client.query(`
    WITH removed AS (
      SELECT trim(p.doc_no) AS doc_no, p.customer_name, p.department, p.salesperson,
             sum(p.amount_total) AS amount
        FROM receivable_detail p
       WHERE p.batch_id = $1 AND NOT EXISTS (
         SELECT 1 FROM receivable_detail c WHERE c.batch_id = $2 AND trim(c.doc_no) = trim(p.doc_no)
       )
       GROUP BY 1,2,3,4
    ), receipts AS (
      SELECT trim(plan_no) AS plan_no, min(customer) AS customer, count(DISTINCT customer)::int AS customers,
             to_char(max(pay_date) FILTER (WHERE pay_amount > 0), 'YYYY-MM-DD') AS paid_on,
             count(DISTINCT pay_date) FILTER (WHERE pay_amount > 0)::int AS date_count,
             sum(pay_amount) AS paid, sum(unpaid_amount) AS unpaid
        FROM customer_invoice
       WHERE trim(plan_no) IN (SELECT doc_no FROM removed)
       GROUP BY 1
    )
    SELECT r.*, i.* FROM removed r LEFT JOIN receipts i ON i.plan_no = r.doc_no
     ORDER BY r.doc_no`, [prev.id, cur.id])

  const groups = new Map()
  for (const row of rows) {
    const department = normalizeDept(row.department, row.salesperson)
    const customer = row.customer_name || ''
    const key = JSON.stringify([department, customer])
    if (!groups.has(key)) groups.set(key, { department, customer, kinds: new Map() })
    const { kinds } = groups.get(key)
    const kind = paymentKind(row, cur.day)
    if (!kinds.has(kind)) kinds.set(kind, { first: row.doc_no, amount: 0, count: 0 })
    const item = kinds.get(kind)
    item.amount += cents(row.amount)
    item.count++
  }
  const notes = [...groups.values()].map(({ department, customer, kinds }) =>
    ({ department, customer, note: composeNote(kinds) }))
  return { skipped: false, curDate: cur.day, batchId: cur.id, removed: rows.length, notes }
}

export async function autoAnnotatePayments(bizType = 'billed_unpaid', { pool = db, transaction } = {}) {
  if (bizType !== 'billed_unpaid') return { skipped: true, reason: 'only billed_unpaid' }
  return withImportTransaction(pool, async client => {
    if (!transaction) await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
    const plan = await paymentNotePlan(client)
    if (plan.skipped) return plan
    const { notes, curDate, removed } = plan
    // 仅清理由本程序生成且本批已不存在的备注，空差异也须清理。
    const { rows: [counts] } = await client.query(`
      WITH incoming AS (
        SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(department text, customer text, note text)
      ), obsolete AS (
        DELETE FROM ledger_note n
         WHERE n.biz_type='billed_unpaid' AND n.card_key='pay' AND n.source='auto'
           AND NOT EXISTS (SELECT 1 FROM incoming i
                            WHERE n.department=i.department AND n.customer=i.customer)
      ), saved AS (
        INSERT INTO ledger_note (biz_type, card_key, department, customer, note, source, updated_at)
          SELECT 'billed_unpaid', 'pay', department, customer, note, 'auto', now() FROM incoming
        ON CONFLICT (biz_type, card_key, department, customer)
        DO UPDATE SET note=EXCLUDED.note, updated_at=now()
          WHERE ledger_note.source='auto' AND ledger_note.note IS DISTINCT FROM EXCLUDED.note
        RETURNING 1
      )
      SELECT (SELECT count(*)::int FROM saved) AS written,
             (SELECT count(*)::int FROM incoming i JOIN ledger_note n USING (department, customer)
               WHERE n.biz_type='billed_unpaid' AND n.card_key='pay' AND n.source='manual') AS kept
    `, [JSON.stringify(notes)])
    return { skipped: false, curDate, removed, groups: notes.length, written: counts.written, keptManual: counts.kept }
  }, transaction)
}

