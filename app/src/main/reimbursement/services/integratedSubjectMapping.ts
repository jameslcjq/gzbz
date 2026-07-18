// 一体化导入科目映射。
// 发票登记的科目是业务真实面貌（固定资产跟踪的检查依据），永远留在发票行上；
// 一体化不接受的科目只在生成导入用表/直接支付推送数据时翻译，映射结果绝不回写发票。

export type IntegratedSubjectMappingResult = {
  subject: string
  deptEcoClass: string
  mapped: boolean
  originalSubject: string
}

const INTEGRATED_SUBJECT_MAP: Record<string, { subject: string; fallbackDeptEcoClass: string }> = {
  办公设备购置: { subject: '办公费', fallbackDeptEcoClass: '30201' }
}

export function mapSubjectForIntegratedImport(
  subject: string,
  deptEcoClass: string,
  lookupDeptEcoClass: (subjectName: string) => string
): IntegratedSubjectMappingResult {
  const realSubject = String(subject || '').trim()
  const rule = INTEGRATED_SUBJECT_MAP[realSubject]
  if (!rule) {
    return { subject: realSubject, deptEcoClass, mapped: false, originalSubject: realSubject }
  }
  const mappedCode = String(lookupDeptEcoClass(rule.subject) || '').trim() || rule.fallbackDeptEcoClass
  return { subject: rule.subject, deptEcoClass: mappedCode, mapped: true, originalSubject: realSubject }
}

export function buildIntegratedMappingNotes(
  results: IntegratedSubjectMappingResult[],
  amounts: number[] = []
): string[] {
  const stats = new Map<string, { count: number; total: number }>()
  results.forEach((result, index) => {
    if (!result.mapped) return
    const key = `${result.originalSubject}→${result.subject}`
    const current = stats.get(key) || { count: 0, total: 0 }
    current.count += 1
    current.total += Number(amounts[index]) || 0
    stats.set(key, current)
  })
  return Array.from(stats.entries()).map(([key, stat]) => {
    const [from, to] = key.split('→')
    const totalText = stat.total
      ? `共 ${stat.total.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} 元`
      : ''
    const tail = from === '办公设备购置'
      ? `请在一体化完成报销后补做固定资产入账凭证，账务检查将按年累计核验`
      : `作为核验依据`
    return `本批含 ${stat.count} 笔${from}${totalText}，导入表已按规则映射为${to}；发票登记仍保留${from}，${tail}`
  })
}
