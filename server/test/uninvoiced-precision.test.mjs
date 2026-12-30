import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client, Pool } from 'pg'
import XLSX from 'xlsx'
import { importExcel } from '../services/importer.js'

function writeSnapshot(file, rawAmounts) {
  const header = [
    '合同执行编号', '执行日期', '分类', '挂账客户', '权限', '业务员', '已发货未开票',
    '3个月以上未开票', '3个月未开票', '2个月未开票', '1个月未开票', '当月未开票',
    '备注', '地址', '行系', '部门',
  ]
  const records = [12, 32, 5].map((amount, index) => [
    'TEST-' + index, '2026-12-01', '当月未开票', '模拟客户', '', '模拟销售',
    amount, 0, 0, 0, 0, amount, '', '', '', '模拟部门',
  ])
  if (rawAmounts) {
    header.push('WPS未开票原值')
    records.forEach((row, index) => row.push(rawAmounts[index]))
  }
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([header, ...records]), '未开票')
  XLSX.writeFile(book, file)
}

const connection = process.env.TEST_DATABASE_URL
test('未开票按 WPS 原值汇总，兼容旧表，遇到冲突保留原批次', {
  skip: !connection && '需配置本地 TEST_DATABASE_URL',
}, async (t) => {
  const url = new URL(connection)
  const root = new Client({ connectionString: url.href })
  assert.ok(['localhost', '127.0.0.1', '::1'].includes(root.connectionParameters.host))
  const name = 'uninvoiced_precision_' + randomBytes(8).toString('hex')
  const dir = mkdtempSync(join(tmpdir(), 'uninvoiced-precision-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const xlsxPath = join(dir, '模拟未开票.xlsx')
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

    function run(rawAmounts) {
      writeSnapshot(xlsxPath, rawAmounts)
      return importExcel(pool, { bizType: 'shipped_uninvoiced', xlsxPath, snapshotDate: '2026-12-28' })
    }

    async function snapshot() {
      const { rows } = await pool.query(`
        SELECT b.id, b.total_amount::float8 AS total,
               array_agg(d.amount_total::float8 ORDER BY d.doc_no) AS amounts,
               array_agg(d.amount_current::float8 ORDER BY d.doc_no) AS aging,
               array_agg(d.wps_amount::float8 ORDER BY d.doc_no) AS originals
          FROM import_batch b JOIN receivable_detail d ON d.batch_id = b.id
         GROUP BY b.id`)
      assert.equal(rows.length, 1)
      return rows[0]
    }

    await run()
    const legacy = await snapshot()
    assert.equal(legacy.total, 49)
    assert.deepEqual(legacy.amounts, [12, 32, 5])

    await run(['12.004', '32.004', '5.000'])
    const current = await snapshot()
    assert.equal(current.total, 49.01)
    assert.deepEqual(current.originals, [12.004, 32.004, 5])
    assert.deepEqual(current.amounts, [12, 32, 5])
    assert.deepEqual(current.aging, [12, 32, 5])

    await assert.rejects(run(['12.004', '999.004', '5.000']))
    assert.deepEqual(await snapshot(), current)
  } finally {
    if (pool) await pool.end()
    if (created) await root.query('DROP DATABASE ' + name)
    await root.end()
  }
})
