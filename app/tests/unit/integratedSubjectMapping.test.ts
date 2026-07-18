import { describe, expect, it } from 'vitest'
import {
  buildIntegratedMappingNotes,
  mapSubjectForIntegratedImport
} from '../../src/main/reimbursement/services/integratedSubjectMapping'

describe('integrated subject mapping', () => {
  it('办公设备购置映射为办公费，其他科目原样返回', () => {
    const mapped = mapSubjectForIntegratedImport('办公设备购置', '31002', name =>
      name === '办公费' ? '30201' : ''
    )
    expect(mapped).toEqual({
      subject: '办公费',
      deptEcoClass: '30201',
      mapped: true,
      originalSubject: '办公设备购置'
    })

    const passthrough = mapSubjectForIntegratedImport('办公费', '30201', () => '')
    expect(passthrough.mapped).toBe(false)
    expect(passthrough.subject).toBe('办公费')
  })

  it('映射提示含笔数、金额合计和固定资产入账提醒', () => {
    const results = [
      mapSubjectForIntegratedImport('办公设备购置', '31002', () => '30201'),
      mapSubjectForIntegratedImport('办公费', '30201', () => ''),
      mapSubjectForIntegratedImport('办公设备购置', '31002', () => '30201')
    ]
    const notes = buildIntegratedMappingNotes(results, [300, 500, 2000])

    expect(notes).toHaveLength(1)
    expect(notes[0]).toContain('2 笔办公设备购置')
    expect(notes[0]).toContain('2,300.00 元')
    expect(notes[0]).toContain('补做固定资产入账凭证')
    expect(notes[0]).toContain('按年累计核验')
  })

  it('无映射行时不产生提示', () => {
    const results = [mapSubjectForIntegratedImport('办公费', '30201', () => '')]
    expect(buildIntegratedMappingNotes(results, [100])).toEqual([])
  })
})
