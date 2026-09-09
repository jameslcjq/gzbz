export function defaultInvoiceSubjectSummary(subjectName: string): string {
  const name = String(subjectName || '').trim()
  return name ? `支付${name}` : ''
}

/** 空摘要或仍为旧科目默认摘要时跟随科目变化；人工改写的摘要保持不动。 */
export function shouldReplaceInvoiceSubjectSummary(
  currentSummary: string,
  previousSubject: string,
  nextSubject: string,
  previousConfiguredSummary = ''
): boolean {
  const current = String(currentSummary || '').trim()
  if (!current) return true
  if (!previousSubject || previousSubject === nextSubject) return false
  return current === String(previousConfiguredSummary || '').trim()
    || current === defaultInvoiceSubjectSummary(previousSubject)
}
