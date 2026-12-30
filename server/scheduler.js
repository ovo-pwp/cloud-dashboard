/**
 * 定时轮询调度器：定期从金山文档/WPS 拉取最新数据并自动导入 PostgreSQL
 *
 * 工作流：
 *   1. 定时调用 kdocs_pull.py 拉取本轮指定的表，落到 IMPORT_WATCH_FOLDER
 *   2. 拉取完成后，直接对目标文件执行 importExcel / importCustomerPlatformUnpaid
 *   3. 失败静默重试（记录日志），不中断后端服务
 *
 * 配置（.env）：
 *   KDOCS_SCHEDULER_ENABLED=true        # 是否启用（默认 false）
 *   KDOCS_SCHEDULER_INTERVAL_MIN=60     # 未开票、客户平台未回款
 *   KDOCS_INVOICE_INTERVAL_MIN=10       # 已开票未回款与客户开票明细
 *   REPORTS_REFRESH_HOURS=6             # 客户对账明细
 *   PYTHON_PATH=python # Python 路径
 *   KDOCS_PULL_SCRIPT=scripts/kdocs_pull.py  # 抓取脚本路径
 *   IMPORT_WATCH_FOLDER=data/exports  # 导出目录
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import { resolveExecutable } from './utils/executable.js'

import { pool, query } from './db/pool.js'
import { runSourceBatch, selectedSources, syncSources, summarizeResults } from './services/syncSources.js'
// 每天备份一次数据库：历史快照不可再生（源表只有「当前状态」），丢了无法重建
import { runBackup } from './services/dbBackup.js'
// 「当日回款」自动标注：判断每笔是真回款 / 补录 / 源表删行（2026-10-27 使用者要求「每天都是这样」）
import { autoAnnotatePayments } from './services/autoNote.js'
// 客户欠款 · 每日快照（2026-11-19 使用者：「每天的变化记录起来，好知道有没有发生变化」）
import { writeCustomerDailySnapshot } from './services/customerDaily.js'

/**
 * 抓取前要求的**系统可用内存**下限（MB）。
 * 低于这个值就不启动 Python 拉数（2026-11-19：内存不足导致进程被系统终止）。
 * 可用环境变量 SYNC_MIN_FREE_MEM_MB 调整；设成 0 可关闭这个闸门。
 */
const configuredFreeMB = Number(process.env.SYNC_MIN_FREE_MEM_MB ?? 700)
const SYNC_MIN_FREE_MEM_MB = Number.isFinite(configuredFreeMB) ? Math.max(0, configuredFreeMB) : 700
import {
  acquireSyncLock,
  releaseSyncLock,
  pushSyncLog,
  readSourceResults,
} from './services/syncRunner.js'

// ------------------------------------------------------------
// 配置
// ------------------------------------------------------------
const ENABLED = process.env.KDOCS_SCHEDULER_ENABLED === 'true'
const INTERVAL_MIN = Math.max(1, Number(process.env.KDOCS_SCHEDULER_INTERVAL_MIN) || 60)
const INVOICE_INTERVAL_MIN = Math.max(1, Number(process.env.KDOCS_INVOICE_INTERVAL_MIN) || 10)
const RECON_HOURS = Math.max(1, Number(process.env.REPORTS_REFRESH_HOURS) || 6)
const MINUTE = 60_000
const INTERVAL_MS = Math.min(INTERVAL_MIN, INVOICE_INTERVAL_MIN, RECON_HOURS * 60) * MINUTE
const invoiceSources = selectedSources('billed_unpaid')
const standardSources = syncSources.filter(source => !invoiceSources.includes(source) && source.key !== 'customer_recon')

// 按计划时点计时；失败或跳过的组不推进下次时间。重试不会重抓刚更新的组。
export function createSourceSchedule(invoiceMin = INVOICE_INTERVAL_MIN, standardMin = INTERVAL_MIN, reconHours = RECON_HOURS) {
  const groups = [
    { sources: invoiceSources, period: invoiceMin * MINUTE, next: 0 },
    { sources: standardSources, period: standardMin * MINUTE, next: 0 },
    { sources: selectedSources('customer_recon'), period: reconHours * 60 * MINUTE, next: 0 },
  ]
  return {
    due(slot) {
      return groups.filter(group => group.next <= slot).flatMap(group => group.sources)
    },
    completed(slot, results) {
      const done = new Set(results.filter(r => ['updated', 'unchanged'].includes(r.status)).map(r => r.key))
      for (const group of groups) {
        if (group.sources.every(source => done.has(source.key))) group.next = slot + group.period
      }
    },
  }
}
const sourceSchedule = createSourceSchedule()
let restoreSchedule = true

async function dueSources(slot) {
  if (restoreSchedule) {
    // 服务重启时沿用最近的自动同步回执，避免没到期的慢表也被重新拉取。
    const { rows } = await query(`
      SELECT started_at, log FROM sync_run
       WHERE trigger='scheduler' AND NOT active AND log LIKE '%SYNC_RESULTS %'
         AND started_at >= now() - make_interval(mins => $1)
       ORDER BY id ASC`, [Math.ceil(Math.max(INTERVAL_MIN, RECON_HOURS * 60, INVOICE_INTERVAL_MIN))])
    const now = Date.now()
    for (const row of rows) {
      const results = readSourceResults(row.log.split('\n'))
      if (results) {
        const slow = results.filter(r => !invoiceSources.some(source => source.key === r.key))
        sourceSchedule.completed(slot - Math.max(0, now - new Date(row.started_at).getTime()), slow)
      }
    }
    restoreSchedule = false
  }
  return sourceSchedule.due(slot)
}

const PYTHON =
  process.env.PYTHON_PATH ||
  (process.platform === 'win32' ? 'python' : 'python3')

// PYTHON 可能是绝对路径（本机 Windows），也可能是命令名（容器里的 python3）。
// 必须经 resolveExecutable 解析 —— 直接 existsSync('python3') 恒为 false，
// 会让定时同步永远卡在「Python 不存在」。
const PYTHON_BIN = resolveExecutable(PYTHON)

const PULL_SCRIPT =
  process.env.KDOCS_PULL_SCRIPT ||
  'scripts/kdocs_pull.py'

// 抓取输出目录：优先 EXPORT_DIR（与 sync.js 同一个变量），
// 再退回 IMPORT_WATCH_FOLDER（监控目录，本项目里与导出目录是同一个），避免两处配岔
const EXPORT_DIR = (
  process.env.EXPORT_DIR ||
  process.env.IMPORT_WATCH_FOLDER ||
  'data/exports'
).replace(/\\/g, '/')

// ------------------------------------------------------------
// 工具函数
// ------------------------------------------------------------

/** 本轮同步的日志缓冲，结束时落库到 sync_run.log */
let runLines = []

/** 仅打印到控制台的启动提示（不进网页端同步日志，避免干扰同步记录） */
function notice(msg) {
  console.log('[scheduler] ' + msg)
}

function log(...args) {
  const ts = new Date().toLocaleString('zh-CN', { hour12: false })
  console.log('[scheduler] ' + ts, ...args)
  // 同步进「系统管理」页的同步日志，网页端能看到定时任务在干什么
  pushSyncLog(`[scheduler] ${args.join(' ')}`)
  if (runLines.length < 400) runLines.push(args.join(' '))
}

function errLog(...args) {
  const ts = new Date().toLocaleString('zh-CN', { hour12: false })
  console.error('[scheduler] ' + ts, ...args)
  pushSyncLog(`[scheduler] ${args.join(' ')}`)
  if (runLines.length < 400) runLines.push(args.join(' '))
}

/** 每轮按相同的数据源清单抓取并入库。 */
function pull(sources) {
  return new Promise((resolve) => {
    if (!existsSync(PULL_SCRIPT)) {
      errLog('kdocs_pull.py 不存在: ' + PULL_SCRIPT)
      resolve({ ok: false })
      return
    }
    if (!PYTHON_BIN) {
      errLog('Python 不存在: ' + PYTHON)
      resolve({ ok: false })
      return
    }

    // 仅抓取本轮约定的表，避免外部脚本增加其他表后被自动拉取。
    const args = [PULL_SCRIPT, ...sources.map(source => source.kdocsName)]
    log('开始从金山文档拉取 ' + sources.length + ' 张表…')
    const child = spawn(PYTHON_BIN, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    child.stdout.on('data', (chunk) => process.stdout.write(chunk))
    child.stderr.on('data', (chunk) => process.stderr.write(chunk))

    child.on('close', (code) => {
      // exit 0=全部成功 1=部分失败 3=无凭证 4=连不上 5=凭证失效
      if (code === 0) {
        log('拉取完成 ✓')
        resolve({ ok: true })
      } else if (code === 1) {
        log('拉取部分失败（仍有部分表可能已更新）')
        resolve({ ok: true }) // 允许部分成功
      } else if (code) {
        // 2026-11-16 记录、2026-11-19 纠正：3221225786 = 0xC000013A（STATUS_CONTROL_C_EXIT）
        //   = **进程被终止信号杀死**，**不是**内存不足（当时误判了）。
        //   本机页面文件 C:2G + E:15G，提交上限 32.8G，峰值才 23G，内存一直够用。
        //   真实常见原因：
        //     ① 拉数进程被**进程树清理**连带杀掉（WorkBuddy 会话结束、或别处重启 PM2）
        //     ② pm2 restart 时正好有一轮同步在跑 → 子进程被一起带走
        //   表现为「只跑 2 秒、没有任何输出、exit=3221225786」，下一轮自己就好。
        const reason =
          {
            3: '无凭证',
            4: '连不上服务',
            5: '凭证失效',
            3221225786: '拉数进程被终止（常因进程树清理或 PM2 重启连带杀掉，下一轮自动恢复）',
          }[code] || 'exit=' + code
        errLog('拉取失败: ' + reason)
        resolve({ ok: false })
      } else {
        resolve({ ok: false })
      }
    })

    child.on('error', (spawnErr) => {
      errLog('拉取进程启动失败: ' + spawnErr.message)
      resolve({ ok: false })
    })
  })
}

// ------------------------------------------------------------
// 主循环
// ------------------------------------------------------------

/** 单次完整周期：抢锁 → 拉取 → 导入 → 释放锁 */
/**
 * 执行一轮「抓取 → 导入」。
 *
 * 返回值用于决定下次调度（2026-09-30 新增）：
 *   'ok'      —— 全部成功，回到正常周期
 *   'failed'  —— 抓取/导入失败，值得**短间隔重试**（多半是网络还没就绪/临时抖动）
 *   'skipped' —— 被同步锁挡住（网页端手动同步正在跑），**不该重试**，
 *                否则会和正在跑的那次打架
 */
async function runSyncTick(slot) {
  const sources = await dueSources(slot)
  if (!sources.length) return 'ok'
  // 与网页端「立即同步」共用同一把锁（数据库层面原子互斥），避免两边同时写库
  const lock = await acquireSyncLock({ trigger: 'scheduler' })
  if (!lock.ok) {
    log('已有同步任务在执行（网页端手动同步或上一轮尚未结束），本轮跳过')
    return 'skipped'
  }
  runLines = []

  let okAll = false
  let shouldRetry = true
  let results = []
  let message = ''
  try {
    // 🔴 2026-11-19 内存闸门：可用内存极低时不启动 Python 拉数（保护性措施）。
    //   ⚠️ 说明：exit=3221225786 的真因**不是**内存不足（是进程被终止信号杀死），
    //   但这个闸门本身无害 —— 真的只剩几百 MB 时，拉数也容易出别的岔子。
    //   可用环境变量 SYNC_MIN_FREE_MEM_MB 调整；设成 0 可关闭。
    const freeMB = Math.round(os.freemem() / 1024 / 1024)
    if (freeMB < SYNC_MIN_FREE_MEM_MB) {
      message = `定时同步：系统可用内存仅 ${freeMB} MB（阈值 ${SYNC_MIN_FREE_MEM_MB} MB），本轮跳过抓取，等内存缓和后自动恢复`
      log(message)
      results = sources.map(({ key, label }) => ({ key, label, status: 'skipped', reason: '可用内存不足' }))
      return 'failed'
    }

    results = await runSourceBatch({
      pool, sources, dir: EXPORT_DIR, pull, log,
    })
    const updated = new Set(results.filter((row) => row.status === 'updated').map((row) => row.key))
    sourceSchedule.completed(slot, results)
    const summary = summarizeResults(results)
    okAll = summary.ok
    shouldRetry = summary.retry

    if (updated.has('billed_unpaid') && updated.has('customer_invoice')) {
      try {
        const an = await autoAnnotatePayments('billed_unpaid')
        if (an.skipped) log('  · 回款备注自动标注跳过：' + (an.reason || ''))
        else log(`  ✓ 回款备注自动标注：写 ${an.written} 条、保留人工 ${an.keptManual} 条`)
      } catch (noteErr) {
        errLog('  ⚠ 回款备注自动标注失败: ' + noteErr.message)
      }
    }

    if (updated.has('billed_unpaid') || updated.has('shipped_uninvoiced')) {
      try {
        const snap = await writeCustomerDailySnapshot(pool)
        log(`  · 客户欠款日快照：${snap.snapshotDate}（${snap.rows} 个客户）`)
      } catch (snapErr) {
        errLog('  ⚠ 客户欠款日快照写入失败: ' + snapErr.message)
      }
    }

    message = '定时同步完成，' + summary.message + '（' + sources.map(s => s.label).join('、') + '）'
    log(message)
  } catch (syncErr) {
    message = '定时同步异常：' + syncErr.message
    errLog(message)
  } finally {
    if (results.length) {
      const receipt = 'SYNC_RESULTS ' + JSON.stringify(results)
      pushSyncLog(receipt)
      runLines.push(receipt)
    }
    await releaseSyncLock(lock.id, {
      ok: okAll,
      step: okAll ? 'done' : 'error',
      message,
      log: runLines.length ? runLines.join('\n') : null,
    })
    runLines = []
  }
  return shouldRetry ? 'failed' : 'ok'
}

/**
 * 一轮调度 = 同步 + 每日备份。
 *
 * 备份**独立于同步**：无论同步返回 ok / failed / skipped（含上面的提前 return），
 * 都保证备份被执行 —— 所以放在外层的 finally 里，而不是 runSyncTick 内部。
 * 备份失败只记日志，绝不影响同步结果。
 */
async function tick(slot) {
  try {
    return await runSyncTick(slot)
  } finally {
    await dailyBackup()
    await dailyCleanup()
  }
}

/** 每天备份一次数据库；同一天只做一次 */
async function dailyBackup() {
  try {
    const b = await runBackup()
    if (b.error) {
      errLog('数据库备份失败：' + b.error)
    } else if (!b.skipped) {
      log(`数据库已备份：${b.file.split(/[\\/]/).pop()}（${(b.bytes / 1024 / 1024).toFixed(2)} MB）`)
      if (b.pruned?.length) log(`已清理旧备份：${b.pruned.join(', ')}`)
    }
  } catch (e) {
    errLog('数据库备份异常：' + e.message)
  }
}

/**
 * 每天清理一次登录日志（2026-10-17 加）。
 * 原来 login_log 只增不删（9-20～10-17 已 897 条）；按 LOGIN_LOG_KEEP_DAYS（默认 180 天，最低 30）删旧记录。
 * ⚠️ 与备份一样用 try 包住：清理失败绝不影响同步。
 */
async function dailyCleanup() {
  try {
    const days = Math.max(30, Number(process.env.LOGIN_LOG_KEEP_DAYS) || 180)
    const { rowCount } = await query(
      `DELETE FROM login_log WHERE created_at < NOW() - make_interval(days => $1)`,
      [days]
    )
    if (rowCount) log(`已清理登录日志：${rowCount} 条（保留最近 ${days} 天）`)
  } catch (e) {
    errLog('登录日志清理失败：' + e.message)
  }
}

// ------------------------------------------------------------
// 入口
// ------------------------------------------------------------

/**
 * 启动定时调度器。
 * 启动时立即执行一次 tick()，之后按 INTERVAL_MS 周期执行。
 * 仅在 KDOCS_SCHEDULER_ENABLED=true 时启用。
 */
export function startScheduler() {
  if (!ENABLED) {
    notice('KDOCS_SCHEDULER_ENABLED 未开启，跳过定时轮询。')
    return
  }
  if (!existsSync(PULL_SCRIPT)) {
    notice('KDOCS_SCHEDULER_ENABLED=true，但找不到 kdocs_pull.py: ' + PULL_SCRIPT)
    notice('   请设置 KDOCS_PULL_SCRIPT 环境变量或在 .env 中指定正确路径')
    return
  }
  if (!existsSync(EXPORT_DIR)) {
    notice('导出目录不存在，定时轮询跳过: ' + EXPORT_DIR)
    notice('   请创建目录或修改 .env 中的 IMPORT_WATCH_FOLDER')
    return
  }

  log(`定时轮询已启动：已开票未回款与客户开票明细每 ${INVOICE_INTERVAL_MIN} 分钟，未开票与客户平台每 ${INTERVAL_MIN} 分钟，客户对账明细每 ${RECON_HOURS} 小时`)
  log('  Python:  ' + PYTHON)
  log('  脚本:    ' + PULL_SCRIPT)
  log('  导出目录: ' + EXPORT_DIR)

  // 启动时检查每组的上次更新时间。
  schedule(0, 'startup', performance.now() + INTERVAL_MS)
}

// ------------------------------------------------------------
// 定时任务串行执行，短间隔重试不推迟下一轮正常取数。

/**
 * 失败后的重试间隔（毫秒）。默认 2 分钟 → 5 分钟 → 15 分钟。
 *
 * 可用 `KDOCS_SCHEDULER_RETRY_MIN` 覆盖（逗号分隔的分钟数），
 * 例如 `0.1,0.2` 表示 6 秒、12 秒 —— 主要是给演练/排查用，
 * 便于在不改代码的前提下观察重试是否真的发生。
 */
const RETRY_DELAYS = (process.env.KDOCS_SCHEDULER_RETRY_MIN || '2,5,15')
  .split(',')
  .map((s) => Number(String(s).trim()))
  .filter((n) => Number.isFinite(n) && n > 0)
  .map((min) => Math.round(min * 60 * 1000))

/**
 * 决定下一轮该等多久。**纯函数**，抽出来是为了能单测 ——
 * 调度逻辑写错（比如失败后不回退、一直 2 分钟重试）会静默持续跑，
 * 肉眼很难发现，必须有断言守着。
 *
 * @param {'ok'|'failed'|'skipped'} result 本轮结果
 * @param {number} retryIdx 已重试次数
 * @returns {{ delayMs: number, nextRetryIdx: number, reason: string }}
 */
export function computeNextDelay(result, retryIdx, intervalMs = INTERVAL_MS, retryDelays = RETRY_DELAYS) {
  // 成功、或被锁跳过（说明另一路同步在跑，跟着重试会打架）→ 回正常周期
  if (result === 'ok') {
    return { delayMs: intervalMs, nextRetryIdx: 0, reason: retryIdx > 0 ? '重试后已成功' : '正常周期' }
  }
  if (result === 'skipped') {
    return { delayMs: intervalMs, nextRetryIdx: 0, reason: '被同步锁跳过' }
  }
  // 失败：还有重试额度就短间隔再来，否则回正常周期
  if (retryIdx < retryDelays.length) {
    return {
      delayMs: retryDelays[retryIdx],
      nextRetryIdx: retryIdx + 1,
      reason: `失败重试第 ${retryIdx + 1}/${retryDelays.length} 次`,
    }
  }
  return { delayMs: intervalMs, nextRetryIdx: 0, reason: '重试用尽，回正常周期' }
}

// 按开始时间保持固定节拍，长任务错过的轮次不补跑，避免并发或连续重抓。
export function scheduleAfterTick(result, index, nextRegularAt, now, intervalMs = INTERVAL_MS, retries = RETRY_DELAYS) {
  if (nextRegularAt <= now) {
    nextRegularAt += (Math.floor((now - nextRegularAt) / intervalMs) + 1) * intervalMs
  }
  const next = computeNextDelay(result, index, intervalMs, retries)
  if (result === 'failed' && next.nextRetryIdx && now + next.delayMs < nextRegularAt) {
    return { ...next, nextRegularAt }
  }
  return {
    delayMs: nextRegularAt - now, nextRegularAt: nextRegularAt + intervalMs, nextRetryIdx: 0,
    reason: result === 'failed' ? '下个周期重试' : next.reason,
  }
}

let retryIdx = 0
let timer = null

/** 延迟的可读文案：小于 1 分钟显示秒（演练时会配到秒级，显示「0 分钟后」很怪） */
function fmtDelay(ms) {
  return ms < 60000 ? `${Math.round(ms / 1000)} 秒` : `${Math.round(ms / 60000)} 分钟`
}

/**
 * 安排下一轮。
 * @param {number} delayMs 延迟
 * @param {string} why     只进控制台日志（不进网页端同步日志，避免污染同步记录）
 */
function schedule(delayMs, why, nextRegularAt) {
  if (timer) clearTimeout(timer)
  if (why && delayMs > 0) {
    notice(`下一轮：${fmtDelay(delayMs)}后（${why}）`)
  }
  timer = setTimeout(async () => {
    let result = 'failed'
    try {
      result = await tick(Math.round(nextRegularAt - INTERVAL_MS))
    } catch (err) {
      errLog('定时拉取失败: ' + err.message)
      result = 'failed'
    }
    const next = scheduleAfterTick(result, retryIdx, nextRegularAt, performance.now())
    retryIdx = next.nextRetryIdx
    schedule(next.delayMs, next.reason, next.nextRegularAt)
  }, delayMs)
}
