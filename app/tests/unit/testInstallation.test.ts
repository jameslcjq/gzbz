import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { buildPayrollInstanceSummary, resolvePayrollInstanceId } from '../../src/shared/payrollInstance'

describe('R-TEST-INSTALL-20261114 independent packaged test instance', () => {
  it('resolves the installed test executable and product without changing existing instances', () => {
    expect(resolvePayrollInstanceId({execPath:'D:\\laojiu\\gzbz-test\\gongzibaozhang\\老九工资报账测试版.exe'})).toBe('test')
    expect(resolvePayrollInstanceId({appName:'老九工资报账测试版'})).toBe('test')
    expect(resolvePayrollInstanceId({execPath:'D:\\laojiu\\gzbz\\gongzibaozhang\\app.exe'})).toBe('main')
    expect(resolvePayrollInstanceId({execPath:'D:\\laojiu\\gzbz2\\gongzibaozhang2\\app.exe'})).toBe('copy2')
  })
  it('keeps every business path and browser profile separate', () => {
    const test=buildPayrollInstanceSummary({id:'test',isDevelopment:false})
    for(const key of ['businessRoot','dataRoot','installRoot','businessImportRoot','importFolder','salaryOutputRoot','dataOutputRoot','legacySalaryOutputRoot','tempRoot','userDataRoot'] as const)
      expect(test[key]?.startsWith('D:\\laojiu\\gzbz-test')).toBe(true)
    expect(test.shortcutSuffix).toBe('-测试版')
    expect(test.portalPartitionPrefix).toBe('integrated-portal-test')
    expect(buildPayrollInstanceSummary({id:'main',isDevelopment:false}).businessRoot).toBe('D:\\laojiu\\gzbz')
    expect(buildPayrollInstanceSummary({id:'copy2',isDevelopment:false}).businessRoot).toBe('D:\\laojiu\\gzbz2')
  })
  it('uses a separate installer identity without the production installer hook', () => {
    const require=createRequire(import.meta.url),cfg=require('../../installer/electron-builder.test.cjs')
    expect(cfg.appId).toBe('com.laojiu.gongzibaozhang.test')
    expect(cfg.extraMetadata.productName).toBe('老九工资报账测试版')
    expect(cfg.nsis.runAfterFinish).toBe(false)
    expect(cfg.nsis.include).toBe('installer/installer.test.nsh')
    const script=readFileSync('installer/installer.test.nsh','utf8')
    expect(script).not.toContain('D:\\laojiu\\gzbz\\')
    expect(script).not.toMatch(/Delete|RMDir/)
  })
})
