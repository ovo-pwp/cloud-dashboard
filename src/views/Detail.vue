<template>
  <div class="ledger" lang="zh-CN" translate="no">
    <PageHeader :title="`${biz.label}明细`">
      <template #meta>
        <span v-if="snapshotDate" class="snapshot"><el-icon><Calendar /></el-icon>数据日期 {{ snapshotDate }}</span>
      </template>
      <el-tooltip :disabled="canExport" content="当前账号没有导出权限，请联系管理员" placement="top">
        <span><el-button class="export-action" :icon="Download" :loading="exporting" :disabled="loading || !total || !canExport"
          @click="onExport">导出 Excel</el-button></span>
      </el-tooltip>
    </PageHeader>

    <section class="result-bar" aria-label="筛选汇总">
      <div class="result-figures" aria-live="polite">
        <div class="figure">
          <span>筛选金额合计（元）</span>
          <strong>{{ resultQuery ? fmt(sumTotal) : '—' }}</strong>
        </div>
        <div class="figure count">
          <span>匹配明细（条）</span>
          <strong>{{ resultQuery ? total.toLocaleString() : '—' }}</strong>
        </div>
      </div>
      <div class="aging-overview" aria-label="各账龄金额（元）">
        <div class="aging-list">
          <div v-for="bucket in agingBuckets" :key="bucket.prop" class="aging-stat" :class="'age-' + bucket.prop">
            <span><i aria-hidden="true" />{{ bucket.label }}</span>
            <strong>{{ resultQuery && sumColumns[bucket.prop] != null ? fmt(sumColumns[bucket.prop]) : '—' }}</strong>
          </div>
        </div>
        <div v-if="canShowBreakdown" class="aging-bar" aria-hidden="true">
          <i v-for="bucket in agingBuckets" :key="bucket.prop" :class="'age-' + bucket.prop"
            :style="{ flexGrow: Number(sumColumns[bucket.prop]) }" />
        </div>
      </div>
    </section>

    <section class="results" :class="{ 'extra-open': moreFilters }" aria-label="查询结果">
      <section class="filters glass-controls" aria-label="明细筛选">
        <div v-if="over3mOnly" class="drilldown-filter">
          <el-tag effect="plain" closable @close="clearAgingBucket">3个月以上金额有记录</el-tag>
        </div>
        <div v-if="qualityFilter" class="drilldown-filter">
          <el-tag effect="plain" type="warning" closable @close="clearQualityFilter">
            {{ qualityFilter === 'date' ? '源表日期缺失或无效' : '账龄分档与总额不符' }}
          </el-tag>
        </div>
        <div class="filter-line">
          <label class="field search-field">
            <span class="sr-only">单号或客户</span>
            <el-input v-model="keywordInput" placeholder="输入单号或客户名称" :prefix-icon="Search"
              clearable @keyup.enter="applySearch" @clear="applySearch" />
          </label>
          <label class="field aging-field">
            <span class="sr-only">账龄</span>
            <el-select popper-class="finance-glass-popover ledger-options notranslate" v-model="filters.agingCategory" placeholder="全部账龄" clearable @change="reload">
              <el-option v-for="ag in filterOptions.agingCategories" :key="ag" :label="ag" :value="ag" />
            </el-select>
          </label>
          <div class="field date-field">
            <span class="sr-only">单据日期</span>
            <el-date-picker v-model="dateRange" type="daterange" range-separator="至" start-placeholder="开始日期"
              end-placeholder="结束日期" value-format="YYYY-MM-DD" @change="reload" />
          </div>
          <div class="filter-actions">
            <el-button v-glass-motion class="glass-motion" type="primary" @click="applySearch">查询</el-button>
            <el-button :icon="Filter" :aria-expanded="moreFilters" aria-controls="secondary-filters" @click="moreFilters = !moreFilters">
              更多筛选{{ secondaryCount ? `（${secondaryCount}）` : '' }}
              <el-icon><ArrowUp v-if="moreFilters" /><ArrowDown v-else /></el-icon>
            </el-button>
            <el-button link @click="resetFilters">重置</el-button>
          </div>
          <el-button class="aging-toggle" :icon="Grid" :aria-pressed="showAging" @click="toggleAging">{{ showAging ? '收起账龄分档' : '展开账龄分档' }}</el-button>
        </div>
        <div v-show="moreFilters" id="secondary-filters" class="extra-filters">
          <label class="field"><span>业务员</span>
            <el-select popper-class="finance-glass-popover ledger-options notranslate" v-model="filters.salesperson" placeholder="全部业务员" clearable filterable @change="reload">
              <el-option v-for="sp in filterOptions.salespeople" :key="sp.name" :value="sp.name"
                :label="sp.department ? `${sp.name}（${sp.department}）` : sp.name" />
            </el-select>
          </label>
          <label class="field"><span>挂账客户</span>
            <el-select popper-class="finance-glass-popover ledger-options notranslate" v-model="filters.customer" placeholder="全部客户" clearable filterable @change="reload">
              <el-option v-for="c in customerOptions" :key="c" :label="c" :value="c" />
            </el-select>
          </label>
          <label v-if="hasCity" class="field"><span>地区</span>
            <el-select popper-class="finance-glass-popover ledger-options notranslate" v-model="filters.city" placeholder="全部城市" clearable filterable @change="reload">
              <el-option v-for="c in filterOptions.cities" :key="c" :label="c" :value="c" />
            </el-select>
          </label>
        </div>
      </section>

      <el-table ref="ledgerTable" :data="records" v-loading="loading" row-key="id"
        class="ledger-table" :class="{ 'stacked': narrow && !showAging }" size="small" height="100%"
        :empty-text="loadError ? '明细加载失败，请重新查询' : '没有匹配的明细'"
        :row-class-name="rowClass" :default-sort="{ prop: 'agingCategory', order: 'ascending' }"
        show-summary :summary-method="summaryMethod" @sort-change="onSortChange" @row-click="openRecord">
        <el-table-column prop="customer" label="挂账客户" :min-width="narrow ? 120 : 154"
          :fixed="narrow && !showAging ? false : 'left'" class-name="client" show-overflow-tooltip />
        <el-table-column prop="amountTotal" label="金额（元）" width="136" class-name="ledger-money" align="right" sortable="custom">
          <template #default="{ row }"><span class="amount" :class="{negative: row.amountTotal < 0}">{{ fmt(row.amountTotal) }}</span></template>
        </el-table-column>
        <el-table-column prop="docNo" :label="docNoLabel" min-width="121" class-name="reference">
          <template #default="{ row }">
            <button type="button" class="doc-link" :aria-label="`查看单据 ${row.docNo || ''}`" :title="row.docNo || undefined"
              @click.stop="openRecord(row)">{{ row.docNo || '查看详情' }}</button>
            <span v-if="showAging" class="doc-date">{{ row.docDate || '—' }}</span>
            <span v-if="qualityFilter && row.warning" class="quality-warning" :title="row.warning">{{ row.warning }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="!showAging" prop="docDate" label="单据日期" min-width="106" class-name="date-column">
          <template #default="{ row }">{{ row.docDate || '—' }}</template>
        </el-table-column>
        <el-table-column prop="agingCategory" label="账龄" width="103" align="center" class-name="age-column" sortable="custom">
          <template #default="{ row }">
            <span class="aging-label" :class="agingClass(row.agingCategory)"
              :title="row.agingCategory || '未分类'">{{ compactAgingLabel(row.agingCategory) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="salesperson" label="业务员" min-width="80" class-name="sales-column" show-overflow-tooltip />
        <template v-if="showAging">
          <el-table-column v-if="hasCity" prop="city" label="地区" width="94" />
          <el-table-column v-if="hasRowSystem" prop="rowSystem" label="行系" width="100" />
          <el-table-column v-for="bucket in agingBuckets" :key="bucket.prop" :prop="bucket.prop"
            :label="bucket.label" width="112" class-name="ledger-money" align="right" sortable="custom">
            <template #default="{ row }">
              <span v-if="Number(row[bucket.prop])" :class="{ negative: row[bucket.prop] < 0 }">{{ fmt(row[bucket.prop]) }}</span>
              <span v-else class="muted-dash">—</span>
            </template>
          </el-table-column>
        </template>
        <el-table-column prop="note" label="进度反馈" min-width="206" class-name="feedback-column">
          <template #default="{ row }">
            <div @click.stop>
              <el-input v-if="canEditDetail && editingId === row.id" ref="noteInputs" v-model="editValue"
                type="textarea" :maxlength="2000" :autosize="{ minRows: 1, maxRows: 4 }" placeholder="填写进度反馈"
                @blur="saveNote(row)" @keydown.enter="onNoteEnter($event, row)" @keydown.esc.stop="cancelNote(row)" />
              <button v-else-if="canEditDetail && row.docNo" class="note note-editable" :disabled="pendingNotes.has(row.docNo)"
                :class="{ 'note-empty': !row.note }" :title="row.note || '填写进度反馈'" @click="startEdit(row)">
                <el-icon v-if="!row.note" aria-hidden="true"><EditPen /></el-icon>{{ row.note || '填写反馈' }}
              </button>
              <span v-else class="note" :title="row.note || undefined">{{ row.note || '—' }}</span>
            </div>
          </template>
        </el-table-column>
      </el-table>

      <div class="pagination">
        <span class="page-range" v-if="total">第 {{ (page - 1) * pageSize + 1 }}–{{ Math.min(page * pageSize, total) }} 条，共 {{ total }} 条</span>
        <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="[20, 50, 100, 200]"
          :total="total" :pager-count="5" :size="narrow ? 'small' : 'default'" layout="sizes, prev, pager, next" background
          @current-change="loadData()" @size-change="reload" />
      </div>
    </section>

    <ReceivableDetailDrawer v-model="drawerOpen" :record="selectedRecord" :biz-type="current"
      :doc-no-label="docNoLabel" :show-city="hasCity" :show-row-system="hasRowSystem" @note-saved="onNoteSaved" />
  </div>
</template>

<script setup>
import { vGlassMotion } from '@/utils/glassMotion'
import { ref, reactive, computed, onMounted, onUnmounted, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import { ElMessage, ElTable, ElTableColumn, ElDatePicker, ElPagination } from 'element-plus'
import { Search, Download, ArrowDown, ArrowUp, Calendar, EditPen, Filter, Grid } from '@element-plus/icons-vue'
import { useBizStore } from '@/stores/biz'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { reuseJson } from '@/utils/reuseJson'
import { useAuth } from '@/composables/useAuth'
import { getDetail, getFilters, exportDetail, updateDetailNote } from '@/api'
import PageHeader from '@/components/PageHeader.vue'

import ReceivableDetailDrawer from '@/components/ReceivableDetailDrawer.vue'

const route = useRoute()
const router = useRouter()
const initialCustomer = typeof route.query.customer === 'string' ? route.query.customer : ''
const over3mOnly = computed(() => route.query.agingBucket === 'over3m')
const qualityFilter = computed(() => ['date', 'aging'].includes(route.query.quality) ? route.query.quality : '')

const biz = useBizStore()
const { current } = storeToRefs(biz)
// canExport 管「导出 Excel」，canEditDetail 管「改明细上的人工字段（备注）」
// ——两者目前都含成员，但各自命名，将来单独收紧某一项时不用回头改另一处
const { canExport, canEditDetail } = useAuth()

const loading = ref(false)
const exporting = ref(false)
const records = ref([])
const total = ref(0)
const sumTotal = ref(0)
// 全量分列合计（后端返回）：表尾用它，与汇总条同口径
const sumColumns = ref({})
const page = ref(1)
const pageSize = ref(20)
const resultQuery = ref(null)
const loadError = ref(false)
const keywordInput = ref('')
const showAging = ref(over3mOnly.value)
const moreFilters = ref(Boolean(initialCustomer))
const ledgerTable = ref(null)
const selectedRecord = ref(null)
const drawerOpen = ref(false)
const pendingNotes = reactive(new Set())
let latestRequest = 0
const snapshotDate = ref(null)
const dateRange = ref([])
const mobile = window.matchMedia('(max-width: 767px)')
const narrow = ref(mobile.matches)
function updateWidth() { narrow.value = mobile.matches }

// 备注行内编辑：editingId 标记正在编辑的行，editValue 存输入框暂存值
const editingId = ref(null)
const editValue = ref('')

// 服务端排序：默认按「账龄」老 → 新（3个月以上 在前），与后端默认一致。
// 同档内的次序由后端补 amount_total DESC，前端不用管。
const sortBy = ref('agingCategory')
const sortOrder = ref('asc')
const agingBuckets = [
  { prop: 'over3m', label: '3个月以上' },
  { prop: 'm3', label: '3个月' },
  { prop: 'm2', label: '2个月' },
  { prop: 'm1', label: '1个月' },
  { prop: 'currentMonth', label: '当月' },
]

// 仅在五档金额能完整解释筛选合计时展示占比，避免负数或数据异常造成误导。
const canShowBreakdown = computed(() => {
  if (!resultQuery.value || !(sumTotal.value > 0)) return false
  const amounts = agingBuckets.map(({ prop }) => sumColumns.value[prop])
  return amounts.every(amount => amount != null && Number(amount) >= 0) &&
    amounts.reduce((cents, amount) => cents + Math.round(Number(amount) * 100), 0) === Math.round(sumTotal.value * 100)
})

const filters = reactive({
  salesperson: null,
  agingCategory: null,
  customer: initialCustomer || null,
  city: null,
  keyword: '',
})

const secondaryCount = computed(() => [filters.salesperson, filters.customer, filters.city].filter(Boolean).length)

const filterOptions = reactive({
  salespeople: [],
  customers: [],
  agingCategories: [],
  cities: [],
  rowSystems: [],
})

const customerOptions = computed(() => {
  const customers = filterOptions.customers || []
  return filters.customer && !customers.includes(filters.customer)
    ? [filters.customer, ...customers]
    : customers
})

// 城市列只有「已开票未回款」有数据；未开票不显示这一列与筛选项
const hasCity = computed(() => (filterOptions.cities || []).length > 0)
// 行系同理：只有「已发货未开票」源表有这列，那条线才有值，否则整列是空就不显示
const hasRowSystem = computed(() => (filterOptions.rowSystems || []).length > 0)

/**
 * 单号列名：按业务线走「利润系统」的叫法（2026-10-19 使用者确认）。
 *   已发货未开票 → 合同执行编号
 *   已开票未回款 → 报账方案编号
 * 两条线取的是源表里不同的字段（importer.js BIZ_TYPES 的 nameField），
 * 以前统一叫「单据编号」是看板自己的说法，跟利润系统对不上，跨系统核账时要来回翻译。
 */
const docNoLabel = computed(() =>
  current.value === 'shipped_uninvoiced' ? '合同执行编号' : '报账方案编号'
)

const money = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
function fmt(v) { return money.format(Number(v || 0)) }

// 表尾合计：与源表一致，逐列累加金额类字段
//
// 口径说明（重要，别再改回按本页算）：
//   这里显示的是**当前筛选条件下的全量合计**（后端 sumColumns），不是本页 20 行的合计。
//   原因：同一屏上原本并排放着「金额合计（筛选全量）」和「本页合计」两个不同数字，
//   看的人没法判断哪个是真的。现在统一成一个口径：表尾 = 筛选全量 = 汇总条那个数。
const SUM_PROPS = ['amountTotal', ...agingBuckets.map(({ prop }) => prop)]

function summaryMethod({ columns }) {
  return columns.map((col, i) => {
    if (i === 0) return '筛选合计'
    const p = col.property
    if (!SUM_PROPS.includes(p)) return i === columns.length - 1 ? `共 ${total.value} 条` : ''
    return fmt(sumColumns.value[p])
  })
}

function compactAgingLabel(category) {
  const label = category || '未分类'
  return label
    .replace(/^三个月/, '3个月')
    .replace(/^两个月/, '2个月')
    .replace(/^一个月/, '1个月')
    .replace(/^(当月|[123]个月(?:以上)?)(?:未回款|未开票)$/, '$1')
}

function agingClass(category) {
  const label = compactAgingLabel(category)
  const bucket = agingBuckets.find(item => item.label === label)
  return bucket ? 'age-' + bucket.prop : ''
}

function rowClass({ row }) {
  return [row.warning ? 'warn-row' : '', selectedRecord.value?.id === row.id ? 'ledger-selected' : ''].filter(Boolean).join(' ')
}

function onSortChange({ prop, order }) {
  // order: 'ascending' | 'descending' | null（取消排序 → 回到默认的账龄排序）
  if (!prop || !order) {
    sortBy.value = 'agingCategory'
    sortOrder.value = 'asc'
  } else {
    sortBy.value = prop
    sortOrder.value = order === 'ascending' ? 'asc' : 'desc'
  }
  page.value = 1
  loadData()
}

// 备注输入框引用（编辑态每次只渲染一行）
const noteInputs = ref([])

/**
 * 聚焦某个编辑框。
 *
 * 为什么不能直接写 `ref.value?.[0]?.focus()`：
 *   同一时刻只有一行在编辑，这个 ref **不在 v-for 里**，Vue 赋给它的就是
 *   ElInput 组件实例本身（不是数组）。`实例[0]` 是 undefined → `.focus()` 被静默跳过，
 *   表现就是「输入框弹出来了，但光标不在里面，得再点一下才能打字」。
 *   两种形态都兜住，免得以后把它挪进 v-for 又反过来失效。
 */
function focusEditor(r) {
  const el = Array.isArray(r.value) ? r.value[0] : r.value
  el?.focus?.()
}

/** 进入备注编辑态 */
function startEdit(row) {
  if (!canEditDetail.value || !row.docNo || pendingNotes.has(row.docNo)) return
  editingId.value = row.id
  editValue.value = row.note || ''
  nextTick(() => focusEditor(noteInputs))
}

/** 取消编辑（不保存） */
function cancelNote(row) {
  if (editingId.value !== row.id) return
  editingId.value = null
  editValue.value = ''
}

function onNoteEnter(event, row) {
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  saveNote(row)
}

/** 接口确认保存后，再更新同一单号的反馈。 */
async function saveNote(row) {
  if (editingId.value !== row.id) return
  const note = editValue.value.trim()
  cancelNote(row)
  if (note === (row.note || '')) return
  const bizType = current.value
  pendingNotes.add(row.docNo)
  try {
    await updateDetailNote(bizType, row.docNo, note)
    onNoteSaved({ bizType, docNo: row.docNo, note: note || null })
    ElMessage.success('进度反馈已保存')
  } catch (err) {
    console.error('[Detail] 保存备注失败:', err)
  } finally {
    pendingNotes.delete(row.docNo)
  }
}

function onNoteSaved({ bizType, docNo, note }) {
  if (current.value !== bizType) return
  for (const row of records.value) {
    if (row.docNo === docNo) row.note = note
  }
  if (selectedRecord.value?.docNo === docNo) selectedRecord.value.note = note
  // 刷新中的旧响应可能仍带着保存之前的备注。
  loadData(!loading.value)
}

function openRecord(row) {
  if (pendingNotes.has(row.docNo)) return
  selectedRecord.value = row
  drawerOpen.value = true
}

function applySearch() {
  filters.keyword = keywordInput.value.trim()
  reload()
}

function toggleAging() {
  if (showAging.value && agingBuckets.some(({ prop }) => prop === sortBy.value)) {
    ledgerTable.value?.sort('agingCategory', 'ascending')
  }
  showAging.value = !showAging.value
}

/**
 * 组装筛选参数。
 * 查询与导出共用同一份，保证「导出 = 当前页面所见」。
 */
function buildFilterParams() {
  const params = {
    sortBy: sortBy.value,
    sortOrder: sortOrder.value,
  }
  if (over3mOnly.value) params.agingBucket = 'over3m'
  if (qualityFilter.value) params.quality = qualityFilter.value
  if (filters.salesperson) params.salesperson = filters.salesperson
  if (filters.agingCategory) params.agingCategory = filters.agingCategory
  if (filters.customer) params.customer = filters.customer
  if (filters.city) params.city = filters.city
  if (filters.keyword) params.keyword = filters.keyword
  if (dateRange.value?.length === 2) {
    params.from = dateRange.value[0]
    params.to = dateRange.value[1]
  }
  return params
}

async function loadData(silent = false) {
  const request = ++latestRequest
  const query = buildFilterParams()
  if (!silent) loading.value = true
  try {
    const data = await getDetail(current.value, { page: page.value, pageSize: pageSize.value, ...query })
    if (request !== latestRequest) return
    records.value = reuseJson(records.value, data.records || [])
    total.value = data.total || 0
    sumTotal.value = data.sumTotal || 0
    sumColumns.value = reuseJson(sumColumns.value, data.sumColumns || {})
    snapshotDate.value = data.snapshotDate || null
    resultQuery.value = reuseJson(resultQuery.value, query)
    loadError.value = false
  } catch (err) {
    if (request !== latestRequest || silent) return
    console.error('[Detail] 加载失败:', err)
    records.value = []
    total.value = 0
    sumTotal.value = 0
    sumColumns.value = {}
    snapshotDate.value = null
    resultQuery.value = null
    loadError.value = true
  } finally {
    if (request === latestRequest) loading.value = false
  }
}

/** 导出当前筛选条件下的**全部**行（不受分页限制） */
async function onExport() {
  if (exporting.value || loading.value || !resultQuery.value || !total.value) return
  if (!canExport.value) {
    ElMessage.warning('当前账号没有导出权限，请联系管理员')
    return
  }
  exporting.value = true
  try {
    const label = biz.label || '台账'
    const datePart = snapshotDate.value || ''
    const count = total.value
    const filename = `${label}明细_${datePart}_${total.value}行.xlsx`
    await exportDetail(current.value, resultQuery.value, filename)
    ElMessage.success(`已导出 ${count} 行`)
  } catch (err) {
    // 错误提示已由拦截器统一给出（含 blob 错误体解析）
    console.error('[Detail] 导出失败:', err)
  } finally {
    exporting.value = false
  }
}

function reload() {
  page.value = 1
  loadData()
}

function clearAgingBucket() {
  return router.replace({ query: { ...route.query, agingBucket: undefined } })
}

function clearQualityFilter() {
  return router.replace({ query: { ...route.query, quality: undefined } })
}

async function resetFilters() {
  if (over3mOnly.value || qualityFilter.value || route.query.customer) {
    await router.replace({ query: { ...route.query, agingBucket: undefined, quality: undefined, customer: undefined } })
  }
  filters.salesperson = null
  filters.agingCategory = null
  filters.customer = null
  filters.city = null
  filters.keyword = ''
  keywordInput.value = ''
  dateRange.value = []
  if (sortBy.value !== 'agingCategory' || sortOrder.value !== 'asc') {
    ledgerTable.value.sort('agingCategory', 'ascending')
  } else {
    reload()
  }
}

async function loadFilters() {
  try {
    const data = await getFilters(current.value)
    Object.assign(filterOptions, data)
  } catch (err) {
    console.error('[Detail] 筛选选项加载失败:', err)
  }
}

watch([over3mOnly, qualityFilter], ([active]) => {
  if (active) showAging.value = true
  reload()
})

// Layout 按业务线重新挂载路由页面，切换后从空白筛选开始。
onMounted(() => {
  mobile.addEventListener('change', updateWidth)
  loadFilters()
  loadData()
})
onUnmounted(() => mobile.removeEventListener('change', updateWidth))
useAutoRefresh(() => {
  if (!loading.value && editingId.value === null && !drawerOpen.value && !pendingNotes.size) {
    return loadData(true)
  }
})
</script>

<style scoped>
.ledger {
  --ink: #183247;
  --muted: #5e7285;
  --line: #dce6eb;
  --accent: #116963;
  --panel: var(--el-bg-color);
  --el-color-primary: var(--accent);
  --el-font-size-base: 13px;
  --age-color: #8494a5;
  --age-text: #566878;
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  height: 100%;
  color: var(--ink);
  font: 13px/1.5 "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
}
.ledger :deep(.page-header) { flex-flow: row wrap; align-items: center; gap: 10px; margin: 0; }
.ledger :deep(.main-title) { display: flex; flex-wrap: wrap; align-items: center; gap: 7px 14px; color: var(--ink); font-size: 21px; }
.snapshot, .ledger :deep(.freshness) { display: inline-flex; align-items: center; gap: 6px; margin: 0; font-size: 12px; font-weight: 400; }
.snapshot { color: var(--muted); }
.snapshot .el-icon { font-size: 15px; }
.ledger :deep(.freshness:not(.stale, .running)) { color: var(--muted); }
.ledger .el-button { border-radius: 7px; font-size: 13px; }
.export-action {
  --el-button-text-color: var(--accent);
  --el-button-border-color: color-mix(in srgb, var(--accent) 30%, var(--line));
  --el-button-hover-text-color: var(--accent);
  --el-button-hover-bg-color: color-mix(in srgb, var(--accent) 6%, var(--panel));
  font-weight: 600;
}
.result-bar, .results {
  box-sizing: border-box;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--panel);
  box-shadow: 0 2px 4px rgb(20 53 72 / 3%);
}
.result-bar, .result-figures { display: flex; align-items: center; gap: clamp(20px, 3cqw, 52px); }
.result-bar { flex: none; padding: 16px 20px; }
.figure { display: grid; gap: 3px; white-space: nowrap; }
.figure > span, .aging-stat > span { font-size: 12px; color: var(--muted); }
.figure strong { font: 700 clamp(23px, 2.1cqw, 30px)/1.25 system-ui, sans-serif; color: var(--accent); letter-spacing: -.025em; }
.count strong { color: var(--ink); }
.aging-overview { flex: 1; min-width: 0; padding-left: clamp(20px, 3cqw, 52px); border-left: 1px solid var(--line); }
.aging-list { display: flex; gap: 10px; justify-content: space-between; }
.aging-stat > span { display: flex; gap: 6px; align-items: center; white-space: nowrap; }
.aging-stat strong { display: block; margin-top: 2px; font: 600 clamp(13px, 1.1cqw, 16px)/1.4 system-ui, sans-serif; }
.aging-stat i { width: 7px; height: 7px; border-radius: 50%; background: var(--age-color); }
.aging-bar { display: flex; margin-top: 9px; border-radius: 8px; overflow: hidden; }
.aging-bar i { height: 5px; flex-basis: 0; background: var(--age-color); }
.age-over3m { --age-color: #dc6266; --age-text: #b43441; }
.age-m3 { --age-color: #e99245; --age-text: #a6500c; }
.age-m2 { --age-color: #dcb24c; --age-text: #866009; }
.age-m1 { --age-color: #5689d2; --age-text: #285fa8; }
.age-currentMonth { --age-color: #249d90; --age-text: #087568; }

.results { flex: 1; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; min-height: 370px; overflow: hidden; }
.results.extra-open { min-height: 450px; }
.filters { padding: 14px 16px; border-bottom: 1px solid var(--line); }
.drilldown-filter { display: inline-block; margin: 0 8px 10px 0; }
.filter-line, .extra-filters, .filter-actions { display: flex; align-items: center; gap: 10px; }
.field { display: grid; grid-template-columns: minmax(0, 1fr); gap: 5px; min-width: 0; color: var(--muted); font-size: 12px; }
.sr-only { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; white-space: nowrap; }
.search-field { flex: 1.5 1 200px; max-width: 360px; }
.aging-field { flex: 1 1 122px; max-width: 185px; }
.date-field { flex: 1.25 1 226px; max-width: 336px; --el-date-editor-daterange-width: 100%; }
.date-field :deep(.el-date-editor.el-range-editor) { width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box; border-radius: 7px; }
.field :deep(.el-range-input), .field :deep(.el-select__wrapper) { font-size: 13px; }
.filters :deep(.el-input__wrapper), .filters :deep(.el-select__wrapper) { background: var(--panel); }
.filter-actions { gap: 8px; }
.filter-actions .el-button { margin: 0; padding-inline: 13px; }
.filter-actions .el-button.is-link { padding-inline: 4px; color: var(--muted); }
.filter-actions .el-button :deep(span .el-icon) { margin-left: 6px; }
.filter-actions .el-button--primary {
  --el-button-bg-color: #126963;
  --el-button-border-color: #126963;
  --el-button-hover-bg-color: #0c5853;
  --el-button-hover-border-color: #0c5853;
}
.aging-toggle { margin-left: auto; }
.aging-toggle[aria-pressed=true] { border-color: var(--accent); color: var(--accent); }
.extra-filters { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--line); flex-wrap: wrap; }
.extra-filters .field { flex: 1 1 180px; max-width: 320px; }

.ledger-table {
  min-width: 0;
  min-height: 0;
  --el-table-header-bg-color: #f2f6f8;
  --el-table-header-text-color: #496075;
  --el-table-row-hover-bg-color: #f2f9f8;
  --el-table-border-color: #e7edf1;
  --el-table-text-color: var(--ink);
  font-size: 13px;
}
.ledger-table :deep(.el-table__row) { cursor: pointer; }
.ledger-table :deep(.el-table__cell) { padding-block: 5px; }
.ledger-table :deep(.cell) { padding-inline: 10px; line-height: 18px; }
.ledger-table :deep(.client .cell) { padding-left: 17px; font-weight: 500; }
.ledger-table :deep(.el-table__row .client) { color: var(--ink); }
.ledger-table :deep(th.el-table__cell) { height: 38px; font-size: 12px; }
.ledger-table :deep(th.el-table__cell .cell) { white-space: nowrap; }
.ledger-table :deep(.el-table__row td.el-table__cell) { height: 42px; }
.ledger-table :deep(.reference .cell) { padding-left: clamp(12px, 1.6cqw, 30px); }
.ledger-table :deep(.ledger-money .cell) { white-space: nowrap; }
.ledger-table :deep(.date-column .cell) { white-space: nowrap; color: var(--muted); }
.amount, .doc-link, .doc-date, .ledger-table :deep(td.date-column) { font-family: system-ui, sans-serif; }
.amount { font-weight: 650; font-size: 14px; color: var(--ink); }
.negative { color: #24714c; }
.aging-label {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  vertical-align: middle;
  min-width: 49px;
  padding: 2px 8px;
  border-radius: 6px;
  line-height: 18px;
  color: var(--age-text);
  background: color-mix(in srgb, var(--age-color) 11%, var(--panel));
  font-size: 12px;
}
:global(html.dark .ledger .aging-label) { color: color-mix(in srgb, var(--age-color) 60%, white); }
.muted-dash { color: var(--el-text-color-placeholder); }
.ledger :deep(.warn-row) { --el-table-tr-bg-color: #fff8e9; }
.ledger-table :deep(.ledger-selected > td.el-table__cell) { background-color: #ecf7f4; }
.ledger-table :deep(.ledger-selected > td:first-child) { box-shadow: inset 3px 0 #45978e; }
.ledger-table :deep(.el-table__footer-wrapper td.el-table__cell) { height: 39px; background: #eef5f5; color: var(--ink); font-weight: 650; }
.doc-link, .note-editable { max-width: 100%; border: 0; background: transparent; cursor: pointer; padding: 0; text-align: left; }
.doc-link { display: block; color: var(--accent); font-size: 13px; line-height: 18px; font-weight: 600; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.doc-date { display: block; color: var(--muted); font-size: 11px; line-height: 15px; white-space: nowrap; }
.quality-warning { display: block; color: var(--el-color-warning-dark-2); font-size: 12px; }
.note { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; color: var(--muted); font: inherit; }
.note-empty { display: inline-flex; align-items: center; gap: 5px; color: var(--accent); font-size: 12px; }
.note-editable:hover, .doc-link:hover { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
.note-editable:disabled { opacity: .6; cursor: progress; }
.pagination { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 16px; }
.page-range { font-size: 12px; color: var(--muted); }
.pagination :deep(.el-pagination) { margin-left: auto; flex-wrap: wrap; row-gap: 6px; --el-pagination-button-width: 29px; --el-pagination-button-height: 29px; --el-pagination-font-size: 13px; }
.pagination :deep(.el-pager li.is-active) { background: #126963; color: white; }

/* 小屏复用原表格的排序和编辑控件，每笔单据排成三行。 */
.stacked :deep(:is(.el-table__header, .el-table__body, .el-table__footer, .el-scrollbar__view, .el-table__empty-block)) {
  display: block;
  width: 100% !important;
  min-width: 0 !important;
}
.stacked :deep(:is(thead, tbody, tfoot)) { display: block; }
.stacked :deep(colgroup) { display: none; }
.stacked :deep(tr) {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 113px 84px;
}
.stacked :deep(tr > .el-table__cell) { min-width: 0; display: flex; align-items: center; }
.stacked :deep(tr .cell) { width: 100% !important; padding-inline: 6px; }
.stacked :deep(tr .client .cell), .stacked :deep(tr .reference .cell), .stacked :deep(tr .feedback-column .cell) { padding-left: 10px; }
.stacked :deep(thead tr > :not(.client, .ledger-money, .age-column)),
.stacked :deep(tfoot tr > :not(:first-child, .ledger-money, :last-child)) { display: none; }
.stacked :deep(tbody tr) { padding-block: 5px; border-bottom: 1px solid var(--line); background: var(--el-table-tr-bg-color); }
.stacked :deep(.el-table__row td.el-table__cell) { height: auto; padding-block: 2px; border: none; }
.stacked :deep(.age-column) { grid-area: 1 / 3; }
.stacked :deep(.reference) { grid-area: 2 / 1; }
.stacked :deep(td.date-column) { grid-area: 2 / 2; text-align: right; }
.stacked :deep(.sales-column) { grid-area: 2 / 3; text-align: center; }
.stacked :deep(.sales-column), .stacked :deep(.date-column), .stacked .doc-link { font-size: 12px; color: var(--muted); }
.stacked :deep(tbody .feedback-column) { grid-area: 3 / 1 / auto / -1; }
.stacked :deep(.el-table__footer-wrapper tr > :last-child .cell) { padding-inline: 3px; text-align: center; }
.stacked .note { font-size: 12px; }
.stacked .amount { font-size: 13px; }
.stacked :deep(.ledger-selected > td:first-child) { box-shadow: none; }

@media (max-width: 767px) {
  /* 收起时不让正在退场的浮层撑宽页面。 */
  :global(.ledger-options.el-popper[class*="-leave-active"]) { display: none; }
}
@container (max-width: 1080px) {
  .result-bar, .result-figures { gap: 16px; }
  .aging-overview { padding-left: 16px; }
  .filter-line { gap: 7px; }
  .filter-actions { gap: 5px; }
  .filter-actions .el-button, .aging-toggle { padding-inline: 10px; }
}
@container (max-width: 898px) {
  .result-bar { display: grid; padding: 13px 16px; gap: 10px; }
  .result-figures { gap: 28px; }
  .figure { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; }
  .figure strong { font-size: 20px; }
  .aging-overview { padding: 0; border: 0; }
  .aging-bar { margin-top: 5px; }
  .filter-line { display: grid; grid-template-columns: minmax(160px, 1.5fr) minmax(130px, 1fr) minmax(230px, 1.3fr); }
  .field { max-width: none; }
  .filter-actions { grid-column: 1 / 3; }
}
@container (max-width: 680px) {
  .ledger :deep(.main-title) { font-size: 18px; }
  .filters, .result-bar { padding: 10px; }
  .result-figures { justify-content: space-between; gap: 10px; }
  .figure { display: grid; }
  .aging-list { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px 12px; }
  .aging-stat strong { white-space: nowrap; }
  .results { min-height: 438px; }
  .results.extra-open { min-height: 620px; }
  .filter-line { grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); }
  .filter-actions { grid-column: auto; }
  .date-field { grid-column: 1 / -1; }
  .extra-filters .field { max-width: none; }
  .filter-actions .el-button, .aging-toggle { padding-inline: 8px; font-size: 12px; }
  .filter-actions .el-button :deep(.el-icon) { display: none; }
  .filter-actions .el-button :deep(span) { margin: 0; }
  .pagination { padding: 8px; }
  .page-range { display: none; }
  .pagination :deep(.el-pagination) { margin: auto; justify-content: center; --el-pagination-button-width: 24px; --el-pagination-button-height: 26px; }
  .pagination :deep(.el-pagination__sizes .el-select) { width: 94px; }
  .pagination :deep(.el-pagination.is-background :is(button, li)) { margin-inline: 2px; }
}
@container (max-width: 440px) {
  .filter-line { grid-template-columns: minmax(0, 1fr) 126px; }
  .filter-actions { gap: 3px; }
  .filter-actions .el-button.is-link { padding-inline: 2px; }
  .ledger :deep(.page-header) { flex-wrap: nowrap; }
  .ledger :deep(.main-title) { gap: 3px 8px; font-size: 17px; }
  .snapshot, .ledger :deep(.freshness) { font-size: 11px; }
  .export-action { padding-inline: 9px; font-size: 12px !important; }
}
</style>
