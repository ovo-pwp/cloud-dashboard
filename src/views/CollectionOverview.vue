<template>
  <div class="collections" lang="zh-CN" translate="no">
    <PageHeader title="催款跟进">
      <template #meta>
        <el-tag v-if="snapshotDate" type="info" effect="plain">数据日期 {{ snapshotDate }}</el-tag>
      </template>
      <div class="controls">
        <label>更新提醒
          <select v-model.number="days" aria-label="反馈更新提醒天数">
            <option v-for="value in thresholds" :key="value" :value="value">{{ value }} 天</option>
          </select>
        </label>
        <el-button v-glass-motion class="glass-motion" :loading="refreshing" @click="load">刷新数据</el-button>
      </div>
    </PageHeader>

    <el-alert v-if="error" :title="loaded ? '刷新失败，当前显示上次查询结果' : '催款数据加载失败，请重试'"
      type="error" show-icon :closable="false" />
    <el-empty v-if="loaded && !metrics.totals.total" description="暂无已开票未回款单据" />
    <template v-else-if="loaded">
      <section class="summary" aria-label="已开票未回款汇总">
        <button v-for="tile in tiles" :key="tile.status" type="button" :class="'tone-' + tile.status"
          :aria-pressed="isSelected(tile.status)" @click="drill(null, tile.status)">
          <span class="tile-label">{{ tile.label }}<el-icon aria-hidden="true"><ArrowRight /></el-icon></span>
          <strong>{{ money(tile.amount) }} <small>元</small></strong>
          <span class="tile-context">{{ tile.count }} 单{{ tile.context }}</span>
        </button>
      </section>

      <section class="panel" aria-labelledby="ranking-name">
        <header class="panel-heading">
          <h2 id="ranking-name">销售跟进排名</h2>
          <div class="controls">
            <label>排序
              <select v-model="sort" aria-label="销售排名排序">
                <option value="pendingAmount">待跟进金额从高到低</option>
                <option value="coverage">填写率从高到低</option>
                <option value="timeliness">及时率从高到低</option>
                <option value="overdueAmount">承诺逾期金额从高到低</option>
              </select>
            </label>
          </div>
        </header>
        <div class="table-scroll" tabindex="0">
          <table class="ranking" aria-label="销售跟进排名">
            <thead>
              <tr>
                <th scope="col">业务员</th>
                <th scope="col">未回款（元）</th>
                <th scope="col">待跟进（元）</th>
                <th scope="col">单据数</th>
                <th scope="col">填写率</th>
                <th scope="col">及时率</th>
                <th v-for="col in columns" :key="col.status" scope="col">{{ col.label }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="person in ranked" :key="person.name" :class="{ chosen: salesperson === person.name }">
                <th scope="row">
                  <button class="link" @click="drill(person.name, 'all')">{{ person.name || '未分配' }}</button>
                </th>
                <td>{{ money(person.amount) }}</td>
                <td>
                  <button class="link amount-link" :aria-label="(person.name || '未分配') + ' 待跟进 ' + money(person.pendingAmount) + ' 元'"
                    @click="drill(person.name, 'pending')">{{ money(person.pendingAmount) }}</button>
                </td>
                <td>{{ person.total }}</td>
                <td v-for="field in rateFields" :key="field.key">
                  <button class="link rate" :aria-label="(person.name || '未分配') + ' ' + field.label + percent(person[field.key])"
                    @click="drill(person.name, field.status)">
                    <span class="track"><i :style="{ width: person[field.key] * 100 + '%' }"></i></span>{{ percent(person[field.key]) }}
                  </button>
                </td>
                <td v-for="col in columns" :key="col.status" :class="{ 'group-start': col.status === 'uncovered' }">
                  <button v-if="person[col.key]" class="link" :class="'tone-' + col.status"
                    :aria-label="(person.name || '未分配') + ' ' + col.label + ' ' + person[col.key]"
                    @click="drill(person.name, col.status)">{{ person[col.key] }}</button>
                  <span v-else class="quiet">0</span>
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">合计</th>
                <td>{{ money(metrics.totals.amount) }}</td>
                <td>{{ money(metrics.totals.pendingAmount) }}</td>
                <td>{{ metrics.totals.total }}</td>
                <td v-for="field in rateFields" :key="field.key">{{ percent(metrics.totals[field.key]) }}</td>
                <td v-for="col in columns" :key="col.status">{{ metrics.totals[col.key] }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div class="definitions">
          <span>填写率、及时率分别按已填反馈、{{ days }} 天内更新的单据占比计算。客户按业务员分别统计。</span>
          <span>待跟进含未填、超期、更新时间待核或承诺逾期的单据，同一单只计一次。</span>
        </div>
      </section>

      <section ref="detail" class="panel detail" aria-labelledby="collection-detail-title">
        <header class="panel-heading">
          <h2 id="collection-detail-title" ref="detailTitle" tabindex="-1">单据明细</h2>
          <div class="result-total" aria-live="polite">{{ matches.length }} 单 · 合计 <strong>{{ money(matchedAmount) }} 元</strong></div>
          <div class="controls filters glass-controls">
            <el-input v-model="keyword" placeholder="客户或开票方案编号" aria-label="查询客户或单号" clearable :prefix-icon="Search" size="small" />
            <select v-model="salesperson" aria-label="按业务员筛选">
              <option :value="null">全部业务员</option>
              <option v-for="name in salespersonOptions" :value="name" :key="name">{{ name || '未分配' }}</option>
            </select>
            <select v-model="status" aria-label="按跟进情况筛选">
              <option v-for="(label, key) in statuses" :key="key" :value="key">{{ label }}</option>
            </select>
            <el-button size="small" @click="resetFilters">清除筛选</el-button>
          </div>
        </header>
        <div v-if="exactCustomer || exactDoc" class="exact-filter">
          <el-tag v-if="exactCustomer" type="info" closable @close="exactCustomer = ''">客户 · {{ exactCustomer }}</el-tag>
          <el-tag v-if="exactDoc" type="info" closable @close="exactDoc = ''">单号 · {{ exactDoc }}</el-tag>
        </div>
        <div v-if="matches.length" class="table-scroll" tabindex="0">
          <table class="documents" aria-label="催款单据明细">
            <thead>
              <tr>
                <th scope="col">挂账客户</th><th scope="col">业务员</th>
                <th scope="col">开票方案编号</th><th scope="col" class="money">未回款（元）</th>
                <th scope="col">账龄</th><th scope="col">反馈状态</th><th scope="col">最后反馈</th>
                <th scope="col">承诺回款日</th><th scope="col">催款反馈</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="doc in pageRows" :key="doc.id" @click="openDocument(doc)">
                <th scope="row">
                  <button class="link customer" :title="doc.sourceCustomerName || doc.customer"
                    @click.stop="openDocument(doc)">{{ doc.sourceCustomerName || doc.customer || '未填写客户' }}</button>
                </th>
                <td>{{ doc.salesperson || '未分配' }}</td>
                <td><button class="link" :aria-label="'查看跟进 ' + doc.docNo" @click.stop="openDocument(doc)">{{ doc.docNo || '查看详情' }}</button></td>
                <td class="money">{{ money(doc.amountTotal) }}</td>
                <td>{{ doc.agingCategory || '—' }}</td>
                <td><span class="state" :class="'tone-' + doc.status">{{ stateLabels[doc.status] }}</span></td>
                <td>{{ collectionDate(doc.updatedAt) || '—' }}</td>
                <td :class="{ 'tone-overdue': doc.overdue }">{{ doc.promisedDate || '—' }}<b v-if="doc.overdue"> 逾期</b></td>
                <td><span class="note" :title="doc.note || ''">{{ doc.note || '—' }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="empty">没有符合条件的单据</p>
        <div v-if="matches.length > pageSize" class="pages">
          <el-pagination v-model:current-page="page" :page-size="pageSize" :total="matches.length"
            :pager-count="5" layout="prev, pager, next" small background />
        </div>
      </section>
      <CollectionFollowupDrawer v-model="drawerOpen" :record="selected" @saved="onSaved" />
    </template>
    <p v-else-if="refreshing" class="empty" role="status">正在读取催款数据…</p>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowRight, Search } from '@element-plus/icons-vue'
import { ElPagination } from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import CollectionFollowupDrawer from '@/components/CollectionFollowupDrawer.vue'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { getCollectionDocuments } from '@/api/collections'
import { collectionDate, collectionMetrics, matchesCollectionStatus } from '@/utils/collectionMetrics'
import { vGlassMotion } from '@/utils/glassMotion'
import { reuseJson } from '@/utils/reuseJson'

const route = useRoute()
const records = shallowRef([])
const snapshotDate = ref('')
const today = ref(collectionDate(new Date()))
const refreshing = ref(false)
const loaded = ref(false)
const error = ref(false)
const thresholds = [3, 7, 14, 30]
const days = ref(7)
const sort = ref('pendingAmount')
const status = ref('all')
const salesperson = ref(null)
const keyword = ref('')
const exactCustomer = ref('')
const exactDoc = ref('')
const page = ref(1)
const pageSize = 25
const selected = shallowRef(null)
const drawerOpen = ref(false)
const detail = ref(null)
const detailTitle = ref(null)
const formatter = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const money = (value) => formatter.format(value)
const percent = (value) => (value * 100).toFixed(1) + '%'
const stateLabels = { missing: '未填写', stale: '更新超期', recent: '近期更新', review: '日期待核' }
const statuses = computed(() => ({
  all: '全部单据', pending: '待跟进', missing: '未填写反馈', stale: '超 ' + days.value + ' 天未更新',
  overdue: '承诺逾期', review: '反馈日期待核', recent: '近期更新', filled: '已填写反馈',
  uncovered: '无反馈客户', partial: '部分反馈客户', complete: '全部已填客户',
}))
const rateFields = [
  { key: 'coverage', label: '填写率', status: 'filled' },
  { key: 'timeliness', label: '及时率', status: 'recent' },
]
const metrics = computed(() => collectionMetrics(records.value, days.value, today.value))
const ranked = computed(() => [...metrics.value.salespeople].sort((a, b) =>
  b[sort.value] - a[sort.value] || b.pendingAmount - a.pendingAmount || a.name.localeCompare(b.name, 'zh-CN'),
))
const salespersonOptions = computed(() => {
  const names = new Set(metrics.value.salespeople.map((person) => person.name))
  if (salesperson.value !== null) names.add(salesperson.value)
  return [...names].sort((a, b) => a.localeCompare(b, 'zh-CN'))
})
const tiles = computed(() => {
  const t = metrics.value.totals
  return [
    { status: 'all', label: '已开票未回款', amount: t.amount, count: t.total, context: ' · ' + t.customerCount + ' 个客户' },
    { status: 'missing', label: '未填写反馈', amount: t.missingAmount, count: t.missing, context: ' · 填写率 ' + percent(t.coverage) },
    { status: 'stale', label: statuses.value.stale, amount: t.staleAmount, count: t.stale, context: ' · 及时率 ' + percent(t.timeliness) },
    { status: 'overdue', label: '承诺回款已逾期', amount: t.overdueAmount, count: t.overdue, context: '' },
  ]
})
const columns = computed(() => [
  { key: 'missing', status: 'missing', label: '未填写' },
  { key: 'stale', status: 'stale', label: '超 ' + days.value + ' 天' },
  ...(metrics.value.totals.review ? [{ key: 'review', status: 'review', label: '日期待核' }] : []),
  { key: 'overdue', status: 'overdue', label: '承诺逾期' },
  { key: 'missingCustomers', status: 'uncovered', label: '无反馈客户' },
  { key: 'partialCustomers', status: 'partial', label: '部分反馈客户' },
  { key: 'completeCustomers', status: 'complete', label: '全部已填客户' },
])

function matchesName(value, term) {
  return String(value || '').replace(/[-\s—–－]/g, '').toLowerCase().includes(term)
}

const matches = computed(() => {
  const term = keyword.value.replace(/[-\s—–－]/g, '').toLowerCase()
  return metrics.value.documents.filter((doc) => {
    if (salesperson.value !== null && doc.salesperson !== salesperson.value) return false
    if (exactCustomer.value && exactCustomer.value !== doc.customer && exactCustomer.value !== doc.sourceCustomerName) return false
    if (exactDoc.value && exactDoc.value !== doc.docNo) return false
    if (!matchesCollectionStatus(doc, status.value)) return false
    return !term || [doc.customer, doc.sourceCustomerName, doc.docNo].some((value) => matchesName(value, term))
  }).sort((a, b) => Number(b.overdue) - Number(a.overdue) || Number(b.pending) - Number(a.pending) ||
    b.amountTotal - a.amountTotal)
})
const matchedAmount = computed(() => matches.value.reduce((sum, doc) => sum + Math.round(doc.amountTotal * 100), 0) / 100)
const pageRows = computed(() => matches.value.slice((page.value - 1) * pageSize, page.value * pageSize))

function isSelected(key) {
  return salesperson.value === null && !keyword.value && !exactDoc.value && !exactCustomer.value && key === status.value
}

async function drill(name, key) {
  resetFilters()
  salesperson.value = name
  status.value = key
  await nextTick()
  detailTitle.value?.focus({ preventScroll: true })
  detail.value?.scrollIntoView({ block: 'nearest' })
}

function resetFilters() {
  salesperson.value = null
  keyword.value = ''
  status.value = 'all'
  exactCustomer.value = ''
  exactDoc.value = ''
  page.value = 1
}

watch(() => route.query, (query) => {
  resetFilters()
  const threshold = Number(query.days)
  if (thresholds.includes(threshold)) days.value = threshold
  if (typeof query.salesperson === 'string') salesperson.value = query.salesperson
  if (typeof query.customer === 'string') exactCustomer.value = query.customer
  if (typeof query.docNo === 'string') exactDoc.value = query.docNo
  if (typeof query.status === 'string' && Object.hasOwn(statuses.value, query.status)) status.value = query.status
}, { immediate: true })
watch([keyword, salesperson, status, days, exactDoc, exactCustomer], () => { page.value = 1 })
watch(matches, (rows) => { page.value = Math.max(1, Math.min(page.value, Math.ceil(rows.length / pageSize))) })

function openDocument(doc) {
  selected.value = doc
  drawerOpen.value = true
}

let editVersion = 0
function onSaved(result) {
  editVersion++
  // Notes belong to the business line and document, even if split between rows.
  records.value = records.value.map((doc) => doc.docNo === result.docNo ? { ...doc, ...result } : doc)
  today.value = collectionDate(new Date())
}

async function load() {
  if (refreshing.value || drawerOpen.value) return
  const version = editVersion
  refreshing.value = true
  try {
    const result = await getCollectionDocuments()
    if (version !== editVersion || drawerOpen.value) return
    records.value = reuseJson(records.value, result.records || [])
    snapshotDate.value = result.snapshotDate || ''
    today.value = collectionDate(new Date())
    error.value = false
    loaded.value = true
  } catch {
    error.value = true
  } finally {
    refreshing.value = false
  }
}

onMounted(load)
useAutoRefresh(load, 60000)
</script>

<style scoped>
.collections {
  display: grid;
  min-width: 0;
  gap: 14px;
  grid-template-columns: minmax(0, 1fr);
  color: #253e4e;
  font-variant-numeric: tabular-nums;
}
.collections :deep(.page-header) { margin-bottom: 0; }
.collections button, .collections select { font: inherit; cursor: pointer; }
.collections select {
  min-height: 28px;
  max-width: 100%;
  padding: 3px 7px;
  border: 1px solid #c9d9e1;
  border-radius: 6px;
  background: #fbfdfd;
  color: #2a4959;
}
.collections :is(button, select, a):focus-visible { outline: 2px solid #0e7570; outline-offset: -2px; }
.controls { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; color: #506877; font-size: 13px; }
.controls label { display: flex; gap: 7px; align-items: center; }
.summary, .panel { border-radius: 9px; border: 1px solid #dce5e9; background: #fff; overflow: hidden; }
.summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); }
.summary button {
  min-width: 0;
  text-align: left;
  padding: 12px 16px;
  border: 0;
  background: #fff;
}
.summary button + button { border-left: 1px solid #e0e9ec; }
.summary button:hover, .ranking tbody tr:hover, .documents tbody tr:hover { background: #f1f8f8; }
.summary button[aria-pressed="true"] { box-shadow: inset 0 -3px currentColor; background: #f6fbfa; }
.tile-label { display: flex; align-items: center; justify-content: space-between; font-size: 13px; color: #405f6e; }
.tile-label .el-icon { color: #6e8993; }
.summary strong { display: block; margin-block: 6px; font-size: clamp(18px, 1.8vw, 26px); line-height: 1.16; overflow-wrap: anywhere; }
.summary small, .tile-context { font-size: 12px; color: #56707e; font-weight: 400; }
.collections .tone-all, .collections .tone-recent, .collections .tone-complete { color: #106963; }
.collections .tone-missing, .collections .tone-uncovered { color: #985227; }
.collections .tone-stale, .collections .tone-partial { color: #89500b; }
.collections .tone-overdue { color: #aa263a; }
.collections .tone-review { color: #705083; }
.panel-heading { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; padding: 10px 14px; }
.panel-heading h2 { margin: 0; font-size: 16px; }
.panel-heading .controls { margin-left: auto; }
.table-scroll { overflow: auto; max-height: min(470px, 52dvh); }
table { width: 100%; border-spacing: 0; font-size: 13px; white-space: nowrap; }
td, th { padding: 7px 10px; line-height: 19px; border-bottom: 1px solid #e4ebee; }
th { font-weight: 600; text-align: start; }
thead th { position: sticky; top: 0; background: #eaf2f4; z-index: 1; font-size: 12px; }
tfoot :is(td, th) { font-weight: 650; color: #1e4551; background: #f1f6f7; }
.ranking :is(td, th):not(:first-child) { text-align: right; }
.ranking .group-start { border-inline-start: 1px solid #e4ebee; }
.ranking tbody tr.chosen { background: #eaf6f4; }
.link { border: 0; padding: 0; color: #146663; background: transparent; }
.link:hover { text-decoration: underline; text-underline-offset: 3px; }
.collections .amount-link, .money { font-weight: 650; }
.collections .rate { display: inline-flex; align-items: center; gap: 6px; }
.track { display: inline-flex; overflow: hidden; background: #deeae9; border-radius: 5px; width: clamp(20px, 3.2vw, 54px); height: 5px; }
.track i { height: 100%; background: #39a498; border-radius: inherit; }
.quiet { color: #738897; }
.definitions { display: flex; flex-wrap: wrap; gap: 3px 12px; padding: 8px 14px; color: #58707a; font-size: 12px; line-height: 1.5; }
.result-total { font-size: 13px; color: #496675; }
.result-total strong { color: #126760; }
.filters .el-input { width: 210px; }
.exact-filter { display: flex; gap: 6px; flex-wrap: wrap; padding: 0 14px 10px; }
.documents tbody tr { cursor: pointer; }
.documents .money { text-align: right; }
.customer, .note { display: block; max-width: clamp(145px, 15vw, 300px); overflow: hidden; text-overflow: ellipsis; }
.state { padding: 2px 5px; border-radius: 4px; font-size: 12px; background: #edf5f3; }
.state.tone-stale, .state.tone-missing { background: #fff4e5; }
.state.tone-review { background: #f6effa; }
.pages { display: flex; padding: 10px 14px; justify-content: flex-end; }
.empty { text-align: center; color: #526d7a; font-size: 13px; padding: 20px 0; }
@media (max-width: 1100px) {
  .panel-heading .filters { margin-left: 0; width: 100%; }
  .track { display: none; }
}
@media (max-width: 820px) {
  .summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .summary button { padding: 10px; }
  .summary button:nth-child(3) { border-left: 0; }
  .summary button:nth-child(n+3) { border-top: 1px solid #e0e9ec; }
  .panel-heading { padding: 9px; }
  .controls, table { font-size: 12px; }
  .filters .el-input { width: 100%; }
  .tile-label { font-size: 12px; }
  .summary strong { font-size: 16px; }
  .tile-context { font-size: 11px; }
  td, th { padding: 6px 8px; }
  .panel-heading h2 { font-size: 14px; }
  .ranking tr > th:first-child { position: sticky; left: 0; background: #f3f8f8; }
  .ranking thead tr > th:first-child { z-index: 2; }
}
html.dark .collections {
  color: #e1eef4;
  color-scheme: dark;
}
html.dark .collections :is(.summary, .panel, .summary button, select) {
  background: #182b36;
  border-color: #36505d;
}
html.dark .collections :is(th, td, .group-start) { border-color: #2f4652; }
html.dark .collections :is(thead th, tfoot td, tfoot th, .ranking tr > th:first-child) {
  background: #213b46;
  color: #e0eff4;
}
html.dark .collections :is(.summary button:hover, .summary button[aria-pressed="true"], tbody tr:hover, .chosen) {
  background: #203f48;
}
html.dark .collections :is(.tile-label, .tile-context, small, .definitions, .controls, select, .quiet, .empty, .result-total) {
  color: #b7ccd5;
}
html.dark .collections :is(.link, .result-total strong, .tone-all, .tone-recent, .tone-complete) { color: #83ded2; }
html.dark .collections :is(.tone-missing, .tone-stale, .tone-partial, .tone-uncovered) { color: #ffca8a; }
html.dark .collections .tone-overdue { color: #ff9ea7; }
html.dark .collections .tone-review { color: #dbbcff; }
html.dark .collections .state { background: #2a424e; }
html.dark .collections .track { background: #304d58; }
</style>
