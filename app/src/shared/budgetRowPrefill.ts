/**
 * 更新预算 · 新增人员预填的纯逻辑（取值优先级、迁移继承、众数兜底）。
 * DB 侧的众数统计见 main/services/budgetRowPrefill.ts。
 */

type Row = Record<string, unknown>

export type ColumnModes = Map<string, string>

function text(value: unknown): string {
  return String(value ?? '').trim()
}

export type PrefillSource =
  | 'inherited'
  | 'history'
  | 'id-card'
  | 'hr-info'
  | 'lookup'
  | 'computed'
  | 'mode-default'
  | 'fixed'

export type PrefillCell = {
  value: string | number
  source: PrefillSource
}

/**
 * 新增行的值收集器：按优先级写入，先到先得；同时记录每个值的来源，
 * 供导出标色与核对使用。
 */
export class BudgetRowBuilder {
  private readonly cells = new Map<string, PrefillCell>()
  /** 按业务要求必须留空的列：连众数兜底也不得填（如预算退休的「在职教职工类型」）。 */
  private readonly keepEmpty: Set<string>

  constructor(private readonly availableColumns: Set<string>, keepEmptyColumns: string[] = []) {
    this.keepEmpty = new Set(keepEmptyColumns)
  }

  /** 写入一个字段；列不存在、值为空、或已有值时忽略。 */
  put(column: string, value: unknown, source: PrefillSource): void {
    if (!this.availableColumns.has(column)) return
    if (this.keepEmpty.has(column)) return
    if (this.cells.has(column)) return
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return
      this.cells.set(column, { value, source })
      return
    }
    const normalized = text(value)
    if (!normalized) return
    this.cells.set(column, { value: normalized, source })
  }

  /** 批量写入（同一来源）。 */
  putAll(values: Record<string, unknown>, source: PrefillSource): void {
    for (const [column, value] of Object.entries(values)) this.put(column, value, source)
  }

  has(column: string): boolean {
    return this.cells.has(column)
  }

  /** 用众数兜底：只填尚未有值的列。 */
  applyModeDefaults(modes: ColumnModes): void {
    for (const [column, value] of modes) this.put(column, value, 'mode-default')
  }

  toValues(): Record<string, unknown> {
    const output: Record<string, unknown> = {}
    for (const [column, cell] of this.cells) output[column] = cell.value
    return output
  }

  /** 各字段的来源，供导出标色。 */
  toSources(): Record<string, PrefillSource> {
    const output: Record<string, PrefillSource> = {}
    for (const [column, cell] of this.cells) output[column] = cell.source
    return output
  }

  /** 仍为空的必填列（带 * 的），需要人工补全。 */
  missingRequired(): string[] {
    const output: string[] = []
    for (const column of this.availableColumns) {
      if (this.keepEmpty.has(column)) continue
      if (column.endsWith('*') && !this.cells.has(column)) output.push(column)
    }
    return output.sort()
  }
}

/**
 * 跨表迁移时可从原预算记录继承的字段：两表同名的列，
 * 排除金额类与流程自有状态（这些必须按目标表重新计算/重置）。
 */
const NON_INHERITABLE = new Set([
  'id',
  '序号',
  '人员序号',
  '人员序号*',
  '变动类型*',
  '核对情况',
  '财政生效年月',
  '财政生效年月*',
  'md_status',
  'md_status_changed_at',
  'md_status_reason'
])

/**
 * 含「工资/费/保险」等字样但本身是属性而非金额的列，必须照常继承。
 * 例：工资卡开户银行、工资类别、岗位工资级别、是否参加养老保险。
 */
const NON_AMOUNT_DESPITE_KEYWORD =
  /卡号|开户银行|类别|级别|薪级|是否|编码|名称|人员经费保障方式|统发/

/** 金额类列不继承：目标表的金额由该表自己的映射规则算 */
function looksLikeAmountColumn(name: string): boolean {
  if (NON_AMOUNT_DESPITE_KEYWORD.test(name)) return false
  return /工资|津贴|补贴|补助|绩效|奖|保险|公积金|费|小计|合计|金额/.test(name)
}

export function inheritableColumns(
  sourceRow: Row,
  targetColumns: Set<string>
): Record<string, unknown> {
  const output: Record<string, unknown> = {}
  for (const [column, value] of Object.entries(sourceRow)) {
    if (!targetColumns.has(column)) continue
    if (NON_INHERITABLE.has(column)) continue
    if (looksLikeAmountColumn(column)) continue
    if (!text(value)) continue
    output[column] = value
  }
  return output
}
