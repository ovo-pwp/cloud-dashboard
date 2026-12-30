
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, 'src')
const MAIN = path.join(SRC, 'main.js')

/** el-table-column → ElTableColumn */
function toComponentName(tag) {
  return (
    'El' +
    tag
      .replace(/^el-/, '')
      .split('-')
      .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
      .join('')
  )
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(vue|js|ts)$/.test(e.name)) out.push(p)
  }
  return out
}

/**
 * 取出「可能写标签」的部分。
 *
 * ⚠️ 不要用 `<template>([\s\S]*?)</template>` 去截模板 ——
 *    Vue 模板里有**嵌套 `<template #default>`**（el-table 的插槽就是），
 *    非贪婪匹配会在第一个 `</template>` 就截断，后面的组件全漏扫（会漏报！）。
 *    正确做法：**去掉 `<script>` / `<style>` 区块 + 去注释**，剩下的就是模板。
 */
function tagSection(file, src) {
  let s = src
  if (file.endsWith('.vue')) {
    // 去掉 script / style 区块（里面有注释和字符串，容易误判）
    s = s.replace(/<script[^>]*>[\s\S]*?<\/script>/g, '')
    s = s.replace(/<style[^>]*>[\s\S]*?<\/style>/g, '')
  }
  // 去掉 HTML 注释与整行 // 注释
  s = s.replace(/<!--[\s\S]*?-->/g, '')
  s = s
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n')
  return s
}

const mainSrc = fs.readFileSync(MAIN, 'utf8')
const files = walk(SRC)

const missing = new Map() // 组件名 → 用到的文件
let usedTotal = 0

for (const f of files) {
  const raw = fs.readFileSync(f, 'utf8')
  const rel = path.relative(ROOT, f).replace(/\\/g, '/')
  const src = tagSection(f, raw)

  // 收集本文件用到的 el-* 标签
  const tags = new Set()
  for (const m of src.matchAll(/<el-([a-z][a-z0-9-]*)/g)) tags.add(`el-${m[1]}`)
  if (!tags.size) continue

  // 该文件自己 import 进来的 EP 组件（如 App.vue 里的 ElConfigProvider）
  const localImports = new Set()
  for (const m of raw.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]element-plus['"]/g)) {
    for (const n of m[1].split(',')) {
      const name = n.trim()
      if (name) localImports.add(name)
    }
  }

  for (const tag of tags) {
    usedTotal++
    const comp = toComponentName(tag)
    // 白名单里（main.js 出现该名字）或本文件自己 import 了 → 都算已登记
    const inWhitelist = new RegExp(`\\b${comp}\\b`).test(mainSrc)
    if (inWhitelist || localImports.has(comp)) continue
    if (!missing.has(comp)) missing.set(comp, [])
    missing.get(comp).push(rel)
  }
}

if (missing.size === 0) {
  console.log(`[check:ep] ✅ 源码用到的 ${usedTotal} 处 Element Plus 组件都已登记`)
  process.exit(0)
}

console.error('')
console.error('❌ [check:ep] 有 Element Plus 组件没登记到白名单，样式/功能会静默失效：')
console.error('')
for (const [comp, where] of [...missing.entries()].sort()) {
  console.error(`   ${comp}`)
  console.error(`      用到的地方：${[...new Set(where)].join(', ')}`)
}
console.error('')
console.error('   修法：在 src/main.js 顶部 import 里补上它，')
console.error('        并加进下面的 EP_COMPONENTS 数组。')
console.error('')
process.exit(1)
