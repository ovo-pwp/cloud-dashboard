import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const target = new URL('.env', root)
mkdirSync(new URL('data/exports/', root), { recursive: true })
if (existsSync(target)) {
  console.log('已有 .env，已保留本地配置。')
} else {
  const secret = () => randomBytes(20).toString('hex')
  const db = secret()
  const replacements = {
    POSTGRES_PASSWORD: db,
    DATABASE_URL: 'postgresql://dashboard_dev:' + db + '@127.0.0.1:55432/cloud_dashboard_demo',
    LOGIN_USERS: 'demo_admin=' + secret() + ':admin,demo_member=' + secret() + ':member',
    VITE_WIDGETS_ACCOUNT: 'demo_admin',
    VITE_DEBT_ACCOUNT: 'demo_member',
  }
  let env = readFileSync(new URL('.env.example', root), 'utf8')
  for (const [key, value] of Object.entries(replacements)) {
    env = env.replace(new RegExp('^' + key + '=.*$', 'm'), key + '=' + value)
  }
  writeFileSync(target, env, { flag: 'wx', mode: 0o600 })
  console.log('本地配置已生成，账号口令见 LOGIN_USERS。文件位置', fileURLToPath(target))
}
