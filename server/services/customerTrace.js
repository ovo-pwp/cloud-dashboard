import { normalizeCustomerName, sourceCustomerNamesByLiveName } from '../utils/customerName.js'
import { withCollectionSnapshot } from './collectionNotes.js'

/** 客户总览与详情共享客户名匹配规则。精确匹配优先，归一后歧义的名称不自动关联。 */
export async function customerAliases(client, ids) {
  const { rows: customerNames } = await client.query(
    `SELECT DISTINCT customer_name AS name, true AS live
       FROM receivable_detail WHERE batch_id IN ($1, $2) AND customer_name IS NOT NULL
     UNION
     SELECT customer, false FROM customer_recon WHERE customer IS NOT NULL
     UNION
     SELECT customer, false FROM customer_invoice WHERE customer IS NOT NULL`,
    ids,
  )
  const exactNames = new Set()
  const normalizedNames = new Map()
  for (const { name, live } of customerNames) {
    if (!live) continue
    exactNames.add(name)
    const key = normalizeCustomerName(name).name
    normalizedNames.set(key, normalizedNames.has(key) ? null : name)
  }
  const aliases = Object.fromEntries(customerNames.flatMap(({ name, live }) => {
    if (live) return []
    const target = exactNames.has(name) ? name : normalizedNames.get(normalizeCustomerName(name).name)
    return target ? [[name, target]] : []
  }))
  const { rows: sourceNameEvidence } = await client.query(
    `SELECT DISTINCT d.biz_type, d.doc_no, d.customer_name AS live_name, r.customer AS source_name
       FROM receivable_detail d JOIN customer_recon r ON r.contract_no = d.doc_no
      WHERE d.batch_id = $2 AND d.biz_type = 'shipped_uninvoiced'
     UNION
     SELECT DISTINCT d.biz_type, d.doc_no, d.customer_name, i.customer
       FROM receivable_detail d JOIN customer_invoice i ON i.plan_no = d.doc_no
      WHERE d.batch_id = $1 AND d.biz_type = 'billed_unpaid'`,
    ids,
  )
  const sourceNames = sourceCustomerNamesByLiveName(sourceNameEvidence)
  return { aliases, sourceNames }
}

export async function latestDebtBatches(client) {
  const { rows } = await client.query(
    `SELECT DISTINCT ON (biz_type) id, biz_type, to_char(snapshot_date, 'YYYY-MM-DD') AS day
       FROM import_batch
      WHERE biz_type IN ('billed_unpaid', 'shipped_uninvoiced')
      ORDER BY biz_type, snapshot_date DESC, id DESC`)
  const billed = rows.find((row) => row.biz_type === 'billed_unpaid')
  const shipped = rows.find((row) => row.biz_type === 'shipped_uninvoiced')
  return {
    ids: [billed?.id ?? 0, shipped?.id ?? 0],
    snapshotDates: { billed_unpaid: billed?.day ?? null, shipped_uninvoiced: shipped?.day ?? null },
  }
}

// 同一单据可能拆成多行，先在客户、部门、业务员分组内汇总。金额保留正负冲减。
async function debtDocuments(client, historyEnabled, ids, filter) {
  const params = [...ids]
  const conditions = ['batch_id IN ($1, $2)']
  if (filter) {
    params.push(filter.customer, filter.salesperson ?? null, filter.dept ?? null)
    conditions.push('customer_name = $3', '($4::text IS NULL OR salesperson = $4)',
      "($5::text IS NULL OR COALESCE(NULLIF(TRIM(department), ''), '（未分类）') = $5)")
  } else {
    conditions.push("biz_type = 'billed_unpaid'")
  }
  const { rows } = await client.query(
    `WITH docs AS (
       SELECT customer_name, COALESCE(NULLIF(TRIM(department), ''), '（未分类）') AS dept,
              salesperson, biz_type, doc_no, MIN(id) AS id, MIN(doc_date) AS doc_date,
              SUM(amount_total) AS amount, SUM(amount_over3m) AS long_balance,
              STRING_AGG(DISTINCT aging_category, '、' ORDER BY aging_category) AS aging,
              STRING_AGG(DISTINCT data_warning, '；' ORDER BY data_warning) AS warning
         FROM receivable_detail
        WHERE ${conditions.join(' AND ')}
        GROUP BY 1, 2, 3, 4, 5
     )
     SELECT d.id, d.biz_type AS "bizType", d.doc_no AS "docNo",
            to_char(d.doc_date, 'YYYY-MM-DD') AS "docDate", d.customer_name AS customer,
            d.salesperson, d.dept AS department, COALESCE(d.aging, '未分类') AS "agingCategory",
            d.amount::float8 AS "amountTotal", d.long_balance::float8 AS "over3m", d.warning,
            n.note, n.updated_at AS "updatedAt", n.updated_by AS "updatedBy",
            ${historyEnabled ? `(SELECT to_char(h.promised_date, 'YYYY-MM-DD')
                FROM detail_note_history h WHERE h.biz_type = d.biz_type AND h.doc_no = d.doc_no
                ORDER BY h.id DESC LIMIT 1)` : 'NULL::text'} AS "promisedDate"
       FROM docs d LEFT JOIN detail_note n USING (biz_type, doc_no)
       ${filter ? '' : 'WHERE d.amount > 0'}
      ORDER BY d.amount DESC, d.id`, params)
  return rows
}

export async function collectionDocuments() {
  return withCollectionSnapshot(async (client, historyEnabled) => {
    const { ids, snapshotDates } = await latestDebtBatches(client)
    const snapshotDate = snapshotDates.billed_unpaid
    if (!snapshotDate) return { snapshotDate, records: [], historyEnabled }

    const records = await debtDocuments(client, historyEnabled, ids)
    // 仅安装了基础表的新环境也可以查看跟进明细。
    const { rows } = await client.query("SELECT to_regclass('customer_invoice') IS NOT NULL AND to_regclass('customer_recon') IS NOT NULL AS ready")
    const { sourceNames } = rows[0].ready ? await customerAliases(client, ids) : { sourceNames: {} }
    for (const row of records) row.sourceCustomerName = sourceNames[row.customer] || null
    return { snapshotDate, records, historyEnabled }
  })
}

export async function customerTrace(filter) {
  return withCollectionSnapshot(async (client, historyEnabled) => {
    const { ids, snapshotDates } = await latestDebtBatches(client)
    const { aliases, sourceNames } = await customerAliases(client, ids)
    const { customer } = filter
    const names = Object.keys(aliases).filter((name) => aliases[name] === customer)
    const sourceCustomerName = sourceNames[customer] || null
    const records = await debtDocuments(client, historyEnabled, ids, filter)
    // WPS 合同和开票金额与总览相同，按挂账客户取全量，包含已核销的历史记录。
    const { rows: contracts } = await client.query(
      `SELECT contract_no AS "docNo", to_char(exec_date, 'YYYY-MM-DD') AS "docDate",
              customer, salesperson, project_name AS "projectName", TRIM(product_line) AS "productLine",
              ship_amount::float8 AS "shipAmount", uninvoiced_amount::float8 AS "uninvoicedAmount"
         FROM customer_recon WHERE customer = ANY($1::text[])
        ORDER BY exec_date DESC NULLS LAST, contract_no`, [names])
    const { rows: invoices } = await client.query(
      `SELECT plan_no AS "docNo", to_char(invoice_date, 'YYYY-MM-DD') AS "docDate",
              customer, salesperson,
              CASE WHEN TRIM(channel) = '线上营销活动' THEN '立减金' ELSE TRIM(channel) END AS "productLine",
              invoice_amount::float8 AS "invoiceAmount", pay_amount::float8 AS "payAmount",
              to_char(pay_date, 'YYYY-MM-DD') AS "payDate", unpaid_amount::float8 AS "unpaidAmount",
              to_char(expect_pay_date, 'YYYY-MM-DD') AS "expectedPayDate"
         FROM customer_invoice WHERE customer = ANY($1::text[])
        ORDER BY invoice_date DESC NULLS LAST, plan_no`, [names])

    const labels = { billed_unpaid: uniqueProductLines(invoices), shipped_uninvoiced: uniqueProductLines(contracts) }
    for (const row of records) {
      row.sourceCustomerName = sourceCustomerName
      row.productLine = labels[row.bizType].get(row.docNo) ?? null
    }
    return { customer, sourceCustomerName, contracts, invoices, records, snapshotDates, historyEnabled }
  })
}

function uniqueProductLines(rows) {
  const lines = new Map()
  for (const row of rows) {
    const previous = lines.get(row.docNo)
    const current = row.productLine?.trim() || null
    lines.set(row.docNo, previous === undefined || previous === current ? current : null)
  }
  return lines
}
