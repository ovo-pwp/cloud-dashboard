<template>
  <div class="home" v-loading="loading" ref="homeEl">
    <PageHeader :title="`${summary.bizLabel || biz.label} 概览`">
      <template #meta>
        <!-- 数据日期放在标题旁边并做成标签：原来在最右边是一行 13px 浅灰小字，很容易看漏 -->
        <el-tag v-if="summary.snapshotDate" class="snapshot-tag" type="info" effect="plain">
          数据日期 {{ summary.snapshotDate }}
        </el-tag>
      </template>
      <!-- 导出看板图片：整页 PNG，是发给领导的交付物 -->
      <el-button
        class="no-export"
        type="primary"
        plain
        size="small"
        :loading="exporting"
        :disabled="loading"
        @click="exportImage"
      >
        导出看板图片
      </el-button>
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
          <span v-if="summary.warnAgingCount > 0">
            <b>{{ summary.warnAgingCount }}</b> 行账龄分档与总额不符，已在明细分页中标记
          </span>
          <!-- 2026-11-03：源表日期为空是另一种问题，账龄只能按最长档兜底，
               不能说成「分档与总额不符」（文案误导，用户会以为数字错了）。 -->
          <span v-if="summary.warnDateCount > 0">
            <b>{{ summary.warnDateCount }}</b> 行源表日期为空（账龄已按最长档暂记），已在明细分页中标记
          </span>
        </div>
      </el-alert>

      <!-- 核心指标 -->
      <el-row :gutter="20" class="stat-row">
        <el-col :xs="24" :sm="12" :lg="6">
          <el-card shadow="hover" class="stat-card">
            <div class="stat-label">总额</div>
            <div class="stat-value danger">{{ num(summary.total) }}</div>
            <div class="stat-unit">元</div>
            <!-- 较上期：拿不到上期就整块不渲染（不显示 0.0%，那会被读成「没变化」） -->
            <div v-if="deltas.total" class="stat-delta" :class="deltas.total.cls">
              {{ deltas.total.text }}
              <span v-if="deltas.total.pct" class="delta-pct">({{ deltas.total.pct }})</span>
              <span class="delta-base">{{ prevLabel }}</span>
            </div>
          </el-card>
        </el-col>

        <el-col :xs="24" :sm="12" :lg="6">
          <el-card shadow="hover" class="stat-card">
            <div class="stat-label">3个月以上</div>
            <div class="stat-value warning">{{ num(summary.over3m) }}</div>
            <div class="stat-unit">占比 {{ (summary.over3mRatio * 100).toFixed(1) }}%</div>
            <div v-if="deltas.over3m" class="stat-delta" :class="deltas.over3m.cls">
              {{ deltas.over3m.text }}
              <span v-if="deltas.over3m.pct" class="delta-pct">({{ deltas.over3m.pct }})</span>
              <span class="delta-base">{{ prevLabel }}</span>
            </div>
          </el-card>
        </el-col>

        <el-col :xs="24" :sm="12" :lg="6">
          <el-card shadow="hover" class="stat-card">
            <div class="stat-label">单据数</div>
            <div class="stat-value primary">{{ summary.invoiceCount }}</div>
            <div class="stat-unit">{{ summary.customerCount }} 个客户</div>
            <!-- 单据数用中性色：单数变多不等于坏事 -->
            <div v-if="deltas.invoiceCount" class="stat-delta is-neutral">
              {{ deltas.invoiceCount.text }}
              <span class="delta-base">{{ prevLabel }}</span>
            </div>
          </el-card>
        </el-col>

        <el-col :xs="24" :sm="12" :lg="6">
          <el-card shadow="hover" class="stat-card">
            <!-- 2026-12-03 使用者「这里改成7个」：矩阵按部门汇总，卡片也跟着按部门计数，
                 否则「10 个业务员」与 7 行部门表对不上 -->
            <div class="stat-label">涉及部门</div>
            <div class="stat-value">{{ summary.deptCount }}</div>
            <div class="stat-unit">个</div>
            <div v-if="deltas.deptCount" class="stat-delta is-neutral">
              {{ deltas.deptCount.text }}
              <span class="delta-base">{{ prevLabel }}</span>
            </div>
          </el-card>
        </el-col>
      </el-row>

      <!--
        对比基准说明条。
        为什么要写这一行：同步不是每天都跑（实测 09-24 之后直接跳到 09-28），
        所以「上期」有时是昨天、有时是四五天前。不写明天数，看的人会默认以为是「昨天」，
        从而误判涨跌金额的严重程度 —— 「一天涨 7.5 万」和「五天涨 7.5 万」完全是两回事。
      -->
      <!-- no-export（2026-10-14 使用者「注释也不要了」）：这段对比基准说明只在屏幕上看，
           导出的图里不要 —— 领导看的图不该带这些过程性注释。 -->
      <div v-if="summary.prev" class="delta-note no-export">
        <span class="delta-note-icon">↕</span>
        <span>对比基准 <b>{{ summary.prev.snapshotDate }}</b></span>
        <span v-if="prevGapDays !== null" class="delta-note-gap">
          距本批 {{ prevGapDays }} 天
        </span>
        <!-- 四项全持平 → 基本可以确定本批与上批是同一份数据 -->
        <span v-if="prevIdentical" class="delta-note-same">
          本批与上批四个指标完全相同，源表可能尚未更新
        </span>
        <span v-else class="delta-note-muted">
          {{ prevGapDays === 1 ? '即上一批数据' : '期间没有同步记录，涨跌为此期间的累计变化' }}
        </span>
      </div>

      <!--
        账龄结构卡已删除（2026-10-13 使用者：「这个账龄结构可以删掉了」「作用不大」）。
        删掉的理由：5 档金额 = 下面「业务员 × 账龄段」矩阵的合计行 = 顶部「总额」卡片拆分，
        静态数字重复三遍；10-12 加过「较上期」想救一下，但源表没更新时 5 档全是「持平」，仍无信息量。
        配套删掉的还有：agingList / agingPrev / agingRows / agingDeltas / agingPrevDate、
        agingPercent / agingOrder / agingColor、loadAll 里的 getAgingSummary 请求、以及 .aging-* 样式。
        ⚠️ 后端 `/api/aging-summary` 保留（别的页面/脚本可能在用，删了怕连累）。
      -->

      <!-- 业务员 × 账龄段：一张矩阵表，跟发领导的 Excel 汇总同构 -->
      <el-card shadow="never" class="block-card">
        <template #header>
          <span class="card-title">部门 × 业务员 × 账龄段</span>
          <span class="card-hint">按合计倒序 · 同一行看一个部门的全部账龄</span>
        </template>
        <el-table
          :data="matrixRows"
          border
          class="matrix"
          :header-cell-style="{ background: '#2c3e50', color: '#fff' }"
          :cell-style="{ padding: '8px 0' }"
          show-summary
          :summary-method="matrixSummary"
        >
          <!-- 2026-10-24 使用者要求：「一个部门一个对应业务员」两列都显示。
               原来是「业务员 + 部门 tag」挤在一列里，现在拆成独立的「部门」「业务员」两列。
               数据来源：department = 源表「销售战队」，salesperson = 源表「客户经理」（人名）。
               ⚠️ 2026-10-24 15:02 曾按使用者要求隐藏已开票未回款线的业务员列（当时该线源表业务员填报不准）；
                  16:30 使用者又说「这里的也添加业务员」⇒ 恢复两列。现在每条线的数据都已按
                  「客户经理→销售战队」归一，业务员列显示该部门金额最大的那位。 -->
          <el-table-column prop="dept" label="部门" min-width="130">
            <template #default="{ row }">
              <span class="mx-name">{{ row.dept || '—' }}</span>
            </template>
          </el-table-column>
          <el-table-column prop="name" label="业务员" min-width="120">
            <template #default="{ row }">
              <span class="mx-name">{{ row.name }}</span>
            </template>
          </el-table-column>
          <el-table-column
            v-for="col in AGING_COLUMNS"
            :key="col.field"
            :prop="col.field"
            :label="col.label"
            min-width="128"
            align="right"
          >
            <template #default="{ row }">
              <span class="mx-amt" :class="{ 'is-zero': !row[col.field] }">{{ num(row[col.field]) }}</span>
            </template>
          </el-table-column>
          <el-table-column prop="total" label="合计" min-width="150" align="right">
            <template #default="{ row }">
              <span class="mx-total">{{ num(row.total) }}</span>
            </template>
          </el-table-column>
          <el-table-column prop="docCount" label="单数" width="82" align="right">
            <template #default="{ row }">
              <span class="mx-doc">{{ row.docCount }}</span>
            </template>
          </el-table-column>
        </el-table>
      </el-card>

      <!--
        2026-10-17 使用者：「这个就归类到一起吧」——「当日新增明细」不再逐条列单据，
        改为 `sumCards` 的「当日新增 · 按部门 / 客户」（部门 | 客户 | 张数 | 金额），与回款卡同族。
        （2026-10-24 使用者「开票跟回款都按照销售战队」⇒ 分组维度由业务员改成销售战队。）
        （新增恒「当月」档 ⇒ 不加账龄列；账龄列只给「流出」类卡片：当日回款 / 当日已开票。）
      -->

      <!--
        汇总卡（2026-10-15）：业务员 | 客户 | 张数 | 金额（元）。
        使用者：「回款也是按照业务员来展现」「不是很理想按业务员来，次要是按照客户来」
        ⇒ 汇总键 = 业务员(主) + 客户(次)，平铺；未回款线出「当日回款」，未开票线出「当日新增的未开票」。
        🔴 **四块全部走汇总**：未回款线 = 当日新增 + 当日回款；未开票线 = 当日新增的未开票 + 当日已开票（2026-10-17 起逐条明细已取消）。
        🔴 进导出图（不挂 no-export）；表头深藏蓝 #2c3e50 + 白字；金额右对齐 + 千分位 + 2 位小数。
        🔴 **回款卡带「账龄」列**（2026-10-16 使用者「回款的是哪一个账龄的也写上去吧」）：同一客户可能跨多档，故汇总键含账龄；未开票新增恒为「当月」档，不带该列。
      -->
      <!-- 2026-10-26 空状态：以前这两张卡没数据就整块不渲染，页面一片空白，
           使用者会怀疑「是不是漏算了」（10-24 就发生过一次：当天确实没回款）。
           现在明确告诉「今天没有变动」+ 怎么才会更新。 -->
      <el-card v-if="!sumCards.length && !loading && summary.hasData" shadow="never" class="block-card empty-sum">
        <div class="empty-sum-title">今日暂无变动</div>
        <div class="empty-sum-tip">
          {{
            current === 'billed_unpaid'
              ? '本批与上一批相比：没有新增的未回款单，也没有回款记录。'
              : '本批与上一批相比：没有新增的已发货未开票单，也没有新开的票。'
          }}
        </div>
        <div class="empty-sum-hint">
          如果源表刚录入，等下一轮自动同步（整点）即可；也可让管理员手动触发同步。
        </div>
      </el-card>

      <el-card v-for="c in sumCards" :key="c.key" shadow="never" class="block-card">
        <template #header>
          <span class="card-title">{{ c.title }}</span>
          <!-- 2026-11-04 使用者「开票多的就不展示了」：行数太多时收起整张表，只留条数+金额 -->
          <span v-if="c.tooMany" class="card-hint">
            {{ c.count }} 条 · 合计 {{ num(c.amt) }}
          </span>
        </template>
        <!-- 行数过多：不再渲染明细表（概览页被拉得很长、导出图也跟着变竖条）。
             完整明细在「每日发货·回款」页（发货块里有「已开票」分组），不会丢。 -->
        <div v-if="c.tooMany" class="too-many-tip">
          明细 {{ c.count }} 行已收起
          <el-button link type="primary" size="small" @click="goInvoiceDaily">去「每日发货·回款」页查看</el-button>
        </div>
        <el-table
          v-else
          :data="c.rows"
          border
          class="pay-detail"
          :header-cell-style="{ background: '#2c3e50', color: '#fff' }"
          :cell-style="{ padding: '8px 0' }"
          :span-method="(p) => payNoteSpan(p, c.rows)"
          show-summary
          :summary-method="summaryByProp"
        >
          <!-- 2026-10-24 使用者「开票跟回款都按照销售战队」⇒ 这里是部门（值来自 department） -->
          <el-table-column prop="salesperson" label="部门" min-width="120" />
          <el-table-column prop="customer_name" label="客户" min-width="260" show-overflow-tooltip />
          <el-table-column v-if="c.withAging" prop="aging_category" label="账龄" width="150" show-overflow-tooltip />
          <el-table-column prop="count" label="张数" width="100" align="right" />
          <el-table-column prop="amt" label="金额（元）" min-width="150" align="right">
            <template #default="{ row }"><span class="mx-amt">{{ num(row.amt) }}</span></template>
          </el-table-column>
          <!-- 2026-10-26 逐行备注：标「这笔是补单 / 红冲 / 正常回款」等。
               键 = 卡片 + 部门 + 客户，存 ledger_note；**进导出图**（18:16 使用者要求）。
               18:20 使用者「当日新的跟当日已开票（不要备注）」⇒ 只有已开票未回款线显示，
               未开票线的两张卡（当日新增的未开票 / 当日已开票）不显示。 -->
          <el-table-column v-if="current === 'billed_unpaid'" label="备注" min-width="160">
            <template #default="{ row }">
              <el-input
                v-if="editingLedgerKey === ledgerKey(c.key, row.salesperson, row.customer_name)"
                v-model="ledgerNoteInput"
                size="small"
                placeholder="如：补录10/10回款 / 红冲"
                @keyup.enter="saveLedgerNote(ledgerKey(c.key, row.salesperson, row.customer_name), { cardKey: c.key, department: row.salesperson, customer: row.customer_name })"
                @blur="saveLedgerNote(ledgerKey(c.key, row.salesperson, row.customer_name), { cardKey: c.key, department: row.salesperson, customer: row.customer_name })"
                @keyup.esc="cancelLedgerEdit"
              />
              <span
                v-else
                class="dept-note"
                :class="{
                  'is-empty': !ledgerNotes[ledgerKey(c.key, row.salesperson, row.customer_name)],
                  'is-normal': noteLevel(ledgerNotes[ledgerKey(c.key, row.salesperson, row.customer_name)]) === 'normal',
                  'is-backfill': noteLevel(ledgerNotes[ledgerKey(c.key, row.salesperson, row.customer_name)]) === 'backfill',
                  'is-bad': noteLevel(ledgerNotes[ledgerKey(c.key, row.salesperson, row.customer_name)]) === 'bad',
                }"
                :title="ledgerNotes[ledgerKey(c.key, row.salesperson, row.customer_name)] || '点击填写'"
                @click="startLedgerEdit(ledgerKey(c.key, row.salesperson, row.customer_name))"
              >
                {{ ledgerNotes[ledgerKey(c.key, row.salesperson, row.customer_name)] || '点击填写' }}
              </span>
            </template>
          </el-table-column>
        </el-table>
      </el-card>
    </template>

    <!-- 2026-10-14：「本期变动」整块移到「每日发货·回款」独立页，概览页不再放（导出图因此变横版）。
         那块是同一个组件、明细最长得 115 行，摆在概览页只会把导出的图拉成竖条。 -->
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { toPng } from 'html-to-image'
import { captureWithFullWidth } from '@/utils/exportSize'
import { storeToRefs } from 'pinia'
import { useBizStore } from '@/stores/biz'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { getSummary, getAgingBySalesperson, getLineDelta, getLedgerNotes, updateLedgerNote, getFreshness } from '@/api'
import PageHeader from '@/components/PageHeader.vue'

const biz = useBizStore()
const router = useRouter()
const { current } = storeToRefs(biz)

const loading = ref(false)
const exporting = ref(false)
const homeEl = ref(null)
const salespersonList = ref([])

/**
 * `/home` 底部两张明细表的数据（2026-10-14：先加「当日回款明细」，随后使用者「新增的也加上」）。
 *
 * 🔴 **只做未回款线**（已开票未回款 tab）—— 未开票线对应的是「当日已开票 / 当日新增的已发货未开票」，
 *    使用者明确说「开票的先不要」，所以未开票页签下两张表都不渲染（`v-if="deltaDetail"`）。
 * 🔴 数据都是**推算值**：源表是「还没回款」的快照，单子结清后会消失；
 *    `removed` = 上一批有、这一批没有的单（+ 金额变小的部分）；`added` = 上一批没有的新单。
 *    两者都是**全量口径（含当月）**，与 /trend 的「当日回款 / 当日新增」同源同口径。
 * 🔴 `added` 只取**真新增**（账龄「当月」档）；补录（老单补登记）不混进来 ——
 *    使用者 10-14 明确「不要上一次表里面摸鱼出现的就爆出来」（后端已拆成 `backfilled`）。
 * 一次请求就能拿到两组，别拉两次。
 */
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
//   （例：销售五部 既有刘晓欣 172 万、又有农立珍 3071 元，后者是代开票挂在别人名下）。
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
        mainTotal: -1,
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

// 合计行：逐列求和（round2 已在上方统一定义）
function matrixSummary({ columns }) {
  return columns.map((col) => {
    // 按 property 判断，不依赖列顺序（业务员列在已开票未回款线是不渲染的）
    if (col.property === 'dept') return '合计'
    if (col.property === 'name') return ''
    // 备注列（无 property）不参与求和，合计行留空
    if (!col.property) return ''
    const p = col.property
    const sum = matrixRows.value.reduce((a, r) => a + Number(r[p] || 0), 0)
    return p === 'docCount' ? String(sum) : num(round2(sum))
  })
}

// 2026-10-17：「当日新增明细」不再逐条列（使用者「这个就归类到一起吧」）⇒ 改走 sumCards 的汇总卡。
// 原来配套的 detailGroups / detailSummary 已一并删除。

/** 账龄老→新排名（源表文本同档多种写法，用包含判断；与全站「账龄老→新」一致） */
function agingRank(cat) {
  const s = String(cat || '')
  if (/以上/.test(s)) return 0
  if (/3个月|三个月/.test(s)) return 1
  if (/2个月|两个月/.test(s)) return 2
  if (/1个月|一个月/.test(s)) return 3
  if (/当月/.test(s)) return 4
  return 9
}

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
    const k = JSON.stringify(withAging ? [sp, cu, ag] : [sp, cu])
    const cur = map.get(k) || { salesperson: sp, customer_name: cu, aging_category: ag, count: 0, amt: 0 }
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

/**
 * 底部「业务员 | 客户 | 张数 | 金额」汇总卡片（2026-10-15 使用者：「回款也是按照业务员来展现」
 * 「不是很理想按业务员来，次要是按照客户来」）。
 *   · 未回款线 ⇒ 当日新增（真新增，当月档） + 当日回款（源表里消失 / 金额变小的单）
 *   · 未开票线 ⇒ 当日新增的未开票（真新增，当月档） + **当日已开票**（开票转去未回款线，2026-10-17 加）
 * 2026-10-17 起：**四块全部走汇总**，逐条「当日新增明细」已取消（使用者「这个就归类到一起吧」）。
 */
const sumCards = computed(() => {
  if (current.value === 'billed_unpaid') {
    // 当日新增（真新增，恒当月档 ⇒ 不带账龄） + 当日回款（可能跨档 ⇒ 带账龄）
    const addRows = bySpCustomer(deltaDetail.value?.added)
    const payRows = bySpCustomer(deltaDetail.value?.removed, { withAging: true })
    const cards = []
    if (addRows.length) cards.push({ key: 'pay-add', title: '当日新增 · 按部门 / 客户', rows: addRows, withAging: false })
    if (payRows.length) cards.push({ key: 'pay', title: '当日回款 · 按部门 / 客户', rows: payRows, withAging: true })
    return cards
  }
  if (current.value === 'shipped_uninvoiced') {
    // 当日新增的未开票：恒为「当月」档 ⇒ 不带账龄列
    const addRows = bySpCustomer(uninvoicedAdded.value)
    // 当日已开票：这一批离开未开票的单（开票转去未回款线），可能跨多档 ⇒ 带账龄列
    const invRows = bySpCustomer(uninvoicedRemoved.value, { withAging: true })
    const cards = []
    if (addRows.length) cards.push({ key: 'uninv-add', title: '当日新增的未开票 · 按部门 / 客户', rows: addRows, withAging: false })
    if (invRows.length) {
      // 2026-11-04 使用者「开票多的就不展示了」：开票明细动辄几十行，
      // 把概览页拉得很长、导出图也变成竖条 ⇒ 超过阈值就只留条数+金额，
      // 完整明细去「每日发货·回款」页（发货块里有「已开票」分组）。
      if (invRows.length > MAX_SUM_ROWS) {
        const amt = invRows.reduce((a, r) => a + Number(r.amt || 0), 0)
        const cnt = invRows.reduce((a, r) => a + Number(r.count || 0), 0)
        cards.push({
          key: 'uninv-inv', title: '当日已开票 · 按部门 / 客户',
          rows: [], withAging: true, tooMany: true, count: cnt, amt: round2(amt),
        })
      } else {
        cards.push({ key: 'uninv-inv', title: '当日已开票 · 按部门 / 客户', rows: invRows, withAging: true })
      }
    }
    return cards
  }
  return []
})

/** 汇总卡行数上限：超过就不渲染明细表（2026-11-04 使用者「开票多的就不展示了」） */
const MAX_SUM_ROWS = 12

function goInvoiceDaily() {
  router.push('/invoice-daily')
}

/** 汇总卡表尾合计：业务员列写「合计」，张数 / 金额 按列求和（用 col.property，不按列序猜） */
function summaryByProp({ columns, data }) {
  const rows = data || []
  const count = rows.reduce((a, r) => a + Number(r.count || 0), 0)
  const amt = rows.reduce((a, r) => a + Number(r.amt || 0), 0)
  return columns.map((col, i) => {
    if (i === 0) return '合计'
    if (col.property === 'count') return String(count)
    if (col.property === 'amt') return num(round2(amt))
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

/** 对比说明文案：「较 2026-09-28（1 天前）」 */
const prevLabel = computed(() => {
  const p = summary.prev
  if (!p) return ''
  return `较 ${p.snapshotDate}`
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

/**
 * 四个指标全部持平 → 几乎可以断定本批与上批是同一份数据（源表还没更新）。
 *
 * 为什么值得单独提示：早上同步时源表常常还没出当天数据，这时看板 4 张卡全是「持平」，
 * 看的人第一反应是「系统是不是坏了 / 同步是不是没跑」。
 * 直接说明「源表尚未更新」能省掉一轮排查。
 * （判定用四项全等，而不是只看总额 —— 单看一个指标可能恰好抵消。）
 */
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
  if (!silent) loading.value = true
  try {
    const [s, bysp] = await Promise.all([
      getSummary(current.value),
      getAgingBySalesperson(current.value),
    ])
    // 先清 prev 再合并：切业务类型时若新数据没有 prev（该线只有一个批次），
    // Object.assign 不会删掉旧键，卡片上会残留**上一条业务线**的对比数字。
    // 这类「看起来正常但其实串味」的假数据最难发现，所以显式清掉。
    summary.prev = null
    Object.assign(summary, s)
    // 后端可能返回 prev: undefined（老版本接口），统一归一成 null
    if (!summary.prev) summary.prev = null
    salespersonList.value = bysp.records || []
    // 汇总卡逐行备注（与主体数据并行，失败不影响看板）
    loadLedgerNotes()
    // 数据新鲜度（凭证失效/抓取失败时页面顶部提示）
    loadFreshness()

    // 「当日新增 / 回款明细」：只未回款线拉一次（复用 line-delta，不是新增后端负担）。
    // 切到未开票线时显式置 null ⇒ 两张表都不渲染（使用者 10-14：「开票的先不要」）。
    // 单独 try：这块挂了不该把上面四张卡一起拖黑。
    deltaDetail.value = null
    uninvoicedAdded.value = null
    uninvoicedRemoved.value = null
    if (current.value === 'billed_unpaid') {
      try {
        const d = await getLineDelta('billed_unpaid')
        deltaDetail.value = {
          added: d?.added || [],       // 真新增（账龄「当月」档），补录不含
          removed: d?.removed || [],   // 回款
          prevDate: d?.prevDate || '',
        }
      } catch (e) {
        console.error('[Home] 当日明细加载失败:', e)
      }
    } else if (current.value === 'shipped_uninvoiced') {
      // 未开票线：只取真新增，用于按业务员汇总（不列单条）；单独 try，挂了不拖累上面四张卡
      try {
        const d = await getLineDelta('shipped_uninvoiced')
        uninvoicedAdded.value = d?.added || []
        uninvoicedRemoved.value = d?.removed || []
      } catch (e) {
        console.error('[Home] 未开票当日新增加载失败:', e)
      }
    }
  } catch (err) {
    console.error('[Home] 加载失败:', err)
  } finally {
    if (!silent) loading.value = false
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

const ledgerKey = (cardKey, dept, customer) => `${cardKey}|${dept || ''}|${customer || ''}`

async function loadLedgerNotes() {
  if (editingLedgerKey.value) return
  try {
    const r = await getLedgerNotes(current.value)
    ledgerNotes.value = r.notes || {}
  } catch {
    ledgerNotes.value = {}
  }
}

function startLedgerEdit(k) {
  editingLedgerKey.value = k
  ledgerNoteInput.value = ledgerNotes.value[k] || ''
}

async function saveLedgerNote(k, meta) {
  if (editingLedgerKey.value !== k) return
  const text = ledgerNoteInput.value
  editingLedgerKey.value = null
  try {
    await updateLedgerNote({ bizType: current.value, ...meta, note: text })
    const next = { ...ledgerNotes.value }
    if (text.trim()) next[k] = text
    else delete next[k]
    ledgerNotes.value = next
  } catch {
    ElMessage.error('备注保存失败')
  }
}

function cancelLedgerEdit() {
  editingLedgerKey.value = null
}

// 数据新鲜度（2026-11-12）：超过 3 小时没成功同步就红字提示
const freshness = ref(null)
async function loadFreshness() {
  try {
    freshness.value = await getFreshness()
  } catch {
    freshness.value = null
  }
}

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

/**
 * 备注分三档（2026-10-30 使用者「补录的也区分开来」）：
 *   normal   正常回款  → 灰
 *   backfill 补录 / 部分回款 → 橙
 *   bad      源表删行 / 无回款记录 / 日期异常 → 红
 * 之前只做了「正常 vs 异常」两档，补录和删行同色，使用者要求分开。
 */
function noteLevel(note) {
  const s = String(note || '')
  if (!s) return ''
  if (/删行|无回款|异常|作废/.test(s)) return 'bad'
  if (/补录|只回|差 /.test(s)) return 'backfill'
  return 'normal'
}

/**
 * 备注列纵向合并（2026-11-23 使用者圈出截图「这里重复了，就不用写这么一大推了」）。
 *
 * 备注的键是「卡片 + 部门 + 客户」（一个客户一份说明），但回款卡按**账龄**拆行 ⇒
 * 同一客户 3 个账龄行会把同一句备注抄 3 遍，单元格被撑高好几行，看着像出了错。
 * 这里按「部门 + 客户」把备注格纵向合并：只在第一行渲染一次，其余行 rowspan=0。
 * 其它列不合并（账龄/张数/金额是逐行的真实数据，合了反而看不出来）。
 * ⚠️ 依赖 `bySpCustomer` 的排序：同一客户的行必须相邻，否则合并不成（会在中间断开，
 *    不会串到别人身上，但备注会重复）。改排序逻辑时别忘了这里。
 */
function payNoteSpan({ row, column, rowIndex }, rows) {
  if (column.label !== '备注') return
  const keyOf = (r) => `${r?.salesperson || ''}\u0000${r?.customer_name || ''}`
  const key = keyOf(row)
  if (rowIndex > 0 && keyOf(rows[rowIndex - 1]) === key) return { rowspan: 0, colspan: 0 }
  let span = 1
  while (rowIndex + span < rows.length && keyOf(rows[rowIndex + span]) === key) span++
  return { rowspan: span, colspan: 1 }
}

// 部门备注（矩阵用）— 2026-10-26 17:52 使用者澄清「不是总表」，矩阵不再显示，逻辑保留备用
const deptNotes = ref({})

watch(current, () => {
  // 🔴 切业务类型**立刻**清掉两张当日明细表，不能等 loadAll 里那串请求回来才清 ——
  //    否则切到未开票线之后有几秒钟还挂着**上一条线**的单（串味）。
  //    与卡片上 `summary.prev = null` 是同一个道理：看着正常、其实是别的线的数据，最难发现。
  deltaDetail.value = null
  uninvoicedAdded.value = null
  uninvoicedRemoved.value = null
  // 备注也按业务线各存一份
  ledgerNotes.value = {}
  deptNotes.value = {}
  loadAll()
})
onMounted(loadAll)
useAutoRefresh(loadAll)

// ------------------------------------------------------------
// 导出看板图片：把 Home 根节点渲染成 PNG 下载
// ------------------------------------------------------------
async function exportImage() {
  if (!homeEl.value) return
  exporting.value = true
  try {
    const el = homeEl.value
    // 导出：captureWithFullWidth 会先把元素临时撑到「根+全部后代」所需的最大宽度再截，
    // 保证表格不横向滚动、右边不会被裁（笔记本上「合计」列曾只剩半截）。详见 utils/exportSize.js
    const dataUrl = await captureWithFullWidth(
      el,
      toPng,
      {
        backgroundColor: '#ffffff',
        cacheBust: true,
        // 导出时排除「导出看板图片」按钮本身：上报图片里不该出现这个按钮
        filter: (node) =>
          !(node instanceof Element && node.classList && node.classList.contains('no-export')),
      },
      { minWidth: 1200, minHeight: 800 }
    )
    const name = `看板_${summary.bizLabel || biz.label}_${summary.snapshotDate || new Date().toISOString().slice(0, 10)}.png`
    const a = document.createElement('a')
    a.href = dataUrl
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
  } catch (err) {
    console.error('[导出看板图片] 失败:', err)
    ElMessage.error('导出图片失败，请重试')
  } finally {
    exporting.value = false
  }
}
</script>

<style scoped>
.home { padding: 4px; }
/* 头部已交给 PageHeader 组件统一（标题字号、日期标签、右侧导出按钮位置） */
.warn-alert { margin-bottom: 18px; }
.warn-body { font-size: 13px; line-height: 1.9; }
.stat-row { row-gap: 20px; }
.stat-card {
  border-radius: 8px;
  transition: all 0.3s ease;
}
.stat-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
}
.stat-label { font-size: 14px; color: #909399; margin-bottom: 12px; }
.stat-value {
  font-size: 26px;
  font-weight: 700;
  color: #303133;
  line-height: 1.2;
  transition: color 0.3s ease;
}
.stat-value.primary { color: #409eff; }
.stat-value.warning { color: #e6a23c; }
.stat-value.danger  { color: #f56c6c; }
.stat-unit { font-size: 12px; color: #c0c4cc; margin-top: 6px; }

/* ====== 较上期涨跌 ======
   金额语义色沿用全站约定：涨红 / 跌绿（应收款减少是好事）。
   单据数与业务员数用中性灰 —— 单数变多不代表坏事，套红绿会误导。 */
.stat-delta {
  margin-top: 8px;
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px;
  animation: fadeIn 0.5s ease-out;
}
@keyframes fadeIn {
  from { opacity: 0; transform: translateY(-5px); }
  to { opacity: 1; transform: translateY(0); }
}
.stat-delta.is-up   { color: #f56c6c; }
.stat-delta.is-down { color: #67c23a; }
.stat-delta.is-flat { color: #909399; }
.stat-delta.is-neutral { color: #909399; }
.delta-pct { font-size: 12px; font-weight: 500; opacity: 0.85; }
/* 「较 2026-09-28」与前面的数字拉开距离，否则会挤成「(+1.5%)较 2026-09-28」 */
.delta-base { font-size: 12px; font-weight: 400; color: #c0c4cc; margin-left: 8px; }

/* 对比基准说明条 */
.delta-note {
  margin-top: 12px;
  padding: 8px 12px;
  background: #f4f6f9;
  border-radius: 6px;
  font-size: 12px;
  color: #606266;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  animation: slideIn 0.4s ease-out;
}
@keyframes slideIn {
  from { opacity: 0; transform: translateX(-10px); }
  to { opacity: 1; transform: translateX(0); }
}
.delta-note-icon { color: #909399; font-weight: 700; }
.delta-note-gap { color: #909399; }
.delta-note-muted { color: #c0c4cc; margin-left: 6px; }
/* 四项全持平时的提示：用橙色，比灰字更醒目 —— 这条是「为什么没变化」的答案 */
.delta-note-same { color: #e6a23c; margin-left: 6px; }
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

/* 部门备注单元格（2026-10-26） */
.dept-note {
  display: block;
  min-height: 22px;
  line-height: 22px;
  cursor: pointer;
  color: #303133;
  padding: 0 4px;
  border-radius: 4px;
}
.dept-note:hover { background: #f4f6f8; }
.dept-note.is-empty { color: #c0c4cc; }
/* 备注三档 —— 2026-10-30（正常/补录/删行 各一色，配合浅底色，扫一眼就能看出哪行要追） */
.dept-note.is-normal { color: #909399; }
.dept-note.is-backfill {
  color: #d48806;
  background: #fffbe6;
  border: 1px solid #ffe58f;
}
.dept-note.is-bad {
  color: #cf1322;
  background: #fff1f0;
  border: 1px solid #ffa39e;
}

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
.matrix :deep(.el-table__footer .cell) { font-weight: 700; color: #303133; }
.mx-name { font-weight: 600; color: #303133; }
.mx-dept { margin-left: 6px; }
.mx-amt {
  font-variant-numeric: tabular-nums;
  color: #606266;
  transition: color 0.2s ease;
}
.mx-amt:hover { color: #409eff; }
.mx-amt.is-zero { color: #c0c4cc; }
.mx-total {
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  color: #f56c6c;
}
.mx-doc { font-variant-numeric: tabular-nums; color: #909399; }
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

  .stat-row { row-gap: 12px; }
  .stat-card { padding: 14px 12px; }
  .stat-label { font-size: 12px; }
  /* 金额字号随屏宽自适应（16~22px），极端窄屏也完整显示不截断；
     overflow-wrap 兜底，防止任何情况下数字被卡片裁掉 */
  .stat-value { font-size: clamp(16px, 6.5vw, 22px); overflow-wrap: anywhere; }
  .stat-unit { font-size: 11px; }
  .stat-delta { font-size: 12px; }
  .delta-base { display: none; }   /* 窄屏放不下，基准日期已在下方说明条里 */
  .delta-note { font-size: 11px; }
  .delta-note-muted { display: none; }

  .block-card { margin-top: 12px; }
  .card-title { font-size: 14px; }
  .card-hint { display: none; }

  :deep(.el-table) { font-size: 11px; min-width: 500px; }
  :deep(.el-table th),
  :deep(.el-table td) { padding: 6px 4px !important; }
}
</style>
