import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import data from '../fixtures/intranet-diagnostics.json'
import { evaluate, functions, section, source } from './diagnosticSource'
import { buildIntegrationPushPreflightScript } from '../../src/renderer/src/integration/integrationPushPreflightScript'
import { buildPushInsuranceScript } from '../../src/renderer/src/integration/pushInsuranceScript'
import { buildPushDirectPayExternalDataScript } from '../../src/renderer/src/reimbursement/modules/integration/scripts/pushDirectPayExternalDataScript'
import { buildPushVoucherScript } from '../../src/renderer/src/reimbursement/modules/integration/scripts/pushVoucherScript'
import { buildSyncDirectPaymentExportsScript } from '../../src/renderer/src/reimbursement/modules/integration/scripts/syncDirectPaymentExportsScript'
import { buildVoucherMergeScript } from '../../src/renderer/src/reimbursement/modules/integration/scripts/voucherMergeScript'
import { diffRetireeHousing, parseHousingAmount } from '../../src/shared/retireeHousing'
vi.mock('../../src/main/services/housing-subsidy/retireeHousingData', () => ({}))
import { assembleRetireeHousingChangeFile } from '../../src/main/services/monthly-payroll/retireeHousingChangeFile'

const page = source('renderer/src/components/IntegratedPortalPage.vue')
const noop = () => {}

it('R-GZ-20261014-12 远端成功后回写失败必须传播阻断，不能正常返回', async () => {
  const record = vi.fn(async () => { throw new Error('虚构落盘故障') })
  const result = evaluate(`${functions(page, ['recordSalaryImportFileResult'])}
    recordSalaryImportFileResult(1, {runId:1, mode:'backpay', fileKind:'backpay', fileName:'fictional.xlsx', rowKeys:['fictional']}, 'success', '')`, {
    window: { salaryApi: { recordMonthlyPayrollPushFileResult: record } }, logPush: noop
  })
  await expect(result).rejects.toThrow()
  expect(record).toHaveBeenCalledOnce()
})

function housing(amount: number) {
  return { idCard: data.salary.idCard, name: data.salary.name, categoryCode: '006', categoryName: '事业退休', batchCode: '001', housing: parseHousingAmount(amount) }
}
function housingFile(amount: number) {
  const row = housing(amount)
  return assembleRetireeHousingChangeFile({
    period: {year:2026,month:10}, previousPeriod:{year:2026,month:9}, unit:data.unit,
    current:[{id:1,fields:{},raw:{},housingRow:row}],
    diff:diffRetireeHousing({current:[row],previous:[housing(data.salary.baseline)]})
  })
}
it('R-GZ-20261014-13 设值回传后改回基准必须有更正素材或核实提示（退休分支）', () => {
  const sent = housingFile(data.salary.sent)
  expect(sent.workbookSheets.length).toBeGreaterThan(0)
  // 虚构远端已接受上一份文件；当前生产组装入口没有本月已发送金额参数。
  const reverted = housingFile(data.salary.baseline)
  expect(reverted.workbookSheets.length + reverted.warnings.length).toBeGreaterThan(0)
})

function matchAgency(agency: object) {
  const code = buildIntegrationPushPreflightScript(data.unit)
  return evaluate(`${functions(code, ['normalize', 'normalizeCode', 'agencyLabel', 'matchAgency'])}; matchAgency(agencies)`, { OPTIONS:data.unit, agencies:[agency] })
}
it('R-GZ-20261014-29 单单位也必须拒绝与配置不一致的单位', () => {
  expect(matchAgency(data.otherAgency).ok).toBe(false)
})
it('对照：单单位与配置匹配可通过', () => {
  expect(matchAgency({agency_id:'fictional-a', agency_code:data.unit.unitImportCode, agency_name:data.unit.unitFullName}).ok).toBe(true)
})

function voucherCounts(json: object) {
  const code = buildPushVoucherScript('fictional.xlsx', '', 'fictional')
  return evaluate(`(()=>{${section(code,'var detailObj =','var verifyText =')} return true})()`, { json, usedImportParam:{} })
}
it('R-GZ-20261014-33 明确零成功不能通过凭证上传成功判定', () => {
  expect(() => voucherCounts(data.voucherZero)).toThrow()
})
it('对照：凭证明确失败拦截，明确成功通过', () => {
  expect(() => voucherCounts({data:{successCount:0,failCount:1}})).toThrow()
  expect(voucherCounts({data:{successCount:1,totalCount:1,failCount:0}})).toBe(true)
})

it('R-GZ-20261014-34 凭证上传结果不明不得整包自动重传（队列边界）', async () => {
  const run = vi.fn(async () => { throw new Error('虚构请求已受理后连接中断，结果不明') })
  const code = section(page, 'let attempt = 0', 'const successStatus =')
  await evaluate(`(async()=>{try {${code}} catch(e) {return String(e)}})()`, {
    runOneStep:run, logPush:noop, stepDetail:()=>'', wv:{}, step:{kind:'voucher'}, runId:1, name:'虚构凭证',
    MAX_STEP_ATTEMPTS:3, RETRY_DELAY_MS:0, window:{setTimeout:(callback:()=>void)=>callback()}
  })
  expect(run).toHaveBeenCalledTimes(1)
})

async function progressCompleted(code: string, response: object) {
  let clock = 0
  return evaluate(`(async()=>{${section(code,"var lastPct =",'if (!completed)')} return completed})()`, {
    Date:{now:()=>clock}, sleep:async()=>{clock+=1000}, status:noop, progressUrl:'/fictional',
    fetchFn:async()=>({json:async()=>response})
  })
}
for (const [label, code] of [['保险',buildPushInsuranceScript([])], ['直接支付',buildPushDirectPayExternalDataScript([])]] as const) {
  it.each(data.progress)(`R-GZ-20261014-35 ${label} 显式失败或未完成不能判成功：$progress_value`, async response => {
    expect(await progressCompleted(code,response)).toBe(false)
  })
  it(`对照：${label} 全成功可完成，纯处理中超时不成功`, async () => {
    expect(await progressCompleted(code,{success:true,progress_value:'100%',progress_text:'成功'})).toBe(true)
    expect(await progressCompleted(code,{progress_value:'50%',progress_text:'处理中'})).toBe(false)
  })
}

async function queryRows(response: object) {
  const code = buildSyncDirectPaymentExportsScript()
  const helpers = functions(code, ['isObject','scoreRow','scoreArray','pickRows','pickTotal','isProbablyHtml','cloneBodyForPage','fetchJson','fetchAllRows'])
  return evaluate(`${helpers}; fetchAllRows(win,target)`, {
    note:noop, target:{label:'虚构查询',apiUrl:'/fictional',body:{},hints:[]},
    win:{fetch:async()=>({ok:true,status:200,text:async()=>JSON.stringify(response)})}
  })
}
it('R-GZ-20261014-36 查询明确业务失败必须拒绝，不能生成空快照', async () => {
  await expect(queryRows(data.queryDenied)).rejects.toThrow()
})
it('对照：合法空表仍可返回空快照', async () => {
  expect(await queryRows({status_code:'200',data:{rows:[],total:0}})).toEqual({rows:[],total:0})
})

it('R-GZ-20261015-07 已入库待 ACK 记录必须可见或进入补回执处理', async () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE mobile_invoice_captures(id TEXT,sync_state TEXT,status TEXT,created_at TEXT,synced_at TEXT)')
    db.prepare('INSERT INTO mobile_invoice_captures VALUES(?,?,?, ?, ?)').run(data.capture.id,data.capture.sync_state,'','2026-10-01','2026-10-01')
    const imported = vi.fn(async()=>({reused:true}))
    const code = functions(source('main/reimbursement/services/mobileInvoiceSyncService.ts'), ['autoImportPendingMobileCaptures','listPendingMobileCaptures'])
    const result = await evaluate(`${code}; (async()=>{await autoImportPendingMobileCaptures(); return listPendingMobileCaptures()})()`, {
      getDb:()=>db, importMobileCaptureRow:imported, text:(v:unknown)=>String(v??''),rowToPending:(row:unknown)=>row
    })
    expect(result.length + imported.mock.calls.length).toBeGreaterThan(0)
  } finally { db.close() }
})

it('R-GZ-20261015-11 只有点击确认、没有服务端凭据不能宣称登记完成', async () => {
  const register = vi.fn()
  const code = functions(buildVoucherMergeScript({autoStart:false}), ['completeRegistration'])
  const result = await evaluate(`${code}; completeRegistration()`, {
    ensureStatus:()=>({style:{}}), trace:noop, clickCloseVoucherPreview:()=>true, sleep:async()=>{},
    findNoticeListDoc:()=>({}), waitForNoticeRows:async()=>{}, CONFIG:{noticeRowsTimeout:1},
    selectAllRows:()=>({ok:true,after:1}), selectedRowCount:(n:number)=>n,
    findRegisterButton:()=>({click:register}), confirmRegisterDialog:async()=>true
  })
  expect(register).toHaveBeenCalledOnce()
  expect(result.ok).toBe(false)
})
