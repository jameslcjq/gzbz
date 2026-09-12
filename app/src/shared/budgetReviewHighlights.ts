/**
 * 预算三张表导出的人工核对标色与入库前校验（纯逻辑）。
 */

type Row = Record<string, unknown>
type BudgetWorksheetName = '预算在职' | '预算退休' | '预算其他'

function text(value: unknown): string {
  return String(value ?? '').trim()
}

export function budgetIdColumnName(worksheetName: BudgetWorksheetName): string {
  return worksheetName === '预算其他' ? '证件号码' : '证件号码*'
}

export function budgetFiscalColumnName(worksheetName: BudgetWorksheetName): string {
  return worksheetName === '预算退休' ? '财政生效年月*' : '财政生效年月'
}

/** 变动类型对外口径：本系统内部记「信息新增」，模板要求写「信息增加」。 */
export function outputChangeType(value: unknown): string {
  const current = text(value)
  return current === '信息新增' ? '信息增加' : current
}

export function budgetPersonnelName(row: Row): string {
  return text(row['姓名*']) || text(row['姓名']) || `记录ID ${text(row.id)}`
}

/**
 * 单张预算表入库前校验（缺项、变动类型、财政生效年月、表内证件号重复）。
 * 「信息删除」的人员本次将被移除，其字段是否齐全无意义，一律跳过校验。
 */
export function validateBudgetRows(
  worksheetName: BudgetWorksheetName,
  rows: Row[],
  columnNames: string[]
): string[] {
  const errors: string[] = []
  // 有的单位没有退休或其他人员，这两类 0 人是合法业务状态，仍应导出空模板。
  // 预算在职是本流程的主体数据，继续保留空表拦截，避免误导出整套空文件。
  if (!rows.length) return worksheetName === '预算在职' ? [`${worksheetName}没有人员数据`] : []

  const requiredColumns = columnNames.filter((name) => name.endsWith('*'))
  const coreColumns = [
    '单位代码*',
    '单位名称*',
    '变动类型*',
    budgetIdColumnName(worksheetName),
    budgetFiscalColumnName(worksheetName)
  ].filter((name, index, allNames) => columnNames.includes(name) && allNames.indexOf(name) === index)
  const columnsToCheck = Array.from(new Set([...requiredColumns, ...coreColumns]))
  const seenIdCards = new Map<string, string>()

  for (const row of rows) {
    const name = budgetPersonnelName(row)
    const changeType = outputChangeType(row['变动类型*'])
    // 信息删除：本次移除，不校验缺项
    if (changeType !== '信息删除') {
      for (const columnName of columnsToCheck) {
        if (!text(row[columnName])) errors.push(`${worksheetName}：${name}的“${columnName}”为空`)
      }
    }

    if (changeType && !['信息增加', '信息调整', '信息删除'].includes(changeType)) {
      errors.push(`${worksheetName}：${name}的变动类型“${changeType}”不符合模板要求`)
    }

    const fiscalValue = text(row[budgetFiscalColumnName(worksheetName)])
    if (fiscalValue && !/^\d{6}$/.test(fiscalValue)) {
      errors.push(`${worksheetName}：${name}的财政生效年月“${fiscalValue}”不是6位数字`)
    }

    const idCard = text(row[budgetIdColumnName(worksheetName)]).toUpperCase()
    if (idCard && changeType !== '信息删除') {
      const previousName = seenIdCards.get(idCard)
      if (previousName) {
        errors.push(`${worksheetName}：${name}与${previousName}的证件号码重复（${idCard}）`)
      } else {
        seenIdCards.set(idCard, name)
      }
    }
  }
  return errors
}

/**
 * 跨预算表证件号重复判定。「信息删除」的行不参与：
 * 跨表迁移（原表信息删除 + 目标表信息新增）是正常结果，同一证件号短暂并存不算重复。
 */
export function findCrossBudgetDuplicates(
  tables: Array<{ worksheetName: BudgetWorksheetName; rows: Row[] }>
): string[] {
  const errors: string[] = []
  const seen = new Map<string, string>()
  for (const { worksheetName, rows } of tables) {
    for (const row of rows) {
      const idCard = text(row[budgetIdColumnName(worksheetName)]).toUpperCase()
      if (!idCard) continue
      if (outputChangeType(row['变动类型*']) === '信息删除') continue
      const current = `${worksheetName} ${budgetPersonnelName(row)}`
      const previous = seen.get(idCard)
      if (previous) errors.push(`${current}与${previous}跨预算表重复（${idCard}）`)
      else seen.set(idCard, current)
    }
  }
  return errors
}

/**
 * 人工核对标色（导出时现算，不额外存留痕）：
 *   - 变动类型「信息新增」整行标黄：新增人员的全部信息都要人工审核一遍
 *   - 变动类型「信息删除」整行标灰：本次将从预算中移除
 *   - 必填列（列名带 *）为空的单元格标红：必须补齐后才能报送
 * 返回的行号是数据区内的 0 基偏移，列号是 0 基列序。
 */
export function buildReviewHighlights(
  rows: Row[],
  columnNames: string[]
): {
  newRowIndexes: number[]
  deleteRowIndexes: number[]
  missingRequiredCells: Array<[number, number]>
} {
  const changeTypeColumn = columnNames.find((name) => name.replace(/\*$/, '') === '变动类型')
  const requiredColumns = columnNames
    .map((name, index) => ({ name, index }))
    .filter(({ name }) => name.endsWith('*'))

  const newRowIndexes: number[] = []
  const deleteRowIndexes: number[] = []
  const missingRequiredCells: Array<[number, number]> = []

  rows.forEach((row, rowIndex) => {
    const changeType = changeTypeColumn ? text(row[changeTypeColumn]) : ''
    if (changeType === '信息新增') newRowIndexes.push(rowIndex)
    else if (changeType === '信息删除') deleteRowIndexes.push(rowIndex)
    // 已标记删除的行不再逐格提示缺项：它本来就要被移除
    if (changeType === '信息删除') return
    for (const { name, index } of requiredColumns) {
      if (!text(row[name])) missingRequiredCells.push([rowIndex, index])
    }
  })

  return { newRowIndexes, deleteRowIndexes, missingRequiredCells }
}

