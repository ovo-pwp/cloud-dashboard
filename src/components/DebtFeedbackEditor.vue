<template>
  <el-input ref="input" v-model="draft" type="textarea" :rows="1" :autosize="{ minRows: 1, maxRows: 4 }"
    placeholder="填写进度反馈（Enter 保存，Esc 取消）" @blur="emit('save', draft)" @keydown="onKeydown" />
</template>

<script setup>
import { onMounted, ref } from 'vue'

// 草稿留在输入框内，每次按键只更新当前单元格。
const props = defineProps({ note: String })
const emit = defineEmits(['save', 'cancel'])
const draft = ref(props.note || '')
const input = ref(null)
onMounted(() => input.value.focus())

function onKeydown(event) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Enter') {
    event.preventDefault()
    emit('save', draft.value)
  } else if (event.key === 'Escape') {
    event.stopPropagation()
    emit('cancel')
  }
}
</script>
