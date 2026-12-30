import { statSync } from 'node:fs'
import path from 'node:path'
import { importExcel, importCustomerPlatformUnpaid } from './importer.js'
import { importCustomerInvoice, importCustomerRecon, CUSTOMER_INVOICE_OUT_NAME } from './customerInvoice.js'
import { todayDate } from '../utils/date.js'
import { withImportTransaction } from './importTransaction.js'

// SQL identifiers and WPS sheet names come only from this fixed registry.
export const syncSources = [
  {
    key: 'billed_unpaid', label: '已开票未回款', kdocsName: '未回款', file: '(已开票未回款-每天)未回款.xlsx',
    table: 'receivable_detail', document: 'doc_no', amount: 'amount_total', importer: importExcel,
  },
  {
    key: 'shipped_uninvoiced', label: '已发货未开票', kdocsName: '未开票', file: '(已发货未开票-每天)未开票.xlsx',
    table: 'receivable_detail', document: 'doc_no', amount: 'amount_total', importer: importExcel,
  },
  {
    key: 'customer_platform_unpaid', label: '客户平台未回款', kdocsName: '客户平台', file: '(客户未回款平台)未回款.xlsx',
    table: 'customer_platform_unpaid', document: 'customer_order_no', amount: 'sales_amount', importer: importCustomerPlatformUnpaid,
  },
  {
    key: 'customer_invoice', label: '客户开票明细', kdocsName: '客户开票', file: CUSTOMER_INVOICE_OUT_NAME,
    table: 'customer_invoice', document: 'plan_no', amount: 'invoice_amount', secondAmount: 'pay_amount', importer: importCustomerInvoice, report: true,
  },
  {
    key: 'customer_recon', label: '客户对账明细', kdocsName: '客户对账', file: '(客户对账明细表)对账.xlsx',
    table: 'customer_recon', document: 'contract_no', amount: 'uninvoiced_amount', secondAmount: 'ship_amount', importer: importCustomerRecon, report: true,
  },
]

// “未回款”和“客户开票”来自 WPS 同一张表。regularSources 仅供不带参数的命令行使用。
const isInvoice = key => key === 'billed_unpaid' || key === 'customer_invoice'
export const regularSources = syncSources.filter(({ key }) => key !== 'customer_recon')

export function selectedSources(source) {
  if (source === 'all') return syncSources
  return syncSources.filter(({ key }) => isInvoice(source) ? isInvoice(key) : key === source)
}

export function compareDocuments(before, after) {
  let added = 0
  let modified = 0
  for (const [number, content] of after) {
    if (!before.has(number)) added++
    else if (before.get(number) !== content) modified++
  }
  return { added, removed: before.size + added - after.size, modified }
}

// Count each document once, including all its lines in a stable order. Do not
// expose document numbers, notes or row data in the sync log.
async function readDocuments(client, source, imported) {
  const params = []
  const amount = source.key === 'shipped_uninvoiced' ? 'COALESCE(wps_amount, amount_total)' : source.amount
  let condition = ''
  if (source.table === 'receivable_detail') {
    condition = imported
      ? 'WHERE batch_id = $1'
      : 'WHERE batch_id = (SELECT id FROM import_batch WHERE biz_type = $1 ORDER BY snapshot_date DESC, id DESC LIMIT 1)'
    params.push(imported ? imported.batchId : source.key)
  } else if (source.table === 'customer_platform_unpaid') {
    condition = imported
      ? 'WHERE snapshot_date = $1'
      : 'WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM customer_platform_unpaid)'
    if (imported) params.push(imported.snapshotDate)
  }
  const { rows } = await client.query(
    `WITH data AS (
       SELECT NULLIF(TRIM(${source.document}), '') AS number, ${amount} AS amount,
              ${source.secondAmount || '0'} AS secondary,
              md5((to_jsonb(t) - ARRAY['id','batch_id','created_at','imported_at','snapshot_date','manual_reminder'])::text) AS signature
         FROM ${source.table} t ${condition}
     )
     SELECT number, COUNT(*)::int AS lines, ROUND(SUM(SUM(amount)) OVER (), 2) AS batch_total, SUM(secondary) AS secondary,
            md5(string_agg(signature, '' ORDER BY signature)) AS signature
       FROM data GROUP BY number`,
    params,
  )
  const documents = new Map()
  let count = 0
  let secondaryCents = 0
  for (const row of rows) {
    count += row.lines
    secondaryCents += Math.round(Number(row.secondary) * 100)
    if (row.number) documents.set(row.number, row.signature)
  }
  return { documents, count, amount: Number(rows[0]?.batch_total || 0), secondary: secondaryCents / 100 }
}

async function syncFile(pool, source, xlsxPath, snapshotDate, transaction) {
  const before = await readDocuments(transaction || pool, source)
  let metrics
  const imported = await source.importer(pool, {
    bizType: source.key, xlsxPath, snapshotDate, transaction,
    async verify(client, expected) {
      const saved = await readDocuments(client, source, { ...expected, snapshotDate })
      // Core amounts can differ slightly when PostgreSQL rounds each source
      // line instead of the grand total. Preserve the existing 0.50 tolerance.
      if (!saved.count || saved.count !== expected.rows ||
          Math.abs(saved.amount - expected.amount) > (source.report ? 0.001 : 0.5) ||
          (source.secondAmount && Math.abs(saved.secondary - expected.secondary) > 0.001)) {
        throw new Error('源表与入库条数或金额不一致，本表已回滚')
      }
      metrics = {
        totalAmount: saved.amount,
        sourceAmount: expected.amount,
        changes: compareDocuments(before.documents, saved.documents),
      }
    },
  })
  return { ...imported, metrics }
}

function exportVersion(filePath) {
  const stat = statSync(filePath, { bigint: true, throwIfNoEntry: false })
  return stat ? `${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}` : null
}

export async function runSourceBatch({
  pool, sources, dir, pull, log, offline = false, version = exportVersion,
  importFile = (source, file, date, tx) => syncFile(pool, source, file, date, tx),
}) {
  // 重试某张表时同样补齐关联表。仅显式离线导入可读取已有文件。
  if (sources.some(({ key }) => isInvoice(key))) {
    sources = syncSources.filter(s => isInvoice(s.key) || sources.some(item => item.key === s.key))
  }
  const files = sources.map((source) => {
    const file = path.join(dir, source.file)
    return { source, file, before: version(file), result: { key: source.key, label: source.label, status: 'failed' } }
  })
  const { ok } = offline ? { ok: true } : await pull(sources)
  const snapshotDate = todayDate()
  if (ok) log(offline ? '=== 导入指定目录中的本地文件 ===' : '=== [2/2] 导入本轮数据 ===')
  const pair = files.filter(item => isInvoice(item.source.key))
  const groups = files.filter(item => !isInvoice(item.source.key)).map(item => [item])
  if (pair.length) groups.unshift(pair)
  for (const group of groups) {
    const label = group.map(item => item.source.label).join('、')
    try {
      const missing = group.find(({ file, before }) => {
        const current = version(file)
        return !ok || !current || (!offline && current === before)
      })
      if (missing) {
        const reason = missing.source.label + (offline ? '缺少文件' : '本轮未取得新文件')
        for (const { result } of group) result.reason = reason
        log(`  ✖ ${label}：${reason}，保留上一份数据`)
        continue
      }
      async function importGroup(transaction) {
        const saved = []
        for (const { source, file } of group) saved.push(await importFile(source, file, snapshotDate, transaction))
        return saved
      }
      const saved = group === pair ? await withImportTransaction(pool, importGroup) : await importGroup()
      const importedAt = new Date().toISOString()
      saved.forEach((imported, index) => {
        const { result } = group[index]
        if (imported.duplicateOf) {
          result.status = 'unchanged'
          result.reason = `与 ${imported.duplicateOf} 重复`
          log(`  · ${result.label}：${result.reason}，保留已有快照`)
          return
        }
        Object.assign(result, imported.metrics, {
          status: 'updated', rows: imported.inserted, importedAt,
          skippedRows: imported.skippedCount ?? imported.skipped ?? 0,
          warnings: imported.warnings?.length || 0,
        })
        log(`  ✔ ${result.label}：已更新 ${result.rows} 条，跳过 ${result.skippedRows} 行，${result.warnings} 条提醒`)
      })
    } catch (error) {
      const skipped = error.code === 'SOURCE_DIRTY'
      for (const { result } of group) {
        result.status = skipped ? 'skipped' : 'failed'
        result.reason = skipped ? '源表异常，保留原数据' : '导入失败，保留原数据'
      }
      log(`  ${skipped ? '⚠ 跳过' : '✖ 更新失败'} ${label}：${error.message}`)
    }
  }
  return files.map(({ result }) => result)
}

export function summarizeResults(results) {
  const count = (status) => results.filter((result) => result.status === status).length
  const failed = count('failed')
  const skipped = count('skipped')
  const counts = [`已更新 ${count('updated')} 张`]
  if (count('unchanged')) counts.push(`重复 ${count('unchanged')} 张`)
  if (skipped) counts.push(`跳过 ${skipped} 张`)
  if (failed) counts.push(`失败 ${failed} 张`)
  return { ok: !failed && !skipped, retry: failed > 0, message: counts.join('，') }
}
