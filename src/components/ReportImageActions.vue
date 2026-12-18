<template>
  <div class="report-actions no-export glass-controls">
    <el-button v-glass-motion class="glass-motion" size="small" :loading="generating === 'preview'" :disabled="disabled || !!generating"
      @click="generate('preview')">汇报预览</el-button>
    <el-button v-glass-motion class="glass-motion" type="primary" plain size="small" :loading="generating === 'download'"
      :disabled="disabled || !!generating" @click="generate('download')">导出看板图片</el-button>
  </div>

  <ElDialog v-model="previewOpen" title="汇报预览" width="min(1420px, calc(100vw - 24px))"
    align-center :append-to-body="!inlinePreview" destroy-on-close class="finance-glass-dialog" modal-class="finance-glass-overlay"
    @closed="previewUrl = ''">
    <div class="report-image-frame" :class="{ zoomed }" tabindex="0" aria-label="看板图片预览">
      <img v-if="previewUrl" :src="previewUrl" alt="包含当前数据日期、指标与表格的看板汇报图片" />
    </div>
    <template #footer>
      <div class="report-preview-actions glass-controls">
        <el-button v-glass-motion class="glass-motion" :aria-pressed="zoomed" @click="zoomed = !zoomed">{{ zoomed ? '适合窗口' : '放大查看' }}</el-button>
        <el-button v-glass-motion class="glass-motion" type="primary" @click="saveImage(previewUrl, previewName)">下载 PNG</el-button>
      </div>
    </template>
  </ElDialog>
</template>

<script setup>
import { vGlassMotion } from '@/utils/glassMotion'
import { ref } from 'vue'
import { ElDialog, ElMessage } from 'element-plus'
import { toPng } from 'html-to-image'
import { captureWithFullWidth } from '@/utils/exportSize'

const props = defineProps({
  target: { type: Object, default: null },
  disabled: Boolean,
  inlinePreview: Boolean,
  filename: { type: String, required: true },
  background: { type: String, default: '#ffffff' },
  minWidth: { type: Number, default: 1200 },
  minHeight: { type: Number, default: 0 },
})

const generating = ref('')
const previewOpen = ref(false)
const previewUrl = ref('')
const previewName = ref('')
const zoomed = ref(false)

function saveImage(url, filename) {
  if (!url) return
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
}

async function generate(action) {
  if (!props.target || props.disabled || generating.value) return
  generating.value = action
  const filename = props.filename
  const target = props.target
  target.classList.add('is-report-capture')
  try {
    const url = await captureWithFullWidth(target, toPng, {
      backgroundColor: props.background,
      cacheBust: true,
      filter: (node) => !(node instanceof Element && node.classList.contains('no-export')),
    }, { minWidth: props.minWidth, minHeight: props.minHeight })
    if (action === 'download') {
      saveImage(url, filename)
    } else {
      previewUrl.value = url
      previewName.value = filename
      zoomed.value = false
      previewOpen.value = true
    }
  } catch (err) {
    console.error('[看板图片] 生成失败:', err)
    ElMessage.error('生成看板图片失败，请重试')
  } finally {
    target.classList.remove('is-report-capture')
    generating.value = ''
  }
}
</script>

<style scoped>
.report-actions, .report-preview-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.report-actions :deep(.el-button + .el-button), .report-preview-actions :deep(.el-button + .el-button) { margin-left: 0; }
.report-image-frame { width: 100%; max-height: 62dvh; overflow: auto; background: #f0f5f5; border: 1px solid #dbe8e9; border-radius: 8px; }
.report-image-frame img { display: block; max-width: 100%; height: auto; margin-inline: auto; }
.report-image-frame.zoomed img { max-width: none; width: 150%; }
.report-preview-actions { justify-content: flex-end; }
</style>

