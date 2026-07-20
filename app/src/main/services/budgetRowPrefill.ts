/**
 * 更新预算 · 新增人员的字段预填。
 *
 * 业务要求：工资表里有、预算三表里没有的人一律新增，且「能预填的全部预填上」，
 * 最终入库前由人工核对（生成的电子表格会给预填单元格标色）。
 *
 * 取值优先级（前面有值就不再往后取）：
 *   1. 迁移继承   —— 跨表迁移时从原预算记录继承（财政已认可的数据，质量最高）
 *   2. 历史工资   —— 姓名、证件号码、工资类别、各项金额
 *   3. 身份证推导 —— 性别、出生日期
 *   4. 人事信息   —— 民族、学历、参加工作时间、工龄、工资卡
 *   5. 对照表反查 —— 岗位工资级别、工资薪级、职称类别、技术职称
 *   6. 计算       —— 基本工资 = 岗位工资 + 薪级工资
 *   7. 众数默认   —— 布尔/枚举类必填项取本表现有行的众数（如 是否教师*、是否财政供养人员*）
 *   8. 固定值     —— 变动类型、人员状态、证件类型、单位
 *
 * 众数默认值有误填风险（新人可能确实与众不同），因此所有预填值都会被记录，
 * 由导出时标色 + 人工核对兜底。
 */

import { all, getDatabase } from '../db/connection'
import { getWorksheetLocalColumns } from '../db/schema'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import type { ColumnModes } from '../../shared/budgetRowPrefill'

type Row = Record<string, unknown>

function text(value: unknown): string {
  return String(value ?? '').trim()
}

/**
 * 只对「取值集中」的列做众数默认：候选值种类少且最高频占比高，
 * 才认为该列是全表一致的属性（如 是否教师*）。姓名这类高基数列必须排除。
 */
const MODE_MAX_DISTINCT = 4
const MODE_MIN_SHARE = 0.8

/** 统计本表各列的众数默认值，供新增人员的必填项兜底。 */
export async function loadBudgetColumnModes(worksheetName: string): Promise<ColumnModes> {
  const output: ColumnModes = new Map()
  let worksheet: ReturnType<typeof getWorksheetByName>
  try {
    worksheet = getWorksheetByName(worksheetName)
  } catch {
    return output
  }
  const database = await getDatabase()
  const rows = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)
  if (rows.length < 2) return output

  for (const column of getWorksheetLocalColumns(worksheet)) {
    const name = column.columnName
    if (name === 'id') continue
    const counts = new Map<string, number>()
    let filled = 0
    for (const row of rows) {
      const value = text(row[name])
      if (!value) continue
      filled += 1
      counts.set(value, (counts.get(value) ?? 0) + 1)
    }
    if (!filled || counts.size > MODE_MAX_DISTINCT) continue
    let bestValue = ''
    let bestCount = 0
    for (const [value, count] of counts) {
      if (count > bestCount) {
        bestValue = value
        bestCount = count
      }
    }
    if (bestValue && bestCount / filled >= MODE_MIN_SHARE) output.set(name, bestValue)
  }
  return output
}

