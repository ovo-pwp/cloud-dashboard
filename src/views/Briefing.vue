<template>
  <div class="briefing">
    <div class="brief-tools glass-controls">
      <label>跟进周期
        <select v-model.number="days" aria-label="跟进周期" :disabled="loading">
          <option v-for="day in [3, 7, 14, 30]" :key="day" :value="day">{{ day }} 天</option>
        </select>
      </label>
      <el-button size="small" :loading="loading" @click="load()">刷新</el-button>
      <el-button size="small" :disabled="!report || loading" @click="copyBrief">复制汇报文字</el-button>
      <ReportImageActions v-if="canExport" :target="paper" :min-width="860" :inline-preview="full" :disabled="!report || loading"
        :filename="'回款简报_' + (report?.snapshotDate || '') + '.png'" />
      <el-button size="small" :disabled="!report && !full" @click="toggleFull">{{ full ? '退出全屏' : '全屏汇报' }}</el-button>
    </div>
    <p v-if="error" role="alert" class="brief-error">{{ error }}</p>
    <div v-if="loading && !report" role="status">正在核对本期快照…</div>
    <article v-if="report" ref="paper" class="paper">
      <header>
        <h1>回款简报</h1>
        <span>{{ report.snapshotDate }} · 已开票未回款</span>
      </header>
      <dl class="figures">
        <div><dt>未回款余额（元）</dt><dd>{{ amount(report.total) }}</dd></div>
        <div>
          <dt>当日回款（元）</dt>
          <dd v-if="todayPayment">{{ amount(todayPayment.amount) }} <small>{{ todayPayment.count }} 笔</small></dd>
          <dd v-else>暂不可用</dd>
        </div>
        <div><dt>本期新增（元）</dt><dd>{{ amount(movement?.addedRealAmount) }}</dd></div>
        <div><dt>余额变化（元）</dt><dd>{{ signed(movement?.delta) }}</dd></div>
      </dl>
      <p class="caption">{{ paymentSource }}</p>
      <p class="reductions">{{ reductionText }}</p>
      <p class="caption">{{ movementCaption }}</p>
      <h2>部门账龄 <small>单位为元</small></h2>
      <div class="scroll">
        <table aria-label="部门账龄">
          <thead><tr><th>部门</th><th v-for="col in aging" :key="col[0]">{{ col[1] }}</th></tr></thead>
          <tbody><tr v-for="row in departments" :key="row.name"><td>{{ row.name }}</td><td v-for="[key] in aging" :key="key">{{ amount(row[key]) }}</td></tr></tbody>
        </table>
      </div>
      <h2>销售催款跟进 <small>按正余额单据统计</small></h2>
      <p class="caption">有反馈 {{ metrics.totals.filled }} / {{ metrics.totals.total }} 单，{{ days }} 天内更新 {{ metrics.totals.recent }} 单，承诺逾期 {{ metrics.totals.overdue }} 单。</p>
      <div class="scroll">
        <table aria-label="销售跟进">
          <thead><tr><th>销售</th><th>填写率</th><th>未填写</th><th>超 {{ days }} 天</th><th>承诺逾期</th><th>待跟进金额（元）</th></tr></thead>
          <tbody><tr v-for="s in sales" :key="s.name">
            <td>{{ s.name || '未分配' }}</td><td>{{ percent(s.coverage) }}</td><td>{{ s.missing }}</td>
            <td>{{ s.stale }}</td><td>{{ s.overdue }}</td><td>{{ amount(s.pendingAmount) }}</td>
          </tr></tbody>
        </table>
      </div>
      <div class="lists">
        <section v-for="list in clientLists" :key="list.title">
          <h2>{{ list.title }} <small>{{ list.rows.length }} 家</small></h2>
          <p v-if="!list.rows.length" class="caption">暂无符合条件的客户</p>
          <table v-else :aria-label="list.title">
            <thead><tr><th>客户</th><th>销售</th><th>金额（元）</th></tr></thead>
            <tbody><tr v-for="c in list.rows" :key="c.name"><td>{{ c.name }}</td><td>{{ c.sales }}</td><td>{{ amount(c.total) }}</td></tr></tbody>
          </table>
        </section>
      </div>
      <footer>待跟进包括未填、超过 {{ days }} 天未更新、日期待核或承诺逾期的单据，同一笔只计算一次。超期列表仅列超期单据金额。</footer>
    </article>
    <ElDialog v-model="copyOpen" title="汇报文字" width="min(620px, 94vw)" append-to-body>
      <textarea class="copy-area" readonly :value="briefText" @focus="$event.target.select()"></textarea>
    </ElDialog>
  </div>
</template>

<script setup>
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { ElDialog, ElMessage } from 'element-plus'
import { getSummary, getLineDelta, getAgingBySalesperson } from '@/api'
import { getCollectionDocuments } from '@/api/collections'
import { collectionMetrics } from '@/utils/collectionMetrics'
import ReportImageActions from '@/components/ReportImageActions.vue'
import { useAuth } from '@/composables/useAuth'
import { useAutoRefresh } from '@/composables/useAutoRefresh'

const { canExport } = useAuth()
const report = ref(null)
const loading = ref(false)
const error = ref('')
const paper = ref(null)
const full = ref(false)
const copyOpen = ref(false)
const days = ref(7)
const aging = [['over3m', '3个月以上'], ['m3', '3个月'], ['m2', '2个月'], ['m1', '1个月'], ['currentMonth', '当月'], ['total', '合计']]
const formatter = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const amount = value => value == null ? '—' : formatter.format(value)
const signed = value => (value > 0 ? '+' : '') + amount(value)
const percent = value => (value * 100).toFixed(1) + '%'
const movement = computed(() => report.value?.delta?.ready ? report.value.delta.summary : null)
const payments = computed(() => {
  const breakdown = report.value?.delta?.paymentBreakdown
  return breakdown?.ready && breakdown.date && breakdown.date === report.value.snapshotDate ? breakdown : null
})
function validPayment(total) {
  return Number.isFinite(total?.amount) && Number.isInteger(total?.count) && total.count >= 0
}
const todayPayment = computed(() => {
  const today = payments.value?.totals?.today
  return validPayment(today) ? today : null
})
const paymentSource = computed(() => todayPayment.value
  ? '当日回款按 WPS 回款日期和回款金额统计。'
  : '数据日的 WPS 回款明细缺失或日期不符，当日回款暂不可用。')

function describePayment(label, total) {
  return validPayment(total) ? label + ' ' + amount(total.amount) + ' 元（' + total.count + ' 笔）' : label + '暂不可用'
}
const reductionText = computed(() => {
  const breakdown = payments.value
  if (!breakdown) return '上期余额减少分类暂不可用。'
  if (!breakdown.hasPrevious) return '缺少上期快照，余额减少分类暂不可比。'
  const { backfill, refunds, review } = breakdown.totals || {}
  const parts = [describePayment('补录回款', backfill), describePayment('退票红冲', refunds)]
  if (validPayment(review) && review.amount !== 0) parts.push(describePayment('其他待核对', review))
  return '上期余额减少分类 · ' + parts.join('，') + '。'
})
const movementCaption = computed(() => {
  if (!movement.value) return '本期新增与余额变化暂无可比数据。'
  return '对比 ' + report.value.delta.prevDate + '，新增按当月新增单统计。未回款补登记 ' +
    amount(movement.value.backfilledAmount) + ' 元，同单金额变化 ' + signed(movement.value.changedAmount) + ' 元。'
})
const metrics = computed(() => collectionMetrics(report.value?.records || [], days.value))
const sales = computed(() => [...metrics.value.salespeople].sort((a, b) => b.pendingAmount - a.pendingAmount))
const departments = computed(() => {
  const grouped = new Map()
  for (const record of report.value.aging) {
    const name = record.department?.trim() || '未分类'
    if (!grouped.has(name)) grouped.set(name, { name })
    const row = grouped.get(name)
    for (const [key] of aging) row[key] = (row[key] || 0) + Number(record[key] || 0)
  }
  return [...grouped.values()].sort((a, b) => b.total - a.total)
})

function rankedCustomers(records) {
  const groups = new Map()
  for (const doc of records) {
    const name = doc.sourceCustomerName || doc.customer || '未分类'
    if (!groups.has(name)) groups.set(name, { name, sales: new Set(), total: 0 })
    const row = groups.get(name)
    row.sales.add(doc.salesperson || '未分配')
    row.total += Math.round(doc.amountTotal * 100)
  }
  return [...groups.values()].sort((a, b) => b.total - a.total)
    .map(row => ({ name: row.name, sales: [...row.sales].join('、'), total: row.total / 100 }))
}
const clientLists = computed(() => [
  { title: '未回款金额前十', rows: rankedCustomers(metrics.value.documents).slice(0, 10) },
  { title: '超期未更新或承诺逾期', rows: rankedCustomers(metrics.value.documents.filter(d => d.status === 'stale' || d.overdue)) },
])
const briefText = computed(() => {
  if (!report.value) return ''
  const lines = [
    report.value.snapshotDate + ' 回款简报',
    '已开票未回款余额 ' + amount(report.value.total) + ' 元',
    todayPayment.value ? describePayment('当日回款', todayPayment.value) + '。' + paymentSource.value : paymentSource.value,
    reductionText.value,
  ]
  if (movement.value) {
    lines.push('本期新增 ' + amount(movement.value.addedRealAmount) + ' 元，余额变化 ' + signed(movement.value.delta) + ' 元。')
  }
  lines.push(movementCaption.value)
  lines.push('部门余额 / 3个月以上（元）', ...departments.value.map(d => d.name + ' ' + amount(d.total) + ' / ' + amount(d.over3m)))
  lines.push('催款跟进（按正余额单据，提醒周期 ' + days.value + ' 天）',
    ...sales.value.map(s => (s.name || '未分配') + ' 填写率 ' + percent(s.coverage) + '，待跟进 ' + s.pending + ' 单，承诺逾期 ' + s.overdue + ' 单'))
  for (const list of clientLists.value) {
    lines.push(list.title + '（' + list.rows.length + ' 家）', ...list.rows.map(c => c.name + ' · ' + c.sales + ' · ' + amount(c.total) + ' 元'))
  }
  return lines.join('\n')
})
async function copyBrief() {
  try {
    await navigator.clipboard.writeText(briefText.value)
    ElMessage.success('汇报文字已复制')
  } catch {
    copyOpen.value = true
  }
}
async function load(silent = false) {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const bizType = 'billed_unpaid'
    const [summary, delta, distribution, details] = await Promise.all([
      getSummary(bizType), getLineDelta(bizType).catch(() => null), getAgingBySalesperson(bizType), getCollectionDocuments(),
    ])
    if (!summary.hasData) throw new Error('暂无已开票未回款快照')
    const departmentBalance = distribution.records.reduce((sum, row) => sum + Math.round(Number(row.total) * 100), 0)
    if (summary.snapshotDate !== details.snapshotDate || (delta?.ready && (delta.curDate !== summary.snapshotDate ||
      (delta.curTotal != null && Math.round(delta.curTotal * 100) !== Math.round(summary.total * 100)))) ||
      departmentBalance !== Math.round(summary.total * 100)) {
      throw new Error('快照正在更新，数据尚未对齐，请稍后刷新')
    }
    report.value = { snapshotDate: summary.snapshotDate, total: summary.total, delta, aging: distribution.records, records: details.records }
  } catch (err) {
    if (!silent) report.value = null
    error.value = (report.value ? '刷新失败，保留上次简报。' : '') + (err.message || '简报加载失败，请刷新重试')
  } finally {
    loading.value = false
  }
}
function updateFull() { full.value = Boolean(document.fullscreenElement) }
async function toggleFull() {
  try {
    if (full.value) await document.exitFullscreen()
    else await paper.value.parentElement.requestFullscreen()
  } catch { ElMessage.info('当前浏览器未能进入全屏') }
}
onMounted(() => {
  document.addEventListener('fullscreenchange', updateFull)
  load()
})
onUnmounted(() => document.removeEventListener('fullscreenchange', updateFull))
useAutoRefresh(() => {
  if (!full.value && !copyOpen.value && !paper.value?.classList.contains('is-report-capture')) return load(true)
}, 60000)
</script>

<style scoped>
.briefing { max-width: 1060px; margin: 0 auto; min-width: 0; }
.briefing:fullscreen { max-width: none; overflow: auto; background: #edf3f4; padding: 20px; box-sizing: border-box; }
.brief-tools { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.brief-tools label { font-size: 13px; margin-right: auto; }
.brief-tools select { border: 1px solid #cbdcde; border-radius: 5px; padding: 4px; }
.brief-tools :deep(.el-button) { margin: 0; }
.paper { background: white; border: 1px solid #d3e2e5; padding: clamp(12px, 2vw, 26px); border-radius: 10px; color: #243f4c; font-variant-numeric: tabular-nums; }
header { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 5px; border-bottom: 2px solid #176861; padding-bottom: 12px; }
h1 { margin: 0; font-size: 23px; }
header span, small, .caption, footer { color: #526c7b; font-size: 12px; font-weight: 400; }
.reductions { margin: 8px 0; padding: 7px 10px; background: var(--raised, #edf5f4); border-radius: 5px; font-size: 13px; line-height: 1.6; }
h2 { font-size: 15px; margin: 20px 0 8px; }
h2 small { margin-left: 7px; }
.figures { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); margin: 0; padding-top: 12px; }
.figures div { padding: 4px 10px; border-left: 1px solid #dbe5e8; }
.figures div:first-child { border: 0; padding-left: 0; }
dt { font-size: 12px; }
dd { margin: 5px 0 0; font-weight: 700; font-size: clamp(16px,1.6vw,23px); color: #12645e; overflow-wrap: anywhere; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; font-size: 13px; min-width: 100%; }
.scroll table { min-width: max(100%, 615px); }
td,th { padding: 6px 8px; text-align: right; border-bottom: 1px solid #e3edf0; }
th { color: #274650; background: #eaf3f4; white-space: nowrap; }
td:first-child,th:first-child { text-align: left; }
.lists { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 18px; }
.lists table { table-layout: fixed; width: 100%; }
.lists th:first-child { width: 43%; }
.lists th:last-child { width: 30%; }
.lists td { overflow-wrap: anywhere; }
footer { margin-top: 14px; line-height: 1.6; }
.brief-error { color: #a12b35; }
.copy-area { width: 100%; min-height: 45vh; }
@media(max-width: 860px) {
  .paper:not(.is-report-capture) .lists { grid-template-columns: 1fr; }
  .paper:not(.is-report-capture) .figures { grid-template-columns: repeat(2,minmax(0,1fr)); row-gap: 8px; }
  .paper:not(.is-report-capture) .figures div:nth-child(odd) { border-left: 0; padding-left: 0; }
}
</style>
