<template>
  <span class="glass-biz-lens" aria-hidden="true" :style="{ '--glass-index': index }">
    <span ref="surface" class="glass-biz-surface"><span class="glass-biz-refraction"></span></span>
  </span>
</template>

<script setup>
import { onUnmounted, ref, watch } from 'vue'

const props = defineProps({ index: { type: Number, required: true } })
const surface = ref(null)
let stretch = null

watch(() => props.index, (index, previous) => {
  stretch?.cancel()
  if (!surface.value?.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  const direction = Math.sign(index - previous)
  stretch = surface.value.animate([
    { transform: 'none' },
    { offset: .36, transform: `translateX(${-direction * 2}px) scale(1.14, .94)` },
    { offset: .68, transform: `translateX(${direction}px) scale(.98, 1.02)` },
    { transform: 'none' },
  ], { duration: 320, easing: 'ease-out' })
})
onUnmounted(() => stretch?.cancel())
</script>
