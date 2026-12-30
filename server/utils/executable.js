
import fs from 'node:fs'
import path from 'node:path'

/**
 * @param {string} cmd 绝对/相对路径，或命令名（如 python3）
 * @returns {string|null} 解析到的真实路径；找不到返回 null
 */
export function resolveExecutable(cmd) {
  if (!cmd) return null
  if (cmd.includes('/') || cmd.includes('\\')) return fs.existsSync(cmd) ? cmd : null

  // Windows 下命令名可能带 .exe/.cmd/.bat 后缀，Linux 下就是原名
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : ['']
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue
    for (const ext of exts) {
      const candidate = path.join(dir, cmd + ext)
      try {
        if (fs.existsSync(candidate)) return candidate
      } catch {
        /* 个别目录无权限，跳过继续找 */
      }
    }
  }
  return null
}
