/**
 * 本地主本改造 · 月结验收比对（纯函数）。
 *
 * 发放完成后从一体化导出当月工资，与本地三张表逐人逐字段比对。
 * 比对通过是「封存快照」的前提；比对只出报告，绝不覆盖本地主本。
 *
 * 设计要点：
 *   - 以证件号码为主键配对（姓名仅用于报告展示）；
 *   - 只比双方都存在的字段，一体化没有的列不算差异（避免本地扩展列刷屏）；
 *   - 金额按数值比，容差 0.005 元，吸收两边四舍五入口径差异；
 *   - 文本按去空白后严格比。
 */

export type ReconcileRow = {
  idCard: string
  name: string
  values: Record<string, unknown>
}

export type ReconcileFieldDiff = {
  field: string
  localValue: string
  integratedValue: string
}

export type ReconcilePersonDiff = {
  idCard: string
  name: string
  kind: 'local-only' | 'integrated-only' | 'value-diff'
  fields: ReconcileFieldDiff[]
}

export type ReconcileResult = {
  matched: number
  localOnly: number
  integratedOnly: number
  valueDiff: number
  diffs: ReconcilePersonDiff[]
  /** 无任何差异时为 true，即可放行封存 */
  consistent: boolean
}

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function normalizeIdCard(value: unknown): string {
  return text(value).replace(/\s+/g, '').toUpperCase()
}

function numeric(value: unknown): number | undefined {
  const raw = text(value).replace(/,/g, '')
  if (raw === '') return undefined
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : undefined
}

/** 金额容差 0.005 元；两边都能解析为数字时按数值比，否则按文本比。 */
export function sameReconcileValue(left: unknown, right: unknown): boolean {
  const leftNumber = numeric(left)
  const rightNumber = numeric(right)
  if (leftNumber !== undefined && rightNumber !== undefined) {
    return Math.abs(leftNumber - rightNumber) < 0.005
  }
  return text(left).replace(/\s+/g, '') === text(right).replace(/\s+/g, '')
}

export function reconcileSalaryRows(
  localRows: ReconcileRow[],
  integratedRows: ReconcileRow[]
): ReconcileResult {
  const localByCard = new Map<string, ReconcileRow>()
  for (const row of localRows) {
    const key = normalizeIdCard(row.idCard)
    if (key) localByCard.set(key, row)
  }
  const integratedByCard = new Map<string, ReconcileRow>()
  for (const row of integratedRows) {
    const key = normalizeIdCard(row.idCard)
    if (key) integratedByCard.set(key, row)
  }

  const diffs: ReconcilePersonDiff[] = []
  let matched = 0
  let valueDiff = 0

  for (const [key, local] of localByCard) {
    const integrated = integratedByCard.get(key)
    if (!integrated) {
      diffs.push({ idCard: key, name: local.name, kind: 'local-only', fields: [] })
      continue
    }
    matched += 1
    const fields: ReconcileFieldDiff[] = []
    // 只比双方都有的字段：一体化导出没有的本地扩展列不算差异
    for (const field of Object.keys(local.values)) {
      if (!(field in integrated.values)) continue
      if (sameReconcileValue(local.values[field], integrated.values[field])) continue
      fields.push({
        field,
        localValue: text(local.values[field]),
        integratedValue: text(integrated.values[field])
      })
    }
    if (fields.length) {
      valueDiff += 1
      diffs.push({ idCard: key, name: local.name, kind: 'value-diff', fields })
    }
  }

  for (const [key, integrated] of integratedByCard) {
    if (localByCard.has(key)) continue
    diffs.push({ idCard: key, name: integrated.name, kind: 'integrated-only', fields: [] })
  }

  const localOnly = diffs.filter((item) => item.kind === 'local-only').length
  const integratedOnly = diffs.filter((item) => item.kind === 'integrated-only').length
  return {
    matched,
    localOnly,
    integratedOnly,
    valueDiff,
    diffs,
    consistent: diffs.length === 0
  }
}

/** 报告摘要：一句话说清能不能封存。 */
export function summarizeReconcile(result: ReconcileResult): string {
  if (result.consistent) {
    return `比对一致：${result.matched} 人全部相符，可以封存。`
  }
  const parts: string[] = []
  if (result.valueDiff) parts.push(`${result.valueDiff} 人金额/字段不一致`)
  if (result.localOnly) parts.push(`${result.localOnly} 人本地有、一体化无`)
  if (result.integratedOnly) parts.push(`${result.integratedOnly} 人一体化有、本地无`)
  return `比对不一致：${parts.join('，')}；请裁决后重新比对再封存。`
}
