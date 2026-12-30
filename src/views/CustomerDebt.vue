<template>
  <div class="container customer-debt" lang="zh-CN" translate="no">
    <!-- 2026-11-19 使用者定案：
         · 这一页只留明细，不要汇总卡
         · 不要「开票方案数」列
         · 销售直接在看板里填进度，Excel 不再同步
         · 筛选换形式：不用表头小三角弹层，改成标题栏上**一排可见的下拉**（2026-11-19）
         · 每天的变化记录起来（「较昨日」列 + 后台日快照表） -->

    <el-card shadow="never" class="block-card">
      <template #header>
        <div class="card-head">
          <h1 class="card-title">
            客户明细（{{ filteredRows.length }}<template v-if="filteredRows.length !== rows.length"> / {{ rows.length }}</template>）
          </h1>
          <el-button v-glass-motion class="glass-motion" size="small" plain type="primary" aria-controls="collection-followup"
            :aria-expanded="followupOpen" @click="toggleFollowup">催款跟进汇总</el-button>
          <el-button v-glass-motion class="glass-motion" size="small" :loading="refreshing" :disabled="editingKey !== null || savingNotes > 0"
            @click="load(false)">刷新数据</el-button>
          <span v-if="snapshotDates && snapshotDates.billed_unpaid !== snapshotDates.shipped_uninvoiced" class="data-date">
            已开票 {{ snapshotDates.billed_unpaid || '暂无快照' }} · 未开票 {{ snapshotDates.shipped_uninvoiced || '暂无快照' }}
          </span>
          <span v-else-if="snapshotDate" class="data-date">数据日期 {{ snapshotDate }}</span>
          <!-- 已生效的筛选条件：0 条时最容易「不知道为什么没数据」，这里明示 -->
          <span v-if="activeFilterText" class="active-filters" :title="activeFilterText">
            <span class="af-label">筛选中：</span>{{ activeFilterText }}
            <el-button link type="primary" size="small" @click="clearFilters">全部清除</el-button>
          </span>
          <span v-if="trend && trend.axis && trend.axis.length >= 2" class="trend-bar">
            <span class="trend-label">近 {{ trend.axis.length }} 日</span>
            <svg width="64" height="18" class="spark">
              <polyline
                :points="sparkPoints(trend.series)"
                fill="none"
                :stroke="trendStroke"
                stroke-width="1.5"
                stroke-linejoin="round"
                stroke-linecap="round"
              />
            </svg>
            <span
              class="trend-diff"
              :class="trend.diff > 0 ? 'mx-up' : trend.diff < 0 ? 'mx-down' : 'mx-zero'"
            >{{ trend.diff > 0 ? '+' : '' }}{{ shortNum(trend.diff) }}</span>
            <span class="mx-sub">{{ trend.pct === null ? '' : (trend.pct > 0 ? '+' : '') + trend.pct.toFixed(1) + '%' }}</span>
          </span>
        </div>
        <!-- 筛选单独一行：控件多，和标题挤一行会把走势条挤没 -->
        <div class="filters glass-controls">
          <el-input
            v-model="q"
            placeholder="客户名"
            clearable
              size="small"
              class="customer-search"
            />
            <el-select popper-class="finance-glass-popover"
              v-model="fDept"
              multiple
              collapse-tags
              collapse-tags-tooltip
              placeholder="部门"
              clearable
              size="small"
            >
              <el-option v-for="d in depts" :key="d" :label="d" :value="d" />
            </el-select>
            <el-select popper-class="finance-glass-popover"
              v-model="fSalesman"
              multiple
              collapse-tags
              collapse-tags-tooltip
              placeholder="业务员"
              clearable
              size="small"
            >
              <el-option v-for="s in salesmanList" :key="s" :label="s" :value="s" />
            </el-select>
            <el-select popper-class="finance-glass-popover"
              v-model="fProduct"
              multiple
              collapse-tags
              collapse-tags-tooltip
              placeholder="产品线"
              clearable
              size="small"
            >
              <el-option v-for="p in productLineMeta" :key="p.key" :label="p.label" :value="p.key" />
            </el-select>
            <el-select popper-class="finance-glass-popover"
              v-model="fFeedback"
              multiple
              collapse-tags
              collapse-tags-tooltip
              placeholder="销售反馈"
              clearable
              size="small"
            >
              <el-option label="有反馈" value="any" />
              <el-option label="无反馈" value="none" />
            </el-select>
            <el-select popper-class="finance-glass-popover"
              v-model="fDiff"
              multiple
              collapse-tags
              collapse-tags-tooltip
              placeholder="较昨日"
              clearable
              size="small"
            >
              <el-option label="有变化" value="changed" />
              <el-option label="金额增加" value="up" />
              <el-option label="金额减少" value="down" />
              <el-option label="新增客户" value="new" />
            </el-select>
            <el-select popper-class="finance-glass-popover"
              v-model="fTrend"
              multiple
              collapse-tags
              collapse-tags-tooltip
              placeholder="趋势"
              clearable
              size="small"
            >
              <el-option label="近 8 日上升" value="up" />
              <el-option label="近 8 日下降" value="down" />
              <el-option label="走平" value="flat" />
              <el-option label="新出现" value="new" />
            </el-select>
            <el-button size="small" @click="clearFilters">清除</el-button>
            <DebtColumnSettings ref="columnSettings" v-model="prefs" :columns="columnDefaults" @closed="resumeRefresh" />
            <el-button v-if="issueMap.size || issuesOnly" size="small" :type="issuesOnly ? 'warning' : 'default'"
              :aria-pressed="issuesOnly" @click="issuesOnly = !issuesOnly">待核对 {{ issueMap.size }}</el-button>
            <el-button v-glass-motion class="glass-motion" v-if="canExport" size="small" type="primary" plain
              :loading="exporting" :disabled="!filteredRows.length"
              @click="exportCustomerDebt">导出 Excel</el-button>
        </div>
      </template>

      <div class="totals-bar">
        <span>{{ activeFilterText ? '筛选结果' : '全部客户' }}</span>
        <span>已开票未回款 <b>{{ num(filteredTotals.billed) }} 元</b> · {{ filteredTotals.bills }} 单</span>
        <span>已发货未开票 <b>{{ num(filteredTotals.shipped) }} 元</b> · {{ filteredTotals.shipments }} 单</span>
        <RouterLink to="/collections">按单据看催款进度 →</RouterLink>
      </div>
      <section v-if="followupOpen" id="collection-followup" class="followup-panel" aria-labelledby="followup-title">
        <div class="followup-header">
          <h2 id="followup-title">按销售查看催款跟进</h2>
          <label>更新提醒
            <select v-model.number="followupDays" aria-label="反馈更新提醒天数">
              <option v-for="days in [3, 7, 14, 30]" :key="days" :value="days">{{ days }} 天</option>
            </select>
          </label>
        </div>
        <p class="followup-caption">按已开票未回款客户分组，全部单据都有反馈才计入完整率。任一单据缺少反馈、超期未更新、承诺逾期或日期待核，该客户即待跟进。</p>
        <p v-if="!documents" class="followup-caption">暂未取得逐单数据，当前仅显示每位客户的代表单据。</p>
        <div v-if="followupSummary.length" class="followup-scroll" tabindex="0">
          <table class="followup-table">
            <caption class="followup-sr">各销售的催款反馈覆盖率和更新情况</caption>
            <thead><tr>
              <th scope="col">销售</th><th scope="col">欠款客户</th><th scope="col">{{ documents ? '客户反馈完整率' : '代表单填写率' }}</th>
              <th v-for="column in followupColumns" :key="column.key" scope="col">{{ column.label }}</th>
            </tr></thead>
            <tbody>
              <tr v-for="person in followupSummary" :key="person.name">
                <th scope="row"><button class="followup-link" @click="drillFollowup(person.name, 'all')">{{ person.name || '未分配' }}</button></th>
                <td>{{ person.total }}</td><td>{{ Math.floor(person.filled / person.total * 1000) / 10 }}%</td>
                <td v-for="column in followupColumns" :key="column.key">
                  <button v-if="person[column.key]" class="followup-link" :class="'tone-' + column.key"
                    :aria-label="`${person.name || '未分配'} ${column.label} ${person[column.key]} 家`"
                    @click="drillFollowup(person.name, column.key)">{{ person[column.key] }}</button>
                  <span v-else class="mx-zero">0</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="followup-caption">暂无已开票未回款客户。</p>
      </section>

      <div ref="debtTable" class="debt-table" :class="{ 'fixed-left': prefs.left, 'fixed-right': prefs.right }" :style="rowWindowStyle" tabindex="0" @scroll.passive="onTableScroll">
        <table aria-label="客户欠款明细" :aria-rowcount="filteredRows.length ? filteredRows.length + 2 : 2">
          <colgroup>
            <col v-for="column in tableColumns" :key="column.key" :style="{ width: column.width + 'px' }" />
          </colgroup>
          <thead>
            <tr aria-rowindex="1">
              <th v-for="column in tableColumns" :key="column.key" :class="column.className" scope="col">
                {{ column.label }}
                <span v-if="!compactTable" class="resize-grip" :class="{ reversed: column.key === 'feedback' && prefs.right }"
                  title="拖动调整列宽" @pointerdown.prevent="resizeColumn($event, column)"></span>
              </th>
            </tr>
          </thead>
          <tbody @pointerover="highlightColumn" @pointerleave="clearHighlight">
            <tr v-if="!filteredRows.length">
              <td :colspan="tableColumns.length"><div class="empty-tip">
                <p>没有符合条件的客户</p>
                <p v-if="activeFilterText" class="empty-sub">
                  当前筛选：{{ activeFilterText }}
                  <el-button link type="primary" size="small" @click="clearFilters">全部清除</el-button>
                </p>
                <p v-else class="empty-sub">试试清空客户名搜索框，或点「清除」重置全部条件</p>
              </div></td>
            </tr>
            <template v-for="{ row, index, key, gap } in visibleRows" :key="key">
              <tr v-if="gap" class="spacer-row" aria-hidden="true">
                <td :colspan="tableColumns.length" :style="{ height: gap * rowHeight + 'px' }"></td>
              </tr>
              <tr v-else class="debt-row" :class="departmentRowClass(row, index)" :aria-rowindex="index + 2">
                <td v-for="column in tableColumns" :key="column.key" :class="column.className"
                  :title="column.key==='customer_name' ? displayCustomerName(row) : String(row[column.key] ?? '')">
                  <template v-if="column.key==='customer_name'">
                    <button v-if="issueMap.has(row)" class="issue-icon" :title="issueMap.get(row)" aria-label="查看核对原因" @click="showTrace(row, column)"></button>
                    <button class="trace-link name-link" :class="{ flagged: issueMap.has(row) }" @click="showTrace(row, column)">{{ displayCustomerName(row) }}</button>
                  </template>
                  <template v-else-if="column.key==='dept' || column.key==='salesperson'">{{ row[column.key] }}</template>
                  <template v-else-if="column.key==='diff_total'">
                    <span v-if="row.is_new_customer" class="mx-new">新增</span>
                    <span v-else-if="Math.abs(Number(row.diff_total || 0)) < 0.005" class="mx-zero">—</span>
                    <span v-else :class="Number(row.diff_total) > 0 ? 'mx-up' : 'mx-down'">
                      {{ Number(row.diff_total) > 0 ? '+' : '' }}{{ num(row.diff_total) }}
                    </span>
                  </template>
                  <template v-else-if="column.key==='feedback'">
                    <DebtFeedbackEditor v-if="canEditDetail && editingKey === key" :note="row.board_note"
                      @save="saveNote(row, $event)" @cancel="cancelNote" />
                    <div v-else class="fb-cell">
                      <component v-if="followupStatus.get(row)" :is="row.board_note?.trim() || documents ? 'button' : 'span'" class="fb-state"
                        :class="'tone-' + followupStatus.get(row)" :type="row.board_note?.trim() ? 'button' : undefined"
                        :title="followupLabel(followupStatus.get(row))"
                        :aria-label="`${displayCustomerName(row)} ${followupLabel(followupStatus.get(row))}`"
                        @click="openFollowupNote(row)">{{ followupLabel(followupStatus.get(row)) }}</component>
                      <component :is="canEditDetail ? 'button' : 'div'" class="fb-item"
                        :class="{ 'fb-edit': canEditDetail }" :type="canEditDetail ? 'button' : undefined"
                        :title="row.board_note || undefined" @click="startEdit(row)">
                        <span v-if="!followupStatus.get(row)" class="fb-tag">反馈</span>
                        <span class="fb-text" :class="{ 'fb-muted': !row.board_note }">
                          {{ row.board_note || (canEditDetail ? '点击填写进度' : '未填写') }}
                        </span>
                        <span v-if="row.board_note_at" class="mx-sub">{{ fmtTime(row.board_note_at) }}</span>
                      </component>
                    </div>
                  </template>
                  <span v-else-if="column.product && !Number(row[column.key])" class="mx-zero">—</span>
                  <button v-else class="trace-link" :aria-label="displayCustomerName(row) + ' ' + column.label + ' ' + num(row[column.key])"
                    @click="showTrace(row, column)">
                    {{ num(row[column.key]) }}<span v-if="column.count" class="mx-sub">{{ row[column.count] || 0 }} 单</span>
                  </button>
                </td>
              </tr>
            </template>
          </tbody>
          <tfoot v-if="filteredRows.length">
            <tr class="debt-total" :aria-rowindex="filteredRows.length + 2">
              <td v-for="column in tableColumns" :key="column.key" :class="column.className"
                :role="column.key === 'customer_name' ? 'rowheader' : undefined"
                :title="column.key === 'customer_name' ? '出库、开票、回款和产品线金额按挂账客户去重' : filteredTotals.labels[column.key]">
                {{ column.key === 'customer_name' ? '合计' : filteredTotals.labels[column.key] }}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div v-if="invoiceCheck && !activeFilterText && filteredRows.length === rows.length" class="invoice-check">
        <span>WPS 已开票未回款核对</span>
        <span>正余额 {{ num(invoiceCheck.positive) }} 元</span>
        <span>负余额 {{ num(invoiceCheck.negative) }} 元（{{ invoiceCheck.negativeCount }} 笔）</span>
        <strong>净额 {{ num(invoiceCheck.net) }} 元</strong>
      </div>
    </el-card>
    <CustomerTraceDrawer ref="traceDrawer" />
    <ElDialog v-model="noteOpen" title="销售反馈原文" class="debt-dialog-panel" modal-class="debt-dialog-mask" transition="debt-dialog"
      width="min(500px, calc(100vw - 32px))" append-to-body destroy-on-close>
      <div v-if="inspectedNote" class="followup-note">
        <strong>{{ displayCustomerName(inspectedNote) }}</strong>
        <span>{{ inspectedNote.salesperson || '未分配' }} · {{ inspectedNote.note_biz_type === 'billed_unpaid' ? '已开票未回款' : inspectedNote.note_biz_type === 'shipped_uninvoiced' ? '已发货未开票' : '来源待核' }}</span>
        <span>更新于 {{ formatFollowupDate(inspectedNote.board_note_at) }}</span>
        <p>{{ inspectedNote.board_note }}</p>
        <RouterLink :to="collectionLink(inspectedNote)" v-if="Number(inspectedNote.unpaid_amount) > 0">查看全部催款单据和承诺日期 →</RouterLink>
      </div>
    </ElDialog>
  </div>
</template>

<script setup>
import { vGlassMotion } from '@/utils/glassMotion'
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { ElDialog, ElMessage } from 'element-plus'
import { getCustomerDebt, updateDetailNote } from '@/api'
import { useAuth } from '@/composables/useAuth'
import { STD_DEPTS } from '../../server/constants/departmentOrder.js'
import { classifyCollectionFollowup, summarizeCollectionFollowup } from '@/utils/collectionFollowup'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import CustomerTraceDrawer from '@/components/CustomerTraceDrawer.vue'
import DebtColumnSettings from '@/components/DebtColumnSettings.vue'
import DebtFeedbackEditor from '@/components/DebtFeedbackEditor.vue'
import { useDebtColumns, rememberDebtFilters } from '@/composables/useDebtColumns'
import { reuseJson } from '@/utils/reuseJson'
import { getCollectionDocuments } from '@/api/collections'
import { collectionCustomerKey, collectionDate, collectionMetrics } from '@/utils/collectionMetrics'
import { useRouter } from 'vue-router'

const { canEditDetail, canExport, username } = useAuth()
const exporting = ref(false)
const refreshing = ref(false)
const savingNotes = ref(0)
let noteVersion = 0
const snapshotDate = ref(null)
const snapshotDates = ref(null)
const invoiceCheck = ref(null)
const narrowViewport = window.matchMedia('(max-width: 768px)')
const compactTable = ref(narrowViewport.matches)

function updateTableDensity(event) {
  compactTable.value = event.matches
}

const router = useRouter()
const documents = ref(null)
let highlightedColumn = null
function clearHighlight() {
  highlightedColumn?.classList.remove('cross-col')
  highlightedColumn = null
}
function highlightColumn(event) {
  if (event.pointerType === 'touch') return
  const cell = event.target.closest('.debt-row td')
  const col = cell ? debtTable.value.querySelector('colgroup').children[cell.cellIndex] : null
  if (highlightedColumn === col) return
  clearHighlight()
  highlightedColumn = col
  col?.classList.add('cross-col')
}
const productLineMeta = ref([])
const rows = ref([])
const depts = ref([])
const followupOpen = ref(false)
const followupDays = ref(7)
const followupNow = ref(new Date())
const followupDrill = ref(null)
const noteOpen = ref(false)
const inspectedNote = ref(null)
const followupLabels = { all: '全部欠款', missing: '未填写', partial: '部分填写', overdue: '承诺逾期', review: '待核对', recent: '近期更新', pending: '待跟进' }
const followupColumns = computed(() => [
  { key: 'pending', label: '待跟进' },
  { key: 'missing', label: '未填写' },
  { key: 'partial', label: '部分填写' },
  { key: 'overdue', label: '承诺逾期' },
  { key: 'stale', label: `超 ${followupDays.value} 天` },
  { key: 'review', label: '待核对' },
  { key: 'recent', label: '近期更新' },
])
const metrics = computed(() => collectionMetrics(documents.value || [], followupDays.value, followupNow.value))
function groupFor(row) {
  return metrics.value.customerMap.get(collectionCustomerKey(row.customer_name, row.salesperson))
}
function groupStatus(row) {
  if (!documents.value) return classifyCollectionFollowup(row, followupNow.value, followupDays.value)
  if (!(Number(row.unpaid_amount) > 0)) return null
  const group = groupFor(row)
  if (!group) return 'review'
  if (group.overdue) return 'overdue'
  if (group.coverageStatus !== 'complete') return group.coverageStatus
  return group.stale ? 'stale' : group.review ? 'review' : 'recent'
}
const followupStatus = computed(() => new Map(rows.value.map(row => [row, groupStatus(row)])))
function matchesGroup(group, status) {
  if (status === 'all') return true
  if (status === 'recent') return group.pending === 0
  if (status === 'missing' || status === 'partial') return group.coverageStatus === status
  return group[status] > 0
}
const followupSummary = computed(() => {
  if (!documents.value) return summarizeCollectionFollowup(rows.value, followupNow.value, followupDays.value)
  return metrics.value.salespeople.map(person => {
    const groups = metrics.value.customers.filter(group => group.salesperson === person.name)
    const counts = Object.fromEntries(followupColumns.value.map(({ key }) =>
      [key, groups.filter(group => matchesGroup(group, key)).length]))
    return { name: person.name, total: groups.length, filled: person.completeCustomers, ...counts }
  }).sort((a, b) => b.pending - a.pending)
})
const followupDateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' })

function toggleFollowup() {
  followupOpen.value = !followupOpen.value
  if (followupOpen.value) followupNow.value = new Date()
}

function followupLabel(status) {
  return status === 'stale' ? `超 ${followupDays.value} 天` : followupLabels[status]
}

function formatFollowupDate(value) {
  const date = new Date(value)
  return value && Number.isFinite(date.getTime()) ? followupDateFormat.format(date) : '日期待核'
}

function openFollowupNote(row) {
  if (documents.value && (!row.board_note?.trim() || row.note_biz_type !== 'billed_unpaid' || groupFor(row)?.total > 1)) {
    router.push(collectionLink(row))
    return
  }
  if (!row.board_note?.trim()) return
  inspectedNote.value = row
  noteOpen.value = true
}

function collectionLink(row) {
  return { path: '/collections', query: { customer: row.customer_name, salesperson: row.salesperson || '', days: followupDays.value } }
}

function drillFollowup(name, status) {
  clearFilters()
  followupDrill.value = { name, status }
}
const departmentRank = new Map([...STD_DEPTS].map((name, index) => [name, index]))
const departmentCollator = new Intl.Collator('zh-CN')

function compareDepartment(a, b) {
  const rank = (name) => departmentRank.get(name) ?? departmentRank.size
  return rank(a) - rank(b) || departmentCollator.compare(a || '', b || '')
}

function departmentRowClass(row, index) {
  return index > 0 && row.dept !== filteredRows.value[index - 1]?.dept ? 'department-start' : ''
}
const trend = ref(null)

// ====== 筛选（标题栏上一排下拉，可多选）======
const q = ref('')
const fDept = ref([])
const fSalesman = ref([])
const fProduct = ref([])
const fFeedback = ref([])
const fDiff = ref([])
const fTrend = ref([])
const issuesOnly = ref(false)
const issueMap = computed(() => {
  const issues = new Map()
  for (const row of rows.value) {
    const reasons = []
    if ('source_customer_name' in row && !row.source_customer_name) reasons.push('尚未按单号核实 WPS 挂账客户原名')
    const balances = row.exportProductBalances || []
    if (balances.some(item => !item.label && Math.abs(Number(item.amount)) >= 0.005)) reasons.push('有余额未匹配到产品线')
    if (balances.length && balances.reduce((sum, item) => sum + Math.round(Number(item.amount) * 100), 0) !==
        Math.round(Number(row.total_receivable) * 100)) reasons.push('产品线拆分与余额不符')
    if (reasons.length) issues.set(row, reasons.join('，'))
  }
  return issues
})

const salesmanList = computed(() => {
  const set = new Set()
  rows.value.forEach((r) => { if (r.salesperson) set.add(r.salesperson) })
  return [...set].sort()
})

function displayCustomerName(row) {
  return row.source_customer_name || row.customer_name
}

// 部门顺序只随数据变化；连续搜索和切换筛选时复用排序结果。
const departmentRows = computed(() => rows.value.slice().sort((a, b) => compareDepartment(a.dept, b.dept)))
const filteredRows = computed(() => {
  const kw = q.value.trim()
  const kwFlat = kw.replace(/[-\s—–－]/g, '')
  return departmentRows.value.filter((r) => {
    if (issuesOnly.value && !issueMap.value.has(r)) return false
    if (followupDrill.value) {
      const { name, status: filter } = followupDrill.value
      const status = followupStatus.value.get(r)
      if (!status || (r.salesperson || '') !== name) return false
      const group = groupFor(r)
      if (group) {
        if (!matchesGroup(group, filter)) return false
      } else if (filter === 'pending' ? status === 'recent' : (filter !== 'all' && status !== filter)) return false
    }
    if (kw) {
      const names = [displayCustomerName(r), r.customer_name]
      if (!names.some((name) => name && (name.includes(kw) || (kwFlat && name.replace(/[-\s—–－]/g, '').includes(kwFlat))))) return false
    }
    if (fDept.value.length && !fDept.value.includes(r.dept)) return false
    if (fSalesman.value.length && !fSalesman.value.includes(r.salesperson)) return false
    // 产品线：选中任一产品线，即显示「该产品线有金额」的客户
    if (fProduct.value.length && !fProduct.value.some((k) => Number(r[k] || 0) !== 0)) return false
    if (fFeedback.value.length) {
      const has = !!r.board_note
      if (!fFeedback.value.includes(has ? 'any' : 'none')) return false
    }
    if (fDiff.value.length) {
      const d = Number(r.diff_total || 0)
      const ok = fDiff.value.some((v) => {
        if (v === 'changed') return r.is_new_customer || Math.abs(d) >= 0.005
        if (v === 'new') return !!r.is_new_customer
        if (v === 'up') return !r.is_new_customer && d >= 0.005
        if (v === 'down') return !r.is_new_customer && d <= -0.005
        return true
      })
      if (!ok) return false
    }
    if (fTrend.value.length) {
      const sd = r.sparkDiff
      const ok = fTrend.value.some((v) => {
        if (v === 'new') return r.sparkStart === null || sd === null
        if (sd === null) return false
        if (v === 'up') return sd >= 0.005
        if (v === 'down') return sd <= -0.005
        if (v === 'flat') return Math.abs(sd) < 0.005
        return true
      })
      if (!ok) return false
    }
    return true
  })
})

/** 当前生效的筛选条件（人话），0 条结果时用来解释「为什么没数据」 */
const activeFilterText = computed(() => {
  const parts = []
  if (issuesOnly.value) parts.push('仅待核对')
  if (followupDrill.value) parts.push(`${followupDrill.value.name || '未分配'} · ${followupLabel(followupDrill.value.status)}`)
  if (q.value.trim()) parts.push(`客户名含「${q.value.trim()}」`)
  if (fDept.value.length) parts.push(`部门 ${fDept.value.join('/')}`)
  if (fSalesman.value.length) parts.push(`业务员 ${fSalesman.value.join('/')}`)
  if (fProduct.value.length) {
    const names = fProduct.value.map((k) => {
      const m = productLineMeta.value.find((p) => p.key === k)
      return m ? m.label : k
    })
    parts.push(`产品线 ${names.join('/')}`)
  }
  if (fFeedback.value.length) parts.push(fFeedback.value.map(item => item === 'any' ? '有反馈' : '无反馈').join('/'))
  if (fDiff.value.length) {
    const map = { changed: '有变化', up: '增加', down: '减少', new: '新增' }
    parts.push(`较昨日 ${fDiff.value.map((v) => map[v] || v).join('/')}`)
  }
  if (fTrend.value.length) {
    const map = { up: '近8日上升', down: '近8日下降', flat: '走平', new: '新出现' }
    parts.push(`趋势 ${fTrend.value.map((v) => map[v] || v).join('/')}`)
  }
  return parts.join(' + ')
})

function clearFilters() {
  issuesOnly.value = false
  followupDrill.value = null
  q.value = ''
  fDept.value = []
  fSalesman.value = []
  fProduct.value = []
  fFeedback.value = []
  fDiff.value = []
  fTrend.value = []
}

// ====== 走势迷你图（SVG 折线，不引图表库）======
/** 把金额数组转成 SVG polyline 的 points（null 的点跳过） */
function sparkPoints(arr, w = 66, h = 20) {
  if (!Array.isArray(arr) || arr.length < 2) return ''
  const pts = arr.map((v, i) => ({ v, i })).filter((p) => p.v !== null && p.v !== undefined)
  if (pts.length < 2) return ''
  const vals = pts.map((p) => Number(p.v))
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  const span = max - min || 1
  const stepX = w / (arr.length - 1)
  const pad = 1.5
  return pts
    .map((p) => {
      const x = (p.i * stepX).toFixed(1)
      const y = (pad + (1 - (Number(p.v) - min) / span) * (h - pad * 2)).toFixed(1)
      return `${x},${y}`
    })
    .join(' ')
}

const trendStroke = computed(() => {
  const t = trend.value
  if (!t || t.diff === null || t.diff === undefined) return '#c0c4cc'
  if (Math.abs(t.diff) < 0.005) return '#909399'
  return t.diff > 0 ? '#cf1322' : '#389e0d'
})


function shortNum(v) {
  const n = Number(v || 0)
  const abs = Math.abs(n)
  if (abs >= 1e8) return (n / 1e8).toFixed(2) + '亿'
  if (abs >= 1e4) return (n / 1e4).toFixed(1) + '万'
  return n.toFixed(0)
}

// ====== 进度反馈就地编辑（与「明细查询」「我的业绩」同一套交互）======
// 键用客户名（本页是客户级，没有行 id）；存库仍按 **单据号**
// （detail_note 主键是 biz_type + doc_no，后端已给出该客户的代表单据号）。
const editingKey = ref(null)

const debtTable = ref(null)
const rowHeight = 35
const rowsPerStep = 12
const firstRowBlock = ref(0)

const columnDefaults = computed(() => [
  { key: 'customer_name', label: '挂账客户', width: 184, className: 'customer-col' },
  { key: 'dept', label: '部门', width: 92 },
  { key: 'salesperson', label: '业务员', width: 76 },
  { key: 'ship_amount', label: '实际出库金额', width: 104, className: 'amount-col' },
  { key: 'uninvoiced_amount', count: 'uninvoiced_count', label: '已发货未开票', width: 126, className: 'amount-col debt-balance' },
  { key: 'invoiced_amount', label: '开票金额', width: 96, className: 'amount-col' },
  { key: 'paid_amount', label: '回款金额', width: 96, className: 'amount-col' },
  { key: 'unpaid_amount', count: 'unpaid_count', label: '已开票未回款', width: 126, className: 'amount-col debt-balance' },
  { key: 'diff_total', label: '较昨日', width: 118, className: 'amount-col' },
  ...productLineMeta.value.map((line) => ({
    ...line, product: true, width: line.label.length > 9 ? 136 : 125, className: 'amount-col debt-product-header',
  })),
  { key: 'feedback', label: '销售反馈', width: compactTable.value ? 156 : 270, className: 'feedback-col' },
])

const columnSettings = ref(null)
const { prefs, tableColumns, resizeColumn } =
  useDebtColumns(username.value, columnDefaults, compactTable, debtTable)
rememberDebtFilters(username.value, { q, fDept, fSalesman, fProduct, fFeedback, fDiff, fTrend })

const traceDrawer = ref(null)
const sourceTabs = {
  unpaid_amount: 'billed_unpaid', uninvoiced_amount: 'shipped_uninvoiced',
  invoiced_amount: 'invoices', paid_amount: 'invoices',
}
function showTrace(row, column) {
  const tab = column.key === 'customer_name' && !Number(row.contract_count) && Number(row.invoice_count)
    ? 'invoices' : sourceTabs[column.key] || 'contracts'
  traceDrawer.value.show(row, tab, column.product ? column.label : '', issueMap.value.get(row) || '')
}
function rowKey(row) {
  return JSON.stringify([row.customer_name, row.dept, row.salesperson])
}

// WPS 原值可能带有分以下小数。对齐十进制位数后用整数累加，只在合计时取整到分。
function sumUninvoicedCents(rows) {
  let total = 0n
  let scale = 2
  for (const row of rows) {
    const raw = /^([+-]?\d+)(?:\.(\d+))?$/.exec(String(row.uninvoiced_raw_amount ?? '').trim())
    const fraction = raw?.[2] || ''
    const places = raw ? fraction.length : 2
    const amount = raw
      ? BigInt(raw[1] + fraction)
      : BigInt(Math.round(Number(row.uninvoiced_amount || 0) * 100))
    if (places > scale) {
      total *= 10n ** BigInt(places - scale)
      scale = places
    }
    total += amount * 10n ** BigInt(scale - places)
  }
  const unitsPerCent = 10n ** BigInt(scale - 2)
  const half = unitsPerCent / 2n
  return Number((total + (total < 0n ? -half : half)) / unitsPerCent)
}

const filteredTotals = computed(() => {
  let billed = 0
  const shipped = sumUninvoicedCents(filteredRows.value)
  let bills = 0
  let shipments = 0
  const customerKeys = ['ship_amount', 'invoiced_amount', 'paid_amount', ...productLineMeta.value.map(p => p.key)]
  const cents = Object.fromEntries(customerKeys.map(key => [key, 0]))
  const customers = new Set()
  for (const r of filteredRows.value) {
    billed += Math.round(Number(r.unpaid_amount || 0) * 100)
    bills += Number(r.unpaid_count || 0)
    shipments += Number(r.uninvoiced_count || 0)
    // 欠款余额已按部门、销售拆分，出库、开票、回款和产品线仍是整户金额。
    if (customers.has(r.customer_name)) continue
    customers.add(r.customer_name)
    for (const key of customerKeys) cents[key] += Math.round(Number(r[key] || 0) * 100)
  }
  cents.unpaid_amount = billed
  cents.uninvoiced_amount = shipped
  const labels = Object.fromEntries(Object.entries(cents).map(([key, value]) => [key, num(value / 100)]))
  return { billed: billed / 100, shipped: shipped / 100, bills, shipments, labels }
})

const editingIndex = computed(() => editingKey.value === null ? -1 :
  filteredRows.value.findIndex(row => rowKey(row) === editingKey.value))

const visibleRows = computed(() => {
  const list = filteredRows.value
  const start = Math.max(0, firstRowBlock.value - 8)
  const end = Math.min(list.length, firstRowBlock.value + 38)
  const editor = editingIndex.value
  const items = []
  let next = 0
  function addGap(until) {
    if (until > next) items.push({ key: 'gap-' + until, gap: until - next })
  }
  function addRow(index) {
    addGap(index)
    const row = list[index]
    items.push({ key: rowKey(row), row, index })
    next = index + 1
  }
  // 只保留正在编辑的一行；它与可视区之间的记录仍用等高占位。
  if (editor >= 0 && editor < start) addRow(editor)
  for (let i = start; i < end; i++) addRow(i)
  if (editor >= end) addRow(editor)
  addGap(list.length)
  return items
})

const rowWindowStyle = computed(() => ({
  '--debt-row-height': `${rowHeight}px`,
  '--debt-table-width': `${tableColumns.value.reduce((width, column) => width + column.width, 0)}px`,
}))

function onTableScroll(event) {
  const blockHeight = rowHeight * rowsPerStep
  firstRowBlock.value = Math.floor(event.currentTarget.scrollTop / blockHeight) * rowsPerStep
}

watch(activeFilterText, () => {
  firstRowBlock.value = 0
  if (debtTable.value) debtTable.value.scrollTop = 0
})

function startEdit(row) {
  if (!canEditDetail.value) return
  if (groupFor(row)?.total > 1) {
    router.push(collectionLink(row))
    return
  }
  noteVersion++
  editingKey.value = rowKey(row)
}

function cancelNote() {
  editingKey.value = null
}

/** 保存：写库成功才改行上的值；失败回退原值（不留下「看着存了其实没存」的假象） */
async function saveNote(row, draft) {
  if (editingKey.value !== rowKey(row)) return
  const value = draft.trim()
  const original = row.board_note || ''
  cancelNote()
  if (value === original) return
  if (!row.note_doc_no) {
    ElMessage.warning('该客户在最新批次里找不到单据号，无法保存')
    return
  }
  savingNotes.value++
  try {
    const saved = await updateDetailNote(row.note_biz_type, row.note_doc_no, value)
    row.board_note = value || null
    row.board_note_at = value ? saved?.updatedAt || new Date().toISOString() : null
    if (documents.value && row.note_biz_type === 'billed_unpaid') {
      for (const doc of documents.value) {
        if (doc.docNo !== row.note_doc_no) continue
        doc.note = row.board_note
        doc.updatedAt = row.board_note_at
      }
    }
    followupNow.value = new Date()
    ElMessage.success('进度反馈已保存')
  } catch (err) {
    row.board_note = original
    console.error('[客户欠款] 保存反馈失败:', err)
    ElMessage.error('保存失败')
  } finally {
    savingNotes.value--
  }
}

/** 金额千分位；空值显示 — */
const amountFormat = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function num(v) {
  if (v === null || v === undefined || v === '') return '—'
  const n = Number(v)
  if (!Number.isFinite(n)) return String(v)
  return amountFormat.format(n)
}

function fmtTime(s) {
  if (!s) return ''
  const d = new Date(s)
  if (isNaN(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

let refreshDeferred = false
function resumeRefresh() {
  if (refreshDeferred) nextTick(() => load(true))
}

async function load(silent = false) {
  if (columnSettings.value?.visible) {
    refreshDeferred = true
    return
  }
  if (refreshing.value || editingKey.value !== null || savingNotes.value || traceDrawer.value?.open || noteOpen.value) return
  refreshDeferred = false
  const version = noteVersion
  refreshing.value = true
  try {
    const [d, followup] = await Promise.all([
      getCustomerDebt({ exportProducts: 1 }),
      getCollectionDocuments().catch(() => null),
    ])
    if (version !== noteVersion) return
    if (columnSettings.value?.visible) {
      refreshDeferred = true
      return
    }
    snapshotDate.value = d.snapshotDate || null
    snapshotDates.value = d.snapshotDates || null
    invoiceCheck.value = d.summary?.invoiceCheck || null
    const sameBatch = !d.snapshotDates || d.snapshotDates.billed_unpaid === followup?.snapshotDate
    documents.value = sameBatch && Array.isArray(followup?.records) ? reuseJson(documents.value, followup.records) : null
    productLineMeta.value = reuseJson(productLineMeta.value, d.productLineMeta || [])
    trend.value = reuseJson(trend.value, d.trend || null)
    rows.value = reuseJson(rows.value, d.rows || [])
    depts.value = reuseJson(depts.value, [...(d.depts || [])].sort(compareDepartment))
    // 跟进时效按上海自然日计算，同日且单据不变时沿用已有分组。
    const now = new Date()
    if (collectionDate(now) !== collectionDate(followupNow.value)) followupNow.value = now
  } catch (e) {
    if (!silent) console.error('[客户欠款] 数据刷新失败:', e)
  } finally {
    refreshing.value = false
  }
}

async function exportCustomerDebt() {
  if (!canExport.value || !filteredRows.value.length || exporting.value) return
  const exportRows = filteredRows.value.slice()
  const date = snapshotDate.value
  const products = productLineMeta.value.slice()
  exporting.value = true
  try {
    const { downloadCustomerDebt } = await import('@/utils/customerDebtExport')
    await downloadCustomerDebt(exportRows, products, date)
    ElMessage.success(`已导出 ${exportRows.length} 行`)
  } catch (error) {
    console.error('[客户欠款] 导出失败:', error)
    ElMessage.error('客户欠款导出失败，请刷新后重试')
  } finally {
    exporting.value = false
  }
}

onMounted(() => {
  narrowViewport.addEventListener('change', updateTableDensity)
  load()
})
onUnmounted(() => narrowViewport.removeEventListener('change', updateTableDensity))
useAutoRefresh(load, 60000)
</script>

<style>
.debt-dialog-mask.el-overlay { background: rgb(15 39 48 / 30%); }
.debt-dialog-panel.el-dialog {
  border-radius: 14px;
  border: 1px solid var(--el-border-color);
  background: var(--el-bg-color-overlay);
  box-shadow: none;
}
.debt-dialog-panel .el-dialog__title { font-weight: 650; }
@media (prefers-reduced-motion: no-preference) {
  .debt-dialog-enter-active, .debt-dialog-leave-active { transition: opacity 100ms ease-out; }
  .debt-dialog-enter-from, .debt-dialog-leave-to { opacity: 0; }
}
</style>

<style scoped>
.customer-debt { min-width: 0; }
.data-date { color: #526875; font-size: 12px; white-space: nowrap; }
.block-card { margin-bottom: 12px; border-color: #dce5e9; border-radius: 8px; }
.block-card :deep(.el-card__header) { padding: 13px 14px 11px; border-color: #dce5e9; }
.block-card :deep(.el-card__body) { padding: 12px 14px 14px; }
.debt-table {
  overflow: auto;
  overflow-anchor: none;
  max-height: min(640px, 72dvh);
  border: 1px solid #e4eaee;
  color: var(--el-text-color-regular);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.debt-table table { width: max(100%, var(--debt-table-width)); table-layout: fixed; border-spacing: 0; }
.debt-table th, .debt-table td {
  box-sizing: border-box;
  border-right: 1px solid #e4eaee;
  border-bottom: 1px solid #e4eaee;
  padding: 4px 7px;
  line-height: 19px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.debt-table th {
  position: sticky;
  top: 0;
  z-index: 2;
  background: #eaf1f3;
  color: #283e4b;
  font-weight: 650;
  text-align: left;
}
.debt-table .amount-col { text-align: right; }
.debt-table .debt-row { height: var(--debt-row-height); }
.debt-table .debt-row:hover > td { background: #f0f6f7; }
.debt-table td { position: relative; }
.debt-table .debt-row td:hover { background: #e0f2ef; }
.resize-grip { position: absolute; inset: 0 0 0 auto; width: 7px; cursor: col-resize; touch-action: none; }
.resize-grip.reversed { left: 0; right: auto; }
.resize-grip:hover { background: #70b7b566; }
.trace-link { border: 0; background: none; padding: 0; font: inherit; color: inherit; cursor: pointer; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; vertical-align: middle; }
.trace-link:hover, .trace-link:focus-visible { text-decoration: underline; text-underline-offset: 3px; color: #12615c; }
.issue-icon { width: 16px; padding: 0; margin-right: 4px; background: #fff2d4; border: 1px solid #eed49b; border-radius: 50%; color: #825005; font-weight: bold; cursor: pointer; }
.issue-icon::before { content: '!'; }
.name-link.flagged { max-width: calc(100% - 20px); }
.cross-col { background: #f0f7f8; }
.tone-partial { color: #8a4c08; }
.tone-overdue { color: #a12b35; }
.name-link { color: #146663; text-align: left; }
.totals-bar { display: flex; align-items: baseline; gap: 6px 18px; flex-wrap: wrap; font-size: 12px; margin-bottom: 10px; color: #526875; font-variant-numeric: tabular-nums; }
.totals-bar b, .totals-bar a { color: #146663; }
.totals-bar a { margin-left: auto; text-underline-offset: 3px; }
.invoice-check { display: flex; gap: 4px 18px; flex-wrap: wrap; margin-top: 8px; color: var(--subtle, #526875); font-size: 12px; font-variant-numeric: tabular-nums; }
.invoice-check strong { color: var(--positive, #146663); }
.debt-table .department-start > td { box-shadow: inset 0 1px #9db5bc; }
.debt-table .spacer-row > td { padding: 0; border: 0; }
.debt-table th.debt-balance { background: #dcecea; }
.debt-table th.debt-product-header {
  background: #eff3f4;
  white-space: normal;
  word-break: keep-all;
  overflow-wrap: anywhere;
  line-height: 16px;
}
.debt-balance .trace-link { font-weight: 600; color: #146663; }
.debt-table.fixed-left .customer-col, .debt-table.fixed-right .feedback-col { position: sticky; }
.debt-table.fixed-left .customer-col { left: 0; }
.debt-table.fixed-right .feedback-col { right: 0; border-left: 1px solid #e4eaee; }
.debt-table td.customer-col, .debt-table td.feedback-col { z-index: 1; background: #fff; }
.debt-table th.customer-col, .debt-table th.feedback-col { z-index: 3; }
.debt-table tfoot .debt-total > td {
  position: sticky;
  bottom: 0;
  z-index: 2;
  height: var(--debt-row-height);
  background: var(--raised, #eaf1f3);
  color: var(--copy, #283e4b);
  border-top: 1px solid var(--hairline, #b7ced4);
  font-weight: 650;
}
.debt-table tfoot .debt-total > .amount-col { padding-inline: 4px; }
.debt-table tfoot .debt-total > :is(.customer-col, .feedback-col) { z-index: 3; }
.card-head {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.card-title { margin: 0; font-size: 16px; font-weight: 650; color: #2c3e50; white-space: nowrap; }
.filters {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 8px;
}

.filters .customer-search { width: 145px; }
.filters .el-select { width: 108px; }
.filters .el-button { margin-left: 0; }

.mx-sub { font-size: 10px; color: #526875; margin-left: 4px; white-space: nowrap; }
.mx-zero { color: #c0c4cc; }
.mx-up { color: #cf1322; }
.mx-down { color: #389e0d; }
.mx-new {
  display: inline-block;
  padding: 0 6px;
  border-radius: 4px;
  background: #e6f4ff;
  color: #1677ff;
  font-size: 11px;
}

/* 走势迷你图 */
.spark { display: block; }
.trend-bar {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: auto;
  padding: 2px 8px;
  border-radius: 4px;
  background: rgba(144, 147, 153, 0.08);
}
.trend-label { font-size: 12px; color: #909399; }
.trend-diff { font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; }
.active-filters {
  font-size: 12px;
  color: #606266;
  background: #fdf6ec;
  border: 1px solid #faecd8;
  border-radius: 4px;
  padding: 2px 8px;
  max-width: min(560px, 100%);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.af-label { color: #e6a23c; }
.empty-tip { position: sticky; left: 7px; width: min(310px, 75vw); padding: 20px 0; color: #909399; font-size: 13px; white-space: normal; }
.empty-tip p { margin: 4px 0; }
.empty-sub { font-size: 12px; color: #a8abb2; }

.followup-panel { margin-bottom: 12px; padding: 10px 12px; border: 1px solid #d8e7e7; border-radius: 7px; background: #f8fbfb; color: #263f4d; }
.followup-header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 12px; }
.followup-header h2 { margin: 0; font-size: 14px; }
.followup-header label, .followup-caption { font-size: 12px; color: #526875; }
.followup-header select { margin-left: 5px; padding: 3px 5px; border: 1px solid #a9c3c5; border-radius: 4px; color: #263f4d; background: #fff; }
.followup-caption { margin: 6px 0; line-height: 1.5; }
.followup-scroll { overflow: auto; }
.followup-table { width: 100%; min-width: 570px; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
.followup-table th, .followup-table td { padding: 3px 8px; border-bottom: 1px solid #e0e9ec; text-align: center; white-space: nowrap; }
.followup-table th:first-child { text-align: left; }
.followup-table thead { background: #eaf2f3; }
.followup-table tr:last-child td, .followup-table tr:last-child th { border-bottom-color: transparent; }
.followup-link { border: 0; padding: 3px 5px; color: #12615c; font: inherit; font-weight: 650; background: transparent; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.tone-missing, .tone-pending { color: #a12b35; }
.tone-stale { color: #8a4c08; }
.tone-review { color: #67528a; }
.tone-recent { color: #227152; }
.followup-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.followup-note { display: grid; gap: 5px; }
.followup-note span { font-size: 12px; color: #526875; }
.followup-note p { margin: 6px 0 0; padding: 9px; border: 1px solid #dce5e9; border-radius: 5px; white-space: pre-wrap; overflow-wrap: anywhere; }

.fb-cell { display: flex; gap: 5px; align-items: center; }
.fb-state { flex: none; padding: 0 4px; border: 1px solid currentColor; border-radius: 4px; background: none; font-size: 10px; line-height: 16px; }
button.fb-state { cursor: pointer; }
.fb-item { display: flex; align-items: center; width: 100%; min-width: 0; height: 20px; gap: 6px; padding: 0; border: 0; background: none; font: inherit; text-align: left; }
.fb-tag { flex: none; padding-inline: 5px; border: 1px solid #b3e19d; border-radius: 4px; color: #67a63e; line-height: 18px; }
.fb-item.fb-edit { cursor: pointer; }
.fb-item.fb-edit:hover .fb-text { color: #409eff; text-decoration: underline; }
.fb-text {
  font-size: 12px;
  color: #303133;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
}
.fb-muted { color: #737f88; }
@media (max-width: 768px) {
  .block-card :deep(.el-card__header), .block-card :deep(.el-card__body) { padding: 9px; }
  .card-head { gap: 6px 10px; }
  .filters .customer-search { width: min(145px, 100%); }
  .debt-table.fixed-left tbody td.customer-col { position: static; }
  .debt-table.fixed-left tfoot td.customer-col { left: auto; }
  .debt-table.fixed-left th.customer-col { left: auto; z-index: 2; }
  .fb-tag { display: none; }
}
</style>
