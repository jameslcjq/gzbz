import { describe, expect, it } from 'vitest'
import {
  buildHistorySalaryFieldConfig,
  buildHistorySalarySnapshotRecord,
  mergeHistorySalaryFieldColumns,
  reportedHistorySalaryRowTotal
} from '../../src/main/services/historySalarySnapshot'
import type { HistorySalaryFieldColumn } from '../../src/shared/historySalary'

const columns: HistorySalaryFieldColumn[] = [
  { code: 'person_name', name: '姓名', order: 0, raw: { field_code: 'person_name', width: 120 } },
  { code: 'card_no', name: '证件号码', order: 1, raw: { field_code: 'card_no' } },
  { code: 'post_salary', name: '岗位工资', order: 2, raw: { field_code: 'post_salary' } }
]

describe('历史工资原始快照', () => {
  it('完整保留接口原始字段，同时生成现有业务字段', () => {
    const rawRow = {
      person_name: '张三',
      card_no: '320101199001010011',
      post_salary: 3210.5,
      hidden_internal_field: '接口新增但未配置展示的字段',
      nested: { audit: true }
    }
    const record = buildHistorySalarySnapshotRecord({
      period: { year: 2026, month: 7 },
      salaryType: { saltype_id: '2', saltype_name: '002事业' },
      agency: { agencyCode: '001', agencyName: '测试学校' },
      columns,
      row: rawRow
    })

    expect(record.name).toBe('张三')
    expect(record.idCard).toBe('320101199001010011')
    expect(record.values).toEqual({
      姓名: '张三',
      证件号码: '320101199001010011',
      岗位工资: 3210.5
    })
    expect(record.rawValues).toEqual(rawRow)
    expect(record.rawValues.hidden_internal_field).toBe('接口新增但未配置展示的字段')
    expect(record.rawValues.nested).toEqual({ audit: true })
  })

  it('姓名或证件号码缺失时仍保留原始记录', () => {
    const record = buildHistorySalarySnapshotRecord({
      period: { year: 2026, month: 7 },
      salaryType: { saltype_id: '5', saltype_name: '事业退休' },
      agency: { agencyCode: '001', agencyName: '测试学校' },
      columns,
      row: { post_salary: 1000, raw_only: '保留' }
    })

    expect(record.name).toBe('')
    expect(record.idCard).toBe('')
    expect(record.rawValues).toEqual({ post_salary: 1000, raw_only: '保留' })
  })

  it('保存字段配置原文并合并可显示字段', () => {
    const active = buildHistorySalaryFieldConfig(
      { saltype_id: '2', saltype_name: '002事业' },
      columns
    )
    const retired = buildHistorySalaryFieldConfig(
      { saltype_id: '5', saltype_name: '事业退休' },
      [
        columns[0],
        { code: 'pension', name: '退休费', order: 3, raw: { field_code: 'pension', hidden: false } }
      ]
    )

    const merged = mergeHistorySalaryFieldColumns([active, retired])
    expect(merged.map((column) => column.name)).toEqual(['姓名', '证件号码', '岗位工资', '退休费'])
    expect(retired.columns[1].raw).toEqual({ field_code: 'pension', hidden: false })
  })

  it('识别分页接口报告的总记录数', () => {
    expect(reportedHistorySalaryRowTotal({ totalCount: '123' })).toBe(123)
    expect(reportedHistorySalaryRowTotal({ pageData: [] })).toBeUndefined()
  })
})
