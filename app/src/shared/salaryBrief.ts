/**
 * 调资简表（人社/编办导出的「工资简表」）与本地在职工资的比对。纯规则，不碰数据库。
 *
 * 简表没有身份证号，只有人员编号和姓名。人员编号唯一且不变，所以对人的顺序是：
 *   1. 人工指定（本次页面上选的）；
 *   2. 人事信息里已经记下的人员编号；
 *   3. 姓名在「在职工资」001 批次里唯一；
 * 对不上、重名、编号冲突的，列出来交人工指定。确认后把人员编号写进人事信息，
 * 第二年起全按编号对，简表里的错别字（如「慧晶晶 / 惠晶晶」）只需处理一次。
 *
 * 只比 4 项：职务工资→岗位工资、级别工资→薪级工资、义教津贴→岗位津贴、义教补贴→生活补贴
 * （4 项之和等于简表的工资总额）。
 */

export const SALARY_BRIEF_FIELDS = [
  { brief: '职务工资', local: '岗位工资' },
  { brief: '级别工资', local: '薪级工资' },
  { brief: '义教津贴', local: '岗位津贴' },
  { brief: '义教补贴', local: '生活补贴' }
] as const

export type SalaryBriefRecord = {
  rowNumber: number
  personCode: string
  name: string
  rank: string
  total: number
  /** 以本地字段名为键（岗位工资、薪级工资、岗位津贴、生活补贴）。 */
  amounts: Record<string, number>
}

export type SalaryBriefParseResult = {
  title: string
  /** 标题里的「截止：2026.09」，认不出为空。 */
  cutoff: string
  records: SalaryBriefRecord[]
  warnings: string[]
}

const REQUIRED_HEADERS = ['人员编号', '姓名', '职务工资', '级别工资', '义教津贴', '义教补贴']

export function normalizeBriefHeader(value: unknown): string {
  return String(value ?? '').replace(/[\s\r\n　]/g, '')
}

/** 按内容认简表：表头行同时有人员编号、姓名和 4 项工资列。 */
export function looksLikeSalaryBrief(aoa: unknown[][]): boolean {
  return findHeaderRow(aoa) >= 0
}

function findHeaderRow(aoa: unknown[][]): number {
  for (let index = 0; index < Math.min(aoa.length, 10); index += 1) {
    const headers = (aoa[index] ?? []).map(normalizeBriefHeader)
    if (REQUIRED_HEADERS.every((name) => headers.includes(name))) return index
  }
  return -1
}

export function parseSalaryBrief(aoa: unknown[][]): SalaryBriefParseResult {
  const headerRow = findHeaderRow(aoa)
  if (headerRow < 0) {
    throw new Error(`不是调资简表：没有找到同时含 ${REQUIRED_HEADERS.join('、')} 的表头行`)
  }
  const headers = (aoa[headerRow] ?? []).map(normalizeBriefHeader)
  const col = (name: string) => headers.indexOf(name)
  const title = String((aoa.slice(0, headerRow).flat().find((cell) => String(cell ?? '').trim()) ?? '')).trim()
  const cutoffMatch = /截止[:：]?\s*(\d{4})[.\-年/]?(\d{1,2})/.exec(title)
  const cutoff = cutoffMatch ? `${cutoffMatch[1]}-${cutoffMatch[2].padStart(2, '0')}` : ''

  const records: SalaryBriefRecord[] = []
  const warnings: string[] = []
  const seenCodes = new Set<string>()
  for (let index = headerRow + 1; index < aoa.length; index += 1) {
    const row = aoa[index] ?? []
    const name = String(row[col('姓名')] ?? '').replace(/\s+/g, '')
    const first = String(row[0] ?? '').trim()
    if (!name || first === '合计' || name === '合计') continue
    const personCode = String(row[col('人员编号')] ?? '').replace(/\s+/g, '')
    if (!personCode) {
      warnings.push(`第 ${index + 1} 行 ${name} 没有人员编号，已跳过`)
      continue
    }
    if (seenCodes.has(personCode)) {
      warnings.push(`人员编号 ${personCode} 在简表里出现多次（第 ${index + 1} 行 ${name}），已跳过重复行`)
      continue
    }
    seenCodes.add(personCode)
    const amounts: Record<string, number> = {}
    for (const field of SALARY_BRIEF_FIELDS) amounts[field.local] = money(row[col(field.brief)])
    const total = money(row[col('工资总额')])
    const sum = Object.values(amounts).reduce((acc, value) => acc + value, 0)
    if (col('工资总额') >= 0 && Math.round(sum * 100) !== Math.round(total * 100)) {
      warnings.push(`${name}（${personCode}）4 项合计 ${round(sum)} 与工资总额 ${total} 不一致，请核对简表`)
    }
    records.push({
      rowNumber: index + 1,
      personCode,
      name,
      rank: String(row[col('工资职级')] ?? '').trim(),
      total,
      amounts
    })
  }
  if (!records.length) throw new Error('调资简表里没有人员数据')
  return { title, cutoff, records, warnings }
}

export type SalaryBriefLocalPerson = {
  idCard: string
  name: string
  amounts: Record<string, number>
}

export type SalaryBriefMatchInput = {
  records: SalaryBriefRecord[]
  /** 在职工资 001 批次，每人一行。 */
  active: SalaryBriefLocalPerson[]
  /** 人事信息里已记下的人员编号：编号 → 证件号码。 */
  codeToIdCard: ReadonlyMap<string, string>
  /** 人事信息里每人现有的人员编号：证件号码 → 编号。 */
  idCardToCode: ReadonlyMap<string, string>
  /** 页面上人工指定：人员编号 → 证件号码。 */
  assignments: Readonly<Record<string, string>>
}

export type SalaryBriefMatch = {
  record: SalaryBriefRecord
  person: SalaryBriefLocalPerson
  via: 'assigned' | 'code' | 'name'
}

export type SalaryBriefUnmatched = {
  record: SalaryBriefRecord
  reason: string
  candidates: Array<{ idCard: string; name: string }>
}

export type SalaryBriefMatchResult = {
  matches: SalaryBriefMatch[]
  unmatched: SalaryBriefUnmatched[]
  /** 在职工资里有、简表里没对上的人（可能调出、退休或简表漏列）。 */
  localOnly: SalaryBriefLocalPerson[]
}

export function matchSalaryBrief(input: SalaryBriefMatchInput): SalaryBriefMatchResult {
  const activeByIdCard = new Map(input.active.map((person) => [person.idCard, person]))
  const activeByName = new Map<string, SalaryBriefLocalPerson[]>()
  for (const person of input.active) {
    const list = activeByName.get(person.name) ?? []
    list.push(person)
    activeByName.set(person.name, list)
  }
  const taken = new Map<string, string>() // idCard → personCode
  const matches: SalaryBriefMatch[] = []
  const unmatched: SalaryBriefUnmatched[] = []

  // 先处理人工指定和编号，再处理姓名：姓名匹配不能抢走已经由编号确定的人。
  const pending: SalaryBriefRecord[] = []
  for (const record of input.records) {
    const assigned = input.assignments[record.personCode]
    if (assigned) {
      const person = activeByIdCard.get(assigned)
      if (person && !taken.has(person.idCard)) {
        taken.set(person.idCard, record.personCode)
        matches.push({ record, person, via: 'assigned' })
      } else {
        unmatched.push({ record, reason: person ? '指定的人已被简表里另一行占用' : '指定的人不在在职工资里', candidates: [] })
      }
      continue
    }
    const byCode = input.codeToIdCard.get(record.personCode)
    if (byCode) {
      const person = activeByIdCard.get(byCode)
      if (person && !taken.has(person.idCard)) {
        taken.set(person.idCard, record.personCode)
        matches.push({ record, person, via: 'code' })
      } else {
        unmatched.push({
          record,
          reason: person ? '人员编号对应的人已被简表里另一行占用' : '人事信息里这个人员编号对应的人不在在职工资里（可能已调出或退休）',
          candidates: []
        })
      }
      continue
    }
    pending.push(record)
  }

  for (const record of pending) {
    const sameName = (activeByName.get(record.name) ?? []).filter((person) => !taken.has(person.idCard))
    if (sameName.length === 1) {
      const person = sameName[0]
      const existingCode = input.idCardToCode.get(person.idCard)
      if (existingCode && existingCode !== record.personCode) {
        unmatched.push({
          record,
          reason: `姓名对上了 ${person.name}，但人事信息里此人的人员编号是 ${existingCode}，与简表 ${record.personCode} 不一致`,
          candidates: [{ idCard: person.idCard, name: person.name }]
        })
        continue
      }
      taken.set(person.idCard, record.personCode)
      matches.push({ record, person, via: 'name' })
      continue
    }
    unmatched.push({
      record,
      reason: sameName.length > 1 ? `在职工资里有 ${sameName.length} 个同名的人，请指定是哪一个` : '在职工资里找不到这个姓名，请指定对应的人',
      candidates: []
    })
  }

  // 差异清单按简表行序排，便于对着简表核对。
  matches.sort((left, right) => left.record.rowNumber - right.record.rowNumber)
  unmatched.sort((left, right) => left.record.rowNumber - right.record.rowNumber)
  const localOnly = input.active.filter((person) => !taken.has(person.idCard))
  for (const item of unmatched) {
    if (item.candidates.length) continue
    const sameName = localOnly.filter((person) => person.name === item.record.name)
    const similar = localOnly.filter((person) => person.name !== item.record.name && similarName(person.name, item.record.name))
    item.candidates = [...sameName, ...similar].map((person) => ({ idCard: person.idCard, name: person.name }))
  }
  return { matches, unmatched, localOnly }
}

/** 同长度、只差一个字（如「慧晶晶 / 惠晶晶」）。 */
function similarName(left: string, right: string): boolean {
  if (left.length !== right.length || left.length < 2) return false
  let diff = 0
  for (let index = 0; index < left.length; index += 1) if (left[index] !== right[index]) diff += 1
  return diff === 1
}

export type SalaryBriefChangeFlag = 'normal' | 'decrease' | 'zeroing'

export type SalaryBriefChange = {
  key: string
  idCard: string
  personCode: string
  name: string
  field: string
  localValue: number
  briefValue: number
  flag: SalaryBriefChangeFlag
}

/**
 * 逐项比较。清零（简表 0、本地非 0）与降低单独标出，页面上默认不勾选、逐条确认：
 * 见习人员、陈春建这类差异原因还没弄清时，不能照单写进去。
 */
export function diffSalaryBrief(matches: SalaryBriefMatch[]): SalaryBriefChange[] {
  const changes: SalaryBriefChange[] = []
  for (const match of matches) {
    for (const field of SALARY_BRIEF_FIELDS) {
      const localValue = round(match.person.amounts[field.local] ?? 0)
      const briefValue = round(match.record.amounts[field.local] ?? 0)
      if (Math.round(localValue * 100) === Math.round(briefValue * 100)) continue
      changes.push({
        key: salaryBriefChangeKey(match.person.idCard, field.local),
        idCard: match.person.idCard,
        personCode: match.record.personCode,
        name: match.person.name,
        field: field.local,
        localValue,
        briefValue,
        flag: briefValue === 0 && localValue !== 0 ? 'zeroing' : briefValue < localValue ? 'decrease' : 'normal'
      })
    }
  }
  return changes
}

export function salaryBriefChangeKey(idCard: string, field: string): string {
  return `${idCard}|${field}`
}

function money(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0
  const parsed = Number(String(value).replace(/,/g, '').trim())
  return Number.isFinite(parsed) ? parsed : 0
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}
