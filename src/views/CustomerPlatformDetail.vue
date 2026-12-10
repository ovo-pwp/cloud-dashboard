<template>
  <div class="platform-detail" lang="zh-CN" translate="no">
    <PageHeader title="客户平台订单明细">
      <template #meta>
        <el-tag v-if="snapshotDate" class="snapshot-tag" type="info" effect="plain">
          数据日期 {{ snapshotDate }}
        </el-tag>
      </template>
    </PageHeader>

    <section class="query-panel glass-controls" aria-label="订单筛选">
      <div class="toolbar">
        <label class="query-field">
          <span>平台</span>
          <el-select popper-class="finance-glass-popover" v-model="platform" placeholder="全部平台" clearable @change="openDetail">
            <el-option v-for="p in platforms" :key="p" :label="p" :value="p" />
          </el-select>
        </label>
        <label class="query-field keyword-field">
          <span>单号或客户</span>
          <el-input v-model="keyword" placeholder="搜单号 / 客户" clearable :prefix-icon="Search"
            @keyup.enter="applySearch" @clear="applySearch" />
        </label>
        <div class="query-actions">
          <el-button v-glass-motion class="glass-motion" type="primary" @click="applySearch">查询</el-button>
          <el-button @click="resetDetail">重置</el-button>
        </div>
      </div>
    </section>

    <section class="results-panel" aria-label="订单结果">
      <div class="summary-bar">
        <dl class="result-totals" aria-live="polite">
          <div><dt>筛选金额合计（元）</dt><dd class="summary-amount">{{ resultFilters ? fmt(detailSum) : '—' }}</dd></div>
          <div><dt>匹配明细（条）</dt><dd>{{ resultFilters ? total.toLocaleString() : '—' }}</dd></div>
        </dl>
        <el-tooltip :disabled="canExport" content="当前账号没有导出权限，请联系管理员" placement="top">
          <span class="export-wrap">
            <el-button v-glass-motion class="glass-motion" plain :icon="Download" :loading="exporting" :disabled="loading || !total || !canExport"
              @click="onExport">导出 Excel</el-button>
          </span>
        </el-tooltip>
      </div>

      <el-table
        :data="records"
        v-loading="loading"
        class="order-table"
        max-height="min(640px, 64dvh)"
        :empty-text="loadError ? '明细加载失败，请重新查询' : '没有匹配的订单明细'"
      >
        <!-- 行号固定在左侧：往右滑看状态列时还能知道是第几行 -->
        <el-table-column type="index" label="#" :index="index => (page - 1) * pageSize + index + 1" width="48" align="center" fixed="left" />
        <el-table-column prop="platform" label="平台" width="120" align="center" show-overflow-tooltip />
        <el-table-column prop="orderDate" label="订单日期" width="98" align="center" />
        <!-- 订单号是唯一的单据标识，给足 200px 完整显示，不截断 -->
        <el-table-column prop="orderNo" label="订单号" width="184" class-name="order-number" show-overflow-tooltip />
        <el-table-column label="客户" min-width="177" show-overflow-tooltip>
          <template #default="{ row }">{{ row.customerName || row.accountCustomer || '—' }}</template>
        </el-table-column>
        <el-table-column prop="accountCustomer" label="平台账号客户" min-width="158" show-overflow-tooltip />
        <el-table-column prop="product" label="商品" min-width="177" show-overflow-tooltip />
        <el-table-column prop="qty" label="数量" width="70" align="right" />
        <el-table-column prop="amountTotal" label="金额(元)" width="116" class-name="order-amount" align="right">
          <template #default="{ row }">
            <span :class="row.amountTotal < 0 ? 'negative' : 'amount'">{{ fmt(row.amountTotal) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="salesperson" label="业务员" width="86" align="center" show-overflow-tooltip />
        <el-table-column prop="paymentStatus" label="回款状态" width="100" align="center" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="payment-status" :class="{ 'is-open': ['未回款', '未核销'].includes(row.paymentStatus) }">
              {{ row.paymentStatus || '—' }}
            </span>
          </template>
        </el-table-column>
        <el-table-column prop="invoiceStatus" label="开票状态" width="100" align="center" show-overflow-tooltip />
      </el-table>

      <div class="pagination">
        <el-pagination
          v-model:current-page="page"
          v-model:page-size="pageSize"
          :page-sizes="[20, 50, 100, 200]"
          :total="total"
          layout="sizes, prev, pager, next, jumper" :pager-count="5"
          background
          @current-change="loadData()"
          @size-change="openDetail"
        />
      </div>
    </section>
  </div>
</template>

<script setup>
import { vGlassMotion } from '@/utils/glassMotion'
import { ref, onMounted } from 'vue'
import { ElMessage, ElTable, ElTableColumn, ElPagination } from 'element-plus'
import { Search, Download } from '@element-plus/icons-vue'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { reuseJson } from '@/utils/reuseJson'
import { useAuth } from '@/composables/useAuth'
import PageHeader from '@/components/PageHeader.vue'
import {
  getCustomerPlatformDetail,
  getCustomerPlatformList,
  exportCustomerPlatformDetail,
} from '@/api'

// 导出 Excel：管理员 + 成员都能用（后端 /api/export/* 同样是 CAN_EXPORT 放行）
const { canExport } = useAuth()

const loading = ref(false)
const exporting = ref(false)
const records = ref([])
const total = ref(0)
const detailSum = ref(0)
const page = ref(1)
const pageSize = ref(20)
const snapshotDate = ref(null)
const keyword = ref('')
const appliedKeyword = ref('')
const resultFilters = ref(null)
const loadError = ref(false)
let latestRequest = 0
const platform = ref('')
const platforms = ref([])

function fmt(v) {
  return Number(v || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

/** 组装筛选参数：查询与导出共用，保证导出 = 当前页面所见 */
function buildFilterParams() {
  const params = {}
  if (platform.value) params.platform = platform.value
  if (appliedKeyword.value) params.keyword = appliedKeyword.value
  return params
}

async function loadData(silent = false) {
  if (silent && loading.value) return
  const request = ++latestRequest
  const filters = buildFilterParams()
  if (!silent) loading.value = true

  try {
    const data = await getCustomerPlatformDetail({ page: page.value, pageSize: pageSize.value, ...filters })
    if (request !== latestRequest) return
    records.value = reuseJson(records.value, data.records || [])
    total.value = data.total || 0
    detailSum.value = data.sumTotal || 0
    snapshotDate.value = data.snapshotDate || null
    resultFilters.value = reuseJson(resultFilters.value, filters)
    loadError.value = false
  } catch (err) {
    if (request !== latestRequest || silent) return
    console.error('[客户平台明细] 加载失败:', err)
    records.value = []
    total.value = 0
    detailSum.value = 0
    snapshotDate.value = null
    resultFilters.value = null
    loadError.value = true
  } finally {
    if (request === latestRequest) loading.value = false
  }
}

function openDetail() {
  page.value = 1
  loadData()
}

function applySearch() {
  appliedKeyword.value = keyword.value.trim()
  openDetail()
}

function resetDetail() {
  platform.value = ''
  keyword.value = ''
  applySearch()
}

/** 导出当前筛选条件下的**全部**行（不受分页限制） */
async function onExport() {
  if (exporting.value || loading.value || !total.value || !resultFilters.value) return
  if (!canExport.value) {
    ElMessage.warning('当前账号没有导出权限，请联系管理员')
    return
  }
  exporting.value = true
  try {
    const filename = `客户平台订单明细_${snapshotDate.value || ''}_${total.value}行.xlsx`
    const count = total.value
    await exportCustomerPlatformDetail(resultFilters.value, filename)
    ElMessage.success(`已导出 ${count} 行`)
  } catch (err) {
    // 错误提示已由拦截器统一给出（含 blob 错误体解析）
    console.error('[客户平台明细] 导出失败:', err)
  } finally {
    exporting.value = false
  }
}

async function loadPlatforms() {
  try {
    const data = await getCustomerPlatformList()
    platforms.value = data.platforms || []
  } catch (error) {
    console.error('[客户平台明细] 平台列表加载失败:', error)
  }
}

onMounted(() => {
  loadPlatforms()
  loadData()
})
useAutoRefresh(() => Promise.all([
  platforms.value.length ? null : loadPlatforms(),
  loadData(true),
]))
</script>

<style scoped>
.platform-detail { min-width: 0; color: #263f4d; }
.query-panel, .results-panel { background: #fff; border: 1px solid #dce5e9; border-radius: 9px; }
.query-panel { padding: 14px 16px; margin-bottom: 14px; }
.results-panel { overflow: hidden; }
.toolbar, .query-actions { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; }
.query-field { display: grid; gap: 6px; width: 152px; min-width: 0; color: #526875; font-size: 13px; }
.keyword-field { width: 240px; }
.query-actions :deep(.el-button + .el-button) { margin-left: 0; }
.query-actions :deep(.el-button--primary) { --el-button-bg-color: #146663; --el-button-border-color: #146663; }
.summary-bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 13px 16px; }
.result-totals { display: flex; flex-wrap: wrap; gap: 12px 24px; margin: 0; }
.result-totals dt { color: #526875; font-size: 13px; }
.result-totals dd { margin: 3px 0 0; font-size: 19px; font-weight: 650; font-variant-numeric: tabular-nums; }
.result-totals .summary-amount { color: #146663; font-size: clamp(21px, 2vw, 27px); }
.export-wrap { display: inline-block; }
.order-table { width: 100%; --el-table-header-bg-color: #eaf1f3; --el-table-header-text-color: #283e4b; --el-table-row-hover-bg-color: #f0f6f7; font-variant-numeric: tabular-nums; }
.order-table :deep(.el-table__cell) { padding-block: 5px; }
.order-table :deep(.cell) { white-space: nowrap; padding-inline: 8px; }
.order-table :deep(td.order-number) { color: #335962; font-weight: 550; }
.order-table :deep(th.order-amount) { background: #dcecea; }
.amount { font-weight: 650; color: #146663; }
.negative { font-weight: 650; color: #a5443c; }
.payment-status.is-open { color: #875320; background: #fff5e4; padding: 2px 5px; border-radius: 4px; }
.pagination { display: flex; justify-content: flex-end; padding: 12px; overflow-x: auto; }
@media (max-width: 768px) {
  .toolbar { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); }
  .query-field { width: auto; }
  .query-actions { grid-column: 1 / -1; }
  .query-panel, .summary-bar { padding: 10px; }
  .pagination { justify-content: flex-start; padding: 10px 6px; }
  .pagination :deep(.el-pagination) { flex-wrap: wrap; row-gap: 6px; }
}
</style>
