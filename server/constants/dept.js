import { existsSync, readFileSync } from 'node:fs'

const configPath = new URL('../../config/business.local.json', import.meta.url)
const settings = existsSync(configPath)
  ? JSON.parse(readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''))
  : {}

export const DEPT_BY_MANAGER = settings.departmentByManager ?? {}

export const DEPT_ALIASES = {
  大客户中心: '大项目部',
  大客户部: '大项目部',
}

/** 标准战队集合（其它值都算异常，需要人工确认） */
export const STD_DEPTS = new Set([
  '大项目部', '销售一部', '销售二部', '销售三部',
  '销售四部', '销售五部', '管理战队', '综合拓展战队',
])

/**
 * 归一化一个部门的显示值。
 * 优先级：负责人映射 > 旧名别名 > 原值
 */
export function normalizeDept(dept, salesperson) {
  const sp = String(salesperson || '').trim()
  const d = String(dept || '').trim()

  // 1) 人名在权威表里 ⇒ 以表为准（表里的人一律固定归属）
  if (DEPT_BY_MANAGER[sp]) return DEPT_BY_MANAGER[sp]
  // 2) 部门本身是旧名
  if (DEPT_ALIASES[d]) return DEPT_ALIASES[d]
  // 3) 部门值本身是负责人名（源表把业务员填进部门列的情况）
  if (DEPT_BY_MANAGER[d]) return DEPT_BY_MANAGER[d]
  return d
}


export const SALESMAN_ALIAS = settings.salesmanAlias ?? {}

/** 把业务员名换成看板显示名（无别名原样返回） */
export function aliasSalesman(name) {
  const v = (name == null ? '' : String(name)).trim()
  return SALESMAN_ALIAS[v] || v
}
