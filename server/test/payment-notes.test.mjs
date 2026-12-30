import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { Client } from 'pg'

const connection = process.env.TEST_DATABASE_URL
test('按同批开票表识别当日回款和跨月补录，保护人工备注并清理过期自动备注', {
  skip: !connection && '需配置本地 TEST_DATABASE_URL',
}, async () => {
  const url = new URL(connection)
  const root = new Client({ connectionString: url.href })
  assert.ok(['localhost', '127.0.0.1', '::1'].includes(root.connectionParameters.host))
  const name = 'payment_notes_' + randomBytes(8).toString('hex')
  const originalUrl = process.env.DATABASE_URL
  await root.connect()
  let created = false
  let testPool
  try {
    await root.query('CREATE DATABASE ' + name)
    created = true
    url.pathname = '/' + name
    process.env.DATABASE_URL = url.href
    const db = await import('../db/pool.js')
    testPool = db.pool
    assert.equal((await testPool.query('SELECT current_database() AS name')).rows[0].name, name)
    const { autoAnnotatePayments } = await import('../services/autoNote.js')
    const annotate = () => autoAnnotatePayments('billed_unpaid', { pool: testPool })
    const notes = async () => (await testPool.query(
      "SELECT customer, note, source FROM ledger_note WHERE biz_type='billed_unpaid' AND card_key='pay' ORDER BY customer"
    )).rows

    await testPool.query(`
      CREATE TABLE import_batch (id int PRIMARY KEY, biz_type text, snapshot_date date, imported_at timestamptz);
      CREATE TABLE receivable_detail (batch_id int, doc_no text, amount_total numeric,
        customer_name text, department text, salesperson text);
      CREATE TABLE customer_invoice (plan_no text, customer text, pay_date date, pay_amount numeric,
        unpaid_amount numeric, imported_at timestamptz, invoice_date date, salesperson text,
        invoice_status text, refund_status text);
      CREATE TABLE pay_info (doc_no text PRIMARY KEY, pay_date text, pay_amt numeric, unpaid numeric, pulled_at timestamptz);
      CREATE TABLE ledger_note (biz_type text, card_key text, department text, customer text, source text,
        note text, updated_at timestamptz DEFAULT now(), PRIMARY KEY (biz_type, card_key, department, customer));
      INSERT INTO import_batch VALUES
        (1,'billed_unpaid','2026-12-15','2026-12-15 09:00+08'),
        (2,'billed_unpaid','2026-12-16','2026-12-16 09:00+08');
      INSERT INTO receivable_detail
        SELECT 1, 'DEMO-' || i, 100,
               CASE WHEN i <= 2 THEN '补录客户' WHEN i IN (3,4) THEN '混合客户'
                    WHEN i = 5 THEN '人工客户' ELSE '当日客户' END, '示例部门', '演示销售'
          FROM generate_series(1,27) AS i;
      INSERT INTO customer_invoice (plan_no,customer,pay_date,pay_amount,unpaid_amount,imported_at)
        SELECT doc_no, customer_name,
               CASE WHEN doc_no IN ('DEMO-1','DEMO-2','DEMO-3') THEN DATE '2026-11-30' ELSE DATE '2026-12-16' END,
               amount_total, 0, '2026-12-16 09:00+08'
          FROM receivable_detail;
      INSERT INTO pay_info
        SELECT doc_no, '', 0, amount_total, '2026-12-01 09:00+08' FROM receivable_detail;
      INSERT INTO ledger_note (biz_type,card_key,department,customer,source,note) VALUES
        ('billed_unpaid','pay','示例部门','人工客户','manual','人工确认已收款'),
        ('billed_unpaid','pay','示例部门','上期客户','auto','过期自动备注');
    `)

    const result = await annotate()
    assert.equal(result.skipped, false)
    assert.equal(result.removed, 27)
    assert.equal(result.keptManual, 1)
    const saved = await notes()
    const byCustomer = new Map(saved.map(row => [row.customer, row.note]))
    assert.equal(byCustomer.has('上期客户'), false)
    assert.match(byCustomer.get('当日客户'), /正常回款\s*22\s*笔\s*2,?200/)
    assert.match(byCustomer.get('补录客户'), /补录\s*11\/30\s*2\s*笔\s*200/)
    assert.match(byCustomer.get('混合客户'), /补录\s*11\/30/)
    assert.match(byCustomer.get('混合客户'), /正常回款\s*1\s*笔\s*100/)
    for (const { note } of saved) assert.doesNotMatch(note, /无回款记录|源表删行|只回/)

    await testPool.query(`
      UPDATE customer_invoice SET pay_date=NULL,pay_amount=0,refund_status='退票红冲不重开'
        WHERE plan_no='DEMO-1';
      INSERT INTO customer_invoice (plan_no,customer,invoice_date,pay_date,pay_amount,unpaid_amount,imported_at)
        VALUES ('NEW','同日客户','2026-12-16','2026-12-16',65,0,'2026-12-16 09:00+08');
    `)
    await annotate()
    const reclassified = await notes()
    assert.match(reclassified.find(r => r.customer === '补录客户').note, /退票红冲不重开/)
    assert.match(reclassified.find(r => r.customer === '同日客户').note, /当日开票回款/)
    await testPool.query("UPDATE customer_invoice SET imported_at = '2026-12-15 09:00+08', pay_date = NULL")
    assert.equal((await annotate()).skipped, true)
    assert.deepEqual(await notes(), reclassified)

    await testPool.query("INSERT INTO import_batch VALUES (3,'billed_unpaid','2026-12-17','2026-12-17 09:00+08')")
    await testPool.query("UPDATE customer_invoice SET imported_at = '2026-12-17 09:00+08', pay_date = '2026-12-16'")
    assert.equal((await annotate()).removed, 0)
    assert.deepEqual(await notes(), [{ customer: '人工客户', note: '人工确认已收款', source: 'manual' }])
  } finally {
    if (originalUrl === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = originalUrl
    if (testPool) await testPool.end()
    if (created) await root.query('DROP DATABASE ' + name)
    await root.end()
  }
})
