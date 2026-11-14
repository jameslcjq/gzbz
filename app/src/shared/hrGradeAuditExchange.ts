// Bump when a helper changes comparison semantics without changing the exported comparison functions.
export const HR_GRADE_AUDIT_RULE_VERSION = '2026-11-14.1'
export type HrGradeAuditAction = 'collect' | 'list' | 'export' | 'receipt'
export type HrGradeAuditTask = {
  requestId: string; identity: string; period: string; state: string; createdAt: string; error: string
}
export type HrGradeAuditQueueResult = {
  tasks: HrGradeAuditTask[]; generated?: number; unchanged?: boolean
  files?: string[]; accepted?: number; repeated?: number
}
export type HrGradeAuditReceiptItem = {
  requestId: string; sourceFingerprint: string; ruleFingerprint: string; snapshotId: string; receivedAt: string
}
export type HrGradeAuditReceipt = {
  format: 'gongzi.hr-grade-audit-receipt'; version: 1; schoolCode: string; schoolName: string; items: HrGradeAuditReceiptItem[]
}
export function parseHrGradeAuditReceipt(input: unknown): HrGradeAuditReceipt {
  if (!input || typeof input !== 'object') throw Error('回执格式无效')
  const r = input as Record<string, unknown>
  if (r.format !== 'gongzi.hr-grade-audit-receipt' || r.version !== 1 || typeof r.schoolCode !== 'string' || !/^\d{6}$/.test(r.schoolCode) || typeof r.schoolName !== 'string' || !r.schoolName.trim() || !Array.isArray(r.items) || !r.items.length || r.items.length > 20000) throw Error('回执格式、学校或数量无效')
  const seen = new Set<string>()
  const items = r.items.map((item: unknown) => {
    if (!item || typeof item !== 'object') throw Error('回执条目无效')
    const v = item as Record<string, unknown>
    for (const key of ['requestId', 'snapshotId']) if (typeof v[key] !== 'string' || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(v[key])) throw Error('回执请求或快照编号无效')
    for (const key of ['sourceFingerprint', 'ruleFingerprint']) if (typeof v[key] !== 'string' || !/^[a-f0-9]{64}$/.test(v[key])) throw Error('回执内容摘要无效')
    if (typeof v.receivedAt !== 'string' || !Number.isFinite(Date.parse(v.receivedAt))) throw Error('回执时间无效')
    if (seen.has(String(v.requestId))) throw Error('回执请求编号重复')
    seen.add(String(v.requestId))
    return { requestId: String(v.requestId), sourceFingerprint: String(v.sourceFingerprint), ruleFingerprint: String(v.ruleFingerprint), snapshotId: String(v.snapshotId), receivedAt: v.receivedAt }
  })
  return { format: 'gongzi.hr-grade-audit-receipt', version: 1, schoolCode: r.schoolCode, schoolName: r.schoolName, items }
}
