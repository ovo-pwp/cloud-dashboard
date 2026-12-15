<template>
  <ElDrawer v-model="open" title="单据跟进" direction="rtl" size="min(480px, 100vw)"
    append-to-body destroy-on-close class="finance-glass-drawer collection-drawer" modal-class="finance-glass-overlay"
    :before-close="beforeClose">
    <article v-if="record" class="record">
      <header>
        <h2>{{ record.sourceCustomerName || record.customer || '未填写客户' }}</h2>
        <p>{{ record.department || '未分部门' }} · {{ record.salesperson || '未分配' }}</p>
      </header>
      <div class="balance">
        <div>未回款金额（元）<strong>{{ money.format(record.amountTotal) }}</strong></div>
        <span>{{ record.agingCategory || '未分类' }}</span>
      </div>
      <dl class="source">
        <div><dt>WPS 来源</dt><dd>客户开票明细表</dd></div>
        <div><dt>开票方案编号</dt><dd>
          <RouterLink v-if="record.docNo" :to="{ path: '/trace', query: { docNo: record.docNo } }"
            target="_blank" rel="noopener">{{ record.docNo }} · 单号追溯</RouterLink>
          <span v-else>—</span>
        </dd></div>
        <div><dt>开票日期</dt><dd>{{ record.docDate || '—' }}</dd></div>
        <div v-if="record.warning"><dt>数据提醒</dt><dd>{{ record.warning }}</dd></div>
      </dl>

      <form v-if="editable" class="glass-controls" @submit.prevent="save">
        <label for="collection-note">催款反馈</label>
        <el-input id="collection-note" v-model="note" type="textarea" :rows="4" :maxlength="2000"
          :disabled="saving" show-word-limit placeholder="记录联系结果、下一步安排" />
        <div class="promise-field">
          <label for="collection-promise">承诺回款日期</label>
          <input id="collection-promise" v-model="promise" type="date" :disabled="saving" />
          <el-button v-if="promise" link :disabled="saving" @click="promise = ''">清除日期</el-button>
        </div>
        <p v-if="conflict" class="warning" role="alert">这张单据的反馈已变更。请保留需要的内容，关闭后刷新再编辑。</p>
        <div class="save">
          <el-button v-glass-motion class="glass-motion" type="primary" native-type="submit"
            :disabled="!dirty || conflict" :loading="saving">保存跟进</el-button>
        </div>
      </form>
      <section v-else>
        <h3>催款反馈</h3>
        <p>{{ record.note || '未填写' }}</p>
        <p>承诺回款日期 {{ record.promisedDate || '—' }}</p>
      </section>
      <section class="history" aria-live="polite">
        <h3>跟进记录</h3>
        <p v-if="historyLoading">正在读取记录…</p>
        <p v-else-if="historyError">记录加载失败 <el-button link type="primary" @click="loadHistory">重试</el-button></p>
        <ol v-else-if="history.length">
          <li v-for="(item, index) in history" :key="item.id || index">
            <header><time>{{ formatTime(item.updatedAt) }}</time><span>{{ item.updatedBy || '历史记录' }}</span></header>
            <p>{{ item.note || '未填写反馈' }}</p>
            <small v-if="item.promisedDate">承诺回款 {{ item.promisedDate }}</small>
          </li>
        </ol>
        <p v-else>暂无跟进记录</p>
      </section>
    </article>
  </ElDrawer>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { ElDrawer, ElMessage, ElMessageBox } from 'element-plus'
import { useAuth } from '@/composables/useAuth'
import { vGlassMotion } from '@/utils/glassMotion'
import { getCollectionHistory, saveCollectionFollowup } from '@/api/collections'

const open = defineModel({ type: Boolean, required: true })
const props = defineProps({ record: { type: Object, default: null } })
const emit = defineEmits(['saved'])
const { canEditDetail } = useAuth()
const editable = computed(() => canEditDetail.value && !!props.record?.docNo)
const note = ref('')
const promise = ref('')
const saving = ref(false)
const conflict = ref(false)
const historyLoading = ref(false)
const historyError = ref(false)
const history = ref([])
const money = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const timestamp = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short' })
const dirty = computed(() => note.value.trim() !== (props.record?.note || '').trim() ||
  promise.value !== (props.record?.promisedDate || ''))
let historyRequest = 0

function formatTime(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return '日期待核'
  return timestamp.format(new Date(value))
}

async function loadHistory() {
  const request = ++historyRequest
  history.value = []
  historyError.value = false
  historyLoading.value = false
  if (!open.value || !props.record?.docNo) return
  historyLoading.value = true
  try {
    const result = await getCollectionHistory(props.record.docNo)
    if (request === historyRequest) history.value = result.records || []
  } catch {
    if (request === historyRequest) historyError.value = true
  } finally {
    if (request === historyRequest) historyLoading.value = false
  }
}

watch([open, () => props.record?.docNo], () => {
  note.value = props.record?.note || ''
  promise.value = props.record?.promisedDate || ''
  conflict.value = false
  loadHistory()
}, { immediate: true })

async function save() {
  if (!editable.value || saving.value || !dirty.value || conflict.value) return
  saving.value = true
  try {
    const result = await saveCollectionFollowup(props.record.docNo, {
      note: note.value.trim(),
      promisedDate: promise.value || null,
      expectedUpdatedAt: props.record.updatedAt || null,
      expectedPromisedDate: props.record.promisedDate || null,
    })
    emit('saved', result)
    open.value = false
    ElMessage.success('已保存催款跟进')
  } catch (error) {
    conflict.value = error.response?.status === 409
  } finally {
    saving.value = false
  }
}

async function beforeClose(done) {
  if (saving.value) return
  if (dirty.value) {
    try {
      await ElMessageBox.confirm('跟进内容还未保存，放弃修改并关闭？', '关闭单据跟进', {
        confirmButtonText: '放弃修改', cancelButtonText: '继续编辑',
      })
    } catch {
      return
    }
  }
  done()
}
</script>

<style scoped>
.record { display: grid; gap: 18px; font-size: 14px; color: #273e4d; }
.record :is(p, h2, h3, dl, dd, ol) { margin: 0; }
.record p { line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
.record h2 { font-size: 20px; overflow-wrap: anywhere; }
.record header p, .record dt { color: #59707d; }
.record h3 { font-size: 15px; margin-bottom: 6px; }
.balance, .source div, .history header, .save { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.balance { flex-wrap: wrap; padding: 12px 14px; border-radius: 8px; background: #eaf4f3; color: #355f62; }
.balance strong { display: block; margin-top: 4px; font-size: 24px; color: #106862; font-variant-numeric: tabular-nums; }
.source div { padding: 6px 0; border-bottom: 1px solid #e2ebef; }
.source dt { flex-shrink: 0; }
.source dd { text-align: right; overflow-wrap: anywhere; }
.source a { color: #12655f; text-underline-offset: 3px; }
form { display: grid; gap: 10px; }
form label { font-weight: 600; }
.promise-field { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.promise-field input { font: inherit; color: inherit; border: 1px solid #bccfd4; border-radius: 6px; padding: 5px 8px; }
.save { justify-content: flex-end; }
.warning { color: #9f3641; }
.history { border-top: 1px solid #dce5e9; padding-top: 14px; }
.history ol { list-style: none; padding: 0; }
.history li { border-inline-start: 2px solid #bedcdb; padding-inline-start: 10px; margin-top: 13px; }
.history header, .history small { font-size: 12px; color: #57717d; }
.history header { margin-bottom: 4px; }
.history small { color: #17635f; }
html.dark .record { color: #e1eef4; color-scheme: dark; }
html.dark .record :is(header p, dt, .history header) { color: #b7ccd5; }
html.dark .record .balance { background: #203f48; color: #c1dfdf; }
html.dark .record :is(.balance strong, .source a, .history small) { color: #83ded2; }
html.dark .record :is(.source div, .history, .history li) { border-color: #3f5d67; }
html.dark .record input { background: #132a34; border-color: #42616f; }
html.dark .record .warning { color: #ff9ea7; }
</style>

<style>
html.dark .el-drawer.collection-drawer {
  background: rgb(24 43 54 / 97%);
  border-color: #36505d;
  color: #e1eef4;
}
html.dark .collection-drawer .el-drawer__title { color: #e1eef4; }
</style>
