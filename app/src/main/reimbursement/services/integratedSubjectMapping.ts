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

export function buildIntegratedMappingNotes(results: IntegratedSubjectMappingResult[]): string[] {
  const counts = new Map<string, number>()
  for (const result of results) {
    if (!result.mapped) continue
    const key = `${result.originalSubject}→${result.subject}`
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return Array.from(counts.entries()).map(([key, count]) => {
    const [from, to] = key.split('→')
    return `本批含 ${count} 笔${from}，导入表已按规则映射为${to}；发票登记仍保留${from}，作为固定资产跟踪依据`
  })
}
