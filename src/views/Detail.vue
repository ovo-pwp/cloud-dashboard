<template>
  <div class="ledger">
    <PageHeader :title="`${biz.label}明细`">
      <template #meta>
        <el-tag v-if="snapshotDate" type="info" effect="plain">数据日期 {{ snapshotDate }}</el-tag>
      </template>
    </PageHeader>

    <section class="filters glass-controls" aria-label="明细筛选">
      <div v-if="over3mOnly" class="drilldown-filter">
        <el-tag effect="plain" closable @close="clearAgingBucket">3个月以上金额有记录</el-tag>
      </div>
      <div class="filter-line">
        <label class="field search-field">
          <span>单号或客户</span>
          <el-input v-model="keywordInput" placeholder="输入单号或客户名称" :prefix-icon="Search"
            clearable @keyup.enter="applySearch" @clear="applySearch" />
        </label>
        <label class="field">
          <span>账龄</span>
          <el-select popper-class="finance-glass-popover" v-model="filters.agingCategory" placeholder="全部账龄" clearable @change="reload">
            <el-option v-for="ag in filterOptions.agingCategories" :key="ag" :label="ag" :value="ag" />
          </el-select>
        </label>
        <div class="field date-field">
          <span>单据日期</span>
          <el-date-picker v-model="dateRange" type="daterange" range-separator="至" start-placeholder="开始日期"
            end-placeholder="结束日期" value-format="YYYY-MM-DD" @change="reload" />
        </div>
        <div class="filter-actions">
          <el-button v-glass-motion class="glass-motion" type="primary" @click="applySearch">查询</el-button>
          <el-button :aria-expanded="moreFilters" aria-controls="secondary-filters" @click="moreFilters = !moreFilters">
            更多筛选{{ secondaryCount ? `（${secondaryCount}）` : '' }}
            <el-icon><ArrowUp v-if="moreFilters" /><ArrowDown v-else /></el-icon>
          </el-button>
          <el-button link @click="resetFilters">重置</el-button>
        </div>
      </div>
      <div v-show="moreFilters" id="secondary-filters" class="extra-filters">
        <label class="field"><span>业务员</span>
          <el-select popper-class="finance-glass-popover" v-model="filters.salesperson" placeholder="全部业务员" clearable filterable @change="reload">
            <el-option v-for="sp in filterOptions.salespeople" :key="sp.name" :value="sp.name"
              :label="sp.department ? `${sp.name}（${sp.department}）` : sp.name" />
          </el-select>
        </label>
        <label class="field"><span>挂账客户</span>
          <el-select popper-class="finance-glass-popover" v-model="filters.customer" placeholder="全部客户" clearable filterable @change="reload">
            <el-option v-for="c in customerOptions" :key="c" :label="c" :value="c" />
          </el-select>
        </label>
        <label v-if="hasCity" class="field"><span>地区</span>
          <el-select popper-class="finance-glass-popover" v-model="filters.city" placeholder="全部城市" clearable filterable @change="reload">
            <el-option v-for="c in filterOptions.cities" :key="c" :label="c" :value="c" />
          </el-select>
        </label>
      </div>
    </section>

    <section class="results" aria-label="查询结果">
      <div class="result-bar">
        <div class="result-figures" aria-live="polite">
          <div class="figure">
            <span>筛选金额合计（元）</span>
            <strong>{{ resultQuery ? fmt(sumTotal) : '—' }}</strong>
          </div>
          <div v-if="over3mOnly" class="figure count">
            <span>3个月以上金额（元）</span>
            <strong>{{ resultQuery?.agingBucket ? fmt(sumColumns.over3m) : '—' }}</strong>
          </div>
          <div class="figure count">
            <span>匹配明细（条）</span>
            <strong>{{ resultQuery ? total.toLocaleString() : '—' }}</strong>
          </div>
        </div>
        <div class="result-actions">
          <el-button :aria-pressed="showAging" @click="toggleAging">{{ showAging ? '收起账龄分档' : '展开账龄分档' }}</el-button>
          <el-tooltip :disabled="canExport" content="当前账号没有导出权限，请联系管理员" placement="top">
            <span><el-button v-glass-motion class="glass-motion" :icon="Download" plain :loading="exporting" :disabled="loading || !total || !canExport"
              @click="onExport">导出 Excel</el-button></span>
          </el-tooltip>
        </div>
      </div>

      <el-table ref="ledgerTable" :data="records" v-loading="loading" row-key="id"
        class="ledger-table" size="small" max-height="min(660px, 66dvh)"
        :empty-text="loadError ? '明细加载失败，请重新查询' : '没有匹配的明细'"
        :row-class-name="rowClass" :default-sort="{ prop: 'agingCategory', order: 'ascending' }"
        show-summary :summary-method="summaryMethod" @sort-change="onSortChange" @row-click="openRecord">
        <el-table-column prop="customer" label="挂账客户" min-width="164" fixed="left" show-overflow-tooltip />
        <el-table-column prop="amountTotal" label="金额（元）" width="132" class-name="ledger-money" align="right" sortable="custom">
          <template #default="{ row }"><span class="amount" :class="{negative: row.amountTotal < 0}">{{ fmt(row.amountTotal) }}</span></template>
        </el-table-column>
        <el-table-column prop="docNo" :label="docNoLabel" min-width="146">
          <template #default="{ row }">
            <button type="button" class="doc-link" :aria-label="`查看单据 ${row.docNo || ''}`" :title="row.docNo || undefined"
              @click.stop="openRecord(row)">{{ row.docNo || '查看详情' }}</button>
            <span class="doc-date">{{ row.docDate || '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="agingCategory" label="账龄" width="112" sortable="custom">
          <template #default="{ row }">
            <el-tag size="small" effect="light" :type="agingTagType(row.agingCategory)"
              :title="row.agingCategory || '未分类'" class="aging-label">{{ compactAgingLabel(row.agingCategory) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="salesperson" label="业务员" width="108" show-overflow-tooltip />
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
        <el-table-column prop="note" label="进度反馈" min-width="164">
          <template #default="{ row }">
            <div @click.stop>
              <el-input v-if="canEditDetail && editingId === row.id" ref="noteInputs" v-model="editValue"
                type="textarea" :maxlength="2000" :autosize="{ minRows: 1, maxRows: 4 }" placeholder="填写进度反馈"
                @blur="saveNote(row)" @keydown.enter="onNoteEnter($event, row)" @keydown.esc.stop="cancelNote(row)" />
              <button v-else-if="canEditDetail && row.docNo" class="note note-editable" :disabled="pendingNotes.has(row.docNo)"
                :title="row.note || '填写进度反馈'" @click="startEdit(row)">{{ row.note || '填写反馈' }}</button>
              <span v-else class="note">{{ row.note || '—' }}</span>
            </div>
          </template>
        </el-table-column>
      </el-table>

      <div class="pagination">
        <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="[20, 50, 100, 200]"
          :total="total" :pager-count="5" layout="sizes, prev, pager, next" background
          @current-change="loadData()" @size-change="reload" />
      </div>
    </section>

    <ReceivableDetailDrawer v-model="drawerOpen" :record="selectedRecord" :biz-type="current"
      :doc-no-label="docNoLabel" :show-city="hasCity" :show-row-system="hasRowSystem" @note-saved="onNoteSaved" />
  </div>
</template>

<script setup>
import { vGlassMotion } from '@/utils/glassMotion'
import { ref, reactive, computed, onMounted, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import { ElMessage, ElTable, ElTableColumn, ElDatePicker, ElPagination } from 'element-plus'
import { Search, Download, ArrowDown, ArrowUp } from '@element-plus/icons-vue'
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

function fmt(v) {
  return Number(v || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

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

function agingTagType(category) {
  if (!category) return 'info'
  if (category.includes('三个月以上')) return 'danger'
  if (category.includes('三个月')) return 'warning'
  if (category.includes('两个月')) return 'warning'
  if (category.includes('一个月')) return 'primary'
  if (category === '未分类') return 'info'
  return 'success'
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

async function resetFilters() {
  if (over3mOnly.value || route.query.customer) {
    await router.replace({ query: { ...route.query, agingBucket: undefined, customer: undefined } })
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

watch(over3mOnly, (active) => {
  if (active) showAging.value = true
  reload()
})

// Layout 按业务线重新挂载路由页面，切换后从空白筛选开始。
onMounted(() => {
  loadFilters()
  loadData()
})
useAutoRefresh(() => {
  if (!loading.value && editingId.value === null && !drawerOpen.value && !pendingNotes.size) {
    return loadData(true)
  }
})
</script>

<style scoped>
.ledger {
  font-family: "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
  --ink: #1f3547;
  --muted: #596c79;
  --line: #dce4e9;
  --accent: #146663;
  min-width: 0;
  color: var(--ink);
}
.ledger :deep(.main-title) { color: var(--ink); }
.filters, .results {
  border: 1px solid var(--line);
  border-radius: 10px;
  background: #fff;
}
.filters { margin-bottom: 16px; padding: 16px 20px; }
.drilldown-filter { margin-bottom: 12px; }
.filter-line, .extra-filters, .filter-actions, .result-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 10px;
}
.field { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; min-width: 0; flex: 1 1 118px; }
.field > span, .figure > span { font-size: 13px; color: var(--muted); }
.search-field { flex: 2 1 170px; }
.date-field { flex: 1.5 1 230px; }
.date-field { --el-date-editor-daterange-width: 100%; }
.date-field :deep(.el-date-editor.el-range-editor) {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
}
.filter-actions, .result-actions { align-items: center; gap: 8px; }
.filter-actions .el-button, .result-actions .el-button { margin: 0; }
.filter-actions .el-icon { margin-left: 5px; }
.filter-actions .el-button--primary { --el-button-bg-color: var(--accent); --el-button-border-color: var(--accent); --el-button-hover-bg-color: #245a5e; }
.extra-filters { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--line); }
.extra-filters .field { max-width: 260px; }
.results { overflow: hidden; }
.result-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px; }
.result-figures { display: flex; align-items: center; flex-wrap: wrap; gap: 24px; }
.figure { display: grid; gap: 4px; }
.figure strong { font-size: clamp(22px, 2.4vw, 32px); color: var(--accent); font-weight: 650; line-height: 1.22; }
.count { padding-left: 24px; border-left: 1px solid var(--line); }
.count strong { font-size: 21px; color: var(--ink); }
.amount, .figure strong, .ledger :deep(.el-table) { font-variant-numeric: tabular-nums; }
.amount { font-weight: 650; color: var(--ink); }
.negative { color: #24714c; }
.ledger :deep(.el-table) { --el-table-header-bg-color: #eff4f5; --el-table-header-text-color: #445b68; --el-table-row-hover-bg-color: #f1f8f7; }
.ledger-table :deep(.el-table__row) { cursor: pointer; }
.ledger-table :deep(.el-table__cell) { padding-block: 5px; }
.ledger-table :deep(.cell) { padding-inline: 8px; line-height: 18px; }
.ledger-table :deep(.ledger-money .cell) { white-space: nowrap; }
.ledger-table :deep(th.ledger-money) { background-color: #e8f1f1; }
.aging-label { max-width: 100%; vertical-align: middle; }
.aging-label :deep(.el-tag__content) { overflow: hidden; text-overflow: ellipsis; }
.muted-dash { color: #738791; }
.ledger :deep(.warn-row) { --el-table-tr-bg-color: #fff8e9; }
.ledger-table :deep(.ledger-selected > td.el-table__cell) { background-color: #ecf7f4; }
.ledger-table :deep(.ledger-selected > td:first-child) { box-shadow: inset 3px 0 #45978e; }
.ledger :deep(.el-table__footer-wrapper td) { background: #f2f6f7; font-weight: 600; color: var(--ink); }
.doc-link, .note-editable { display: block; max-width: 100%; border: 0; background: transparent; cursor: pointer; padding: 0; font: inherit; text-align: left; }
.doc-link { color: #146663; font-weight: 600; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.doc-date { display: block; color: var(--muted); font-size: 11px; line-height: 15px; white-space: nowrap; }
.note { color: var(--muted); }
.note-editable { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.doc-link:hover, .note-editable:hover { text-decoration: underline; }
.pagination { display: flex; justify-content: flex-end; overflow-x: auto; padding: 14px 16px; }
@media (max-width: 768px) {
  .filters, .result-bar { padding: 12px; }
  .filter-line { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); }
  .date-field, .filter-actions { grid-column: 1 / -1; }
  .extra-filters .field { max-width: none; }
  .result-figures { gap: 14px; }
  .count { padding-left: 14px; }
  .pagination { justify-content: flex-start; padding-inline: 6px; }
  .pagination :deep(.el-pagination) { flex-wrap: wrap; row-gap: 6px; }
}
</style>
