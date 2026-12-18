<template>
  <el-button size="small" @click="open">列设置</el-button>
  <ElDialog v-model="visible" title="列设置" width="min(480px, 96vw)" append-to-body align-center
    class="debt-dialog-panel" modal-class="debt-dialog-mask" transition="debt-dialog"
    @close="apply" @closed="emit('closed')">
    <div class="pins">
      <label><input type="checkbox" v-model="draft.left">冻结挂账客户</label>
      <label><input type="checkbox" v-model="draft.right">冻结销售反馈</label>
    </div>
    <div class="column-list">
      <div v-for="(col, index) in ordered" :key="col.key" class="column-control">
        <label>
          <input type="checkbox" :disabled="!index" :checked="!index || !draft.hidden.includes(col.key)"
            :aria-label="'显示'+col.label" @change="toggle(col.key)"> {{ col.label }}
        </label>
        <template v-if="index && index < ordered.length - 1">
          <button type="button" :aria-label="'上移'+col.label" :disabled="index===1" @click="move(index, -1)">上移</button>
          <button type="button" :aria-label="'下移'+col.label" :disabled="index===ordered.length-2" @click="move(index, 1)">下移</button>
        </template>
      </div>
    </div>
    <template #footer>
      <el-button @click="draft = defaultColumnPrefs()">恢复默认</el-button>
      <el-button type="primary" @click="visible=false">完成</el-button>
    </template>
  </ElDialog>
</template>

<script setup>
import { computed, ref, toRaw } from 'vue'
import { ElDialog } from 'element-plus'
import { defaultColumnPrefs, orderedDebtColumns } from '@/composables/useDebtColumns'
import { reuseJson } from '@/utils/reuseJson'

const props = defineProps({ columns: { type: Array, required: true } })
const prefs = defineModel({ type: Object, required: true })
const emit = defineEmits(['closed'])
const visible = ref(false)
const draft = ref(defaultColumnPrefs())
const ordered = computed(() => orderedDebtColumns(props.columns, draft.value.order))
defineExpose({ visible })

function open() {
  draft.value = structuredClone(toRaw(prefs.value))
  visible.value = true
}

function toggle(key) {
  const hidden = draft.value.hidden
  const index = hidden.indexOf(key)
  if (index < 0) hidden.push(key)
  else hidden.splice(index, 1)
}

function move(index, direction) {
  const keys = ordered.value.map(col => col.key)
  const [key] = keys.splice(index, 1)
  keys.splice(index + direction, 0, key)
  draft.value.order = keys
}

// 完成、Esc、遮罩和关闭按钮沿用同一保存行为，批量更新一次表格。
function apply() {
  prefs.value = reuseJson(prefs.value, draft.value)
}
</script>

<style scoped>
.pins, .column-control, label { display: flex; align-items: center; gap: 8px; }
.pins { padding-bottom: 12px; flex-wrap: wrap; }
.column-list { overflow-y: auto; max-height: min(48dvh, 490px); overscroll-behavior: contain; }
.column-control { padding: 4px 5px; border-top: 1px solid var(--el-border-color); }
.column-control:hover { background: var(--el-fill-color-light); }
label { gap: 5px; cursor: pointer; }
input { accent-color: var(--el-color-primary); }
.column-control label { flex: 1; min-height: 23px; }
.column-control button { color: var(--el-color-primary); background: none; border: 0; cursor: pointer; }
.column-control button:disabled { color: var(--el-text-color-disabled); cursor: default; }
</style>
