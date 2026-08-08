/**
 * 本地主本改造 · 切换月开关。
 *
 * 未设置切换月时，`isLocalMasterPeriod` 恒为 false，全系统行为与改造前完全一致
 * （一体化导出直落三张表、快照来自一体化同步）。这是整个改造的回退保险：
 * 任意阶段只要清空该配置，就回到旧行为。
 *
 * 设置后，期间 >= 切换月的月份进入「本地主本」模式：
 *   - 三张工资表是该月的工作主本，一体化导出降级为验收比对（不再覆盖本地）；
 *   - 该月档案由本地三张表月结快照写入，标记来源为 local。
 */

export type CutoverPeriod = { year: number; month: number }

/** 解析 YYYYMM；非法或空值返回 undefined（等同未启用改造）。 */
export function parseCutoverPeriod(value: string | undefined | null): CutoverPeriod | undefined {
  const matched = String(value ?? '').trim().match(/^(20\d{2})(0[1-9]|1[0-2])$/)
  if (!matched) return undefined
  return { year: Number(matched[1]), month: Number(matched[2]) }
}

export function formatCutoverPeriod(period: CutoverPeriod): string {
  return `${period.year}${String(period.month).padStart(2, '0')}`
}

/**
 * 保存设置时统一切换月格式。空值表示关闭本地主本；非空但不是 YYYYMM 时明确拒绝，
 * 避免界面看起来已经填写、实际却被当作“未设置”。
 */
export function normalizeCutoverPeriodSetting(value: string | undefined | null): string {
  const trimmed = String(value ?? '').trim()
  if (!trimmed) return ''
  const period = parseCutoverPeriod(trimmed)
  if (!period) {
    throw new Error('本地主本切换月必须填写为6位年月，例如 202608；如需关闭请清空。')
  }
  return formatCutoverPeriod(period)
}

function periodValue(period: CutoverPeriod): number {
  return period.year * 12 + (period.month - 1)
}

/**
 * 该期间是否适用「本地主本」规则。
 * 切换月未设置 → 永远 false（保持改造前行为）。
 */
export function isLocalMasterPeriod(
  period: CutoverPeriod,
  cutover: CutoverPeriod | undefined
): boolean {
  if (!cutover) return false
  if (
    !Number.isInteger(period.year) ||
    !Number.isInteger(period.month) ||
    period.month < 1 ||
    period.month > 12
  ) {
    return false
  }
  return periodValue(period) >= periodValue(cutover)
}

/**
 * 一体化导出文件在该期间应扮演什么角色。
 *   - `import`：直落三张表（改造前行为，切换月之前的月份也走这里）
 *   - `reconcile`：只做验收比对，绝不覆盖本地主本
 */
export function integratedImportRole(
  period: CutoverPeriod,
  cutover: CutoverPeriod | undefined
): 'import' | 'reconcile' {
  return isLocalMasterPeriod(period, cutover) ? 'reconcile' : 'import'
}

/** 月份滚动：返回下一个自然月。 */
export function nextPeriod(period: CutoverPeriod): CutoverPeriod {
  return period.month >= 12
    ? { year: period.year + 1, month: 1 }
    : { year: period.year, month: period.month + 1 }
}
