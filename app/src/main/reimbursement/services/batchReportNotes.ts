// 批次报表的「备注」列：读时按本机发票回补 invoice.notes，不进快照、不进缓存。
//
// 人工备注（合并开票的金额拆分「1416 720两张发票」、「一共两张 暂付1300」、「走专项」）
// 从来没有进过 invoice.reimbursement_entries 的分期快照，也没有进过
// reimbursement_batch.report_json —— 所以老批次的报表里这一列补不出来，只能读时回补
// 当前值。
//
// 为什么是读时补，而不是往快照/缓存里写一份：
//   1. 老批次的快照里本来就没有这个字段，写了也只有以后的新批次能看到，同一张报表
//      按批次新老分成两套行为；
//   2. 报表缓存命中时根本不重建（buildArchivedBatchReportData 直接返回 report_json），
//      写进去也吐不出来；
//   3. 想让缓存失效就得整张重建，而重建会重跑 buildPackageData 的必填校验
//      （缺收款人/缺科目/缺部门经济科目代码直接抛错），字段不全的老批次会从「能打开」
//      变成「打不开」—— 为了加一列备注把老报表弄打不开，不划算。
// 代价是显示的是「现在的备注」而不是「报账当时的备注」。对核对提醒这类内容来说，
// 看最新的才是想要的。
//
// 只认发票来源。非发票来源（当前是差旅登记）的明细行，id 里存的是 travel-web 服务端的
// 登记 ID（见 sourceReimbursementService.activeSourceBatchDetails），拿它去查 invoice
// 会命中一条毫不相干的发票、把别人的备注挂上去。差旅行带 sourceType，发票行没有。
//
// 发票行也不能直接拿明细行的 id 去查：report_json 是同步表的字段，里面的 id 是生成那台
// 机器的 invoice 行号，同步插入时不带整数主键，另一台上同一张发票的行号往往不同——
// 直接查会串成别的发票的备注或者查空。所以按发票号对到本机本批次的分期明细
// （invoiceInstallmentService.activeBatchDetails，id 是本机行号），再拿本机 id 回读。

export type BatchReportDetailRow = Record<string, unknown> & {
  id?: unknown
  sourceType?: unknown
  notes?: string
}

/** 发票来源的明细行：没有 sourceType（发票批次的缓存行）或显式标着 invoice。 */
export function isInvoiceSourcedRow(row: BatchReportDetailRow | null | undefined): boolean {
  if (!row || typeof row !== 'object') return false
  const sourceType = row.sourceType
  return sourceType === undefined || sourceType === null || sourceType === '' || sourceType === 'invoice'
}

/**
 * 明细行 → 本机发票 ID（与 rows 一一对应，认不出的是 undefined）。
 * localDetails 是本机本批次的分期明细；同一发票号对应到两张不同的本机发票时认不准，宁可留空。
 */
export function localInvoiceIdsForRows(
  rows: readonly BatchReportDetailRow[],
  localDetails: readonly BatchReportDetailRow[]
): Array<number | undefined> {
  const idByInvoiceNo = new Map<string, number | null>()
  for (const detail of localDetails) {
    if (!isInvoiceSourcedRow(detail)) continue
    const invoiceNo = String(detail.invoiceNo ?? '').trim()
    const id = Number(detail.id)
    if (!invoiceNo || !Number.isInteger(id) || id <= 0) continue
    const existing = idByInvoiceNo.get(invoiceNo)
    idByInvoiceNo.set(invoiceNo, existing === undefined || existing === id ? id : null)
  }
  return rows.map(row => {
    if (!isInvoiceSourcedRow(row)) return undefined
    return idByInvoiceNo.get(String(row.invoiceNo ?? '').trim()) ?? undefined
  })
}

/**
 * 就地把备注写进明细行。localIds 来自 localInvoiceIdsForRows；认不出的行和非发票来源都显式
 * 置空字符串——缓存里可能残留着上一次写进去的旧值（见 stripInvoiceNotes 的说明），
 * 必须整列覆盖，不能只填有值的那几行。
 */
export function applyInvoiceNotes(
  rows: BatchReportDetailRow[],
  localIds: ReadonlyArray<number | undefined>,
  notesById: ReadonlyMap<number, string>
): void {
  rows.forEach((row, index) => {
    if (!row || typeof row !== 'object') return
    const id = localIds[index]
    row.notes = id === undefined ? '' : String(notesById.get(id) ?? '').trim()
  })
}

/**
 * 落库的 report_json 里不留 notes。
 *
 * 它是读时补的当前值，存进去就成了过期副本；而且 reimbursement_batch 是同步表
 * （syncTableRegistry），report_json 跟着走——改一条备注就让批次行产生一次无谓的
 * 变更，两台机器之间还可能因此撞出冲突。备注本身在 invoice 行里已经同步过去了。
 */
export function stripInvoiceNotes<T>(reportData: T): T {
  const data = reportData as { detailRows?: unknown } | null | undefined
  if (!data || typeof data !== 'object' || !Array.isArray(data.detailRows)) return reportData
  return {
    ...(data as Record<string, unknown>),
    detailRows: (data.detailRows as BatchReportDetailRow[]).map(row => {
      if (!row || typeof row !== 'object') return row
      const { notes: _notes, ...rest } = row
      return rest
    })
  } as T
}
