import { describe, expect, it } from 'vitest'
import {
  buildBusinessRootCandidates,
  buildPayrollInstanceSummary,
  resolvePayrollInstanceId
} from '../../src/shared/payrollInstance'

const build = (id: 'main' | 'copy2', baseRootOverride?: string) =>
  buildPayrollInstanceSummary({ id, isDevelopment: false, baseRootOverride })

describe('业务根盘符兜底候选', () => {
  it('实例1 按 D 盘 → C 盘 → 家目录 排序，路径形态保持 laojiu\\gzbz', () => {
    expect(buildBusinessRootCandidates('main', 'C:\\Users\\work')).toEqual([
      'D:\\laojiu\\gzbz',
      'C:\\laojiu\\gzbz',
      'C:\\Users\\work\\laojiu\\gzbz'
    ])
  })

  it('实例2 的候选同样只换盘符，保留 gzbz2 后缀', () => {
    expect(buildBusinessRootCandidates('copy2', 'C:\\Users\\work')).toEqual([
      'D:\\laojiu\\gzbz2',
      'C:\\laojiu\\gzbz2',
      'C:\\Users\\work\\laojiu\\gzbz2'
    ])
  })

  it('拿不到家目录时只给前两个候选', () => {
    expect(buildBusinessRootCandidates('main')).toEqual([
      'D:\\laojiu\\gzbz',
      'C:\\laojiu\\gzbz'
    ])
  })

  it('候选去重，家目录恰好落在 C:\\ 时不出现重复项', () => {
    const candidates = buildBusinessRootCandidates('main', 'C:')
    expect(candidates).toEqual(['D:\\laojiu\\gzbz', 'C:\\laojiu\\gzbz'])
    expect(new Set(candidates).size).toBe(candidates.length)
  })
})

describe('baseRootOverride 只换根，不改目录结构', () => {
  it('不传覆盖时与原来完全一致', () => {
    const summary = build('main')
    expect(summary.dataRoot).toBe('D:\\laojiu\\gzbz\\gzbzdata')
    expect(summary.installRoot).toBe('D:\\laojiu\\gzbz\\gongzibaozhang')
    expect(summary.businessImportRoot).toBe('D:\\laojiu\\gzbz\\数据导入')
    expect(summary.salaryOutputRoot).toBe('D:\\laojiu\\gzbz\\工资数据')
    expect(summary.dataOutputRoot).toBe('D:\\laojiu\\gzbz\\数据输出')
  })

  it('兜底到 C 盘后，每个子目录都跟着换根且相对结构不变', () => {
    const summary = build('main', 'C:\\laojiu\\gzbz')
    expect(summary.dataRoot).toBe('C:\\laojiu\\gzbz\\gzbzdata')
    expect(summary.installRoot).toBe('C:\\laojiu\\gzbz\\gongzibaozhang')
    expect(summary.businessImportRoot).toBe('C:\\laojiu\\gzbz\\数据导入')
    expect(summary.importFolder).toBe('C:\\laojiu\\gzbz\\数据导入')
    expect(summary.salaryOutputRoot).toBe('C:\\laojiu\\gzbz\\工资数据')
    expect(summary.dataOutputRoot).toBe('C:\\laojiu\\gzbz\\数据输出')
    expect(summary.legacySalaryOutputRoot).toBe('C:\\laojiu\\gzbz\\gzbzdata\\工资数据')
    expect(summary.tempRoot).toBe('C:\\laojiu\\gzbz\\gzbzdata\\temp')
    expect(summary.userDataRoot).toBe('C:\\laojiu\\gzbz\\gzbzdata\\userData')
  })

  it('实例2 兜底到家目录仍保持「程序在业务根的子目录、数据与它同级」', () => {
    const summary = build('copy2', 'C:\\Users\\work\\laojiu\\gzbz2')
    // 数据目录必须在程序目录的上一级：卸载脚本按目录递归删程序，
    // 两者混在一层曾经连数据一起删掉（见 payrollInstance.ts 的注释）。
    expect(summary.installRoot).toBe('C:\\Users\\work\\laojiu\\gzbz2\\gongzibaozhang2')
    expect(summary.dataRoot).toBe('C:\\Users\\work\\laojiu\\gzbz2\\gzbzdata')
    expect(summary.businessImportRoot).toBe('C:\\Users\\work\\laojiu\\gzbz2\\数据导入2')
    expect(summary.salaryOutputRoot).toBe('C:\\Users\\work\\laojiu\\gzbz2\\工资数据2')
    expect(summary.dataOutputRoot).toBe('C:\\Users\\work\\laojiu\\gzbz2\\数据输出2')
  })

  it('换根不影响实例身份与显示名', () => {
    const fallback = build('copy2', 'C:\\laojiu\\gzbz2')
    expect(fallback.id).toBe('copy2')
    expect(fallback.isSecondary).toBe(true)
    expect(fallback.displayName).toBe('老九工资报账系统2')
    expect(fallback.portalPartitionPrefix).toBe('integrated-portal2')
    expect(fallback.shortcutSuffix).toBe('2')
  })
})

describe('实例判定不受数据根兜底影响', () => {
  // 实例身份只看 exe 路径，与数据目录落在哪个盘无关——
  // 兜底探测发生在实例判定之后，不会反过来把实例2 认成实例1。
  it('装在 C 盘的实例2 仍判定为 copy2', () => {
    expect(
      resolvePayrollInstanceId({
        execPath: 'C:\\laojiu\\gzbz2\\gongzibaozhang2\\老九工资报账系统2.exe'
      })
    ).toBe('copy2')
  })

  it('装在家目录的实例2 仍判定为 copy2', () => {
    expect(
      resolvePayrollInstanceId({
        execPath: 'C:\\Users\\work\\laojiu\\gzbz2\\gongzibaozhang2\\app.exe'
      })
    ).toBe('copy2')
  })

  it('装在 C 盘的实例1 仍判定为 main', () => {
    expect(
      resolvePayrollInstanceId({
        execPath: 'C:\\laojiu\\gzbz\\gongzibaozhang\\老九工资报账系统.exe'
      })
    ).toBe('main')
  })
})
