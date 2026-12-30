/**
 * TEST_DATABASE_URL points to a local PostgreSQL account with CREATEDB.
 * All fixtures live in a newly created database, removed when the test exits.
 * Run with: node --test server/test/collections.test.mjs
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { Client } from 'pg'
import express from 'express'

const connection = process.env.TEST_DATABASE_URL
test('催款分组、来源追溯、反馈历史与并发写入', { skip: !connection && '需配置本地 TEST_DATABASE_URL' }, async (t) => {
  const url = new URL(connection)
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  const name = 'collection_test_' + randomBytes(8).toString('hex')
  const root = new Client({ connectionString: url.href })
  await root.connect()
  let created = false
  let server, pool
  try {
    await root.query('CREATE DATABASE ' + name)
    created = true
    url.pathname = '/' + name
    process.env.DATABASE_URL = url.href
    process.env.LOGIN_USERS = 'testmember=' + randomBytes(16).toString('hex') + ':member'
    ;({ pool } = await import('../db/pool.js'))
    assert.equal((await pool.query('SELECT current_database() AS name')).rows[0].name, name)
    await pool.query(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'))
    await pool.query(`
      CREATE TABLE customer_recon (contract_no text, exec_date date, project_name text, customer text,
        salesperson text, product_line text, ship_amount numeric, uninvoiced_amount numeric);
      CREATE TABLE customer_invoice (plan_no text, invoice_date date, customer text, salesperson text,
        channel text, invoice_amount numeric, pay_amount numeric, unpaid_amount numeric, pay_date date, expect_pay_date date);
      INSERT INTO import_batch (biz_type, snapshot_date) VALUES
        ('billed_unpaid','2026-12-10'), ('shipped_uninvoiced','2026-12-11'), ('billed_unpaid','2026-12-09');
      INSERT INTO receivable_detail (batch_id,biz_type,doc_no,customer_name,salesperson_raw,salesperson,department,amount_total) VALUES
        (1,'billed_unpaid','B1','客户甲','李','李','甲部',100),
        (1,'billed_unpaid','B1','客户甲','李','李','甲部',200),
        (1,'billed_unpaid','B2','客户甲','王','王','乙部',100),
        (1,'billed_unpaid','B3','客户甲','李','李','甲部',-20),
        (2,'shipped_uninvoiced','S1','客户甲','李','李','甲部',800),
        (3,'billed_unpaid','B-OLD','客户甲','李','李','甲部',800);
      INSERT INTO customer_invoice VALUES ('B1','2026-11-01','客户甲','李','线上营销活动',1050,750,300,'2026-11-19','2026-11-20');
      INSERT INTO customer_recon VALUES ('S1','2026-12-10','项目1','客户甲','李','软件',800,800);
      INSERT INTO detail_note (biz_type,doc_no,note,updated_at,updated_by) VALUES
        ('billed_unpaid','B1','旧反馈','2026-12-01','old'), ('shipped_uninvoiced','S1','开票反馈','2026-12-04','cur');
    `)

    const { default: routes } = await import('../routes/receivable.js')
    const { issueLoginToken, requireLogin } = await import('../services/syncAuth.js')
    const app = express()
    app.use(express.json(), requireLogin, routes)
    server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = 'http://127.0.0.1:' + server.address().port
    const headers = { 'Content-Type': 'application/json', 'X-Auth-Token': issueLoginToken('testmember') }
    async function get(path) {
      const response = await fetch(address + path, { headers })
      assert.equal(response.status, 200, path)
      return response.json()
    }
    const save = (changes) => fetch(address + '/detail/note', {
      method: 'PUT', headers, body: JSON.stringify({ bizType: 'billed_unpaid', docNo: 'B1', ...changes }),
    })

    assert.equal((await fetch(address + '/collections')).status, 401)
    const docs = await get('/collections')
    assert.equal(docs.snapshotDate, '2026-12-10')
    assert.equal(docs.records.length, 2)
    const first = docs.records.find(d => d.docNo === 'B1')
    assert.equal(first.amountTotal, 300)
    assert.equal(first.note, '旧反馈')
    const historyPath = '/detail/note/history?bizType=billed_unpaid&docNo=B1'
    assert.equal((await get(historyPath)).records[0].note, '旧反馈')
    const trace = await get('/customer-debt/trace?customer=客户甲&dept=甲部&salesperson=李')
    assert.equal(trace.records.length, 3)
    assert.equal(trace.records.find(d => d.docNo === 'S1').productLine, '软件')
    assert.equal(trace.contracts[0].shipAmount, 800)
    assert.equal(trace.invoices[0].payAmount, 750)
    const debt = await get('/customer-debt?exportProducts=1')
    assert.equal(debt.rows.find(d => d.salesperson === '李').note_doc_no, 'B1')
    assert.equal(debt.rows.find(d => d.salesperson === '王').board_note, null)
    assert.equal((await pool.query("SELECT to_regclass('detail_note_history') AS t")).rows[0].t, null)

    assert.equal((await save({ promisedDate: '2026-02-29' })).status, 400)
    const promisedDate = '2027-01-01'
    const promised = await (await save({ promisedDate, expectedUpdatedAt: first.updatedAt, expectedPromisedDate: null })).json()
    assert.equal(promised.promisedDate, promisedDate)
    assert.equal(promised.updatedAt, first.updatedAt)
    assert.equal((await save({ note: '过期写入', expectedPromisedDate: null })).status, 409)
    const edited = await (await save({ note: '新反馈' })).json()
    assert.equal(edited.promisedDate, promisedDate)
    assert.equal(edited.updatedBy, 'testmember')
    assert.equal((await save({ note: '新反馈' })).status, 200)
    const history = await get(historyPath)
    assert.equal(history.records.length, 3)
    assert.equal(history.records[2].updatedBy, 'old')
    assert.equal((await save({ note: '', promisedDate: null })).status, 200)
    const latest = await get(historyPath)
    assert.equal(latest.records.length, 4)
    assert.equal(latest.records[0].note, null)
    const cleared = (await get('/collections')).records.find(d => d.docNo === 'B1')
    assert.equal(cleared.note, null)
    assert.equal(cleared.promisedDate, null)
    const race = await Promise.all(['a', 'b'].map(note => save({ note, expectedUpdatedAt: null })))
    assert.deepEqual(race.map(response => response.status).sort(), [200, 409])

    // 两张 WPS 表使用同一组产品线样例，未知前缀的余额仍归入待核对。
    const labels = ['权益商城项目组-营销礼品', '线上平台拓展项目组-营销礼品', '营销礼品', '其他项目组-营销礼品']
    for (const [index, label] of labels.entries()) {
      const shipment = 'G-S' + index
      const invoice = 'G-B' + index
      const amount = 2 ** index
      await pool.query(`
        INSERT INTO receivable_detail (batch_id,biz_type,doc_no,customer_name,salesperson_raw,salesperson,department,amount_total)
        VALUES (2,'shipped_uninvoiced',$1,'礼品客户','李','李','甲部',$3),
               (1,'billed_unpaid',$2,'礼品客户','李','李','甲部',$4)`, [shipment, invoice, amount, amount * 10])
      await pool.query("INSERT INTO customer_recon (contract_no,customer,product_line,uninvoiced_amount) VALUES ($1,'礼品客户',$2,$3)",
        [shipment, label, amount])
      await pool.query("INSERT INTO customer_invoice (plan_no,customer,channel,unpaid_amount) VALUES ($1,'礼品客户',$2,$3)",
        [invoice, label, amount * 10])
    }
    const gifts = (await get('/customer-debt?exportProducts=1&q=礼品客户')).rows[0]
    assert.equal(Number(gifts.pl_mall_gift), 1)
    assert.equal(Number(gifts.pl_online_expansion_gift), 2)
    assert.equal(Number(gifts.pl_marketing_gift), 4)
    const split = new Map(gifts.exportProductBalances.map(item => [item.label, Number(item.amount)]))
    assert.deepEqual(split, new Map([[labels[0], 11], [labels[1], 22], [labels[2], 44], [null, 88]]))
    const giftTrace = await get('/customer-debt/trace?customer=礼品客户&dept=甲部&salesperson=李')
    for (const [entries, size] of [[giftTrace.contracts, 4], [giftTrace.invoices, 4], [giftTrace.records, 8]]) {
      assert.equal(entries.length, size)
      for (const item of entries) {
        const index = Number(item.docNo.at(-1))
        if (index === 3) assert.ok(!labels.slice(0, 3).includes(item.productLine), item.docNo)
        else assert.equal(item.productLine, labels[index], item.docNo)
      }
    }

    // 旧批次的模糊命中超过 2000 条，精确单号只出现在另一条线的最新批次。
    await pool.query(`
      INSERT INTO receivable_detail (batch_id,biz_type,doc_no,customer_name,salesperson_raw,salesperson,amount_total)
        SELECT 3,'billed_unpaid','TRACE-' || i,'追溯样例','王','王',10 FROM generate_series(1,2050) i;
      INSERT INTO receivable_detail (batch_id,biz_type,doc_no,customer_name,salesperson_raw,salesperson,amount_total) VALUES
        (1,'billed_unpaid','TRACE-1','追溯样例','王','王',12.34),
        (1,'billed_unpaid','TRACE-1','追溯样例','王','王',-1),
        (2,'shipped_uninvoiced','TRACE','追溯样例','李','李',9),
        (2,'shipped_uninvoiced','TRACE-1','追溯样例','李','李',5),
        (2,'shipped_uninvoiced','X%_','特殊客户','李','李',1)
    `)
    const traceDoc = term => get('/trace?docNo=' + encodeURIComponent(term))
    await t.test('精确单号优先于模糊命中，不受候选条数限制', async () => {
      const exact = await traceDoc(' trace ')
      assert.equal(exact.match, 'exact')
      assert.equal(exact.series.length, 1)
      assert.equal(exact.series[0].docNo, 'TRACE')
      assert.equal(exact.series[0].inLatest, true)
    })
    await t.test('候选按业务线和单号去重，返回最新 50 条和准确总数', async () => {
      const result = await traceDoc('追溯样例')
      assert.equal(result.match, 'fuzzy')
      assert.equal(result.candidatesTotal, 2052)
      assert.equal(result.candidates.length, 50)
      assert.equal(result.candidatesTruncated, true)
      assert.deepEqual(result.candidates.slice(0, 3).map(c => [c.docNo, c.lastDate, c.lastAmount, c.inLatest]), [
        ['TRACE', '2026-12-11', 9, true], ['TRACE-1', '2026-12-11', 5, true],
        ['TRACE-1', '2026-12-10', 11.34, true],
      ])
    })
    await t.test('单据分线保留跨批次变化，同批多行合计，模糊查询转义通配符', async () => {
      const { series } = await traceDoc('TRACE-1')
      assert.equal(series.length, 2)
      const billed = series.find(item => item.bizType === 'billed_unpaid')
      assert.deepEqual(billed.points.map(p => [p.amount, p.delta, p.dupRows]), [[10, null, 0], [11.34, 1.34, 2]])
      const special = await traceDoc('%_')
      assert.deepEqual(special.candidates.map(c => c.docNo), ['X%_'])
      assert.equal(special.candidatesTruncated, false)
      assert.equal((await traceDoc('未匹配')).match, 'none')
    })
    await t.test('数字单号保留 2000 批后的记录，最新快照状态正确', async () => {
      await pool.query(`
        WITH extra AS (
          INSERT INTO import_batch (biz_type,snapshot_date)
            SELECT 'billed_unpaid',DATE '2018-01-01' + i FROM generate_series(1,2001) i
            RETURNING id
        )
        INSERT INTO receivable_detail (batch_id,biz_type,doc_no,customer_name,salesperson_raw,salesperson,amount_total)
          SELECT id,'billed_unpaid','2000-123','历史样例','王','王',10 FROM extra
          UNION ALL SELECT 1,'billed_unpaid','2000-123','历史样例','王','王',12
      `)
      const { series: [line] } = await traceDoc('2000-123')
      assert.equal(line.points.length, 2002)
      assert.equal(line.lastDate, '2026-12-10')
      assert.equal(line.inLatest, true)
      assert.equal(line.points.at(-1).delta, 2)
    })
  } finally {
    if (server) await new Promise(resolve => server.close(resolve))
    if (pool) await pool.end()
    if (created) await root.query('DROP DATABASE ' + name)
    await root.end()
  }
})
