<template>
  <div class="widgets" lang="zh-CN" translate="no">
    <PageHeader title="财务小组件">
      <el-button v-glass-motion class="glass-motion" :icon="Refresh" :loading="loading" @click="loadWidgets">刷新数据</el-button>
    </PageHeader>
    <WpsSyncPanel v-if="isAdmin" @synced="refreshAfterSync" />
    <div class="widget-grid" :aria-busy="loading">
      <article v-for="card in cards" :key="card.key" class="widget" :class="card.tone">
        <div class="widget-top">
          <el-icon aria-hidden="true"><component :is="card.icon" /></el-icon>
          <h2>{{ card.title }}</h2>
        </div>
        <template v-if="results[card.key]?.hasData">
          <p class="balance">{{ formatAmount(results[card.key].total) }} <small>元</small></p>
          <p class="context">
            <span>{{ results[card.key][card.countKey] ?? '—' }} 单</span>
            <time v-if="results[card.key].snapshotDate" :datetime="results[card.key].snapshotDate">
              数据日期 {{ results[card.key].snapshotDate }}
            </time>
          </p>
        </template>
        <p v-else class="context">{{ loading ? '读取中…' : failures[card.key] ? '数据读取失败' : '暂无快照数据' }}</p>
        <p v-if="failures[card.key] && results[card.key]?.hasData" class="context">刷新失败，显示上次结果</p>
        <div class="widget-actions glass-controls">
          <el-button v-glass-motion class="glass-motion" plain size="small" :disabled="!results[card.key]?.hasData"
            :aria-label="`查看${card.title}摘要`" @click="showPreview(card)">查看摘要</el-button>
          <RouterLink v-glass-motion class="widget-link glass-motion" :to="card.target">
            查看{{ card.title }}看板 <el-icon aria-hidden="true"><ArrowRight /></el-icon>
          </RouterLink>
        </div>
      </article>
    </div>

    <ElDialog v-model="previewOpen" :title="previewCard?.title || '财务摘要'"
      width="min(430px, calc(100vw - 24px))" align-center append-to-body destroy-on-close
      class="finance-glass-dialog" modal-class="finance-glass-overlay">
      <dl v-if="previewData?.hasData" class="preview-figures">
        <div><dt>金额（元）</dt><dd>{{ formatAmount(previewData.total) }}</dd></div>
        <div><dt>单数</dt><dd>{{ previewData[previewCard.countKey] ?? '—' }}</dd></div>
        <div v-if="previewData.over3m != null"><dt>3 个月以上金额（元）</dt><dd>{{ formatAmount(previewData.over3m) }}</dd></div>
        <div v-if="previewData.customerCount != null"><dt>客户数</dt><dd>{{ previewData.customerCount }}</dd></div>
        <div v-if="previewData.snapshotDate"><dt>数据日期</dt><dd>{{ previewData.snapshotDate }}</dd></div>
      </dl>
      <template #footer>
        <div class="preview-actions glass-controls">
          <el-button v-glass-motion class="glass-motion" @click="previewOpen = false">关闭</el-button>
          <RouterLink v-if="previewCard" v-glass-motion :to="previewCard.target" class="widget-link glass-motion" @click="previewOpen = false">进入看板</RouterLink>
        </div>
      </template>
    </ElDialog>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { ElDialog } from 'element-plus'
import { ArrowRight, Collection, Document, Money, Refresh } from '@element-plus/icons-vue'
import { BIZ, getCustomerPlatformSummary, getSummary } from '@/api'
import PageHeader from '@/components/PageHeader.vue'
import WpsSyncPanel from '@/components/WpsSyncPanel.vue'
import { useAuth } from '@/composables/useAuth'
import { vGlassMotion } from '@/utils/glassMotion'

const { isAdmin } = useAuth()

const cards = [
  { key: 'billed', title: '已开票未回款', tone: 'billed', icon: Money, countKey: 'invoiceCount',
    target: { name: 'Home', query: { bizType: BIZ.BILLED_UNPAID } }, fetch: () => getSummary(BIZ.BILLED_UNPAID) },
  { key: 'shipped', title: '已发货未开票', tone: 'shipped', icon: Document, countKey: 'invoiceCount',
    target: { name: 'Home', query: { bizType: BIZ.SHIPPED_UNINVOICED } }, fetch: () => getSummary(BIZ.SHIPPED_UNINVOICED) },
  { key: 'platform', title: '客户平台未回款', tone: 'platform', icon: Collection, countKey: 'orderCount',
    target: '/customer-platform-unpaid', fetch: getCustomerPlatformSummary },
]

const results = reactive({})
const failures = reactive({})
const loading = ref(false)
let refreshQueued = false
const previewOpen = ref(false)
const previewKey = ref('')
const previewCard = computed(() => cards.find((card) => card.key === previewKey.value))
const previewData = computed(() => results[previewKey.value])

function showPreview(card) {
  previewKey.value = card.key
  previewOpen.value = true
}
const yuan = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const formatAmount = (value) => value == null ? '—' : yuan.format(value)

function refreshAfterSync() {
  if (loading.value) refreshQueued = true
  else loadWidgets()
}

async function loadWidgets() {
  if (loading.value) return
  loading.value = true
  try {
    await Promise.all(cards.map(async (card) => {
      try {
        results[card.key] = await card.fetch()
        failures[card.key] = false
      } catch {
        failures[card.key] = true
      }
    }))
  } finally {
    loading.value = false
    if (refreshQueued) {
      refreshQueued = false
      loadWidgets()
    }
  }
}

onMounted(loadWidgets)
</script>

<style scoped>
.widgets { max-width: 1160px; min-width: 0; color: #263f4d; }
.widget-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 278px), 1fr));
  gap: 12px;
}
.widget {
  --accent: #146663;
  --tint: #d2e9e6;
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 16px;
  border: 1px solid #c8dfe0;
  border-radius: 11px;
  background: radial-gradient(ellipse at 100% 0, var(--tint), #f9fcfc 72%);
  box-shadow: inset 0 1px 0 #fff, 0 6px 12px #234c5214;
}
.widget.shipped { --accent: #855820; --tint: #f2e7d2; }
.widget.platform { --accent: #355c80; --tint: #dbe7f4; }
.widget-top { display: flex; align-items: center; gap: 8px; }
.widget-top .el-icon { color: var(--accent); }
.widget h2 { margin: 0; font-size: 15px; }
.balance { margin: 10px 0 4px; color: var(--accent); font-size: clamp(20px, 2.5vw, 27px); font-weight: 650; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.balance small { color: #526875; font-size: 12px; font-weight: 400; }
.context { display: flex; flex-wrap: wrap; gap: 6px 12px; margin: 4px 0 0; color: #526875; font-size: 12px; }
.widget-link { align-self: flex-start; display: inline-flex; align-items: center; gap: 4px; margin-top: 14px; padding: 5px 8px; border: 1px solid #d0e2e3; border-radius: 6px; color: var(--accent); background: #fff; font-size: 13px; text-decoration: none; }
.widget-actions, .preview-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.widget-actions { margin-top: 14px; }
.preview-actions { justify-content: flex-end; }
.widget-actions .widget-link, .preview-actions .widget-link { margin-top: 0; }
.preview-figures { display: grid; gap: 8px; margin: 0; }
.preview-figures > div { display: flex; justify-content: space-between; gap: 8px; border-bottom: 1px solid #dce9e9; padding-bottom: 7px; }
.preview-figures dt { color: #526875; }
.preview-figures dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; }
.widget-link:hover { background: #f0f7f7; }
.widget-link:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
  .widget-link:hover {
    background: radial-gradient(ellipse at var(--highlight-x, 50%) var(--highlight-y, 50%), #fff, #deeeeb);
  }
}
@supports (backdrop-filter: blur(4px)) {
  .widget-link { background: rgb(255 255 255 / 65%); backdrop-filter: blur(4px); }
}
</style>

