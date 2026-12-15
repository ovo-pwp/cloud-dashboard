<template>
  <el-card class="sync-card" shadow="never" id="data-sync">
    <template #header>
      <div class="card-head">
        <h2>数据同步</h2>
      </div>
    </template>

    <div class="sync-panel glass-controls">
      <div class="sync-bar">
        <div class="sync-meta" aria-live="polite">
          <template v-if="starting || syncing">
            <el-tag type="warning" effect="plain">{{ starting ? '正在提交…' : stepText }}</el-tag>
            <span v-if="syncing" class="muted">已用时 {{ elapsedText }}</span>
          </template>
          <template v-else-if="lastResult">
            <el-tag :type="lastTag.type" effect="plain">{{ lastTag.text }}</el-tag>
            <span v-if="lastResult.triggerLabel" class="muted">{{ lastResult.triggerLabel }}</span>
          </template>
          <el-tag v-else type="info" effect="plain">{{ statusUnavailable ? '状态暂不可读' : '尚未同步' }}</el-tag>
        </div>
        <div class="sync-actions">
          <el-button v-glass-motion class="glass-motion" :loading="checkingStatus" :disabled="starting" @click="poll">刷新状态</el-button>
          <el-button v-glass-motion class="glass-motion" type="primary" :loading="starting || syncing" :disabled="starting || syncing" @click="onSync()">
            {{ starting ? '正在提交…' : syncing ? '正在同步…' : '立即同步' }}
          </el-button>
        </div>
      </div>

      <ol v-if="syncing" class="sync-steps" aria-label="同步阶段">
        <li :class="{ current: currentStep === 'pull', completed: currentStep === 'import' }"
          :aria-current="currentStep === 'pull' ? 'step' : undefined">读取 WPS 源表</li>
        <li :class="{ current: currentStep === 'import' }"
          :aria-current="currentStep === 'import' ? 'step' : undefined">更新数据快照</li>
      </ol>
      <dl v-else-if="lastResult" class="sync-result">
        <div v-if="lastResult.finishedAt"><dt>完成时间</dt><dd>{{ fmtTime(lastResult.finishedAt) }}</dd></div>
        <div v-if="lastResult.elapsedMs != null"><dt>耗时</dt><dd>{{ fmtDuration(lastResult.elapsedMs) }}</dd></div>
        <div v-if="lastResult.message"><dt>结果</dt><dd>{{ lastResult.message }}</dd></div>
      </dl>
      <div v-if="syncSources.length && !syncing" class="source-table-wrap" tabindex="0" aria-label="数据源状态与单表同步">
        <table class="source-table">
          <thead>
            <tr>
              <th scope="col">WPS 源表</th>
              <th scope="col">上轮结果</th>
              <th scope="col">最近入库</th>
              <th scope="col">条数</th>
              <th scope="col">金额（元）</th>
              <th scope="col">本轮单据变化</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="source in syncSources" :key="source.key">
              <th scope="row">{{ source.label }}</th>
              <td>
                <el-tag size="small" effect="plain" :type="source.type">{{ source.status }}</el-tag>
                <span v-if="source.reason" class="source-info">{{ source.reason }}</span>
                <span v-if="source.skippedRows || source.warnings" class="source-info">
                  跳过 {{ source.skippedRows }} 行 · {{ source.warnings }} 条提醒
                </span>
              </td>
              <td>
                <time v-if="source.importedAt" :datetime="source.importedAt">{{ fmtTime(source.importedAt) }}</time>
                <span v-else>—</span>
                <span v-if="source.snapshotDate" class="source-info">快照 {{ source.snapshotDate }}</span>
              </td>
              <td>{{ source.rows == null ? '—' : source.rows.toLocaleString('zh-CN') }}</td>
              <td>
                {{ source.totalAmount == null ? '—' : amount.format(source.totalAmount) }}
                <span v-if="source.sourceAmount != null" class="source-info">
                  {{ source.sourceAmount === source.totalAmount ? '已核对' : '源表解析 ' + amount.format(source.sourceAmount) }}
                </span>
              </td>
              <td>
                <span v-if="source.changes">新增 {{ source.changes.added }} · 减少 {{ source.changes.removed }} · 修改 {{ source.changes.modified }}</span>
                <span v-else>—</span>
              </td>
              <td><el-button size="small" type="primary" link :disabled="starting || syncing || statusUnavailable"
                :title="pairedSyncLabel(source)" :aria-label="pairedSyncLabel(source) || '单独同步' + source.label"
                @click="onSync(source.key)">{{ pairedSyncLabel(source) ? '一起同步' : '单独同步' }}</el-button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <ul v-else-if="!syncing && lastResult?.sources.length" class="source-receipts" aria-label="各数据源同步状态">
        <li v-for="source in lastResult.sources" :key="source.key">
          <span>{{ source.label }}</span>
          <el-tag size="small" effect="plain" :type="source.type">
            {{ source.status }}
          </el-tag>
          <time v-if="source.snapshotDate" :datetime="source.snapshotDate">{{ source.snapshotDate }}</time>
          <span v-else-if="source.rows != null" class="muted">{{ source.rows.toLocaleString('zh-CN') }} 条</span>
        </li>
      </ul>
      <p v-if="statusUnavailable" class="sync-caption sync-unavailable" role="status">暂时无法读取同步状态，将自动重试。</p>
      <p v-else-if="manualSourceCount && !syncing && !starting" class="sync-caption">立即同步会一次读取 {{ manualSourceCount }} 张 WPS 源表。</p>
      <p v-else-if="!lastResult && !syncing && !starting" class="sync-caption">同步会读取 WPS 源表并覆盖当日快照。</p>
      <p v-if="syncSources.length && !syncing" class="sync-caption">开票明细统计开票金额，对账明细统计未开票余额。变化按单号与同步前对比。</p>
    </div>

    <el-collapse v-model="logOpen" class="log-collapse">
      <el-collapse-item v-if="syncing || syncLog.length" name="log">
        <template #title>
          <span class="log-title">同步日志</span>
          <span class="muted log-count">{{ syncLog.length }} 行</span>
        </template>
        <pre ref="logBox" class="log-box">{{ syncLog.join('\n') || '（暂无日志）' }}</pre>
      </el-collapse-item>

      <el-collapse-item name="runs">
        <template #title>
          <span class="log-title">同步历史</span>
          <span class="muted log-count">最近 {{ runs.length }} 次</span>
        </template>
        <el-table v-loading="runsLoading" :data="runs" size="small" empty-text="暂无同步记录">
          <el-table-column label="#" width="60">
            <template #default="{ row }">#{{ row.id }}</template>
          </el-table-column>
          <el-table-column label="触发" width="110">
            <template #default="{ row }">{{ row.triggerLabel || row.trigger }}</template>
          </el-table-column>
          <el-table-column label="开始时间" width="170">
            <template #default="{ row }">{{ fmtTime(row.startedAt) }}</template>
          </el-table-column>
          <el-table-column label="耗时" width="100">
            <template #default="{ row }">{{ fmtDuration(row.elapsedMs) }}</template>
          </el-table-column>
          <el-table-column label="结果" width="110">
            <template #default="{ row }">
              <el-tag :type="runTag(row).type" effect="plain" size="small">
                {{ runTag(row).text }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="说明" min-width="240" show-overflow-tooltip>
            <template #default="{ row }">{{ row.message || '—' }}</template>
          </el-table-column>
          <el-table-column label="日志" width="80">
            <template #default="{ row }">
              <span class="muted">{{ row.logLines }} 行</span>
            </template>
          </el-table-column>
        </el-table>
      </el-collapse-item>
    </el-collapse>
  </el-card>
</template>

<script setup>
import { vGlassMotion } from '@/utils/glassMotion'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { ElMessage, ElTable, ElTableColumn } from 'element-plus'
import { getSyncRuns, getSyncStatus, startSync } from '@/api'
import { notifySyncComplete } from '@/composables/useAutoRefresh'

const emit = defineEmits(['synced'])

const syncing = ref(false)
const starting = ref(false)
const checkingStatus = ref(false)
const statusUnavailable = ref(false)
const manualSourceCount = ref(null)
const syncSources = ref([])
function pairedSyncLabel(source) {
  if (source.key === 'billed_unpaid') return '一起同步已开票未回款和客户开票明细'
  if (source.key === 'customer_invoice') return '一起同步客户开票明细和已开票未回款'
}
const amount = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const syncLog = ref([])
const lastResult = ref(null)
const logOpen = ref([])
const logBox = ref(null)

let statusTimer = null
let elapsedTimer = null
let statusVersion = 0
let unmounted = false
const startedAt = ref(0)
const nowTick = ref(Date.now())

const STEP_MAP = {
  idle: '待机',
  pull: '正在抓取金山文档数据…',
  import: '正在导入数据库…',
  done: '同步完成',
  error: '同步出错',
  interrupted: '同步被中断',
}
const stepText = computed(() => STEP_MAP[currentStep.value] || currentStep.value)
const currentStep = ref('pull')
const elapsedText = computed(() => {
  if (!startedAt.value) return '0 秒'
  const sec = Math.max(0, Math.floor((nowTick.value - startedAt.value) / 1000))
  return sec < 60 ? `${sec} 秒` : `${Math.floor(sec / 60)} 分 ${sec % 60} 秒`
})

/** 「上次同步」状态标签：被重启打断的情况要单独说清楚 */
const lastTag = computed(() => {
  if (lastResult.value?.interrupted) return { type: 'info', text: '上次同步被中断' }
  return lastResult.value?.ok
    ? { type: 'success', text: '上次同步成功' }
    : { type: 'danger', text: '上次同步未完全成功' }
})

function fmtTime(v) {
  if (!v) return '—'
  return new Date(v).toLocaleString('zh-CN', { hour12: false })
}

/** 同步日志区自动滚到底部 */
watch(
  () => syncLog.value.length,
  async () => {
    if (!logOpen.value.includes('log')) return
    await nextTick()
    if (logBox.value) logBox.value.scrollTop = logBox.value.scrollHeight
  }
)

// ------------------------------------------------------------
// 同步历史（持久化在数据库，重启后仍能看到）
// ------------------------------------------------------------
const runs = ref([])
const runsLoading = ref(false)

async function loadRuns() {
  runsLoading.value = true
  try {
    const { runs: list } = await getSyncRuns(20)
    runs.value = Array.isArray(list) ? list : []
  } catch {
    /* 历史拿不到不影响主流程 */
  } finally {
    runsLoading.value = false
  }
}

/** 历史表里的状态标签 */
function runTag(r) {
  if (r.active) return { type: 'warning', text: '进行中' }
  if (r.step === 'interrupted') return { type: 'info', text: '被中断' }
  if (r.ok === true) return { type: 'success', text: '成功' }
  if (r.ok === false) return { type: 'danger', text: '未完全成功' }
  return { type: 'info', text: r.step || '—' }
}

function fmtDuration(ms) {
  if (ms === null || ms === undefined) return '—'
  const sec = Math.max(0, Math.round(ms / 1000))
  return sec < 60 ? `${sec} 秒` : `${Math.floor(sec / 60)} 分 ${sec % 60} 秒`
}

function scheduleStatusCheck(delay) {
  clearTimeout(statusTimer)
  if (!unmounted) statusTimer = setTimeout(poll, delay)
}

function sourceReceipts(st) {
  const labels = {
    updated: { status: '本轮已入库', type: 'success' },
    skipped: { status: '已跳过', type: 'warning' },
    failed: { status: '更新失败', type: 'danger' },
    unchanged: { status: '与上次相同', type: 'info' },
  }
  const sources = st.syncSources || st.sourceResults || st.sources || []
  const start = Date.parse(st.startedAt)
  const end = Date.parse(st.finishedAt)
  return sources.map((source) => {
    if (Array.isArray(st.sourceResults)) {
      const receipt = st.sourceResults.find((row) => row.key === source.key)
      if (!receipt) return { ...source, type: 'info', status: '本轮未选' }
      return { ...receipt, ...source, ...labels[receipt.status] }
    }
    const imported = Date.parse(source.importedAt)
    const known = [imported, start, end].every(Number.isFinite)
    const updated = known && imported >= start && imported <= end
    return {
      ...source,
      type: updated ? 'success' : 'info',
      status: updated ? '本轮已入库' : known && imported < start ? '本轮未更新' : '更新状态待确认',
    }
  })
}

function applyStatus(st) {
  const wasRunning = syncing.value
  syncing.value = Boolean(st.running)
  manualSourceCount.value = st.manualSourceCount ?? null
  currentStep.value = st.step || 'pull'
  if (Array.isArray(st.log)) syncLog.value = st.log

  if (syncing.value) {
    startedAt.value = st.startedAt ? new Date(st.startedAt).getTime() : startedAt.value || Date.now()
    nowTick.value = Date.now()
    return
  }

  const receipts = sourceReceipts(st)
  syncSources.value = Array.isArray(st.syncSources) ? receipts : []
  if (st.startedAt || st.finishedAt) {
    const previous = lastResult.value
    lastResult.value = {
      runId: st.runId,
      ok: st.ok,
      message: st.message,
      finishedAt: st.finishedAt,
      interrupted: st.interrupted,
      triggerLabel: st.triggerLabel,
      elapsedMs: st.elapsedMs,
      sources: receipts,
    }
    if (wasRunning || (previous && previous.runId !== st.runId)) {
      loadRuns()
      if (st.ok || st.sourceResults?.some((source) => source.status === 'updated')) {
        emit('synced')
        notifySyncComplete(st.runId)
      }
    }
    if (wasRunning) {
      if (st.ok) {
        ElMessage.success('同步任务已完成')
      }
      else ElMessage.warning(st.message || '同步未完全成功，请查看日志')
    }
  }
}

/** 状态请求串行，避免旧响应覆盖刚提交的任务。 */
async function poll() {
  if (unmounted || starting.value || checkingStatus.value) return
  clearTimeout(statusTimer)
  checkingStatus.value = true
  const version = statusVersion
  try {
    const st = await getSyncStatus()
    if (!unmounted && version === statusVersion) {
      statusUnavailable.value = false
      applyStatus(st)
    }
  } catch {
    if (!unmounted && version === statusVersion) statusUnavailable.value = true
  } finally {
    checkingStatus.value = false
    scheduleStatusCheck(syncing.value || version !== statusVersion ? 1500 : 30000)
  }
}

async function onSync(source = 'all') {
  if (starting.value || syncing.value) return
  starting.value = true
  statusVersion++
  try {
    const st = await startSync(source)
    if (unmounted) return
    startedAt.value = st.startedAt ? new Date(st.startedAt).getTime() : Date.now()
    syncing.value = true
    currentStep.value = st.step || 'pull'
    syncLog.value = []
    logOpen.value = ['log']
  } catch (err) {
    if (unmounted) return
    const status = err?.response?.status
    if (status === 409) {
      const st = err.response.data
      startedAt.value = st?.startedAt ? new Date(st.startedAt).getTime() : Date.now()
      syncing.value = true
      currentStep.value = st?.step || 'pull'
      syncLog.value = []
      logOpen.value = ['log']
      ElMessage.info('已接入正在执行的同步')
    } else if (status !== 401) {
      ElMessage.error(err?.response?.data?.error || '启动同步失败')
    }
  } finally {
    starting.value = false
    if (!unmounted) {
      nowTick.value = Date.now()
      if (checkingStatus.value) scheduleStatusCheck(1500)
      else poll()
    }
  }
}

onMounted(() => {
  loadRuns()
  poll()
  elapsedTimer = setInterval(() => {
    if (syncing.value) nowTick.value = Date.now()
  }, 1000)
})
onUnmounted(() => {
  unmounted = true
  clearTimeout(statusTimer)
  clearInterval(elapsedTimer)
})
</script>

<style scoped>
.sync-card { margin-bottom: 14px; border: 1px solid #dce5e9; border-radius: 9px; }
.sync-card :deep(.el-card__header) { padding: 12px 16px; }
.sync-card :deep(.el-card__body) { padding: 14px 16px; }
.card-head h2 { margin: 0; font-size: 16px; }
.sync-bar, .sync-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sync-panel { padding: 12px; border: 1px solid #dbe8e9; border-radius: 8px; background: #f7fbfb; }
.sync-bar { justify-content: space-between; gap: 10px; }
.sync-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.sync-actions :deep(.el-button + .el-button) { margin-left: 0; }
.sync-result { display: flex; gap: 8px 18px; flex-wrap: wrap; margin: 10px 0 0; }
.sync-result dt { font-size: 12px; color: #526875; }
.sync-result dd { margin: 3px 0 0; font-size: 13px; overflow-wrap: anywhere; }
.sync-steps { display: flex; gap: 6px; flex-wrap: wrap; padding: 0; margin: 10px 0 0; list-style: none; }
.sync-steps li { padding: 5px 8px; border-radius: 5px; background: #edf2f3; color: #526875; font-size: 12px; }
.sync-steps li.current { background: #daf0eb; color: #146663; font-weight: 650; }
.sync-steps li.current::before {
  display: inline-block; width: 6px; height: 6px; margin-inline-end: 6px;
  border-radius: 50%; background: #146663; content: "";
  animation: sync-pulse 1.4s ease-in-out infinite;
}
@keyframes sync-pulse { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) {
  .sync-steps li.current::before { animation: none; }
}
.source-receipts { display: flex; flex-wrap: wrap; gap: 6px 12px; margin: 10px 0 0; padding: 0; list-style: none; }
.source-receipts li { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; padding: 4px 6px; border-radius: 5px; background: #edf5f5; font-size: 12px; }
.source-receipts time { color: #526875; font-variant-numeric: tabular-nums; }
.source-table-wrap { overflow-x: auto; margin-top: 12px; border: 1px solid #dbe8e9; border-radius: 7px; }
.source-table {
  width: 100%;
  border-spacing: 0;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  background: #fff;
}
.source-table th, .source-table td { padding: 6px 9px; border-bottom: 1px solid #e4eef0; text-align: center; }
.source-table th { font-weight: 600; }
.source-table thead th { background: #eaf2f4; }
.source-table th:first-child { text-align: left; }
.source-table :is(th, td):nth-child(4), .source-table :is(th, td):nth-child(5) { text-align: right; }
.source-table tbody tr:last-child > * { border-bottom: 0; }
.source-info { display: block; margin-top: 2px; font-size: 11px; color: #526875; }
.sync-steps li.completed { color: #146663; }
.sync-unavailable { color: #875320 !important; }
.sync-caption, .muted { color: #526875; font-size: 13px; }
.sync-caption { margin: 8px 0 0; }
.log-collapse { margin-top: 14px; }
.log-title { font-size: 13px; color: #606266; }
.log-count { margin-left: 8px; }
.log-box {
  margin: 0;
  max-height: 300px;
  overflow: auto;
  background: #1e1e1e;
  color: #d4d4d4;
  font-family: Consolas, Monaco, 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.65;
  padding: 12px 14px;
  border-radius: 4px;
  white-space: pre-wrap;
  word-break: break-all;
}
:deep(.el-collapse-item__header) { font-weight: 400; }
</style>
