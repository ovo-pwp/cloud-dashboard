<template>
  <div class="home notranslate" v-loading="loading" ref="homeEl" translate="no">
    <PageHeader :title="`${summary.bizLabel || biz.label} 概览`" :refresh-interval="30000" @freshness="freshness = $event">
      <template #meta>
        <!-- 数据日期放在标题旁边并做成标签：原来在最右边是一行 13px 浅灰小字，很容易看漏 -->
        <el-tag v-if="summary.snapshotDate" class="snapshot-tag" type="info" effect="plain" disable-transitions>
          数据日期 {{ summary.snapshotDate }}
        </el-tag>
      </template>
      <RouterLink class="stat-detail-link no-export" to="/briefing">回款简报</RouterLink>
      <ReportImageActions :target="homeEl"
        :disabled="loading || !summary.hasData" :min-width="sumCards.length > 1 ? 1630 : 1200"
        :filename="`看板_${summary.bizLabel || biz.label}_${summary.snapshotDate || ''}.png`" />
    </PageHeader>

    <el-empty v-if="!loading && !summary.hasData" description="该业务类型暂无数据">
      <div class="empty-tip">
        导入命令：<br />
        <code>node server/db/import-excel.js {{ biz.current }} "文件路径"</code>
      </div>
    </el-empty>

    <template v-else>
      <!-- 数据陈旧提示（2026-11-12）：凭证失效/抓取失败时看板不报错、只是显示旧数据，
           这是最危险的状态。超过阈值没成功同步就在这里红字提醒。
           刻意放在「数据质量提示」之上，因为数据旧比数据脏更严重。 -->
      <el-alert
        v-if="freshness && freshness.stale"
        type="error"
        :closable="false"
        show-icon
        class="warn-alert"
      >
        <template #title>
          数据已 {{ freshness.hoursSinceOk === null ? '很久' : freshness.hoursSinceOk.toFixed(1) + ' 小时' }}未更新
          <span v-if="freshness.consecutiveFails > 0">（已连续失败 {{ freshness.consecutiveFails }} 次）</span>
        </template>
        <div class="warn-body">
          <span v-if="freshness.lastOkAt">
            最后一次成功同步：{{ fmtTime(freshness.lastOkAt) }}
          </span>
          <span v-if="freshness.lastMessage" class="fresh-reason">
            {{ shortReason(freshness.lastMessage) }}
          </span>
        </div>
      </el-alert>

      <!-- 数据质量提示 -->
      <el-alert
        v-if="summary.warnCount > 0 || summary.skippedCount > 0"
        type="warning"
        :closable="false"
        show-icon
        class="warn-alert"
      >
        <template #title>
          数据质量提示
        </template>
        <div class="warn-body">
          <span v-if="summary.skippedCount > 0">
            导入时跳过 <b>{{ summary.skippedCount }}</b> 行脏数据（分类为空且账龄分档全为 0）
          </span>
          <RouterLink v-if="summary.warnAgingCount > 0" class="quality-link"
            :to="{ name: 'Detail', query: { bizType: current, quality: 'aging' } }">
            <b>{{ summary.warnAgingCount }}</b> 行账龄分档与总额不符 · 查看问题明细
          </RouterLink>
          <!-- 2026-11-03：源表日期为空是另一种问题，账龄只能按最长档兜底，
               不能说成「分档与总额不符」（文案误导，用户会以为数字错了）。 -->
          <RouterLink v-if="summary.warnDateCount > 0" class="quality-link"
            :to="{ name: 'Detail', query: { bizType: current, quality: 'date' } }">
            <b>{{ summary.warnDateCount }}</b> 行源表日期缺失或无效（账龄按最长档暂记） · 查看问题明细
          </RouterLink>
        </div>
      </el-alert>

      <section v-if="summary.hasData" class="overview-strip notranslate" translate="no" aria-label="核心指标">
        <dl class="stat-row">
          <div class="stat-item stat-primary">
            <dt>余额总额</dt>
            <dd class="stat-value"><span :key="summary.total">{{ num(summary.total) }}</span> <small>元</small></dd>
            <dd v-if="deltas.total && deltas.total.cls !== 'is-flat'" class="stat-delta" :class="deltas.total.cls">
              {{ deltas.total.text }} <span v-if="deltas.total.pct">（{{ deltas.total.pct }}）</span>
            </dd>
          </div>
          <div class="stat-item stat-aging">
            <dt>
              3 个月以上
              <RouterLink class="stat-detail-link" :to="{ name: 'Detail', query: { agingBucket: 'over3m' } }">查看明细</RouterLink>
            </dt>
            <dd class="stat-value"><span :key="summary.over3m">{{ num(summary.over3m) }}</span> <small>元</small></dd>
            <dd class="stat-context">
              占比 {{ (summary.over3mRatio * 100).toFixed(1) }}%
              <span v-if="deltas.over3m && deltas.over3m.cls !== 'is-flat'" class="stat-delta" :class="deltas.over3m.cls">
                · {{ deltas.over3m.text }}
              </span>
            </dd>
          </div>
          <div class="stat-item">
            <dt>单据数</dt>
            <dd class="stat-value"><span :key="summary.invoiceCount">{{ summary.invoiceCount }}</span> <small>单</small></dd>
            <dd class="stat-context">
              {{ summary.customerCount }} 个客户
              <span v-if="deltas.invoiceCount && deltas.invoiceCount.cls !== 'is-flat'" class="stat-delta">
                · {{ deltas.invoiceCount.text }} 单
              </span>
            </dd>
          </div>
          <div class="stat-item">
            <dt>涉及部门</dt>
            <dd class="stat-value"><span :key="summary.deptCount">{{ summary.deptCount }}</span> <small>个</small></dd>
            <dd v-if="deltas.deptCount && deltas.deptCount.cls !== 'is-flat'" class="stat-delta">
              {{ deltas.deptCount.text }} 个
            </dd>
          </div>
        </dl>
        <div v-if="summary.prev?.snapshotDate || summary.roundingDifference" class="delta-note">
          <span v-if="summary.prev?.snapshotDate">较 {{ summary.prev.snapshotDate }}</span>
          <span v-if="prevGapDays > 1">相隔 {{ prevGapDays }} 天</span>
          <span v-if="prevIdentical">四项指标持平</span>
          <span v-if="summary.roundingDifference">
            按 WPS 原值汇总，比逐单合计{{ summary.roundingDifference > 0 ? '多' : '少' }} {{ num(Math.abs(summary.roundingDifference)) }} 元
          </span>
        </div>
      </section>

      <el-card shadow="never" class="block-card matrix-card">
        <template #header>
          <div class="matrix-heading">
            <h2 id="department-aging-title" class="card-title">部门账龄</h2>
            <span class="card-hint">单位：元</span>
          </div>
        </template>
        <div class="matrix-scroll" role="region" aria-labelledby="department-aging-title" tabindex="0">
          <table class="matrix">
            <colgroup>
              <col class="matrix-owner" />
              <col class="matrix-owner" />
              <col v-for="col in AGING_COLUMNS" :key="col.field" class="matrix-bucket" />
              <col class="matrix-count-col" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">部门</th>
                <th scope="col">主要业务员</th>
                <th v-for="col in AGING_COLUMNS" :key="col.field" scope="col">{{ col.label }}</th>
                <th scope="col">单数</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in matrixRows" :key="row.dept">
                <th scope="row" :title="row.dept">{{ row.dept }}</th>
                <td :title="row.name">{{ row.name }}</td>
                <td v-for="col in AGING_COLUMNS" :key="col.field" :class="{ 'is-zero': !row[col.field] }">
                  {{ row[col.field] ? num(row[col.field]) : '—' }}
                </td>
                <td>{{ row.docCount }}</td>
              </tr>
              <tr v-if="!matrixRows.length">
                <td class="matrix-empty" :colspan="AGING_COLUMNS.length + 3">暂无部门账龄数据</td>
              </tr>
            </tbody>
            <tfoot v-if="matrixRows.length">
              <tr>
                <th scope="row" colspan="2">合计 <span class="matrix-grand-total">{{ num(matrixTotals.total) }} 元</span></th>
                <td v-for="col in AGING_COLUMNS" :key="col.field">{{ num(matrixTotals[col.field]) }}</td>
                <td>{{ matrixTotals.docCount }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </el-card>

      <p v-if="paymentWarning && !loading" class="payment-warning" role="status">{{ paymentWarning }}</p>
      <el-card v-if="!sumCards.length && !loading && summary.hasData && !paymentWarning" shadow="never" class="block-card empty-sum">
        <div class="empty-sum-title">今日暂无变动</div>
        <div class="empty-sum-tip">
          {{
            current === 'billed_unpaid'
              ? '本批与上一批相比：没有新增的未回款单，也没有回款记录。'
              : '本批与上一批相比：没有新增的已发货未开票单，也没有新开的票。'
          }}
        </div>
        <div class="empty-sum-hint">
          源表刚录入的数据会在下一轮同步后显示。
        </div>
      </el-card>

      <div v-if="sumCards.length" class="movement-grid">
        <el-card v-for="c in sumCards" :key="c.key" shadow="never" class="block-card movement-card"
          :class="'movement-' + c.key">
          <template #header>
            <div class="movement-heading">
              <div class="movement-labels">
                <h2 class="card-title">{{ c.title }}</h2>
                <p class="movement-dates">
                  <span v-if="summary.snapshotDate">数据日期 {{ summary.snapshotDate }}</span>
                  <span v-if="movementPrevDate">对比 {{ movementPrevDate }}</span>
                </p>
              </div>
              <p class="movement-total"><strong>{{ num(c.amt) }} 元</strong><span>{{ c.count }} 单</span></p>
            </div>
            <div v-if="c.key === 'pay'" class="movement-basis">
              <span>按 WPS 回款日期统计，补录、红冲和待核对不计入当日实收。</span>
              <button v-if="c.rows.length" class="movement-toggle no-export" type="button"
                :aria-pressed="showPayDocs" @click="showPayDocs = !showPayDocs">{{ showPayDocs ? '隐藏单号' : '显示单号' }}</button>
            </div>
            <el-button v-if="c.tooMany" class="no-export" link type="primary" size="small"
              :aria-expanded="showInvoiceRows" @click="showInvoiceRows = !showInvoiceRows">
              {{ showInvoiceRows ? '收起开票明细' : '展开开票明细' }}
            </el-button>
          </template>
          <p v-if="!c.rows.length" class="movement-empty">{{ c.empty }}</p>
          <div v-else-if="c.tooMany && !showInvoiceRows" class="too-many-tip">共 {{ c.groupCount }} 行明细</div>
          <el-table
            v-else
            :data="c.rows"
            border
            class="pay-detail"
            size="small"
            show-summary
            :summary-method="({ columns }) => movementSummary(columns, c)"
          >
            <el-table-column prop="salesperson" label="部门" width="86" />
            <el-table-column prop="customer_name" label="客户" min-width="110">
              <template #default="{ row }">
                <span class="movement-customer">{{ row.customer_name }}</span>
                <div v-if="c.payment && showPayDocs" class="movement-docs no-export">
                  <RouterLink v-for="doc in row.docs" :key="doc" :to="{ path: '/trace', query: { docNo: doc } }">{{ doc }}</RouterLink>
                </div>
              </template>
            </el-table-column>
            <el-table-column prop="amt" label="金额（元）" width="116" align="right">
              <template #default="{ row }">
                <strong class="movement-amount">{{ num(row.amt) }}</strong>
              </template>
            </el-table-column>
            <el-table-column prop="count" label="单数" width="48" align="right" />
            <el-table-column v-if="c.withAging" prop="aging_category" label="账龄" :width="c.payment ? 78 : 106">
              <template #default="{ row }">{{ c.payment ? row.aging_category.replace(/未回款$/, '') : row.aging_category }}</template>
            </el-table-column>
            <el-table-column v-if="current === 'billed_unpaid'" label="备注" min-width="168">
              <template #default="{ row }">
                <button v-if="row.notes?.length" type="button" class="receipt-notes" title="点击添加或编辑客户备注"
                  @click="startLedgerEdit(c, row)">
                  <span v-for="(note, index) in row.notes" :key="index" class="receipt-note" :class="'receipt-' + note.kind">
                    {{ note.text }}
                  </span>
                </button>
                <el-input
                  v-if="editingLedgerKey === editorKey(c, row)"
                  class="no-export"
                  v-model="ledgerNoteInput"
                  size="small"
                  autofocus
                  placeholder="填写客户备注"
                  @keyup.enter="saveLedgerNote(c, row)"
                  @blur="saveLedgerNote(c, row)"
                  @keydown.esc.stop="cancelLedgerEdit"
                />
                <button
                  v-else-if="showLedgerNote(c, row)"
                  type="button"
                  class="dept-note"
                  :class="{
                    'no-export is-empty': !ledgerNotes[noteKey(c, row)],
                    'is-normal': !!ledgerNotes[noteKey(c, row)],
                  }"
                  :title="ledgerNotes[noteKey(c, row)] || '点击填写'"
                  @click="startLedgerEdit(c, row)"
                >
                  {{ ledgerNotes[noteKey(c, row)] || '点击填写' }}
                </button>
              </template>
            </el-table-column>
          </el-table>
        </el-card>
      </div>
    </template>

    <!-- 2026-10-14：「本期变动」整块移到「每日发货·回款」独立页，概览页不再放（导出图因此变横版）。
         那块是同一个组件、明细最长得 115 行，摆在概览页只会把导出的图拉成竖条。 -->
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { ElMessage, ElTable, ElTableColumn } from 'element-plus'
import { storeToRefs } from 'pinia'
import { useBizStore } from '@/stores/biz'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { getSummary, getAgingBySalesperson, getLineDelta, getLedgerNotes, updateLedgerNote } from '@/api'
import { reuseJson } from '@/utils/reuseJson'
import { agingRank, isSupersededRefundNote, paymentReportRows } from '@/utils/paymentReportNotes'
import PageHeader from '@/components/PageHeader.vue'
import ReportImageActions from '@/components/ReportImageActions.vue'

const biz = useBizStore()
const { current } = storeToRefs(biz)

const loading = ref(false)
const homeEl = ref(null)
const salespersonList = ref([])

// 未回款新增按快照对比，回款按同批 WPS 开票明细。
const deltaDetail = ref(null)

/**
 * 未开票线（已发货未开票）的「当日新增」明细（2026-10-15 新增）。
 * 使用者：「现在需要改的地方是……未开票记录」「按业务员综合来」⇒ 未开票线**不列单条**，
 * 只取真新增（账龄「当月」档）用来做**按业务员汇总**（业务员 | 张数 | 金额）。
 * 数据与未回款线的「当日新增明细」同源：同一个 `line-delta` 接口，取 `added`（不含补录、不含当日已开票）。
 */
const uninvoicedAdded = ref(null)

/**
 * 未开票线的「当日已开票」（2026-10-17 使用者：「这里需要把开票的也给加上」）。
 * 与「当日新增的未开票」对称：取 `line-delta` 的 `removed` —— 上一批在、这一批消失的未开票单
 * ＝**今天开票了**（转到「已开票未回款」线），不是回款。
 * 一张单可能来自不同账龄档 ⇒ 汇总时带账龄列。
 */
const uninvoicedRemoved = ref(null)

const summary = reactive({
  hasData: false,
  bizLabel: '',
  snapshotDate: null,
  total: 0,
  invoiceCount: 0,
  customerCount: 0,
  salespersonCount: 0,
  deptCount: 0,
  over3m: 0,
  over3mRatio: 0,
  warnCount: 0,
  skippedCount: 0,
  avgAmount: null,
  // 上期对比：后端给的「上一个可用批次」（不是严格的「昨天」——
  // 同步不是每天都跑，按昨天找会大面积取不到）。取不到就是 null，整块不渲染。
  prev: null,
})

/**
 * 算一个指标的环比。
 * 返回 { text, cls, title }，或者 null（没有可比数据时）。
 *
 * 三条设计决定：
 *  1) **拿不到上期就返回 null**，不写死 0、不显示「0.0%」——
 *     0.0% 会让人读成「和上次一模一样」，而真相是「没有可比数据」。
 *  2) **涨跌颜色按全站金额语义**：涨红 / 跌绿（应收款减少是好事，用绿）。
 *  3) **单据数/业务员数这类"个数"不套金额配色**（见 neutral 参数）——
 *     单数变多不代表坏事，套红绿会误导。
 *
 * @param cur    本期值
 * @param prev   上期值
 * @param opts   { money: 是否金额（决定是否显示百分比）, neutral: 是否中性色 }
 */
function delta(cur, prev, opts = {}) {
  const { money = false, neutral = false } = opts
  if (prev === null || prev === undefined || summary.prev === null) return null
  const c = Number(cur) || 0
  const p = Number(prev) || 0
  // 就地舍到分，不引用文件后面定义的 round2（const 箭头函数没有提升，
  // 虽然渲染时才调用不会真报错，但不该埋这个依赖顺序的坑）
  const diff = Math.round((c - p) * 100) / 100

  // 个数类（单据数/业务员数）一律中性灰：涨多涨少都不直接代表好坏，
  // 套「涨红跌绿」会让人以为单数变多是坏事。
  let cls
  if (neutral) {
    cls = diff === 0 ? 'is-flat' : 'is-neutral'
  } else if (diff > 0) {
    cls = 'is-up'      // 应收款增加 → 红（与全站金额语义一致）
  } else if (diff < 0) {
    cls = 'is-down'    // 应收款减少 → 绿（好事）
  } else {
    cls = 'is-flat'
  }

  let text
  if (diff === 0) {
    text = '持平'
  } else {
    // 主看差值绝对值；百分比另起一段显示。用 U+2212 数学负号（−）与数字等宽更好看
    text = `${diff > 0 ? '+' : '−'}${money ? num(Math.abs(diff)) : Math.abs(diff)}`
  }

  // 百分比：上期为 0 时无意义；已经「持平」时也不显示 ——
  // 「持平 (<0.1%)」读起来自相矛盾。
  // 另外绝对值小于 0.05% 会被 toFixed(1) 显示成 "-0.0%" / "0.0%"，
  // 那是坏读数（看着像没变化但实际有变化，还带负号），统一降级成「<0.1%」。
  let pct = null
  if (diff !== 0 && p !== 0) {
    const raw = (diff / Math.abs(p)) * 100
    pct = Math.abs(raw) < 0.05
      ? '<0.1%'
      : `${raw > 0 ? '+' : '−'}${Math.abs(raw).toFixed(1)}%`
  }
  return { text, cls, pct, diff, prevDate: summary.prev?.snapshotDate || '' }
}

// 金额格式（千分位 + 2 位小数）
function num(v) {
  return Number(v || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

// ------------------------------------------------------------
// 业务员 × 账龄段 矩阵表
// 行 = 业务员（按合计倒序），列 = 5 个账龄段 + 合计 + 单数
// ------------------------------------------------------------
// 金额统一舍到 2 位，避免浮点噪声累积出 1 分钱
const round2 = (v) => Math.round(v * 100) / 100

const AGING_COLUMNS = [
  { label: '3个月以上', field: 'over3m' },
  { label: '3个月', field: 'm3' },
  { label: '2个月', field: 'm2' },
  { label: '1个月', field: 'm1' },
  { label: '当月', field: 'currentMonth' },
]

// 2026-10-24：**按部门聚合，一个部门一行**（使用者「销售只有一个」）。
//   接口返回的是 (salesperson, department) 组合，同一部门可能有多个业务员
//   现在同一部门合并成一行，金额/单数累加，「业务员」列显示该部门金额最大的那位。
//   ⚠️ 部门合计因此是准的；「业务员」列只为标识，不代表该部门所有单都归他。
const matrixRows = computed(() => {
  const byDept = new Map()
  for (const r of salespersonList.value) {
    const dept = String(r.department || '').trim() || '未分类'
    let o = byDept.get(dept)
    if (!o) {
      o = {
        dept,
        name: r.salesperson || '—',
        mainTotal: -Infinity,
        docCount: 0,
        over3m: 0,
        m3: 0,
        m2: 0,
        m1: 0,
        currentMonth: 0,
        total: 0,
        people: 0,
      }
      byDept.set(dept, o)
    }
    const t = Number(r.total || 0)
    o.people += 1
    o.docCount += Number(r.docCount || 0)
    o.over3m += Number(r.over3m || 0)
    o.m3 += Number(r.m3 || 0)
    o.m2 += Number(r.m2 || 0)
    o.m1 += Number(r.m1 || 0)
    o.currentMonth += Number(r.currentMonth || 0)
    o.total += t
    // 该部门金额最大的业务员 = 「对应业务员」
    if (t > o.mainTotal) {
      o.mainTotal = t
      o.name = r.salesperson || '—'
    }
  }
  return [...byDept.values()]
    .map((o) => ({
      ...o,
      over3m: round2(o.over3m),
      m3: round2(o.m3),
      m2: round2(o.m2),
      m1: round2(o.m1),
      currentMonth: round2(o.currentMonth),
      total: round2(o.total),
    }))
    .sort((a, b) => b.total - a.total)
})

// 部门金额已取到分，未开票合计使用同批原值汇总，避免再按部门累加产生尾差。
const matrixTotals = computed(() => {
  const totals = { total: 0, docCount: 0, over3m: 0, m3: 0, m2: 0, m1: 0, currentMonth: 0 }
  for (const row of matrixRows.value) {
    for (const key of Object.keys(totals)) totals[key] += row[key]
  }
  if (current.value === 'shipped_uninvoiced' && summary.invoiceCount === totals.docCount) {
    totals.total = summary.total
    for (const { field } of AGING_COLUMNS) totals[field] = summary[field] ?? totals[field]
  }
  return totals
})

/**
 * 按「业务员 + 客户（+ 账龄）」汇总成平铺表：业务员 | 客户 | [账龄] | 张数 | 金额（元）。
 *
 * 排序（2026-10-15 使用者：「主要业务员、次要客户」）：
 *  ① 业务员之间 —— 按该业务员的**合计金额**倒序
 *  ② 同一业务员内 —— 按客户**合计金额**倒序
 *  ③ withAging 时同一客户内 —— 按账龄**老→新**
 *  ④ 兜底 —— 名称（中文拼音序），保证顺序稳定
 * 空输入 ⇒ 空数组（卡片不渲染）。金额统一 round2，避免浮点尾差。
 *
 * @param {Array} rows line-delta 行（salesperson / customer_name / amt / aging_category）
 * @param {{withAging?: boolean}} [opts] 回款带账龄（同一客户可能跨多档）；未开票新增恒为「当月」故不带
 */
function bySpCustomer(rows, opts = {}) {
  const withAging = !!opts.withAging
  const map = new Map()
  for (const r of rows || []) {
    // 2026-10-24 使用者「开票跟回款都按照销售战队」⇒ 汇总卡按 department 分组，不再按人名。
    // 字段名仍叫 salesperson，是为了让下游排序/模板不用跟着改（值已经是部门）。
    const sp = (r.department || '').trim() || '未分类'
    const cu = (r.customer_name || '').trim() || '未知客户'
    const ag = (r.aging_category || '').trim()
    const k = JSON.stringify([sp, cu, withAging ? ag : '', r.payDate, r.reason])
    const cur = map.get(k) || {
      salesperson: sp, customer_name: cu, aging_category: ag, count: 0, amt: 0,
      payDate: r.payDate, reason: r.reason, docs: [],
    }
    if (r.doc_no) cur.docs.push(r.doc_no)
    cur.count += 1
    cur.amt += Number(r.amt || 0)
    map.set(k, cur)
  }
  const spTotal = new Map()
  const cuTotal = new Map()
  for (const x of map.values()) {
    spTotal.set(x.salesperson, (spTotal.get(x.salesperson) || 0) + x.amt)
    const ck = JSON.stringify([x.salesperson, x.customer_name])
    cuTotal.set(ck, (cuTotal.get(ck) || 0) + x.amt)
  }
  return [...map.values()]
    .map((x) => ({ ...x, amt: round2(x.amt) }))
    .sort((a, b) => {
      const ds = spTotal.get(b.salesperson) - spTotal.get(a.salesperson)
      if (Math.abs(ds) > 0.005) return ds > 0 ? 1 : -1
      if (a.salesperson !== b.salesperson) return a.salesperson.localeCompare(b.salesperson, 'zh-Hans-CN')
      const dc = cuTotal.get(JSON.stringify([b.salesperson, b.customer_name])) - cuTotal.get(JSON.stringify([a.salesperson, a.customer_name]))
      if (Math.abs(dc) > 0.005) return dc > 0 ? 1 : -1
      if (a.customer_name !== b.customer_name) return a.customer_name.localeCompare(b.customer_name, 'zh-Hans-CN')
      if (withAging) {
        const dr = agingRank(a.aging_category) - agingRank(b.aging_category)
        if (dr !== 0) return dr
      }
      return b.amt - a.amt
    })
}

const MAX_SUM_ROWS = 12
const showInvoiceRows = ref(false)
const showPayDocs = ref(false)
const payments = computed(() => {
  const p = deltaDetail.value?.paymentBreakdown
  return p?.ready && p.date === summary.snapshotDate ? p : null
})
const paymentWarning = computed(() => {
  if (current.value !== 'billed_unpaid' || !summary.hasData) return ''
  if (!payments.value) return '开票明细暂不可用或未与余额快照对齐，暂不显示回款和红冲金额。'
  return payments.value.hasPrevious ? '' : '缺少上期快照，仅显示当日回款，暂无法核对补录和退票红冲。'
})

const sumCards = computed(() => {
  const unpaid = current.value === 'billed_unpaid'
  const added = bySpCustomer(unpaid ? deltaDetail.value?.added : uninvoicedAdded.value)
  const cards = []
  if (unpaid && payments.value) {
    const { amount, count } = payments.value.totals.today
    cards.push({
      key: 'pay', title: '当日回款', empty: '暂无当日回款', withAging: true, payment: true,
      rows: paymentReportRows(payments.value), amt: amount, count,
    })
  }
  if (added.length || (unpaid && payments.value?.hasPrevious)) {
    cards.push({ key: unpaid ? 'pay-add' : 'uninv-add', title: unpaid ? '当日新增未回款' : '当日新增未开票',
      rows: added, empty: '暂无新增未回款' })
  }
  if (!unpaid && uninvoicedRemoved.value?.length) {
    const rows = bySpCustomer(uninvoicedRemoved.value, { withAging: true })
    cards.push({ key: 'uninv-inv', title: '当日已开票', rows, withAging: true,
      groupCount: rows.length, tooMany: rows.length > MAX_SUM_ROWS })
  }
  return cards.map(card => card.payment ? card : {
    ...card, count: card.rows.reduce((n, row) => n + row.count, 0),
    amt: round2(card.rows.reduce((sum, row) => sum + row.amt, 0)),
  })
})
const movementPrevDate = ref(null)

// 表尾沿用表头统计口径，避免把补录和红冲加到本日实收。
function movementSummary(columns, card) {
  return columns.map((col, i) => {
    if (i === 0) return card.key === 'pay' ? '当日实收' : '合计'
    if (col.property === 'count') return String(card.count)
    if (col.property === 'amt') return num(card.amt)
    return ''
  })
}

// ------------------------------------------------------------
// 账龄分档：固定顺序（3个月以上 → 当月）
// 接口返回顺序不保证稳定，两个业务类型下会不一样，看着不整齐；这里统一按账龄从老到新排
// ------------------------------------------------------------
/** 单均金额 = 总额 ÷ 单据数。后端也返回 avgAmount，这里保持一致算法 */
const avgAmount = computed(() => {
  const n = Number(summary.invoiceCount) || 0
  return n > 0 ? Number(summary.total || 0) / n : null
})

/**
 * 4 张指标卡的环比。全部走同一个 delta()，保证口径一致。
 * 金额类（总额 / 3个月以上 / 单均）与个数类（单据数 / 业务员）分开配色。
 */
const deltas = computed(() => {
  const p = summary.prev
  if (!p) {
    return { total: null, over3m: null, invoiceCount: null, salespersonCount: null, deptCount: null, avgAmount: null }
  }
  return {
    total: delta(summary.total, p.total, { money: true }),
    over3m: delta(summary.over3m, p.over3m, { money: true }),
    invoiceCount: delta(summary.invoiceCount, p.invoiceCount, { neutral: true }),
    salespersonCount: delta(summary.salespersonCount, p.salespersonCount, { neutral: true }),
    deptCount: delta(summary.deptCount, p.deptCount, { neutral: true }),
    avgAmount: delta(avgAmount.value, p.avgAmount, { money: true }),
  }
})

/** 距上期多少天，用于提示「这个对比跨了几天」 */
const prevGapDays = computed(() => {
  const p = summary.prev
  if (!p || !summary.snapshotDate) return null
  const a = new Date(p.snapshotDate + 'T00:00:00')
  const b = new Date(summary.snapshotDate + 'T00:00:00')
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null
  return Math.round((b - a) / 86400000)
})

const prevIdentical = computed(() => {
  const p = summary.prev
  if (!p) return false
  return (
    Number(summary.total) === Number(p.total) &&
    Number(summary.over3m) === Number(p.over3m) &&
    Number(summary.invoiceCount) === Number(p.invoiceCount) &&
    Number(summary.deptCount) === Number(p.deptCount)
  )
})

async function loadAll(silent) {
  if (silent && (loading.value || editingLedgerKey.value || savingLedgerNotes)) return
  const bizType = current.value
  if (!silent) loading.value = true
  const movement = loadMovement(bizType)
  const notes = loadLedgerNotes(bizType)
  try {
    const [s, bysp] = await Promise.all([
      getSummary(bizType),
      getAgingBySalesperson(bizType),
    ])
    const { prev = null, ...values } = s
    Object.assign(summary, values)
    summary.prev = reuseJson(summary.prev, prev)
    salespersonList.value = reuseJson(salespersonList.value, bysp.records || [])
  } catch (err) {
    console.error('[Home] 加载失败:', err)
  } finally {
    await movement
    if (!silent) loading.value = false
  }
  await notes
}

async function loadMovement(bizType) {
  try {
    const result = await getLineDelta(bizType)
    const added = result?.added || []
    const removed = result?.removed || []
    const prevDate = result?.prevDate || ''
    movementPrevDate.value = prevDate || null
    if (bizType === 'billed_unpaid') {
      deltaDetail.value = reuseJson(deltaDetail.value, { added, paymentBreakdown: result?.paymentBreakdown })
    } else {
      uninvoicedAdded.value = reuseJson(uninvoicedAdded.value, added)
      uninvoicedRemoved.value = reuseJson(uninvoicedRemoved.value, removed)
    }
  } catch (err) {
    if (bizType === 'billed_unpaid') deltaDetail.value = null
    console.error('[Home] 当日明细加载失败:', err)
  }
}

// ------------------------------------------------------------
// 汇总卡逐行备注（2026-10-26 使用者：「是下面的回款记录…是补单还是什么原因」）
//   键 = 卡片(新增/回款) + 部门 + 客户，存 ledger_note，跨批次保留。
//   编辑时记 editingLedgerKey，静默刷新跳过重载，免得冲掉正在输的内容。
// ------------------------------------------------------------
const ledgerNotes = ref({})        // { "cardKey|部门|客户": note }
const editingLedgerKey = ref(null)
const ledgerNoteInput = ref('')
let ledgerNoteVersion = 0
let savingLedgerNotes = 0

// 分类表共用已有客户备注，付款分类独立从 WPS 读取。
const noteKey = (card, row) => `${card.key}|${row.salesperson}|${row.customer_name}`
// 人工备注仍按客户保存，编辑框只打开在点击的那一行。
const editorKey = (card, row) => JSON.stringify([noteKey(card, row), row.lineKey])

function showLedgerNote(card, row) {
  if (row.firstForCustomer === false) return false
  const note = ledgerNotes.value[noteKey(card, row)]
  if (!note) return !row.notes?.length
  return !card.payment || !isSupersededRefundNote(note, row, payments.value?.refunds)
}

async function loadLedgerNotes(bizType) {
  if (editingLedgerKey.value) return
  const version = ledgerNoteVersion
  try {
    const r = await getLedgerNotes(bizType)
    if (version === ledgerNoteVersion && !editingLedgerKey.value) {
      const notes = Object.fromEntries(Object.entries(r.notes || {}).filter(([key]) => r.sources?.[key] !== 'auto'))
      ledgerNotes.value = reuseJson(ledgerNotes.value, notes)
    }
  } catch {
    // 暂时无法获取备注时继续显示当前内容。
  }
}

function startLedgerEdit(card, row) {
  const k = noteKey(card, row)
  editingLedgerKey.value = editorKey(card, row)
  ledgerNoteInput.value = ledgerNotes.value[k] || ''
}

async function saveLedgerNote(card, row) {
  const k = noteKey(card, row)
  if (editingLedgerKey.value !== editorKey(card, row)) return
  const meta = { cardKey: card.key, department: row.salesperson, customer: row.customer_name }
  const text = ledgerNoteInput.value
  editingLedgerKey.value = null
  if (text.trim() === (ledgerNotes.value[k] || '')) return
  ledgerNoteVersion += 1
  savingLedgerNotes += 1
  try {
    await updateLedgerNote({ bizType: current.value, ...meta, note: text })
    const next = { ...ledgerNotes.value }
    if (text.trim()) next[k] = text
    else delete next[k]
    ledgerNotes.value = next
  } catch {
    ElMessage.error('备注保存失败')
  } finally {
    savingLedgerNotes -= 1
  }
}

function cancelLedgerEdit() {
  editingLedgerKey.value = null
}

// 数据新鲜度（2026-11-12）：超过 3 小时没成功同步就红字提示
const freshness = ref(null)

/** 把「2026-11-12T18:56:28+08」显示成「11-12 18:56」 */
function fmtTime(s) {
  if (!s) return ''
  const d = new Date(s)
  if (isNaN(d.getTime())) return String(s).slice(0, 16).replace('T', ' ')
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 失败原因压成一句话，避免长文案撑高提示框 */
function shortReason(msg) {
  const s = String(msg || '')
  if (/凭证|Token|400006|已撤销/i.test(s)) return '原因：金山文档凭证已失效，需要重新获取 Token'
  if (/抓取失败|网络/.test(s)) return '原因：云端抓取失败（凭证失效或网络不通）'
  return s.slice(0, 80)
}

// 部门备注（矩阵用）— 2026-10-26 17:52 使用者澄清「不是总表」，矩阵不再显示，逻辑保留备用
const deptNotes = ref({})

// Layout 切换业务线时会重新挂载页面，避免同一条业务线重复发起首屏请求。
onMounted(loadAll)
useAutoRefresh(loadAll)

</script>

<style scoped>
.home { padding: 4px; font-family: system-ui, "Microsoft YaHei", sans-serif; }
/* 头部已交给 PageHeader 组件统一（标题字号、日期标签、右侧导出按钮位置） */
.warn-alert { margin-bottom: 18px; }
.warn-body { font-size: 13px; line-height: 1.9; }
.quality-link { display: block; width: fit-content; color: #87530c; text-decoration: underline; text-underline-offset: 3px; }
.overview-strip { background: #fff; border: 1px solid #dce5e9; border-radius: 8px; overflow: hidden; }
.stat-row { display: grid; grid-template-columns: 1.2fr 1.2fr 1fr 0.75fr; margin: 0; }
.stat-item { min-width: 0; padding: 13px 16px; border-inline-end: 1px solid #e3ebee; }
.stat-item:last-child { border-inline-end: 0; }
.stat-item dt { color: #506574; font-size: 13px; margin-bottom: 6px; }
.stat-item dd { margin: 0; }
.stat-value { color: #263f4d; font-size: clamp(17px, 2vw, 26px); line-height: 1.25; font-weight: 700; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.stat-primary .stat-value { color: #146663; }
@media (prefers-reduced-motion: no-preference) {
  .home:not(.is-report-capture) .stat-value > span {
    display: inline-block;
    max-width: 100%;
    animation: reveal-number 190ms ease-out;
  }
}
@keyframes reveal-number {
  from { transform: translateY(4px); opacity: .55; }
  to { transform: none; opacity: 1; }
}
.stat-aging .stat-value { color: #935314; }
.stat-value small { color: #506574; font-size: 12px; font-weight: 400; white-space: nowrap; }
.stat-context, .stat-delta { color: #506574; font-size: 12px; }
.stat-item dd.stat-context, .stat-item dd.stat-delta { margin-top: 4px; }
.stat-delta.is-up { color: #b33936; }
.stat-delta.is-down { color: #237551; }
.stat-detail-link { margin-inline-start: 6px; white-space: nowrap; color: #146663; text-underline-offset: 3px; }
.delta-note { display: flex; flex-wrap: wrap; gap: 4px 10px; padding: 4px 16px; border-top: 1px solid #e3ebee; color: #506574; background: #f7fafb; font-size: 12px; }
.block-card {
  margin-top: 20px;
  border-radius: 8px;
  transition: all 0.3s ease;
}
.block-card:hover {
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
}
.card-title { font-weight: 600; color: #303133; }
/* .aging-* 样式随「账龄结构」卡一起删除（2026-10-13）—— 保留 @keyframes fadeRow 会被清理器报未使用，故一并删 */
.strong { font-weight: 600; color: #f56c6c; }
.card-hint { margin-left: 10px; font-size: 12px; color: #909399; }

.movement-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, max(646px, 48%)), 1fr));
  align-items: start;
  gap: 12px;
  margin-top: 14px;
}
.home.is-report-capture:has(.movement-card + .movement-card) { min-width: 1630px; }
.home.is-report-capture .movement-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.home.is-report-capture .movement-grid > :only-child { grid-column: 1 / -1; }
.home.is-report-capture :deep(.no-export) { display: none !important; }
.home.is-report-capture .stat-row { grid-template-columns: 1.2fr 1.2fr 1fr 0.75fr; }
.home.is-report-capture .stat-value { font-size: 26px; }
.movement-grid > .movement-card { min-width: 0; margin-top: 0; }
.movement-docs { display: flex; flex-wrap: wrap; gap: 2px 9px; }
.movement-docs a { font-size: 11px; color: var(--positive, #206962); line-height: 1.45; text-underline-offset: 2px; }
.payment-warning { padding: 10px 14px; color: var(--caution, #8b520a); background: var(--sheet, #fff7e8); border-radius: 7px; font-size: 13px; }
.movement-empty { color: var(--subtle, #526875); margin: 12px auto; text-align: center; font-size: 13px; }
.movement-card .movement-total strong, .movement-card .movement-amount { color: var(--positive, #146663); }
.movement-card :deep(.el-card__header) { padding: 10px 16px; }
.movement-card :deep(.el-card__body) { padding: 10px 16px 14px; }
.movement-heading, .movement-labels { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 12px; }
.movement-heading { justify-content: space-between; }
.movement-heading h2 { margin: 0; font-size: 15px; }
.movement-dates, .movement-basis { font-size: 12px; color: #526875; }
.movement-basis { margin-top: 3px; display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.movement-toggle { border: 0; background: transparent; font: inherit; font-size: 12px; color: var(--positive, #146663); padding: 0; cursor: pointer; }
.movement-toggle:hover { text-decoration: underline; }
.movement-dates { display: flex; flex-wrap: wrap; gap: 3px 8px; margin: 0; }
.movement-total { margin: 0; display: flex; align-items: baseline; gap: 8px; font-size: 12px; white-space: nowrap; color: #486071; }
.movement-total strong { color: #146663; font-size: 16px; font-variant-numeric: tabular-nums; }
.movement-customer { color: #263f4d; font-weight: 600; overflow-wrap: anywhere; }
.movement-amount { color: #146663; white-space: nowrap; font-variant-numeric: tabular-nums; }
.pay-detail { --el-table-header-bg-color: #eaf2f4; --el-table-header-text-color: #263f4d; --el-table-row-hover-bg-color: #f2f8f8; font-size: 12px; }
.pay-detail :deep(.el-table__cell) { padding-block: 5px; }
.pay-detail :deep(.cell) { line-height: 19px; padding-inline: 7px; }
.receipt-notes, .dept-note {
  border: none;
  padding: 0;
  text-align: left;
  font: inherit;
  background: none;
  cursor: pointer;
  width: 100%;
}
.receipt-notes { display: grid; gap: 2px; }
.receipt-note {
  display: block;
  padding: 1px 5px;
  line-height: 1.45;
  border-radius: 4px;
  font-variant-numeric: tabular-nums;
  color: var(--positive, #146663);
  border: 1px solid color-mix(in srgb, currentColor 24%, transparent);
  background: color-mix(in srgb, currentColor 6%, transparent);
}
.receipt-backfill { color: var(--caution, #90520b); }
.receipt-refunds { color: var(--subtle, #64508f); }
.receipt-review { color: var(--bad, #b03740); }
.receipt-notes:hover .receipt-note { border-color: currentColor; }
.dept-note {
  display: block;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  cursor: pointer;
  color: #303133;
  padding: 0 4px;
  border-radius: 4px;
}
.dept-note:hover { background: var(--raised, #f4f6f8); }
.dept-note.is-empty { color: #c0c4cc; }
.dept-note.is-normal { color: var(--el-text-color-regular); }

/* 汇总卡空状态（2026-10-26） */
/* 数据陈旧提示里的原因一行（2026-11-12） */
.fresh-reason { color: #cf1322; }
/* 行数过多时收起的提示（2026-11-04） */
.too-many-tip {
  text-align: center;
  padding: 14px 0 12px;
  font-size: 13px;
  color: #909399;
}
.empty-sum { text-align: center; padding: 26px 0 22px; }
.empty-sum-title { font-size: 15px; font-weight: 600; color: #303133; }
.empty-sum-tip { margin-top: 8px; font-size: 13px; color: #606266; }
.empty-sum-hint { margin-top: 6px; font-size: 12px; color: #909399; }
/* 明细表尾合计：加粗 + 深色，跟矩阵表的表尾一致（表尾是「数据」不是「注释」，所以不删） */
.pay-detail :deep(.el-table__footer .cell) { font-weight: 700; color: #303133; }
/* ---------- 业务员 × 账龄段 矩阵表 ---------- */
/* 等宽数字，保证各行金额小数点对齐，扫一眼就能比大小 */
.matrix-heading { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.block-card.matrix-card { margin-top: 9px; }
.matrix-card :deep(.el-card__header) { padding: 9px 16px; }
.matrix-card :deep(.el-card__body) { padding: 8px 16px 12px; }
.matrix-heading .card-title { display: inline; margin: 0; font-size: 17px; line-height: 1.3; }
.matrix-scroll { overflow-x: auto; border-radius: 7px; border: 1px solid #dce5e9; }
.home.is-report-capture .matrix-scroll { overflow: visible; }
.home.is-report-capture .matrix th:first-child { position: static; }
.matrix { width: 100%; min-width: 900px; table-layout: fixed; border-spacing: 0; font-size: 13px; font-variant-numeric: tabular-nums; color: #263f4d; }
.matrix th, .matrix td { padding: 9px 10px; border-bottom: 1px solid #e4ecef; text-align: center; white-space: nowrap; }
.matrix thead th { background: #eaf2f4; font-weight: 650; }
.matrix-owner { width: 15%; }
.matrix-bucket { width: 12.6%; }
.matrix-count-col { width: 7%; }
.matrix th:nth-child(n+3), .matrix td:nth-child(n+3) { border-inline-start: 1px solid #e4ecef; padding-inline: 7px; }
.matrix th:first-child, .matrix :is(th, td):nth-child(2) { text-align: left; overflow: hidden; text-overflow: ellipsis; }
.matrix th:first-child { position: sticky; left: 0; background: #fff; }
.matrix thead th:first-child { background: #eaf2f4; }
.matrix tbody tr:hover > * { background: #f2f8f8; }
.matrix-grand-total { margin-inline-start: 8px; color: #146663; }
.matrix tfoot td:nth-child(2) { text-align: center; }
.matrix .is-zero { color: #748892; font-weight: 400; }
.matrix tfoot tr > * { background: #eaf2f4 !important; font-weight: 700; border-bottom: 0; }
.matrix .matrix-empty { padding: 20px; text-align: center; color: #526875; }
.empty-tip { margin-top: 12px; font-size: 13px; color: #909399; line-height: 2; }
.empty-tip code { background: #f5f7fa; padding: 2px 8px; border-radius: 4px; font-family: Consolas, Monaco, monospace; }

/* 数据日期标签脉冲效果 */
.snapshot-tag {
  animation: pulse 2s infinite;
}
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.7; }
}

/* 移动端适配 */
@media (max-width: 768px) {
  .home { padding: 10px; }
  /* 头部字号/间距/按钮换行由 PageHeader 组件自己处理 */

  .stat-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .stat-item { padding: 10px; }
  .stat-item:nth-child(2) { border-inline-end: 0; }
  .stat-item:nth-child(n+3) { border-top: 1px solid #e3ebee; }
  .delta-note { padding-inline: 10px; }

  .block-card { margin-top: 12px; }
  .card-title { font-size: 14px; }
  .card-hint { display: none; }

  :deep(.el-table) { font-size: 11px; }
  :deep(.el-table th),
  :deep(.el-table td) { padding: 6px 4px !important; }
  .pay-detail :deep(.el-table__cell) { padding: 4px 0 !important; }
}
</style>
