/** 客户名称标准化。缺少私有字典时执行基础清洗。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DICT_FILE = path.resolve(__dirname, '../db/customer-name-dict.json')

let _dict = null

export function loadNameDict() {
  if (_dict) return _dict
  try {
    const raw = fs.existsSync(DICT_FILE) ? JSON.parse(fs.readFileSync(DICT_FILE, 'utf8')) : {}
    _dict = {
      names: new Set(raw.names || []),
      orgs: (raw.orgs || []).slice().sort((a, b) => b.length - a.length),
      depts: (raw.depts || []).slice().sort((a, b) => b.length - a.length),
    }
  } catch (e) {
    console.warn('[customerName] 词典读取失败（只做基础清洗）:', e.message)
    _dict = { names: new Set(), orgs: [], depts: [] }
  }
  return _dict
}

export function setNameDict(d) {
  _dict = {
    names: new Set(d.names || []),
    orgs: (d.orgs || []).slice().sort((a, b) => b.length - a.length),
    depts: (d.depts || []).slice().sort((a, b) => b.length - a.length),
  }
  return _dict
}

const DASHES = /[—–－﹣﹘―]/g

const TYPO_FIX = [
  [/一个金部/g, '个金部'],
  [/一个公司部/g, '个公司部'],
  [/一个数部/g, '个数部'],
]

/** 机构/部门用字：这些字结尾的词组不可能是人名 */
const ORG_CHAR = /[行部室处司店组社网点城郊县区乡所大院客业财]/

/** 称呼（人名可包含的前缀/后缀） */
const TITLES = [
  '副行长', '总经理', '董事长', '副经理', '经理助理', '总监助理',
  '经理', '总监', '主管', '行长', '主任', '专员', '助理', '老师', '师傅', '博士', '总裁',
  '姐', '哥', '叔', '总',
]

/** 常见姓氏：用于「姓 + 2~3 字」的弱校验 */
const SURNAMES = new Set(
  ('李王张刘陈杨黄赵吴周徐孙马朱胡林郭何高罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤').split('')
)

/** 机构后缀：用来定位「机构」在哪里结束 */
const ORG_SUFFIXES = [
  '分行营业部', '营业部网点', '支行营业部',
  '分行', '支行', '区分行', '总行', '营业部', '公司部', '个金部', '个贷部', '个数部',
  '个人金融部', '三农金融部', '三农部', '私银部', '私人银行部', '财富管理部', '财富部',
  '零售部', '零售客户部', '信用卡部', '卡部', '渠道管理部', '机构部', '办公室', '消费者部',
  '交易部', '电子银行部', '网银部', '网金部', '战略部', '特殊资产部', '网点', '团队', '战队',
  '部', '室', '处', '科',
].sort((a, b) => b.length - a.length)

/** 部门简称（可跟在机构后面，源表里常常省了「部」） */
const DEPT_SHORT = ['个金', '个贷', '个数', '三农', '私银', '财富', '零售', '卡', '网金']


const YI_NAME_RE = /^([\u4e00-\u9fa5])一([\u4e00-\u9fa5]{1,2})$/

function stripYiInPerson(person) {
  const m = String(person || '').match(YI_NAME_RE)
  if (!m) return null
  if (!SURNAMES.has(m[1])) return null
  return m[1] + m[2]
}


function looksLikePerson(name, dict, strict = false) {
  if (!name || name.length < 2 || name.length > 5) return false
  if (!/^[一-龥·]+$/.test(name)) return false
  if (dict.names.has(name)) return true
  if (!strict && TITLES.some((t) => name.endsWith(t))) return true
  if (name.length >= 2 && name.length <= 3 && SURNAMES.has(name[0])) return true
  return false
}

/** 机构是否「像机构」：以机构后缀结尾，或能在机构词表里找到 */
function orgLooksValid(org, dict) {
  if (!org) return false
  if (ORG_SUFFIXES.some((s) => org.endsWith(s))) return true
  return dict.orgs.includes(org) || dict.orgs.some((o) => o.startsWith(org))
}

/** 从右往左找机构后缀的边界 */
function findOrgBoundary(text) {
  for (let i = text.length - 1; i >= 0; i--) {
    const tail = text.slice(i)
    for (const s of ORG_SUFFIXES) {
      if (tail.startsWith(s)) {
        return { org: text.slice(0, i + s.length), rest: text.slice(i + s.length) }
      }
    }
  }
  return null
}


function splitByTitle(text, dict) {
  for (const t of TITLES) {
    if (!text.endsWith(t) || text.length <= t.length) continue
    const rest = text.slice(0, text.length - t.length)
    for (const n of [2, 1]) {
      if (rest.length < n) continue
      const person = rest.slice(rest.length - n)
      if (ORG_CHAR.test(person[0])) continue
      const org = rest.slice(0, rest.length - n)
      if (!org) continue
      if (!orgLooksValid(org, dict)) continue
      return { person: person + t, org }
    }
  }
  return null
}

/** 人名词典尾部唯一匹配 */
function splitByDict(text, dict) {
  const cands = []
  for (const n of dict.names) {
    if (n.length >= 2 && n.length <= 5 && text.endsWith(n)) cands.push(n)
  }
  if (!cands.length) return null
  cands.sort((a, b) => b.length - a.length)
  if (cands.length > 1 && cands[0].length === cands[1].length) return null
  const person = cands[0]
  const org = text.slice(0, text.length - person.length)
  return org ? { person, org } : null
}

/**
 * 尝试把一段文字拆成「机构 + 人名」。
 * 顺序：机构后缀定位 → 机构词表 → 称呼切分 → 词典尾部
 */
function trySplit(text, dict) {
  if (!text) return null

  // 1) 机构后缀定位（最可靠：分行/部/室 这些是硬边界）
  const b = findOrgBoundary(text)
  if (b && b.rest) {
    for (const dep of DEPT_SHORT) {
      if (b.rest.startsWith(dep)) {
        const p = b.rest.slice(dep.length)
        if (looksLikePerson(p, dict)) return { org: b.org + dep, person: p, how: 'suffix+dept' }
      }
    }
    if (looksLikePerson(b.rest, dict)) return { org: b.org, person: b.rest, how: 'suffix' }
  }

  const t = splitByTitle(text, dict)
  if (t) return { org: t.org, person: t.person, how: 'title' }

  // 3) 机构词表最长前缀（rest 必须是**整段人名**，否则宁可不动）
  for (const o of dict.orgs) {
    if (!text.startsWith(o)) continue
    const rest = text.slice(o.length)
    if (!rest) continue
    for (const dep of DEPT_SHORT) {
      if (rest.startsWith(dep)) {
        const p = rest.slice(dep.length)
        if (looksLikePerson(p, dict, true)) return { org: o + dep, person: p, how: 'org-dict+dept' }
      }
    }
    if (looksLikePerson(rest, dict, true)) return { org: o, person: rest, how: 'org-dict' }
  }

  // 4) 词典尾部唯一匹配（org 也必须像机构，否则整段当作「机构+人名」不安全）
  const d = splitByDict(text, dict)
  if (d && orgLooksValid(d.org, dict)) return { org: d.org, person: d.person, how: 'name-dict' }

  return null
}

const _cache = new Map()

/**
 * 规范化一个客户名。
 * @returns {{name:string, changed:boolean, rule:string|null}}
 */
export function normalizeCustomerName(raw, dict = null) {
  if (raw === null || raw === undefined) return { name: raw, changed: false, rule: null }
  const orig = String(raw)
  // 同名反复出现（一次导入几千行），缓存一下省掉重复的正则开销
  if (!dict && _cache.has(orig)) return _cache.get(orig)

  let s = orig.trim()
  if (!s) return { name: orig, changed: false, rule: null }

  // ── 1. 清洗 ───────────────────────────────────────────
  s = s.replace(/[\u3000]/g, ' ').replace(/\s+/g, '')
  s = s.replace(DASHES, '-').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '')

  // ── 2. 明显错别字 ─────────────────────────────────────
  for (const [re, to] of TYPO_FIX) s = s.replace(re, to)

  // ── 3. 补分隔符 ───────────────────────────────────────
  const d = dict || loadNameDict()
  let rule = null
  const parts = s.split('-').filter(Boolean)

  if (parts.length) {
    const last = parts[parts.length - 1]
    const hit = trySplit(last, d)
    if (hit && hit.person !== last) {
      parts[parts.length - 1] = hit.org
      parts.push(hit.person)
      rule = hit.how
    }
    s = parts.filter(Boolean).join('-')
  } else {
    const hit = trySplit(s, d)
    if (hit) {
      s = hit.org + '-' + hit.person
      rule = hit.how
    }
  }

  {
    const list = s.split('-').filter(Boolean)
    if (list.length) {
      const fixed = stripYiInPerson(list[list.length - 1])
      if (fixed) {
        list[list.length - 1] = fixed
        s = list.join('-')
        rule = rule || 'strip-yi'
      }
    }
  }

  // ── 4. 收尾 ───────────────────────────────────────────
  s = s.replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '')

  const out = { name: s, changed: s !== orig, rule: s !== orig ? rule || 'clean' : null }
  if (!dict) _cache.set(orig, out)
  return out
}

export function normalizeCustomerNames(list, dict = null) {
  return list.map((n) => normalizeCustomerName(n, dict))
}

/** Resolve the original name without changing the key used for amounts or notes. */
export function sourceCustomerNamesByLiveName(evidence) {
  const documents = new Map()
  for (const { biz_type, doc_no, live_name, source_name } of evidence) {
    if (!doc_no || !live_name || !source_name?.trim()) continue
    const key = `${biz_type}\u0000${doc_no}`
    if (!documents.has(key)) documents.set(key, { live: new Set(), source: new Set() })
    const document = documents.get(key)
    document.live.add(live_name)
    document.source.add(source_name)
  }

  const names = new Map()
  const ambiguous = new Set()
  for (const { live, source } of documents.values()) {
    if (live.size !== 1 || source.size !== 1) {
      for (const name of live) ambiguous.add(name)
      continue
    }
    const [name] = live
    const [original] = source
    if (normalizeCustomerName(original).name !== normalizeCustomerName(name).name) continue
    if (names.has(name) && names.get(name) !== original) ambiguous.add(name)
    names.set(name, original)
  }

  return Object.fromEntries([...names].filter(([name]) => !ambiguous.has(name)))
}
