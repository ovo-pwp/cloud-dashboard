import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client, Pool } from 'pg'
import XLSX from 'xlsx'
import { runSourceBatch, selectedSources } from '../services/syncSources.js'

function writeWorkbook(file, header, row) {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([header, row]), '模拟数据')
  XLSX.writeFile(book, file)
}

const connection = process.env.TEST_DATABASE_URL
test('客户开票与已开票未回款同轮提交，第二张表写入失败则整组回滚', {
  skip: !connection && '需配置本地 TEST_DATABASE_URL',
}, async (t) => {
  const url = new URL(connection)
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  const sources = selectedSources('customer_invoice')
  assert.deepEqual(sources.map(source => source.key), ['billed_unpaid', 'customer_invoice'])
  const dir = mkdtempSync(join(tmpdir(), 'invoice-pair-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const name = 'invoice_pair_' + randomBytes(8).toString('hex')
  const root = new Client({ connectionString: url.href })
  await root.connect()
  let created = false
  let pool
  try {
    await root.query('CREATE DATABASE ' + name)
    created = true
    url.pathname = '/' + name
    pool = new Pool({ connectionString: url.href })
    assert.equal((await pool.query('SELECT current_database() AS name')).rows[0].name, name)
    await pool.query(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'))
    // 强制第二张表在清空旧记录之后失败，覆盖实际入库事务的回滚路径。
    await pool.query(`CREATE TABLE customer_invoice (
      plan_no text CHECK (plan_no <> 'TEST-BAD'), apply_date date, apply_type text, channel text,
      company text, customer text, salesperson text, invoice_date date, invoice_amount numeric,
      invoice_status text, refund_status text, invoice_type text, pay_date date, pay_amount numeric,
      unpaid_amount numeric, product text, sub_contract text, remark text, expect_pay_date date
    )`)

    function run(docNo, unpaid) {
      return runSourceBatch({
        pool, sources, dir, log() {},
        async pull() {
          writeWorkbook(join(dir, sources[0].file),
            ['开票方案编号', '开票日期', '分类', '挂账客户', '权限', '业务员', '已开票未回款',
              '3个月以上未回款', '3个月未回款', '2个月未回款', '1个月未回款', '当月未回款'],
            [docNo, '2026-12-01', '当月未回款', '测试客户', '', '测试销售', unpaid, 0, 0, 0, 0, unpaid])
          writeWorkbook(join(dir, sources[1].file),
            ['开票方案编号', '开票日期', '挂账客户', '业务员', '开票金额', '回款金额', '已开票未回款'],
            [docNo, '2026-12-01', '测试客户', '测试销售', unpaid + 50, 50, unpaid])
          return { ok: true }
        },
      })
    }

    async function snapshot() {
      const batches = await pool.query('SELECT id, total_amount::float8 AS total FROM import_batch')
      const debt = await pool.query('SELECT doc_no, amount_total::float8 AS balance FROM receivable_detail')
      const invoice = await pool.query('SELECT plan_no, invoice_amount::float8 AS amount FROM customer_invoice')
      return { batches: batches.rows, debt: debt.rows, invoice: invoice.rows }
    }

    assert.deepEqual((await run('TEST-1', 100)).map(row => row.status), ['updated', 'updated'])
    const first = await snapshot()
    assert.equal(first.batches.length, 1)
    assert.equal(first.batches[0].total, 100)
    assert.deepEqual(first.debt, [{ doc_no: 'TEST-1', balance: 100 }])
    assert.deepEqual(first.invoice, [{ plan_no: 'TEST-1', amount: 150 }])
    assert.deepEqual((await run('TEST-BAD', 240)).map(row => row.status), ['failed', 'failed'])
    assert.deepEqual(await snapshot(), first)
  } finally {
    if (pool) await pool.end()
    if (created) await root.query('DROP DATABASE ' + name)
    await root.end()
  }
})
