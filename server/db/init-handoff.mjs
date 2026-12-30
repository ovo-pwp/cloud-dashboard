/**
 * 首次启动前，在新建的空 PostgreSQL 开发库运行 node server/db/init-handoff.mjs。
 * --check 仅检查本地 SQL，不读取 .env、不连接数据库。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

const readSql = name => readFileSync(new URL(name, import.meta.url), 'utf8')
class HandoffError extends Error {}

// 只读取建表部分，拒绝执行非预期语句。
export function handoffStatements() {
  const base = readSql('schema.sql')
  const start = base.search(/^CREATE TABLE import_batch\s*\(/m)
  if (start < 0) throw new HandoffError('schema.sql 缺少 import_batch 定义')
  const statements = [base.slice(start), readSql('handoff.sql')]
    .flatMap(sql => sql.replace(/--[^\n]*/g, '').split(';'))
    .map(sql => sql.trim()
      .replace(/^CREATE OR REPLACE VIEW /i, 'CREATE VIEW ')
      .replace(/^CREATE (TABLE|INDEX) IF NOT EXISTS /i, 'CREATE $1 '))
    .filter(Boolean)
  const allowed = /^(CREATE (TABLE|VIEW|(?:UNIQUE )?INDEX) |COMMENT ON (TABLE|COLUMN) |ALTER TABLE receivable_detail ADD COLUMN manual_reminder text$)/i
  if (statements.some(sql => !allowed.test(sql))) throw new HandoffError('存在非建表语句，请检查初始化 SQL')
  const tables = statements.filter(sql => sql.startsWith('CREATE TABLE '))
  const views = statements.filter(sql => sql.startsWith('CREATE VIEW '))
  if (tables.length !== 12 || views.length !== 6) throw new HandoffError('预期 12 张表、6 个视图，请检查初始化 SQL')
  return statements
}

// 查询系统目录，避免信息架构视图因权限不足而遗漏已有业务表。
const checkDatabase = `
  SELECT current_database() AS name,
         EXISTS (SELECT FROM pg_namespace
                 WHERE nspname NOT IN ('public', 'information_schema') AND nspname !~ '^pg_')
      OR EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace)
      OR EXISTS (SELECT FROM pg_proc WHERE pronamespace = 'public'::regnamespace)
      OR EXISTS (SELECT FROM pg_type WHERE typnamespace = 'public'::regnamespace)
      OR EXISTS (SELECT FROM pg_extension WHERE extname <> 'plpgsql')
      OR EXISTS (SELECT FROM pg_largeobject_metadata) AS occupied`

export async function initializeEmptyDatabase(client, database) {
  const statements = handoffStatements()
  await client.query('BEGIN')
  try {
    await client.query('SET LOCAL search_path TO public')
    await client.query("SET LOCAL lock_timeout = '5s'")
    await client.query("SELECT pg_advisory_xact_lock(hashtext('cloud-dashboard:handoff'))")
    const { rows: [target] } = await client.query(checkDatabase)
    if (target.name !== database || /^(?:postgres|template0|template1)$/i.test(target.name)) {
      throw new HandoffError('请指定独立的新开发库，不能使用系统库或与配置不符的库')
    }
    if (target.occupied !== false) throw new HandoffError('目标库非空，已拒绝初始化。请新建空开发库')
    for (const sql of statements) await client.query(sql)
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  }
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length === 1 && args[0] === '--check') {
    handoffStatements()
    console.log('本地 SQL 结构检查通过，12 张表、6 个视图。未连接数据库。')
    return
  }
  if (args.length) throw new HandoffError('请运行 node server/db/init-handoff.mjs [--check]')

  const { config } = await import('dotenv')
  config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true })
  const connectionString = process.env.DATABASE_URL
  let database
  try {
    const url = new URL(connectionString)
    if (/^postgres(?:ql)?:$/.test(url.protocol) && url.hostname && /^\/[^/]+$/.test(url.pathname)) {
      database = decodeURIComponent(url.pathname.slice(1))
    }
  } catch { /* 无效连接串不得出现在终端日志 */ }
  if (!database) throw new HandoffError('请在项目 .env 或环境变量中指定带主机名和开发库名的 DATABASE_URL')

  const { Client } = await import('pg')
  const client = new Client({ connectionString, connectionTimeoutMillis: 10000 })
  try {
    await client.connect()
    await initializeEmptyDatabase(client, database)
    console.log('空开发库已初始化，12 张表、6 个视图。未导入任何数据。')
  } finally {
    await client.end()
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(error => {
    if (error instanceof HandoffError) console.error(error.message)
    else console.error(`初始化失败（${error.code || '未知错误'}），请检查连接配置、库权限和表结构。`)
    process.exitCode = 1
  })
}
