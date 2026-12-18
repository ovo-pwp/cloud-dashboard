const number = (value) => Number(value || 0)
const cents = (value) => Math.round(number(value) * 100)
const moneyFormat = '#,##0.00;[Red](#,##0.00);"-"'
const productStart = 8

function buildCustomerRow(row, products) {
  if (!Array.isArray(row.exportProductBalances)) throw new Error('产品线拆分数据未加载')

  const balances = new Map(row.exportProductBalances.map(({ label, amount }) => [label, cents(amount)]))
  const productAmounts = products.map(({ label }) => balances.get(label) || 0)
  const classified = productAmounts.reduce((sum, amount) => sum + amount, 0)
  const pending = balances.get(null) || 0
  const total = cents(row.total_receivable)
  if (classified + pending !== total) throw new Error('客户余额与产品线拆分不一致')

  return [
    row.source_customer_name || row.customer_name, number(row.contract_count), number(row.ship_amount),
    number(row.uninvoiced_amount), number(row.invoice_count), number(row.invoiced_amount),
    number(row.paid_amount), number(row.unpaid_amount),
    ...productAmounts.map((amount) => amount / 100), classified / 100, row.salesperson || '', row.board_note || '', pending / 100,
  ]
}

export async function downloadCustomerDebt(rows, products, snapshotDate) {
  if (!products.length) throw new Error('产品线列表为空')
  const { default: ExcelJS } = await import('exceljs/dist/exceljs.min.js')
  const data = rows.map((row) => buildCustomerRow(row, products))
  const headers = [
    '挂账客户', '合同数', '实际出库金额', '已发货未开票', '开票方案数', '开票金额',
    '回款金额', '已开票未回款', ...products.map(({ label }) => label),
    '产品线合计核对', '业务员', '备注（销售反馈）', '待归类／未匹配',
  ]
  const checkColumn = productStart + products.length
  const noteColumn = checkColumn + 2
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('客户-产品线欠款', {
    views: [{ state: 'frozen', xSplit: 1, ySplit: 3, showGridLines: false }],
  })
  sheet.addRow(['客户欠款 · 各产品线拆分明细' + (snapshotDate ? ' | ' + snapshotDate : '')])
  sheet.addRow([])
  sheet.addRow(headers)
  sheet.addRows(data)
  const totalRow = sheet.addRow(headers.map((_, column) => {
    if (column === 0) return '合计'
    if (column === noteColumn || column === checkColumn + 1) return ''
    return data.reduce((sum, row) => sum + cents(row[column]), 0) / 100
  }))
  sheet.addRow([])
  const footnote = sheet.addRow(['说明：「待归类／未匹配」列出未归入已列产品线的金额。本文件仅包含当前筛选结果。'])

  const width = [21, 7, 13, 13, 9, 13, 12, 13]
  headers.forEach((label, index) => {
    let size = width[index] || Math.min(14, Math.max(10, label.length + 4))
    if (index >= productStart && index < checkColumn && label.length > 9) size = 20
    if (index === noteColumn) size = 24
    sheet.getColumn(index + 1).width = size
  })
  sheet.mergeCells(1, 1, 1, headers.length)
  sheet.mergeCells(2, 1, 2, productStart)
  sheet.mergeCells(2, productStart + 1, 2, checkColumn)
  sheet.mergeCells(footnote.number, 1, footnote.number, headers.length)
  sheet.getCell(2, 1).value = '客户应收总表（元）'
  sheet.getCell(2, productStart + 1).value = '各产品线欠款（已发货未开票 + 已开票未回款）'
  sheet.autoFilter = { from: { row: 3, column: 1 }, to: { row: data.length + 3, column: headers.length } }

  sheet.eachRow((row, index) => {
    const total = index === totalRow.number
    row.height = index === 1 ? 24 : index === 2 ? 18 : index === 3 ? 28 : total ? 20 : 16
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      const group = index === 2 && column <= checkColumn
      const heading = index === 3
      const textColumn = column === 1 || column === checkColumn + 2 || column === noteColumn + 1
      cell.font = { name: 'Microsoft YaHei', size: index === 1 ? 13 : 10,
        bold: index <= 3 || total, color: { argb: heading || group ? 'FFFFFFFF' : total ? 'FFC00000' : 'FF111111' } }
      const numeric = typeof cell.value === 'number'
      cell.alignment = {
        vertical: 'middle',
        horizontal: index === 1 || textColumn ? 'left' : numeric ? 'right' : 'center',
        wrapText: heading,
        shrinkToFit: index >= 4 && (numeric || column === 1),
      }
      if (heading || group || total) {
        const argb = total ? 'FFFFF2CC' : column <= productStart ? 'FF1F4E78' : 'FF2E75B6'
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } }
      }
      if (index >= 3 && index <= totalRow.number) {
        const line = { style: 'thin', color: { argb: 'FFE1E5EA' } }
        cell.border = { top: line, bottom: line, left: line, right: line }
      }
      if (typeof cell.value === 'number' && column !== 2 && column !== 5) cell.numFmt = moneyFormat
    })
  })
  for (const [index, values] of data.entries()) {
    const note = values[noteColumn]
    if (!note) continue
    sheet.getCell(index + 4, noteColumn + 1).note = note
  }

  const bytes = await book.xlsx.writeBuffer()
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const link = document.createElement('a')
  link.href = url
  link.download = '客户欠款-按产品线拆分' + (snapshotDate ? '_' + snapshotDate : '') + '.xlsx'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

