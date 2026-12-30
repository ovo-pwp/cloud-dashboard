/**
 * 可选演示数据。仅在 init-handoff.mjs 完成后、启动 API 前运行一次。
 * 所有名称与单号均为虚构，金额以分维护，日期相对上海时区的当天计算。
 */
import { fileURLToPath, pathToFileURL } from 'node:url'

const tables = [
  'import_batch', 'receivable_detail', 'customer_platform_unpaid', 'customer_invoice',
  'customer_recon', 'customer_debt_daily', 'login_log', 'sync_run', 'detail_note',
  'detail_note_history', 'dept_note', 'ledger_note',
]
const customers = {
  A: ['演示客户甲', '演示销售甲', '销售一部', '营销礼品'],
  B: ['演示客户乙', '演示销售乙', '销售二部', '活动策划'],
  C: ['演示客户丙', '演示销售甲', '销售一部', '立减金'],
}
// 编号、客户、金额（分）、发货/开票/收款分别距今几天。空值表示尚未发生。
const orders = [
  ['A1', 'A', 120000, 9, 7, 0],
  ['B1', 'B', 300050, 150, 135, null],
  ['C1', 'C', 95075, 1, 0, null],
  ['B2', 'B', 60000, 40, null, null],
  ['A2', 'A', 80025, 0, null, null],
]
const money = cents => (cents / 100).toFixed(2)
const month = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7))
class SeedError extends Error {}

export function localDatabase(connectionString) {
  let url
  try { url = new URL(connectionString) } catch {
    throw new SeedError('请显式设置本地开发库 DATABASE_URL')
  }
  // 不允许通过连接参数另行覆盖主机、库名或连接选项。
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]', 'db'].includes(url.hostname) ||
      url.search || url.hash || !/^\/[^/]+$/.test(url.pathname)) {
    throw new SeedError('仅允许 localhost、127.0.0.1、[::1] 或 db，须指定库名且不能带额外参数')
  }
  const database = decodeURIComponent(url.pathname.slice(1))
  if (/^(postgres|template0|template1)$/i.test(database)) throw new SeedError('禁止向系统库写入演示数据')
  return database
}

async function checkEmpty(client, database) {
  const { rows: [target] } = await client.query(`
    SELECT current_database() AS name, to_char(current_date,'YYYY-MM-DD') AS today,
           EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE c.relkind IN ('r','p','f','m')
                      AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
                      AND (n.nspname <> 'public' OR c.relname <> ALL($1::text[]))) AS other_tables`, [tables])
  if (target.name !== database || target.other_tables !== false) throw new SeedError('目标库不符合独立开发库要求')
  // 先锁定再检查，拒绝与登录、同步或另一次填充并发写入。
  await client.query(`LOCK TABLE ${tables.join(', ')} IN SHARE ROW EXCLUSIVE MODE NOWAIT`)
  const occupied = tables.map(name => `EXISTS (SELECT FROM ${name})`).join(' OR ')
  const { rows: [status] } = await client.query(`SELECT ${occupied} AS occupied`)
  if (status.occupied !== false) throw new SeedError('库内已有记录，已拒绝写入演示数据')
  return target.today
}

export async function seedEmptyDatabase(client, database) {
  await client.query('BEGIN')
  try {
    await client.query('SET LOCAL search_path TO public')
    await client.query("SET LOCAL TIME ZONE 'Asia/Shanghai'")
    const today = await checkEmpty(client, database)
    const day = n => n === null ? null : new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10)
    for (const [id, customer, amount, shipped, billed, paid] of orders) {
      const [name, seller, , line] = customers[customer]
      await client.query(`
        INSERT INTO customer_recon
          (contract_no, exec_date, project_name, customer, salesperson, product_line,
           ship_amount, offline_amount, platform_amount, ltc_amount, opening_debt, uninvoiced_amount)
        VALUES ($1,$2,'虚构演示项目',$3,$4,$5,$6,$7,0,0,0,$8)`,
      ['DEMO-S-' + id, day(shipped), name, seller, line, money(amount),
        billed === null ? 0 : money(amount), billed === null ? money(amount) : 0])
      if (billed === null) continue
      // 使用默认 now()，与今日 import_batch 共用事务时间，回款核对才会识别为同批。
      await client.query(`
        INSERT INTO customer_invoice
          (plan_no, invoice_date, customer, salesperson, channel, invoice_status, invoice_amount,
           pay_date, pay_amount, unpaid_amount)
        VALUES ($1,$2,$3,$4,$5,'已开票',$6,$7,$8,$9)`,
      ['DEMO-I-' + id, day(billed), name, seller, line, money(amount), day(paid),
        paid === null ? 0 : money(amount), paid === null ? money(amount) : 0])
    }

    for (const ago of [1, 0]) {
      for (const invoiced of [true, false]) {
        const biz = invoiced ? 'billed_unpaid' : 'shipped_uninvoiced'
        const active = orders.filter(([, , , ship, bill, pay]) => invoiced
          ? bill !== null && bill >= ago && (pay === null || pay < ago)
          : ship >= ago && (bill === null || bill < ago))
        const total = active.reduce((sum, row) => sum + row[2], 0)
        const { rows: [batch] } = await client.query(`
          INSERT INTO import_batch (biz_type, snapshot_date, row_count, total_amount, source_file, imported_at)
          VALUES ($1,$2,$3,$4,'虚构演示数据',now() - $5::integer * interval '1 day') RETURNING id`,
        [biz, day(ago), active.length, money(total), ago])
        for (const [id, customer, amount, ship, bill] of active) {
          const [name, seller, dept] = customers[customer]
          const date = day(invoiced ? bill : ship)
          const age = Math.min(4, month(day(ago)) - month(date))
          const category = ['当月', '一个月', '两个月', '三个月', '三个月以上'][age] + (invoiced ? '未回款' : '未开票')
          const buckets = [0, 1, 2, 3, 4].map(n => n === age ? money(amount) : 0)
          await client.query(`
            INSERT INTO receivable_detail
              (batch_id, biz_type, doc_no, doc_date, aging_category, customer_name, salesperson_raw,
               salesperson, department, amount_total, wps_amount, amount_current, amount_1m, amount_2m,
               amount_3m, amount_over3m)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
          [batch.id, biz, (invoiced ? 'DEMO-I-' : 'DEMO-S-') + id, date, category, name, seller,
            dept, money(amount), invoiced ? null : money(amount), ...buckets])
        }
      }
    }
    await client.query(`
      INSERT INTO customer_debt_daily
        (snapshot_date,customer_name,dept,salesperson,total_receivable,uninvoiced_amount,unpaid_amount)
      SELECT b.snapshot_date,d.customer_name,d.department,d.salesperson,SUM(d.amount_total),
             COALESCE(SUM(d.amount_total) FILTER (WHERE d.biz_type='shipped_uninvoiced'),0),
             COALESCE(SUM(d.amount_total) FILTER (WHERE d.biz_type='billed_unpaid'),0)
        FROM receivable_detail d JOIN import_batch b ON b.id=d.batch_id
       GROUP BY b.snapshot_date,d.customer_name,d.department,d.salesperson`)
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  }
}

async function main() {
  if (process.argv.length !== 2) throw new SeedError('请运行 node server/db/seed-handoff.mjs，无需额外参数')
  const { config } = await import('dotenv')
  config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true })
  const connectionString = process.env.DATABASE_URL
  const database = localDatabase(connectionString)
  const { Client } = await import('pg')
  const client = new Client({ connectionString, connectionTimeoutMillis: 10000 })
  try {
    await client.connect()
    await seedEmptyDatabase(client, database)
    console.log('已写入虚构演示数据，共 2 天、4 批、8 条明细，含 1 笔正常回款。')
  } finally {
    await client.end()
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(error => {
    if (error instanceof SeedError) console.error(error.message)
    else console.error(`演示数据写入失败（${error.code || '未知错误'}），请检查开发库配置、结构和运行状态。`)
    process.exitCode = 1
  })
}
