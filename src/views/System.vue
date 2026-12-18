<template>
  <div class="container admin-panel" v-loading="loading" lang="zh-CN" translate="no">
    <PageHeader title="系统管理" />

    <!-- ============ 数据源快照 ============ -->
    <el-card class="block" shadow="never">
      <template #header>
        <div class="card-head">
          <h2>数据源</h2>
          <el-button link type="primary" :loading="loading" @click="reload">刷新</el-button>
        </div>
      </template>
      <el-table :data="cfg.sources" border size="small" empty-text="暂无数据源快照">
        <el-table-column prop="label" label="数据源" min-width="160" />
        <el-table-column prop="snapshotDate" label="快照日期" width="130" align="center" />
        <el-table-column prop="importedAt" label="导入时间" min-width="170" align="center">
          <template #default="{ row }">
            {{ row.importedAt ? fmtTime(row.importedAt) : '—' }}
          </template>
        </el-table-column>
        <el-table-column prop="rows" label="条数/订单数" width="120" align="center" />
        <el-table-column prop="totalAmount" label="金额(元)" min-width="160" align="right">
          <template #default="{ row }">
            <span class="amount">{{ fmt(row.totalAmount) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="120" align="center">
          <template #default="{ row }">
            <el-tag v-if="row.snapshotDate" type="success" effect="plain">已入库</el-tag>
            <el-tag v-else type="info" effect="plain">无快照</el-tag>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <!-- ============ 登录记录 ============ -->
    <el-card class="block" shadow="never">
      <template #header>
        <div class="card-head">
          <h2>登录记录</h2>
          
          <div class="head-right">
            <el-tag type="danger" effect="plain">累计失败 {{ logStats.failTotal }}</el-tag>
            <el-tag type="info" effect="plain">今日成功 {{ logStats.okToday }}</el-tag>
          </div>
        </div>
      </template>

      <div class="filter-bar">
        <el-input
          v-model="logQuery.username"
          placeholder="按账号筛选"
          clearable
          style="width: 170px"
          @keyup.enter="loadLog(1)"
          @clear="loadLog(1)"
        />
        <el-select
          v-model="logQuery.success"
          placeholder="结果"
          clearable
          style="width: 130px"
          @change="loadLog(1)"
        >
          <el-option label="全部结果" value="" />
          <el-option label="仅成功" value="1" />
          <el-option label="仅失败" value="0" />
        </el-select>
        <el-date-picker
          v-model="logQuery.range"
          type="daterange"
          range-separator="至"
          start-placeholder="开始日期"
          end-placeholder="结束日期"
          value-format="YYYY-MM-DD"
          class="login-date"
          @change="loadLog(1)"
        />
        <el-button type="primary" :loading="logLoading" @click="loadLog(1)">查询</el-button>
        <el-button :disabled="logLoading" @click="resetLog">重置</el-button>
      </div>

      <el-table
        v-loading="logLoading"
        :data="logRows"
        border
        size="small"
        max-height="min(600px, 62dvh)"
      >
        <el-table-column prop="createdAt" label="时间" width="170" align="center" />
        <el-table-column prop="username" label="账号" width="100" />
        <el-table-column label="角色" width="90" align="center">
          <template #default="{ row }">
            <el-tag
              v-if="roleOf(row.username) !== '—'"
              size="small"
              effect="plain"
              :type="roleOf(row.username) === '管理员' ? 'warning' : 'info'"
            >{{ roleOf(row.username) }}</el-tag>
            <span v-else class="muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="结果" width="100" align="center">
          <template #default="{ row }">
            <el-tag :type="row.success ? 'success' : 'danger'" effect="plain" size="small">
              {{ row.success ? '登录成功' : '登录失败' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="reason" label="备注" width="90" align="center">
          <template #default="{ row }">{{ row.reason || '—' }}</template>
        </el-table-column>
        <el-table-column prop="ip" label="IP" width="130" align="center">
          <template #default="{ row }">
            <span :title="row.ip || ''">{{ fmtIp(row.ip) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="方式" width="80" align="center">
          <template #default="{ row }">
            <el-tag size="small" effect="plain" :type="loginMode(row.userAgent) === '脚本' ? 'info' : 'success'">
              {{ loginMode(row.userAgent) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="userAgent" label="浏览器 / 设备" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">{{ shortUA(row.userAgent) }}</template>
        </el-table-column>
      </el-table>

      <div class="pager">
        <el-pagination
          background
          layout="total, sizes, prev, pager, next" :pager-count="5"
          :total="logTotal"
          :current-page="logQuery.page"
          :page-size="logQuery.pageSize"
          :page-sizes="[20, 50, 100]"
          @current-change="onPageChange"
          @size-change="onSizeChange"
        />
      </div>
    </el-card>

    <details class="technical-panel">
      <summary>
        <strong>文件夹监控</strong>
        <span>{{ cfg.watcher.enabled ? '已启用' : '已停用' }}</span>
      </summary>
      <dl class="watcher-details">
        <div><dt>监控目录</dt><dd>{{ cfg.watcher.folder || '未配置' }}</dd></div>
        <div><dt>轮询间隔</dt><dd>{{ cfg.watcher.intervalMs / 1000 }} 秒</dd></div>
      </dl>
      <p class="sync-caption">{{ cfg.watcher.enabled ? '将 Excel 放入监控目录可自动导入。' : '请到「财务小组件」进行同步。' }}</p>
    </details>
  </div>
</template>

<script setup>
import { ElTable, ElTableColumn, ElDatePicker, ElPagination } from 'element-plus'
import { onMounted, ref } from 'vue'
import {
  getSystemConfig,
  getLoginLog,
} from '@/api'
import { ROLE_LABEL } from '@/composables/useAuth'
import PageHeader from '@/components/PageHeader.vue'

const loading = ref(false)
const cfg = ref({ watcher: { enabled: false, folder: '', intervalMs: 0 }, sources: [] })

function fmt(v) {
  return Number(v || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function fmtTime(v) {
  if (!v) return '—'
  return new Date(v).toLocaleString('zh-CN', { hour12: false })
}

// ------------------------------------------------------------
// 登录记录
// ------------------------------------------------------------
const logLoading = ref(false)
const logRows = ref([])
const logTotal = ref(0)
const logAccounts = ref([])

const logStats = ref({ failTotal: 0, okToday: 0 })

const logQuery = ref({
  username: '',
  success: '',
  range: null,
  page: 1,
  pageSize: 20,
})

/** UA 太长，截短展示（完整内容在 title 里） */
function shortUA(ua) {
  if (!ua) return '—'
  const s = String(ua)
  // 提取「浏览器 版本」这类关键片段，取不到就截断
  const m = s.match(/(Edge|Edg|Chrome|Firefox|Safari|MSIE|Trident)[\/ ]?([\d.]+)?/i)
  if (m) {
    const name = /edg/i.test(m[1]) ? 'Edge' : m[1]
    return `${name}${m[2] ? ' ' + m[2].split('.')[0] : ''}`
  }
  return s.length > 40 ? s.slice(0, 40) + '…' : s
}

/** IP 友好化：本机回环 → 「本机」；IPv4-mapped（::ffff:1.2.3.4）去掉前缀 */
function fmtIp(ip) {
  const s = String(ip || '').trim()
  if (!s) return '—'
  if (s === '::1' || s === '127.0.0.1' || s === '::ffff:127.0.0.1') return '本机'
  const m = s.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i)
  return m ? m[1] : s
}

/** 登录方式：UA 里带脚本/命令行特征 → 「脚本」，其余 → 「浏览器」 */
function loginMode(ua) {
  const s = String(ua || '')
  if (!s) return '—'
  return /node|python|curl|wget|axios|postman|okhttp|go-http|java\//i.test(s) ? '脚本' : '浏览器'
}

/** 账号 → 当前配置的角色（已从 LOGIN_USERS 删掉的账号显示 —；这是「当前」角色，不追溯历史） */
function roleOf(username) {
  const hit = (logAccounts.value || []).find((a) => a && a.username === username)
  return hit ? ROLE_LABEL[hit.role] || hit.role : '—'
}

async function loadLog(page) {
  if (page) logQuery.value.page = page
  logLoading.value = true
  try {
    const [startDate, endDate] = Array.isArray(logQuery.value.range) ? logQuery.value.range : ['', '']
    const r = await getLoginLog({
      username: logQuery.value.username || undefined,
      success: logQuery.value.success === '' ? undefined : logQuery.value.success,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      page: logQuery.value.page,
      pageSize: logQuery.value.pageSize,
    })
    logRows.value = r.rows || []
    logTotal.value = r.total || 0
    logAccounts.value = r.accounts || []
    logStats.value = {
      failTotal: r.stats?.fail_total ?? 0,
      okToday: r.stats?.ok_today ?? 0,
    }
  } catch (err) {
    console.error('[登录记录] 加载失败:', err)
  } finally {
    logLoading.value = false
  }
}

function onPageChange(p) {
  logQuery.value.page = p
  loadLog()
}

function onSizeChange(s) {
  logQuery.value.pageSize = s
  logQuery.value.page = 1
  loadLog()
}

function resetLog() {
  logQuery.value.username = ''
  logQuery.value.success = ''
  logQuery.value.range = null
  logQuery.value.page = 1
  loadLog()
}

/** 加载系统配置 + 快照 */
async function reload() {
  loading.value = true
  try {
    cfg.value = await getSystemConfig()
  } catch (err) {
    console.error('[系统管理] 加载失败:', err)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  reload()
  loadLog(1)
})
</script>

<style scoped>
.admin-panel { min-width: 0; color: #263f4d; }
.block, .technical-panel { margin-bottom: 14px; border: 1px solid #dce5e9; border-radius: 8px; background: #fff; }
.block :deep(.el-card__header) { padding: 12px 16px; }
.block :deep(.el-card__body) { padding: 14px 16px; }
.block :deep(.el-table) {
  --el-table-header-bg-color: #eaf1f3;
  --el-table-header-text-color: #283e4b;
  --el-table-row-hover-bg-color: #f0f6f7;
  font-variant-numeric: tabular-nums;
}
.amount { font-weight: 650; color: #146663; }
.card-head, .filter-bar, .head-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.card-head { gap: 10px; }
.card-head h2 { font-size: 16px; margin: 0; }
.sync-caption, .muted { color: #526875; font-size: 13px; }
.sync-caption { margin: 8px 0 0; }
.filter-bar { margin-bottom: 12px; }
.filter-bar :deep(.el-button + .el-button) { margin-left: 0; }
.login-date { --el-date-editor-daterange-width: 255px; }
.login-date.el-range-editor { width: min(255px, 100%); min-width: 0; box-sizing: border-box; }
.pager { display: flex; justify-content: flex-end; margin-top: 12px; overflow-x: auto; }
.pager :deep(.el-pagination) { flex-wrap: wrap; }
.head-right { margin-left: auto; }
.technical-panel { padding: 12px 16px; }
.technical-panel summary { cursor: pointer; }
.technical-panel summary span { margin-left: 8px; color: #526875; font-size: 13px; }
.watcher-details { display: flex; flex-wrap: wrap; gap: 8px 18px; margin: 12px 0 0; }
.watcher-details dt { color: #526875; font-size: 12px; }
.watcher-details dd { margin: 3px 0 0; overflow-wrap: anywhere; }
@media (max-width: 768px) {
  .block :deep(.el-card__header), .block :deep(.el-card__body), .technical-panel { padding: 10px; }
  .head-right { margin-left: 0; }
  .pager { justify-content: flex-start; }
}

</style>
