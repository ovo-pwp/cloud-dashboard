/**
 * 一键同步：从金山文档抓取最新数据 → 导入 PostgreSQL → 网页看板自动刷新
 *
 * 用法：
 *   node sync.js            # 同步未回款、客户开票、未开票和客户平台
 *   node sync.js --source customer_recon  # 只同步客户对账明细
 *   node sync.js --pull     # 只抓取（不入库）
 *   node sync.js --import   # 只入库（用已抓好的本地文件，不重新抓取）
 *   node sync.js --all      # 手动全量同步五张表，只导入本轮抓取的文件
 *
 * 依赖：kdocs_pull.py（看板模板目录）+ kdocs_token.txt 凭证
 */


import 'dotenv/config'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pool } from './server/db/pool.js'
import { regularSources, runSourceBatch, selectedSources } from './server/services/syncSources.js'
import { setTimeout as delay } from 'node:timers/promises'
import { resolveExecutable } from './server/utils/executable.js'

// 抓取脚本 / Python / 导出目录全部走环境变量，便于容器化部署
// （Windows 本机跑时用 .env 里的值即可，默认值与原来一致）
const PY =
  process.env.PYTHON_PATH ||
  'C:/Users/Administrator/.workbuddy/binaries/python/envs/default/Scripts/python.exe'
const KDOCS_PULL =
  process.env.KDOCS_PULL_SCRIPT || 'C:/Users/Administrator/Desktop/看板模板/kdocs_pull.py'
const EXPORT_DIR =
  process.env.EXPORT_DIR || process.env.IMPORT_WATCH_FOLDER || 'C:/Users/Administrator/Desktop/应收看板-数据导出'

// PY 在本机 Windows 是绝对路径，在容器里是命令名（python3）。
// 命令名必须经 PATH 解析 —— 直接 existsSync('python3') 恒为 false，
// 会让同步永远停在「找不到 Python」（容器化部署时踩过这个坑）。
const PY_BIN = resolveExecutable(PY)


function log(msg) {
  console.log(msg)
}

/** 抓取金山文档数据（kdocs_pull.py 会把 xlsx 落到 EXPORT_DIR） */
function pull(tables = regularSources) {
  log('\n=== [1/2] 从金山文档抓取最新数据 ===')
  if (!fs.existsSync(KDOCS_PULL)) {
    log(`✖ 找不到抓取脚本：${KDOCS_PULL}`)
    return { ok: false }
  }
  if (!PY_BIN) {
    log(`✖ 找不到 Python：${PY}`)
    return { ok: false }
  }

  const res = spawnSync(PY_BIN, [KDOCS_PULL, ...tables.map((table) => table.kdocsName)], {
    encoding: 'utf8',
    stdio: 'inherit',
  })

  if (res.error) {
    log(`✖ 抓取进程启动失败：${res.error.message}`)
    return { ok: false }
  }

  // kdocs_pull.py 退出码：0=成功 1=部分失败 2=表名错 3=无凭证 4=连不上 5=凭证失效
  if (res.status === 3) {
    log('✖ 未配置金山文档凭证。请把 Token 写入 看板模板/kdocs_token.txt')
    return { ok: false }
  }
  if (res.status === 5) {
    log('✖ 金山文档凭证已失效，请重新获取 Token 写入 看板模板/kdocs_token.txt')
    return { ok: false }
  }
  if (res.status === 4) {
    log('✖ 连不上金山文档服务，请检查网络后重试')
    return { ok: false, retryable: true }
  }
  log(res.status === 0 ? '✔ 抓取完成' : `⚠ 抓取未全部完成（退出码 ${res.status}）`)
  return { ok: res.status === 0 || res.status === 1, retryable: res.status === 1 }
}

async function syncSelected(sources, offline = false) {
  if (!sources.length) throw new Error('请选择有效的数据源')
  let pullResult
  const run = (selected) => runSourceBatch({
    pool, sources: selected, dir: EXPORT_DIR, log, offline,
    pull(tables) {
      pullResult = pull(tables)
      return pullResult
    },
  })
  const results = await run(sources)
  const failed = sources.filter((table) => results.some((row) => row.key === table.key && row.status === 'failed'))
  if (failed.length && pullResult?.retryable) {
    log(`2 秒后重新拉取 ${failed.length} 张失败的表`)
    await delay(2000)
    for (const retry of await run(failed)) {
      results[results.findIndex((result) => result.key === retry.key)] = retry
    }
  }
  log(`SYNC_RESULTS ${JSON.stringify(results)}`)
  if (results.some(({ status }) => status === 'failed' || status === 'skipped')) return pullResult?.ok === false ? 1 : 2
  return 0
}

async function main() {
  const args = process.argv.slice(2)
  const sources = args.includes('--all') ? selectedSources('all')
    : args.includes('--source') ? selectedSources(args[args.indexOf('--source') + 1])
    : regularSources
  if (!sources.length) throw new Error('请选择有效的数据源')
  if (args.includes('--pull')) {
    const result = pull(sources)
    process.exitCode = result.ok && !result.retryable ? 0 : 1
  } else {
    process.exitCode = await syncSelected(sources, args.includes('--import'))
  }
  await pool.end()
}

main().catch(async (err) => {
  console.error('\n✖ 执行异常：', err)
  await pool.end()
  process.exit(1)
})
