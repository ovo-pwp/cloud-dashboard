/** 自动备注和看板共用 WPS 回款分类，人工备注始终优先。 */
import { pool as db } from '../db/pool.js'
import { withImportTransaction } from './importTransaction.js'
import { readPaymentBreakdown } from './paymentBreakdown.js'

const money = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
function composeNote(kinds) {
  return [...kinds].map(([kind, item]) => {
    const amount = money.format(item.amount / 100)
    if (kind === '正常回款' || item.count > 1) return `${kind} ${item.count} 笔 ${amount}`
    return `${item.first} ${amount} ${kind}`
  }).join('；').slice(0, 500)
}

export async function paymentNotePlan(client) {
  const query = client.query.bind(client)
  const { rows: [cur, prev] } = await query(`
    SELECT id, to_char(snapshot_date, 'YYYY-MM-DD') AS d
      FROM import_batch WHERE biz_type = 'billed_unpaid'
     ORDER BY snapshot_date DESC, id DESC LIMIT 2`)
  if (!cur) return { skipped: true, reason: '缺少未回款快照' }
  const rowsFor = async batch => batch ? (await query(`
    SELECT doc_no, customer_name, department, salesperson, amount_total AS amt
      FROM receivable_detail WHERE batch_id=$1 ORDER BY doc_no`, [batch.id])).rows : []
  const previous = await rowsFor(prev)
  const current = await rowsFor(cur)
  const breakdown = await readPaymentBreakdown(query, { batch: cur, previous, current, hasPrevious: !!prev })
  if (!breakdown.ready) return { skipped: true, reason: '开票明细与未回款未同批更新，保留已有备注' }

  const groups = new Map()
  for (const group of ['backfill', 'refunds', 'review', 'today']) {
    for (const row of breakdown[group]) {
      const { department, customer_name: customer } = row
      if (!customer) continue
      const key = JSON.stringify([department, customer])
      if (!groups.has(key)) groups.set(key, { department, customer, kinds: new Map() })
      const { kinds } = groups.get(key)
      const kind = group === 'backfill' ? '补录 ' + row.payDate.slice(5).replace('-', '/') : row.reason
      if (!kinds.has(kind)) kinds.set(kind, { first: row.doc_no, amount: 0, count: 0 })
      const item = kinds.get(kind)
      item.amount += Math.round(row.amt * 100)
      item.count++
    }
  }
  const notes = [...groups.values()].map(({ department, customer, kinds }) =>
    ({ department, customer, note: composeNote(kinds) }))
  const open = new Set(current.map(r => r.doc_no))
  const removed = new Set(previous.filter(r => !open.has(r.doc_no)).map(r => r.doc_no)).size
  return { skipped: false, curDate: cur.d, batchId: cur.id, removed, notes }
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

