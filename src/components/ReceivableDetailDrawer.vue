<template>
  <el-drawer
    v-model="open"
    title="单据详情"
    direction="rtl"
    size="min(480px, 100vw)"
    append-to-body
    class="finance-glass-drawer"
    modal-class="finance-glass-overlay"
    destroy-on-close
    :before-close="beforeClose"
  >
    <article v-if="record" class="document">
      <header class="document-head">
        <h2>{{ record.customer || '客户未填写' }}</h2>
        <p>{{ docNoLabel }} <strong>{{ record.docNo || '—' }}</strong></p>
      </header>
      <section class="balance">
        <div>
          <span>单据金额（元）</span>
          <strong>{{ amount(record.amountTotal) }}</strong>
        </div>
        <span v-if="record.agingCategory" class="aging-category">{{ record.agingCategory }}</span>
      </section>
      <section>
        <h3>单据信息</h3>
        <dl class="values">
          <div><dt>单据日期</dt><dd>{{ record.docDate || '—' }}</dd></div>
          <div><dt>业务员</dt><dd>{{ record.salesperson || '—' }}</dd></div>
          <div><dt>部门</dt><dd>{{ record.department || '—' }}</dd></div>
          <div v-if="showCity"><dt>地区</dt><dd>{{ record.city || '—' }}</dd></div>
          <div v-if="showRowSystem"><dt>行系</dt><dd>{{ record.rowSystem || '—' }}</dd></div>
        </dl>
        <p v-if="record.warning" class="warning">数据提醒 · {{ record.warning }}</p>
      </section>
      <section>
        <h3>账龄分布<span>元</span></h3>
        <dl class="values">
          <div v-for="[key, label] in buckets" :key="key">
            <dt>{{ label }}</dt><dd class="money">{{ amount(record[key]) }}</dd>
          </div>
        </dl>
      </section>
      <section>
        <div class="note-header">
          <h3>进度反馈</h3>
          <el-button v-if="editable && !editing" ref="editButton" link type="primary" @click="startEditing">
            {{ record.note ? '编辑反馈' : '添加反馈' }}
          </el-button>
        </div>
        <template v-if="editable && editing">
          <el-input
            ref="noteInput"
            v-model="draft"
            type="textarea"
            aria-label="进度反馈"
            placeholder="填写跟进情况"
            :autosize="{ minRows: 3, maxRows: 8 }"
            :maxlength="2000"
            show-word-limit
            :disabled="saving"
            @keydown.ctrl.enter.prevent="saveNote"
            @keydown.meta.enter.prevent="saveNote"
          />
          <div class="note-actions">
            <el-button :disabled="saving" @click="finishEditing">取消</el-button>
            <el-button v-glass-motion class="glass-motion" type="primary" :loading="saving" @click="saveNote">保存反馈</el-button>
          </div>
        </template>
        <p v-else class="feedback">{{ record.note || '暂无进度反馈' }}</p>
      </section>
    </article>
  </el-drawer>
</template>

<script setup>
import { vGlassMotion } from '@/utils/glassMotion'
import { computed, nextTick, ref, watch } from 'vue'
import { ElDrawer, ElMessage, ElMessageBox } from 'element-plus'
import { updateDetailNote } from '@/api'
import { useAuth } from '@/composables/useAuth'

const open = defineModel({ type: Boolean, required: true })
const props = defineProps({
  record: { type: Object, default: null },
  bizType: { type: String, required: true },
  docNoLabel: { type: String, required: true },
  showCity: Boolean,
  showRowSystem: Boolean,
})
const emit = defineEmits(['note-saved'])
const { canEditDetail } = useAuth()
const editable = computed(() => canEditDetail.value && !!props.record?.docNo)
const editing = ref(false)
const saving = ref(false)
const draft = ref('')
const original = ref('')
const noteInput = ref(null)
const editButton = ref(null)
const formatter = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const buckets = [
  ['over3m', '3个月以上'], ['m3', '3个月'], ['m2', '2个月'], ['m1', '1个月'], ['currentMonth', '当月'],
]

function amount(value) {
  return value == null ? '—' : formatter.format(value)
}

// 同一单据可能被后台轮询替换成新对象，编辑中的草稿要保留。
watch([open, () => props.bizType, () => props.record?.docNo], () => {
  editing.value = false
})

async function startEditing() {
  original.value = props.record.note || ''
  draft.value = original.value
  editing.value = true
  await nextTick()
  noteInput.value?.focus()
}

async function finishEditing() {
  editing.value = false
  await nextTick()
  editButton.value?.$el?.focus()
}

async function saveNote() {
  if (saving.value || !editing.value || !editable.value) return
  const bizType = props.bizType
  const docNo = props.record.docNo
  const note = draft.value.trim()
  if (note === original.value) {
    await finishEditing()
    return
  }
  saving.value = true
  try {
    await updateDetailNote(bizType, docNo, note)
    emit('note-saved', { bizType, docNo, note: note || null })
    if (bizType === props.bizType && docNo === props.record?.docNo) await finishEditing()
    ElMessage.success('进度反馈已保存')
  } catch {
    // 请求拦截器显示错误。保留草稿，允许再次保存。
  } finally {
    saving.value = false
  }
}

async function beforeClose(done) {
  if (saving.value) return
  if (editing.value && draft.value !== original.value) {
    try {
      await ElMessageBox.confirm('进度反馈尚未保存，放弃修改并关闭？', '关闭单据详情', {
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
.document { display: grid; gap: 24px; color: #233246; }
.document h2, .document h3, .document p, .values, .values dd { margin: 0; }
.document-head h2 { font-size: 22px; line-height: 1.45; overflow-wrap: anywhere; }
.document-head p { margin-top: 8px; color: #526275; font-size: 13px; overflow-wrap: anywhere; }
.document-head strong { margin-inline-start: 4px; font-weight: 500; }
.balance { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 16px; background: #f1f5fa; border-radius: 8px; }
.balance span { color: #445972; font-size: 13px; }
.balance strong { display: block; margin-top: 4px; font-size: clamp(21px, 5vw, 30px); overflow-wrap: anywhere; }
.balance strong, .money { font-variant-numeric: tabular-nums; }
.aging-category { border: 1px solid #c4d2e2; border-radius: 4px; padding: 3px 8px; }
.document h3 { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 6px; font-size: 15px; }
.document h3 span { font-size: 12px; font-weight: normal; color: #606f80; }
.values div { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; padding: 8px 0; border-bottom: 1px solid #e6ebf0; font-size: 14px; }
.values dt { flex: none; color: #58697b; }
.values dd { text-align: end; overflow-wrap: anywhere; }
.note-header, .note-actions { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.note-header h3 { margin: 0; }
.note-actions { justify-content: flex-end; margin-top: 10px; }
.feedback, .warning { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; line-height: 1.6; }
.feedback { padding: 12px; background: #f6f8fa; border-radius: 6px; }
.document .warning { margin-top: 10px; padding: 9px 12px; color: #80551c; background: #fff5df; }
</style>
