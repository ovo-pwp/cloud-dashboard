<template>
  <div class="report-frame">
    <div class="container" v-loading="loading" ref="exportEl" lang="zh-CN" translate="no">
      <PageHeader title="客户平台未回款金额看板">
        <template #meta>
          <el-tag v-if="summary.snapshotDate" class="snapshot-tag" type="info" effect="plain">
            数据日期 {{ summary.snapshotDate }}（每周四更新）
          </el-tag>
        </template>
        <RouterLink class="orders-link no-export" to="/customer-platform-detail">查看订单明细</RouterLink>
        <ReportImageActions :target="exportEl"
          :disabled="loading || !summary.hasData" :min-width="1050" background="#f1f5f6"
          :filename="`客户平台未回款_${summary.snapshotDate || ''}.png`" />
      </PageHeader>

      <section v-if="summary.hasData" class="overview" aria-label="平台未回款汇总">
        <dl class="overview-figures">
          <div class="main-figure">
            <dt>平台未回款总额</dt>
            <dd>{{ fmt(summary.total) }} <small>元</small></dd>
          </div>
          <div v-if="longAging" class="risk-figure">
            <dt>3 个月以上</dt>
            <dd>{{ fmt(longAging.total) }} <small>元</small></dd>
            <p v-if="longAgingShare !== null">占未回款 {{ longAgingShare }}%</p>
          </div>
          <div>
            <dt>订单数</dt>
            <dd>{{ Number(summary.orderCount).toLocaleString() }} <small>单</small></dd>
          </div>
        </dl>
        <div v-if="summary.prevTotal != null && summary.deltaAmount != null" class="comparison">
          <span>较 {{ prevDateLabel || '上期' }}</span>
          <strong :class="deltaClass">{{ deltaText }}<span v-if="pctText">（{{ pctText }}）</span></strong>
          <span>上期 {{ fmt(summary.prevTotal) }} 元</span>
        </div>
      </section>

      <div class="report-layout">
        <div class="report-grid">
          <section v-if="aging.length" class="panel aging-panel" aria-labelledby="platform-aging-title">
            <h2 id="platform-aging-title" class="panel-head">账龄分布</h2>
            <table class="grid">
              <colgroup>
                <col class="col-name" /><col class="col-amount" /><col class="col-count" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">账龄段</th>
                  <th scope="col">金额（元）</th>
                  <th scope="col">订单数</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in aging" :key="r.segment" :class="{ 'row-warn': r.segment === '3个月以上' }">
                  <td>{{ r.segment }}</td>
                  <td class="amount">{{ fmt(r.total) }}</td>
                  <td>{{ r.orderCount }}</td>
                </tr>
              </tbody>
              <tfoot>
                <tr>
                  <td>合计</td>
                  <td class="amount">{{ fmt(agingTotal) }}</td>
                  <td>{{ agingCount }}</td>
                </tr>
              </tfoot>
            </table>
          </section>

          <section v-if="bySalesperson.length" class="panel" aria-labelledby="platform-staff-title">
            <h2 id="platform-staff-title" class="panel-head">按业务员</h2>
            <table class="grid">
              <colgroup>
                <col class="col-name" /><col class="col-amount" /><col class="col-count" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">业务员</th>
                  <th scope="col">金额（元）</th>
                  <th scope="col">订单数</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in bySalesperson" :key="r.salesperson">
                  <td>{{ r.salesperson }}</td>
                  <td class="amount">{{ fmt(r.total) }}</td>
                  <td>{{ r.orderCount }}</td>
                </tr>
              </tbody>
              <tfoot>
                <tr>
                  <td>合计</td>
                  <td class="amount">{{ fmt(spTotal) }}</td>
                  <td>{{ spCount }}</td>
                </tr>
              </tfoot>
            </table>
          </section>

          <section v-if="byPlatform.length" class="panel" aria-labelledby="platform-order-source-title">
            <h2 id="platform-order-source-title" class="panel-head">按下单平台</h2>
            <table class="grid">
              <colgroup>
                <col class="col-name" /><col class="col-amount" /><col class="col-count" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">平台</th>
                  <th scope="col">金额（元）</th>
                  <th scope="col">订单数</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in byPlatform" :key="r.platform">
                  <td>{{ r.platform }}</td>
                  <td class="amount">{{ fmt(r.total) }}</td>
                  <td>{{ r.orderCount }}</td>
                </tr>
              </tbody>
              <tfoot>
                <tr>
                  <td>合计</td>
                  <td class="amount">{{ fmt(platTotal) }}</td>
                  <td>{{ platCount }}</td>
                </tr>
              </tfoot>
            </table>
          </section>

        </div>
      </div>

      <el-empty v-if="!loading && !summary.hasData" :description="loadError ? '看板加载失败，请稍后刷新' : '暂无平台未回款数据'" />
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { reuseJson } from '@/utils/reuseJson'
import PageHeader from '@/components/PageHeader.vue'
import ReportImageActions from '@/components/ReportImageActions.vue'
import {
  getCustomerPlatformSummary,
  getCustomerPlatformAging,
  getCustomerPlatformBySalesperson,
  getCustomerPlatformByPlatform,
} from '@/api'

const loading = ref(false)
const loadError = ref(false)
let refreshing = false
const exportEl = ref(null)

const summary = ref({
  hasData: false,
  total: 0,
  orderCount: 0,
  prevTotal: null,
  snapshotDate: null,
  prevSnapshotDate: null,
  deltaAmount: null,
  deltaPct: null,
})
const aging = ref([])
const bySalesperson = ref([])
const byPlatform = ref([])

function fmt(v) {
  return Number(v || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

/** 「9月24日」这种月日标签（参考图头部用的格式） */
function mdLabel(iso) {
  if (!iso) return ''
  const [, m, d] = iso.split('-')
  return `${Number(m)}月${Number(d)}日`
}

const prevDateLabel = computed(() => mdLabel(summary.value.prevSnapshotDate))
const deltaClass = computed(() => {
  const amount = Number(summary.value.deltaAmount)
  return amount < 0 ? 'down' : amount > 0 ? 'up' : ''
})
const deltaText = computed(() => {
  const amount = Number(summary.value.deltaAmount)
  if (amount === 0) return '持平'
  return `${amount < 0 ? '减少' : '增加'} ${fmt(Math.abs(amount))} 元`
})

const longAging = computed(() => aging.value.find((row) => row.segment === '3个月以上'))
const longAgingShare = computed(() => {
  if (!longAging.value || Number(summary.value.total) <= 0) return null
  return (Number(longAging.value.total) / Number(summary.value.total) * 100).toFixed(1)
})

const pctText = computed(() => {
  const p = summary.value.deltaPct
  if (p == null || Number(summary.value.deltaAmount) === 0) return ''
  // 后端给的是带正负号的百分比；参考图展示成「26.9%」，方向由箭头表达
  return `${Math.abs(p).toFixed(1)}%`
})

const agingTotal = computed(() => aging.value.reduce((s, r) => s + Number(r.total || 0), 0))
const agingCount = computed(() => aging.value.reduce((s, r) => s + Number(r.orderCount || 0), 0))
const spTotal = computed(() => bySalesperson.value.reduce((s, r) => s + Number(r.total || 0), 0))
const spCount = computed(() => bySalesperson.value.reduce((s, r) => s + Number(r.orderCount || 0), 0))
const platTotal = computed(() => byPlatform.value.reduce((s, r) => s + Number(r.total || 0), 0))
const platCount = computed(() => byPlatform.value.reduce((s, r) => s + Number(r.orderCount || 0), 0))

async function loadData(silent) {
  if (refreshing) return
  refreshing = true
  if (!silent) loading.value = true
  try {
    const [s, ag, sp, pl] = await Promise.all([
      getCustomerPlatformSummary(),
      getCustomerPlatformAging(),
      getCustomerPlatformBySalesperson(),
      getCustomerPlatformByPlatform(),
    ])
    summary.value = reuseJson(summary.value, { ...summary.value, ...s })
    aging.value = reuseJson(aging.value, ag.segments || [])
    bySalesperson.value = reuseJson(bySalesperson.value, sp.rows || [])
    byPlatform.value = reuseJson(byPlatform.value, pl.rows || [])
    loadError.value = false
  } catch (err) {
    loadError.value = true
    console.error('[CustomerPlatformUnpaid] 加载失败:', err)
  } finally {
    refreshing = false
    if (!silent) loading.value = false
  }
}

onMounted(loadData)
useAutoRefresh(loadData)

</script>

<style scoped>
.report-frame { display: grid; justify-items: center; min-width: 0; }
.container { width: 100%; max-width: 1160px; min-width: 0; padding: 8px 0 12px; background: #f1f5f6; color: #263f4d; }
.orders-link { color: #146663; font-size: 13px; text-underline-offset: 3px; white-space: nowrap; }
.overview, .panel { background: #fff; border: 1px solid #dce5e9; border-radius: 8px; overflow: hidden; }
.overview { margin-bottom: 14px; }
.overview-figures { display: flex; flex-wrap: wrap; margin: 0; }
.overview-figures > div { flex: 1 1 180px; padding: 13px 16px; text-align: center; }
.overview-figures > div + div { border-inline-start: 1px solid #e5edef; }
.overview-figures dt, .overview-figures small, .overview-figures p { color: #526875; font-size: 13px; }
.overview-figures dd { margin: 4px 0 0; font-weight: 650; font-size: clamp(20px, 2.2vw, 28px); font-variant-numeric: tabular-nums; }
.overview-figures small { font-weight: 400; }
.overview-figures p { margin: 4px 0 0; }
.main-figure dd { color: #146663; }
.risk-figure dd { color: #935314; }
.comparison { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 5px 12px; padding: 7px 16px; background: #f7fafb; border-top: 1px solid #e5edef; color: #526875; font-size: 12px; }
.comparison .down { color: #237551; }
.comparison .up { color: #b33936; }
.report-layout { container-type: inline-size; }
.report-grid { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); align-items: start; }
.panel-head { margin: 0; text-align: center; padding: 10px 12px; color: #283e4b; font-size: 15px; font-weight: 650; }
.grid { width: 100%; border-collapse: collapse; table-layout: fixed; font-variant-numeric: tabular-nums; }
.col-amount { width: 36%; }
.col-count { width: 20%; }
.grid th, .grid td { text-align: center; padding: 8px 10px; font-size: 13px; border-top: 1px solid #e7eef0; overflow-wrap: anywhere; }
.grid thead th { color: #425c68; background: #edf4f5; font-weight: 600; font-size: 12px; }
.grid tfoot td { font-weight: 700; background: #f4f8f8; }
.amount { font-weight: 600; }
.row-warn td { color: #89511d; background: #fff5e8; }
.grid :is(th, td):not(:first-child) { white-space: nowrap; }
@container (min-width: 650px) {
  .report-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .aging-panel { grid-column: 1 / -1; }
}
@container (min-width: 950px) {
  .report-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .aging-panel { grid-column: auto; }
}
@media (max-width: 768px) {
  .overview-figures > div { flex-basis: 125px; padding: 10px; }
  .grid th, .grid td { padding: 7px 8px; }
  .comparison { padding-inline: 10px; }
}
</style>
