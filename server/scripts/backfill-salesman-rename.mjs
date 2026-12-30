/**
 * 业务员改名回填
 *
 * 取数侧已经加了 `SALESMAN_ALIAS`，但**历史批次是按旧名入库的**，而且「重复批跳过」
 * 不会重写旧批次 ⇒ 不跑这个脚本，趋势/快照里还是旧名字。
 *
 * 用法：node server/scripts/backfill-salesman-rename.mjs 旧名 新名 [--apply]
 * 🔴 `receivable_detail.salesperson_raw` **不动**（那是源表原值，留着对账）。
 */
import 'dotenv/config'
import { query, pool } from '../db/pool.js'

const FROM = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : ''
const TO = process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : ''
if (!FROM || !TO) throw new Error('请明确提供旧名和新名')
const APPLY = process.argv.includes('--apply')

const TARGETS = [
  'receivable_detail',
  'customer_debt_daily',
  'customer_debt_product',
  'customer_recon',
  'customer_invoice',
  'customer_platform_unpaid',
]

let total = 0
for (const t of TARGETS) {
  try {
    const { rows } = await query(`SELECT COUNT(*)::int n FROM ${t} WHERE salesperson = $1`, [FROM])
    const n = rows[0].n
    if (!n) { console.log(`- ${t}: 0`); continue }
    if (APPLY) {
      const r = await query(`UPDATE ${t} SET salesperson = $1 WHERE salesperson = $2`, [TO, FROM])
      console.log(`- ${t}: ${r.rowCount} 行 已改为 ${TO}`)
    } else {
      console.log(`- ${t}: ${n} 行待改（预演）`)
    }
    total += n
  } catch (e) {
    console.log(`- ${t}: 跳过（${e.message}）`)
  }
}
console.log(`\n${APPLY ? '已写库' : '预演'}：${FROM} → ${TO}，共 ${total} 行${APPLY ? '' : '，加 --apply 才写入'}`)
await pool.end()
