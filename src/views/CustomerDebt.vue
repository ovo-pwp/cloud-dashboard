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
          <span v-if="snapshotDate" class="data-date">数据日期 {{ snapshotDate }}</span>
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
            <el-button v-glass-motion class="glass-motion" v-if="canExport" size="small" type="primary" plain
              :loading="exporting" :disabled="!filteredRows.length"
              @click="exportCustomerDebt">导出 Excel</el-button>
        </div>
      </template>

      <section v-if="followupOpen" id="collection-followup" class="followup-panel" aria-labelledby="followup-title">
        <div class="followup-header">
          <h2 id="followup-title">按销售查看催款跟进</h2>
          <label>更新提醒
            <select v-model.number="followupDays" aria-label="反馈更新提醒天数">
              <option v-for="days in [3, 7, 14, 30]" :key="days" :value="days">{{ days }} 天</option>
            </select>
          </label>
        </div>
        <p class="followup-caption">按全部已开票未回款客户统计。待跟进包括未填写、超过提醒天数未更新和待核对。填写率仅反映是否有催款反馈，可点明细状态看原文。</p>
        <div v-if="followupSummary.length" class="followup-scroll" tabindex="0">
          <table class="followup-table">
            <caption class="followup-sr">各销售的催款反馈覆盖率和更新情况</caption>
            <thead><tr>
              <th scope="col">销售</th><th scope="col">欠款客户</th><th scope="col">反馈填写率</th>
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

      <div ref="debtTable" class="debt-table" :style="rowWindowStyle" tabindex="0" @scroll.passive="onTableScroll">
        <table aria-label="客户欠款明细" :aria-rowcount="filteredRows.length + 1">
          <colgroup>
            <col v-for="column in tableColumns" :key="column.key" :style="{ width: column.width + 'px' }" />
          </colgroup>
          <thead>
            <tr aria-rowindex="1">
              <th v-for="column in tableColumns" :key="column.key" :class="column.className" scope="col">
                {{ column.label }}
              </th>
            </tr>
          </thead>
          <tbody>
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
            <tr v-if="rowWindow.start" class="spacer-row" aria-hidden="true">
              <td :colspan="tableColumns.length" :style="{ height: rowWindow.start * rowHeight + 'px' }"></td>
            </tr>
            <tr v-for="(row, rowIndex) in visibleRows" :key="row.customer_name"
              :class="departmentRowClass({ row, rowIndex })" :aria-rowindex="rowWindow.start + rowIndex + 2"
              class="debt-row">
              <td class="customer-col" :title="displayCustomerName(row)">{{ displayCustomerName(row) }}</td>
              <td :title="row.dept">{{ row.dept }}</td>
              <td :title="row.salesperson">{{ row.salesperson }}</td>
              <td class="amount-col">{{ num(row.ship_amount) }}</td>
              <td class="amount-col debt-balance"><strong>{{ num(row.uninvoiced_amount) }}</strong><span class="mx-sub">{{ row.uninvoiced_count || 0 }} 单</span></td>
              <td class="amount-col">{{ num(row.invoiced_amount) }}</td>
              <td class="amount-col">{{ num(row.paid_amount) }}</td>
              <td class="amount-col debt-balance"><strong>{{ num(row.unpaid_amount) }}</strong><span class="mx-sub">{{ row.unpaid_count || 0 }} 单</span></td>
              <td class="amount-col">
                <span v-if="row.is_new_customer" class="mx-new">新增</span>
                <span v-else-if="Math.abs(Number(row.diff_total || 0)) < 0.005" class="mx-zero">—</span>
                <span v-else :class="Number(row.diff_total) > 0 ? 'mx-up' : 'mx-down'">
                  {{ Number(row.diff_total) > 0 ? '+' : '' }}{{ num(row.diff_total) }}
                </span>
              </td>
              <td v-for="p in productLineMeta" :key="p.key" class="amount-col">
                <span v-if="Number(row[p.key] || 0) !== 0">{{ num(row[p.key]) }}</span>
                <span v-else class="mx-zero">—</span>
              </td>
              <td class="feedback-col">
                <el-input
                  v-if="canEditDetail && editingKey === row.customer_name"
                  ref="noteInputs"
                  v-model="editValue"
                  type="textarea"
                  :rows="1"
                  :autosize="{ minRows: 1, maxRows: 4 }"
                  placeholder="填写进度反馈（Enter 保存，Esc 取消）"
                  @blur="saveNote(row)"
                  @keydown.enter.prevent="saveNote(row)"
                  @keydown.esc.stop="cancelNote"
                />
                <div v-else class="fb-cell">
                  <component v-if="followupStatus.get(row)" :is="row.board_note?.trim() ? 'button' : 'span'" class="fb-state"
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
              </td>
            </tr>
            <tr v-if="rowWindow.end < filteredRows.length" class="spacer-row" aria-hidden="true">
              <td :colspan="tableColumns.length" :style="{ height: (filteredRows.length - rowWindow.end) * rowHeight + 'px' }"></td>
            </tr>
          </tbody>
        </table>
      </div>
    </el-card>
    <ElDialog v-model="noteOpen" title="销售反馈原文" class="finance-glass-dialog" modal-class="finance-glass-overlay"
      width="min(500px, calc(100vw - 32px))" append-to-body destroy-on-close>
      <div v-if="inspectedNote" class="followup-note">
        <strong>{{ displayCustomerName(inspectedNote) }}</strong>
        <span>{{ inspectedNote.salesperson || '未分配' }} · {{ inspectedNote.note_biz_type === 'billed_unpaid' ? '已开票未回款' : inspectedNote.note_biz_type === 'shipped_uninvoiced' ? '已发货未开票' : '来源待核' }}</span>
        <span>更新于 {{ formatFollowupDate(inspectedNote.board_note_at) }}</span>
        <p>{{ inspectedNote.board_note }}</p>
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
import { STD_DEPTS } from '../../server/constants/dept.js'
import { classifyCollectionFollowup, summarizeCollectionFollowup } from '@/utils/collectionFollowup'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { reuseJson } from '@/utils/reuseJson'

const { canEditDetail, canExport } = useAuth()
const exporting = ref(false)
const refreshing = ref(false)
const savingNotes = ref(0)
let noteVersion = 0
const snapshotDate = ref(null)
const narrowViewport = window.matchMedia('(max-width: 768px)')
const compactTable = ref(narrowViewport.matches)

function updateTableDensity(event) {
  compactTable.value = event.matches
}

const summary = ref(null)
const productLineMeta = ref([])
const rows = ref([])
const depts = ref([])
const followupOpen = ref(false)
const followupDays = ref(7)
const followupNow = ref(new Date())
const followupDrill = ref(null)
const noteOpen = ref(false)
const inspectedNote = ref(null)
const followupLabels = { all: '全部欠款', missing: '未填写', review: '待核对', recent: '近期更新', pending: '待跟进' }
const followupColumns = computed(() => [
  { key: 'pending', label: '待跟进' },
  { key: 'missing', label: '未填写' },
  { key: 'stale', label: `超 ${followupDays.value} 天` },
  { key: 'review', label: '待核对' },
  { key: 'recent', label: '近期更新' },
])
const followupStatus = computed(() => new Map(rows.value.map((row) => [row, classifyCollectionFollowup(row, followupNow.value, followupDays.value)])))
const followupSummary = computed(() => summarizeCollectionFollowup(rows.value, followupNow.value, followupDays.value))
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
  if (!row.board_note?.trim()) return
  inspectedNote.value = row
  noteOpen.value = true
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

function departmentRowClass({ row, rowIndex }) {
  const index = rowWindow.value.start + rowIndex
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

const salesmanList = computed(() => {
  const set = new Set()
  rows.value.forEach((r) => { if (r.salesperson) set.add(r.salesperson) })
  return [...set].sort()
})

function displayCustomerName(row) {
  return row.source_customer_name || row.customer_name
}

const filteredRows = computed(() => {
  const kw = q.value.trim()
  // 客户名搜索：忽略分隔符/空格比对 ⇒「赵国莹」「个金部赵国莹」「金部-赵国莹」都能命中
  const kwFlat = kw.replace(/[-\s—–－]/g, '')
  return rows.value.filter((r) => {
    if (followupDrill.value) {
      const { name, status: filter } = followupDrill.value
      const status = followupStatus.value.get(r)
      if (!status || (r.salesperson || '') !== name) return false
      if (filter === 'pending' ? status === 'recent' : (filter !== 'all' && status !== filter)) return false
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
  }).sort((a, b) => compareDepartment(a.dept, b.dept))
})

/** 当前生效的筛选条件（人话），0 条结果时用来解释「为什么没数据」 */
const activeFilterText = computed(() => {
  const parts = []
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
  if (fFeedback.value.length) parts.push(fFeedback.value.includes('any') ? '有反馈' : '无反馈')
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

/** 大额简称：12345678 → 1234.6万 */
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
const editValue = ref('')
const noteInputs = ref(null)

const debtTable = ref(null)
const rowHeight = 35
const rowsPerStep = 12
const firstRowBlock = ref(0)

const tableColumns = computed(() => [
  { key: 'customer_name', label: '挂账客户', width: 184, className: 'customer-col' },
  { key: 'dept', label: '部门', width: 92 },
  { key: 'salesperson', label: '业务员', width: 76 },
  { key: 'ship_amount', label: '实际出库金额', width: 104, className: 'amount-col' },
  { key: 'uninvoiced_amount', label: '已发货未开票', width: 126, className: 'amount-col debt-balance' },
  { key: 'invoiced_amount', label: '开票金额', width: 96, className: 'amount-col' },
  { key: 'paid_amount', label: '回款金额', width: 96, className: 'amount-col' },
  { key: 'unpaid_amount', label: '已开票未回款', width: 126, className: 'amount-col debt-balance' },
  { key: 'diff_total', label: '较昨日', width: 118, className: 'amount-col' },
  ...productLineMeta.value.map((line) => ({ ...line, width: 125, className: 'amount-col debt-product-header' })),
  { key: 'feedback', label: '销售反馈', width: compactTable.value ? 156 : 270, className: 'feedback-col' },
])

const rowWindow = computed(() => {
  const count = filteredRows.value.length
  let start = Math.max(0, firstRowBlock.value - 8)
  let end = Math.min(count, firstRowBlock.value + 38)

  // Keep the active textarea mounted if the user scrolls while writing feedback.
  if (editingKey.value !== null) {
    const editingIndex = filteredRows.value.findIndex((row) => row.customer_name === editingKey.value)
    if (editingIndex >= 0) {
      start = Math.min(start, editingIndex)
      end = Math.max(end, editingIndex + 1)
    }
  }
  return { start: Math.min(start, end), end }
})

const visibleRows = computed(() => {
  const { start, end } = rowWindow.value
  return filteredRows.value.slice(start, end)
})

const rowWindowStyle = computed(() => ({
  '--debt-row-height': `${rowHeight}px`,
  '--debt-table-width': `${tableColumns.value.reduce((width, column) => width + column.width, 0)}px`,
}))

function onTableScroll(event) {
  const blockHeight = rowHeight * rowsPerStep
  firstRowBlock.value = Math.floor(event.currentTarget.scrollTop / blockHeight) * rowsPerStep
}

watch(filteredRows, () => {
  firstRowBlock.value = 0
  if (debtTable.value) debtTable.value.scrollTop = 0
})

function startEdit(row) {
  if (!canEditDetail.value) return
  noteVersion++
  editingKey.value = row.customer_name
  editValue.value = row.board_note || ''
  nextTick(() => noteInputs.value?.[0]?.focus())
}

function cancelNote() {
  editingKey.value = null
  editValue.value = ''
}

/** 保存：写库成功才改行上的值；失败回退原值（不留下「看着存了其实没存」的假象） */
async function saveNote(row) {
  if (editingKey.value !== row.customer_name) return
  const value = editValue.value.trim()
  const original = row.board_note || ''
  cancelNote()
  if (value === original) return
  if (!row.note_doc_no) {
    ElMessage.warning('该客户在最新批次里找不到单据号，无法保存')
    return
  }
  savingNotes.value++
  try {
    await updateDetailNote(row.note_biz_type, row.note_doc_no, value)
    row.board_note = value || null
    row.board_note_at = new Date().toISOString()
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

async function load(silent = false) {
  if (refreshing.value || editingKey.value !== null || savingNotes.value) return
  const version = noteVersion
  refreshing.value = true
  try {
    const d = await getCustomerDebt({ exportProducts: 1 })
    if (version !== noteVersion) return
    snapshotDate.value = d.snapshotDate || null
    summary.value = reuseJson(summary.value, d.summary)
    productLineMeta.value = reuseJson(productLineMeta.value, d.productLineMeta || [])
    trend.value = reuseJson(trend.value, d.trend || null)
    rows.value = reuseJson(rows.value, d.rows || [])
    depts.value = reuseJson(depts.value, [...(d.depts || [])].sort(compareDepartment))
    followupNow.value = new Date()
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
.debt-table .department-start > td { box-shadow: inset 0 1px #9db5bc; }
.debt-table .spacer-row > td { padding: 0; border: 0; }
.debt-table th.debt-balance { background: #dcecea; }
.debt-table th.debt-product-header { background: #eff3f4; }
.debt-balance strong { font-weight: 600; color: #146663; }
.debt-table .customer-col, .debt-table .feedback-col { position: sticky; }
.debt-table .customer-col { left: 0; }
.debt-table .feedback-col { right: 0; border-left: 1px solid #e4eaee; }
.debt-table td.customer-col, .debt-table td.feedback-col { z-index: 1; background: #fff; }
.debt-table th.customer-col, .debt-table th.feedback-col { z-index: 3; }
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
  .debt-table td.customer-col, .debt-table th.customer-col { position: static; }
  .debt-table th.customer-col { position: sticky; left: auto; z-index: 2; }
  .fb-tag { display: none; }
}
</style>
