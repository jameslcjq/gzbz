import { describe, expect, it } from 'vitest'
import { computeTemporaryPayrollLedgerRowTotals, summarizeTemporaryPayrollLedger } from '../../src/shared/temporaryPayrollLedger'
import { temporaryPayrollOutputFixture } from '../fixtures/temporaryPayrollLedgerOutput'
import {
  buildTemporaryPayrollReport,
  captureTemporaryPayrollReportSnapshot,
  parseTemporaryPayrollReportSnapshot
} from '../../src/main/services/temporary-payroll/temporaryPayrollReport'

const capturedAt = '2026-10-17T12:34:56.000Z'
const snapshot = () => captureTemporaryPayrollReportSnapshot(temporaryPayrollOutputFixture(), capturedAt)

describe('临时工资台账：指定版本的全月输出', () => {
  it('默认 HTML 隐藏整个单位金额组，完整输出保留分项，个人应发代扣实发不变', () => {
    const source = snapshot()
    const normal = buildTemporaryPayrollReport(source, { includeEmployer: false, historical: false })
    const full = buildTemporaryPayrollReport(source, { includeEmployer: true, historical: false })
    expect(normal.html).not.toContain('data-group="employer"')
    expect(normal.html).not.toContain('养老单位')
    expect(normal.html).not.toContain('单位承担合计')
    expect(full.html).toContain('data-group="employer"')
    for (const label of ['养老单位', '基本医疗单位', '大额医疗单位', '失业单位', '工伤单位', '生育单位', '公积金单位', '单位承担合计']) {
      expect(full.html).toContain(label)
    }
    for (const report of [normal, full]) {
      expect(report.html).toContain('1410.00')
      expect(report.html).toContain('180.00')
      expect(report.html).toContain('1230.00')
      expect(report.html).toContain('虚构甲')
      expect(report.html).toContain('虚构乙')
      expect(report.html).toContain('全月 2 行')
    }
    expect(source.totals.netPay).toBe(1230)
    expect(full.html).toContain('319.00')
    expect(full.html).toContain('75.00') // 单位公积金不按个人 50 元乘二或同额补齐。
  })

  it('捕获后人员、配置和合计不随原台账对象变化，序列化后能独立重出', () => {
    const ledger = temporaryPayrollOutputFixture()
    const captured = captureTemporaryPayrollReportSnapshot(ledger, capturedAt)
    ledger.rows[0].earnings.basicSalary = 99999
    ledger.rows[0].name = '后来修改的名字'
    ledger.funding.salary.fundNature = '后来修改的资金'
    ledger.totals.netPay = 99999
    const loaded = parseTemporaryPayrollReportSnapshot(JSON.stringify(captured), '2026-10', 3)
    const report = buildTemporaryPayrollReport(loaded, { includeEmployer: true, historical: true })
    expect(report.html).toContain('虚构甲')
    expect(report.html).toContain('虚构工资资金')
    expect(report.html).toContain('1230.00')
    expect(report.html).not.toContain('后来修改')
    expect(report.html).toContain('历史版本')
    expect(loaded.capturedAt).toBe(capturedAt)
    expect(() => parseTemporaryPayrollReportSnapshot(JSON.stringify(captured), '2026-11', 3)).toThrow('快照')
    expect(() => parseTemporaryPayrollReportSnapshot(JSON.stringify(captured), '2026-10', 4)).toThrow('快照')
  })

  it('未知额、旧来源和已填小计保留语义，明确零额仍为数值零', () => {
    const source = snapshot()
    source.rows[0].employerInsurance.housing = null
    source.rows[0].amountSources['employerInsurance.housing'] = 'legacy'
    source.rows[0].earnings.overtime = null
    source.rows[0].amountSources['earnings.overtime'] = 'missing'
    source.rows[0].totals.complete.grossPay = false
    source.totals.complete.grossPay = false
    source.totals.missingAmountCount = 1
    source.totals.legacyAmountCount = 1
    const report = buildTemporaryPayrollReport(source, { includeEmployer: true, historical: false })
    expect(report.html).toContain('待补')
    expect(report.html).toContain('旧数据未确认')
    expect(report.html).toContain('已填小计')
    expect(report.html).toContain('0.00')
    expect(report.warnings.join('；')).toContain('旧数据')
    expect(report.sheets.find((sheet) => sheet.name === '来源说明')?.rows.flat()).toContain('旧数据未确认')
  })

  it('资金配置原文留存，缺配置标明待配置，不推定经济科目或支付格式', () => {
    const source = snapshot()
    source.funding.insurance.fundNature = ''
    source.funding.housing.paymentChannel = ''
    const report = buildTemporaryPayrollReport(source, { includeEmployer: true, historical: false })
    expect(report.html).toContain('虚构工资项目')
    expect(report.html).toContain('待配置')
    expect(report.html).toContain('不能作为财政支付导入文件')
    expect(report.html).not.toContain('30108')
    expect(report.html).not.toContain('30112')
    expect(report.sheets.map((sheet) => sheet.name)).toContain('资金归属')
  })

  it('HTML 转义所有人员和配置内容，静态 CSP 禁止脚本、联网及表单', () => {
    const source = snapshot()
    source.rows[0].name = '<img src=x onerror=alert(1)>'
    source.rows[0].remark = '</td><script>alert(1)</script>'
    source.funding.salary.budgetProject = '<iframe src="https://example.test">'
    const report = buildTemporaryPayrollReport(source, { includeEmployer: true, historical: false })
    expect(report.html).not.toContain('<script')
    expect(report.html).not.toContain('<img')
    expect(report.html).not.toContain('<iframe')
    expect(report.html).toContain('&lt;img')
    expect(report.html).toContain('Content-Security-Policy')
    expect(report.html).toContain("default-src 'none'")
    expect(report.html).toContain("form-action 'none'")
  })

  it('输出所有人员行，并把银行账号和公式样式文字保留为文本', () => {
    const source = snapshot()
    source.rows[0].bankAccount = '0012345678901234'
    source.rows[0].remark = '=HYPERLINK("https://example.test","虚构")'
    for (let index = 0; index < 77; index += 1) {
      const row = structuredClone(source.rows[1])
      row.rowIndex = 100 + index
      row.name = `全月尾部-${index + 1}`
      source.rows.push(row)
    }
    const report = buildTemporaryPayrollReport(source, { includeEmployer: false, historical: false })
    expect(report.html).toContain('全月尾部-77')
    expect(report.html).toContain('全月 79 行')
    const profile = report.sheets.find((sheet) => sheet.name === '人员及参保资料')!
    expect(profile.rows.flat()).toContain('0012345678901234')
    expect(report.sheets[0].rows.flat()).toContain('=HYPERLINK("https://example.test","虚构")')
    expect(report.html).toContain('table-header-group')
    expect(report.html).toContain('A4 landscape')
  })

  it('无效或损坏的同步输出快照不会被当成当前有效数据重出', () => {
    expect(() => parseTemporaryPayrollReportSnapshot('{}', '2026-10', 3)).toThrow('快照')
    expect(() => parseTemporaryPayrollReportSnapshot('not json', '2026-10', 3)).toThrow('快照')
    const source = snapshot()
    source.rows[0].earnings.basicSalary = Number.NaN
    expect(() => parseTemporaryPayrollReportSnapshot(JSON.stringify(source), '2026-10', 3)).toThrow('快照')
  })
})

it('R-GZ-20261018-DIFF 未知公积金扣除口径阻止所有输出，不相信保存的完整标记', () => {
  const source = snapshot()
  source.rows[0].preTaxNetPay = 900
  source.rows[0].netHousingIncluded = null
  source.rows[0].totals.complete.netPay = true
  expect(() => buildTemporaryPayrollReport(source,{includeEmployer:true,historical:false})).toThrow('到账金额待核查')
})
it.each([{ preTaxNetPay: -1 }, { preTaxNetPay: Number.MAX_VALUE }, { netHousingIncluded: 2 }])('R-GZ-20261018-DIFF 损坏新增快照字段拒绝重出 %j', fields => {
  const source = snapshot()
  Object.assign(source.rows[0],fields)
  expect(() => parseTemporaryPayrollReportSnapshot(JSON.stringify(source),source.period,source.version)).toThrow('快照无效')
})

describe('R-GZ-20261018-DIFF 新口径输出不信任失配快照合计', () => {
  function valid() {
    const source=snapshot()
    source.rows[0].preTaxNetPay=900.13
    source.rows[0].netHousingIncluded=false
    source.rows[0].totals=computeTemporaryPayrollLedgerRowTotals(source.rows[0])
    source.totals=summarizeTemporaryPayrollLedger(source.rows)
    return source
  }
  it.each([false,true])('一致快照按当前或历史模式原样输出：%s', historical => {
    const source=valid()
    const loaded=parseTemporaryPayrollReportSnapshot(JSON.stringify(source),source.period,source.version)
    const before=JSON.stringify(loaded)
    expect(buildTemporaryPayrollReport(loaded,{includeEmployer:true,historical}).html).toContain('828.13')
    expect(JSON.stringify(loaded)).toBe(before)
  })
  it.each(['net','deduction','complete','aggregate'])('不一致%s拒绝而不重写历史', kind => {
    const source=valid()
    if(kind==='net')source.rows[0].totals.netPay+=1
    if(kind==='deduction')source.rows[0].totals.deductionTotal+=1
    if(kind==='complete')source.rows[0].totals.complete.netPay=false
    if(kind==='aggregate')source.totals.netPay+=1
    const before=JSON.stringify(source)
    expect(()=>buildTemporaryPayrollReport(source,{includeEmployer:true,historical:true})).toThrow('不一致')
    expect(JSON.stringify(source)).toBe(before)
  })
})
