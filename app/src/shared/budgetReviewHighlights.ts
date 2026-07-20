/**
 * 预算三张表导出的人工核对标色（纯逻辑）。
 */

type Row = Record<string, unknown>

function text(value: unknown): string {
  return String(value ?? '').trim()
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

