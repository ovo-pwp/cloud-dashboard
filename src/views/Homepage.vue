<template>
  <div class="workbench" lang="zh-CN" translate="no">
    <header class="workbench-header glass-banner">
      <h1>应收回款工作台</h1>
      <dl v-if="snapshots.length" class="snapshot-list" aria-label="应收数据日期">
        <div v-for="item in snapshots" :key="item.type">
          <dt>{{ item.label }}数据日期</dt>
          <dd><time :datetime="item.date">{{ item.date }}</time></dd>
        </div>
      </dl>
    </header>

    <section aria-labelledby="workbench-main">
      <h2 id="workbench-main">日常工作</h2>
      <div class="task-grid">
        <RouterLink v-for="item in tasks" :key="item.path" :to="item.path" v-glass-motion class="entry task-card glass-entry glass-motion">
          <span class="task-icon" aria-hidden="true"><el-icon><component :is="item.icon" /></el-icon></span>
          <span class="task-copy">
            <strong class="e-name">{{ item.name }}</strong>
            <span class="task-description">{{ item.description }}</span>
          </span>
          <el-icon class="entry-arrow" aria-hidden="true"><ArrowRight /></el-icon>
        </RouterLink>
      </div>
    </section>

    <section class="report-section" aria-labelledby="workbench-reports">
      <h2 id="workbench-reports">报表与其他入口</h2>
      <div class="report-grid">
        <RouterLink v-for="item in reports" :key="item.path" :to="item.path" v-glass-motion class="entry report-link glass-motion">
          <el-icon aria-hidden="true"><component :is="item.icon" /></el-icon>
          <span class="e-name">{{ item.name }}</span>
          <el-icon class="entry-arrow" aria-hidden="true"><ArrowRight /></el-icon>
        </RouterLink>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import {
  ArrowRight, Collection, DataAnalysis, DataBoard, Document, Grid, List, Search, Setting, User, Wallet,
} from '@element-plus/icons-vue'
import { BIZ, BIZ_LABEL } from '@/api'
import { useAuth } from '@/composables/useAuth'
import { useBizStore } from '@/stores/biz'
import { vGlassMotion } from '@/utils/glassMotion'

const biz = useBizStore()
const { isAdmin } = useAuth()

const tasks = [
  { name: '明细查询', path: '/detail', icon: Document, description: '按单号或客户核对金额、账龄和反馈' },
  { name: '客户欠款总览', path: '/customer-debt', icon: Wallet, description: '并排查看客户的未回款和未开票金额' },
  { name: '催款跟进', path: '/collections', icon: List, description: '按销售查看未填单据和逾期承诺' },
  { name: '数据总览', path: '/home', icon: DataAnalysis, description: '看部门账龄、当日回款与新增' },
]

const reportLinks = [
  { name: '回款简报', path: '/briefing', icon: DataBoard },
  { name: '财务小组件', path: '/widgets', icon: Grid },
  { name: '客户平台未回款', path: '/customer-platform-unpaid', icon: Collection },
  { name: '平台订单明细', path: '/customer-platform-detail', icon: Document },
  { name: '单号追溯', path: '/trace', icon: Search },
  { name: '我的业绩', path: '/my-performance', icon: User },
]
const reports = computed(() => isAdmin.value
  ? [...reportLinks, { name: '系统管理', path: '/system', icon: Setting }]
  : reportLinks)

const snapshots = computed(() => [BIZ.BILLED_UNPAID, BIZ.SHIPPED_UNINVOICED].flatMap((type) => {
  const date = biz.available.find((item) => item.bizType === type)?.snapshotDate
  return date ? [{ type, label: BIZ_LABEL[type], date }] : []
}))
</script>

<style scoped>
.workbench {
  max-width: 1200px;
  color: #263f4d;
  background: radial-gradient(ellipse at 38% 20%, #dceef0 0%, transparent 66%);
}
.workbench-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px 20px;
  margin-bottom: 18px;
  padding: 22px 20px;
  border-radius: 14px;
}
.glass-banner {
  isolation: isolate;
  position: relative;
  overflow: hidden;
  border: 1px solid #c0d9dc;
  background:
    radial-gradient(ellipse at 12% 5%, #f5fcfb 0%, transparent 58%),
    radial-gradient(ellipse at 88% 100%, #b5dcd8 0%, transparent 68%),
    linear-gradient(116deg, #e6f4f3, #d3e6ed);
  box-shadow: inset 0 1px 0 #fff, 0 6px 16px #183d4610;
}
.glass-banner::before {
  content: "";
  position: absolute;
  z-index: -1;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(118deg, transparent 40%, #ffffff60 46%, transparent 58%);
}
.workbench-header h1 { margin: 0; color: #193b45; font-size: clamp(20px, 2.8vw, 28px); }
.snapshot-list { display: flex; flex-wrap: wrap; gap: 8px 18px; margin: 0; }
.snapshot-list > div {
  padding: 6px 10px;
  border: 1px solid #bcd4d9;
  border-radius: 8px;
  background-color: #f5fafb;
  box-shadow: inset 0 1px 0 #fff;
}
.snapshot-list dt { font-size: 12px; color: #526875; }
.snapshot-list dd { margin: 2px 0 0; font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; }
.workbench h2 { margin: 0 0 10px; font-size: 16px; }
.task-grid, .report-grid { display: grid; gap: 10px; }
.task-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 236px), 1fr)); }
.report-grid { grid-template-columns: repeat(auto-fill, minmax(min(100%, 180px), 1fr)); }
.entry {
  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 10px;
  border: 1px solid #dce5e9;
  border-radius: 8px;
  background: #fff;
  color: inherit;
  text-decoration: none;
  transition: background-color 160ms ease, border-color 160ms ease, box-shadow 160ms ease;
}
.entry::before {
  position: absolute;
  z-index: -1;
  inset: 0;
  border-radius: inherit;
  content: "";
  pointer-events: none;
  opacity: 0;
  background: radial-gradient(ellipse 112px 64px at var(--highlight-x, 50%) var(--highlight-y, 50%),
    #fff 0%, #d3f2efb3 44%, transparent 100%);
  transition: opacity 160ms ease;
}
.entry:hover, .entry:focus-visible { border-color: #78aead; background: #f5faf9; }
.entry:focus-visible { outline: 2px solid #146663; outline-offset: 2px; }
.task-card { padding: 14px; }
.glass-entry {
  border-color: #c6dade;
  background-color: #f8fbfb;
  box-shadow: inset 0 1px 0 #fff, 0 3px 10px #1e4d5310;
}
.glass-entry:focus-visible, .glass-entry:hover {
  background-color: #f5fcfb;
  border-color: #78aead;
  box-shadow: inset 0 1px 0 #fff, 0 6px 14px #1e4d531c;
}
@supports (backdrop-filter: blur(4px)) {
  .glass-entry { background-color: rgb(255 255 255 / 74%); backdrop-filter: blur(5px) saturate(125%); }
  .snapshot-list > div { background-color: rgb(255 255 255 / 70%); backdrop-filter: blur(6px) saturate(125%); }
}
.entry:active { background-color: #e6f3f2; }
@media (hover: hover) and (pointer: fine) {
  .entry:hover::before { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .entry, .entry::before { transition: none; }
  .entry:hover, .entry:active { transform: none; }
  .entry:hover::before { opacity: 0; }
}
.task-icon { display: grid; flex: none; place-items: center; width: 36px; height: 36px; border-radius: 7px; background: #e5efef; color: #146663; font-size: 18px; }
.task-copy { display: grid; min-width: 0; gap: 3px; }
.e-name { font-size: 14px; font-weight: 650; }
.task-description { color: #526875; font-size: 12px; line-height: 1.5; }
.entry-arrow { margin-left: auto; color: #5e7580; flex: none; }
.report-section { margin-top: 18px; }
.report-link { min-height: 42px; padding: 8px 12px; }
.report-link > .el-icon:first-child { color: #146663; }
@media (max-width: 768px) {
  .workbench-header { padding: 12px; }
  .report-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .report-link { gap: 6px; padding-inline: 8px; }
}
</style>

