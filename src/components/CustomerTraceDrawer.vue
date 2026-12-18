<template>
  <ElDrawer v-model="open" title="客户账款追溯" size="min(860px, 100vw)" append-to-body :lock-scroll="false"
    class="finance-glass-drawer trace-drawer" modal-class="finance-glass-overlay trace-overlay">
    <div v-if="row" class="trace-body">
      <h2>{{ row.source_customer_name || row.customer_name }}</h2>
      <p>{{ row.dept }} · {{ row.salesperson || '未分配' }}</p>
      <p v-if="issue" class="warning">{{ issue }}</p>
      <div class="trace-tabs">
        <button v-for="tab in tabs" :key="tab.key" :aria-pressed="selected === tab.key" @click="selected = tab.key">{{ tab.label }}</button>
      </div>
      <p v-if="loading" role="status">正在读取单据…</p>
      <p v-else-if="failed" role="alert">读取失败 <el-button link @click="load">重试</el-button></p>
      <template v-else-if="detail">
        <p class="scope">{{ scope }}</p>
        <p v-if="discrepancy" class="warning" role="alert">{{ discrepancy }}</p>
        <div v-if="entries.length" class="trace-scroll">
          <table>
            <thead><tr><th v-for="col in columns" :key="col.key" :class="{money:col.amount}">{{ col.label }}</th></tr></thead>
            <tbody>
              <tr v-for="(entry, index) in entries" :key="index">
                <td v-for="col in columns" :key="col.key" :class="{money:col.amount}">
                  <RouterLink v-if="col.key==='docNo' && entry.docNo" :to="{path:'/trace',query:{docNo:entry.docNo}}">{{ entry.docNo }}</RouterLink>
                  <RouterLink v-else-if="col.key==='note' && entry.bizType==='billed_unpaid' && entry.docNo && Number(entry.amountTotal)>0"
                    :to="{path:'/collections',query:{docNo:entry.docNo,customer:entry.customer,salesperson:entry.salesperson}}">
                    {{ entry.note || '查看跟进' }}
                  </RouterLink>
                  <template v-else>{{ format(entry[col.key], col) }}</template>
                </td>
              </tr>
            </tbody>
            <tfoot><tr><td v-for="(col,index) in columns" :key="col.key" :class="{money:col.amount}">
              {{ index === 0 ? '共 ' + entries.length + ' 条' : col.amount ? total(col.key) : '' }}
            </td></tr></tfoot>
          </table>
        </div>
        <p v-else>当前范围没有匹配的明细。</p>
      </template>
    </div>
  </ElDrawer>
</template>

<script setup>
import { computed, ref, shallowRef, watch } from 'vue'
import { ElDrawer } from 'element-plus'
import request from '@/api/request'

// Opening the drawer should not cause the parent ledger to patch every visible cell.
const row = shallowRef(null)
const product = ref('')
const issue = ref('')
const open = ref(false)
const selected = ref('contracts')
// The response is replaced as a unit. No reactive proxies are needed for each invoice.
const detail = shallowRef(null)
const failed = ref(false)
const loading = ref(false)
let generation = 0

function show(customerRow, tab, productLabel, warning) {
  row.value = customerRow
  product.value = productLabel
  issue.value = warning
  selected.value = tab
  open.value = true
  load()
}
defineExpose({ show, open })

const tabs = [
  { key: 'contracts', label: '合同与出库' },
  { key: 'invoices', label: '开票与回款' },
  { key: 'shipped_uninvoiced', label: '已发货未开票' },
  { key: 'billed_unpaid', label: '已开票未回款' },
]
const columns = computed(() => {
  const sales = { key: 'salesperson', label: '业务员' }
  if (selected.value === 'contracts') return [
    { key: 'docNo', label: '合同执行编号' }, { key: 'docDate', label: '执行日期' }, sales,
    { key: 'projectName', label: '项目' }, { key: 'productLine', label: '产品线' },
    { key: 'shipAmount', label: '实际出库', amount: true }, { key: 'uninvoicedAmount', label: '未开票', amount: true },
  ]
  if (selected.value === 'invoices') return [
    { key: 'docNo', label: '开票方案编号' }, { key: 'docDate', label: '开票日期' }, sales,
    { key: 'invoiceAmount', label: '开票金额', amount: true }, { key: 'payDate', label: '回款日期' },
    { key: 'payAmount', label: '回款金额', amount: true }, { key: 'unpaidAmount', label: '未回款', amount: true },
  ]
  return [
    { key: 'docNo', label: '单据编号' }, { key: 'docDate', label: '单据日期' },
    { key: 'agingCategory', label: '账龄' }, { key: 'amountTotal', label: '余额', amount: true },
    { key: 'note', label: '进度反馈' }, { key: 'promisedDate', label: '承诺回款日' },
  ]
})
const entries = computed(() => {
  if (!detail.value) return []
  if (selected.value === 'contracts') {
    const contracts = detail.value.contracts
    return product.value ? contracts.filter(item => item.productLine === product.value) : contracts
  }
  if (selected.value === 'invoices') return detail.value.invoices
  return detail.value.records.filter(item => item.bizType === selected.value)
})
const scope = computed(() => {
  if (selected.value === 'contracts') return 'WPS 客户对账明细表 · 全客户合同' + (product.value ? ' · ' + product.value : '')
  if (selected.value === 'invoices') return 'WPS 客户开票明细表 · 全客户开票和回款'
  const source = selected.value === 'billed_unpaid' ? '客户开票明细表' : '客户对账明细表'
  return 'WPS ' + source + ' · 当前部门和销售 · ' + (detail.value.snapshotDates?.[selected.value] || '日期待核')
})
const numberFormat = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const cents = value => Math.round(Number(value || 0) * 100)
function format(value, col) {
  if (value == null || value === '') return '—'
  return col.amount ? numberFormat.format(value) : value
}
const sums = computed(() => {
  const amounts = columns.value.filter(col => col.amount)
  return Object.fromEntries(amounts.map(({ key }) => [
    key, entries.value.reduce((value, entry) => value + cents(entry[key]), 0),
  ]))
})
function total(key) {
  return numberFormat.format(sums.value[key] / 100)
}
const discrepancy = computed(() => {
  const fields = {
    contracts: [['shipAmount', 'ship_amount'], ['uninvoicedAmount', 'uninvoiced_amount']],
    invoices: [['invoiceAmount', 'invoiced_amount'], ['payAmount', 'paid_amount'], ['unpaidAmount', 'unpaid_amount']],
    shipped_uninvoiced: [['amountTotal', 'uninvoiced_amount']],
    billed_unpaid: [['amountTotal', 'unpaid_amount']],
  }
  if (product.value && selected.value === 'contracts') return ''
  const diffs = fields[selected.value].filter(([key, field]) => row.value[field] != null && sums.value[key] !== cents(row.value[field]))
  return diffs.map(([key, field]) => columns.value.find(col => col.key === key).label + '与当前行相差 ' +
    numberFormat.format(Math.abs(sums.value[key] - cents(row.value[field])) / 100) + ' 元，请核对数据日期与归属。').join(' ')
})
async function load() {
  const ticket = ++generation
  detail.value = null
  loading.value = true
  failed.value = false
  const { customer_name: customer, dept, salesperson } = row.value
  try {
    const result = await request.get('/customer-debt/trace', { params: { customer, dept, salesperson: salesperson || '' } })
    if (ticket === generation) detail.value = result
  } catch {
    if (ticket === generation) failed.value = true
  } finally {
    if (ticket === generation) loading.value = false
  }
}
watch(open, visible => {
  if (!visible) generation++
})
</script>

<style>
/* Keep the compositing cost independent of the number of rows behind the drawer. */
.trace-overlay.finance-glass-overlay.el-overlay {
  background-color: rgb(15 39 48 / 25%);
  backdrop-filter: none;
}
.trace-overlay .trace-drawer.el-drawer {
  backdrop-filter: none;
  background: var(--el-bg-color-overlay);
  /* 保留侧边线，避免首次滑入时绘制整屏高度的模糊阴影。 */
  box-shadow: none;
}
@media (prefers-reduced-motion: no-preference) {
  .trace-overlay.el-drawer-fade-enter-active,
  .trace-overlay.el-drawer-fade-leave-active {
    transition: opacity 120ms ease-out;
  }
  .trace-overlay.el-drawer-fade-enter-from, .trace-overlay.el-drawer-fade-leave-to { opacity: 0; }
  .trace-overlay.finance-glass-overlay.el-overlay { background-color: rgb(15 39 48 / 25%) !important; }
  .trace-overlay .trace-drawer.el-drawer {
    transition: transform 120ms cubic-bezier(.2, .75, .25, 1);
  }
  .trace-overlay.el-drawer-fade-enter-from .trace-drawer.rtl,
  .trace-overlay.el-drawer-fade-leave-to .trace-drawer.rtl {
    transform: translateX(24px);
  }
}
</style>

<style scoped>
.trace-body { color: var(--el-text-color-primary); }
h2 { margin: 0; font-size: 19px; }
p { margin: 7px 0 14px; font-size: 13px; color: var(--el-text-color-regular); }
.trace-tabs { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 14px; }
.trace-tabs button { border: 1px solid var(--el-border-color); border-radius: 6px; padding: 7px 12px; color: inherit; background: var(--el-bg-color); cursor: pointer; }
.trace-tabs [aria-pressed=true] { color: white; background: #146663; border-color: #146663; }
.trace-scroll { overflow: auto; }
table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
td,th { padding: 9px 7px; border-bottom: 1px solid var(--el-border-color-lighter); text-align: left; }
th,tfoot { background: var(--el-fill-color-light); font-weight: 650; white-space: nowrap; }
td:first-child,.money,td:nth-child(2) { white-space: nowrap; }
.money { text-align: right; }
td:not(.money) { min-width: 68px; overflow-wrap: anywhere; }
a { color: var(--el-color-primary); text-underline-offset: 3px; }
.warning { color: #935209; background: #fff4dd; border-radius: 6px; padding: 9px; }
</style>
