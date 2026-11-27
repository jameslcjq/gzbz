import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { invoiceProgress, selectInstallmentAmount, historicalInvoiceEntries } from '../../src/shared/invoiceInstallments'
import { activeBatchDetails, assertInvoiceOverwriteAllowed, cancelInstallmentBatch, saveInstallment } from '../../src/main/reimbursement/services/invoiceInstallmentService'
import { saveSourceReimbursementItem, sourceAlreadyReimbursed } from '../../src/main/reimbursement/services/sourceReimbursementService'

const state = vi.hoisted(() => ({ db: null as any, dir: '', handlers: new Map<string, (...args: any[]) => any>() }))
vi.mock('electron', () => ({ ipcMain: { handle: (name: string, fn: any) => state.handlers.set(name, fn) }, shell: {} }))
vi.mock('../../src/main/reimbursement/db/client', () => ({ getDb: () => state.db }))
vi.mock('../../src/main/reimbursement/paths', () => ({ getReimbursementExportDir: () => state.dir, getUniqueReimbursementExportPath: (name: string) => join(state.dir, name) }))
// 真实实现从 app_settings 的 unit 这个 JSON 里取单位信息，测试里照做，
// 这样「有没有设置单位代码」能在用例里控制（原来固定返回空串，等于永远走不到真实取值）。
vi.mock('../../src/main/reimbursement/services/settingsService', () => ({
  getSetting: (key: string) => {
    const row = state.db?.prepare("SELECT value FROM app_settings WHERE key = 'unit'").get() as any
    if (!row?.value) return ''
    const unit = JSON.parse(row.value)
    if (key === 'unit_code') return String(unit.unitImportCode || '')
    if (key === 'unit_name') return String(unit.unitFullName || '')
    if (key === 'unit_short') return String(unit.unitShort || unit.unitFullName || '')
    return ''
  }
}))
import { setupReimbursementIpc } from '../../src/main/reimbursement/ipc/reimbursement'
import { repos } from '../../src/main/reimbursement/repositories'

function makeDb() {
  const raw = new DatabaseSync(':memory:')
  const db = { prepare: (sql: string) => raw.prepare(sql), exec: (sql: string) => raw.exec(sql), close: () => raw.close(),
    transaction: (fn: any) => () => { raw.exec('BEGIN'); try { const result = fn(); raw.exec('COMMIT'); return result } catch (e) { raw.exec('ROLLBACK'); throw e } },
  }
  db.exec(`CREATE TABLE invoice (id INTEGER PRIMARY KEY, invoice_code TEXT, invoice_no TEXT, invoice_date TEXT,
    total_amount REAL, pay_amount REAL, status TEXT DEFAULT '待报销', batch_no TEXT, reimbursement_date TEXT,
    seller_tax_no TEXT, seller_name TEXT, reimbursement_subject TEXT, summary TEXT, dept_eco_class TEXT,
    payee_name TEXT, payee_bank TEXT, payee_account TEXT, remark TEXT, notes TEXT DEFAULT '',
    dup_warning_id INTEGER, file_hash TEXT, qr_raw TEXT);
    CREATE TABLE account_subject (id INTEGER PRIMARY KEY, name TEXT, default_summary TEXT);
    CREATE TABLE app_settings (key TEXT, value TEXT);`)
  db.exec(readFileSync('src/main/reimbursement/db/migrations/021_reimbursement_batches.sql', 'utf8'))
  db.exec(readFileSync('src/main/reimbursement/db/migrations/027_reimbursement_batch_push_status.sql', 'utf8'))
  db.exec(readFileSync('src/main/reimbursement/db/migrations/033_reimbursement_source_items.sql', 'utf8'))
  return db
}
const row = () => state.db.prepare('SELECT * FROM invoice WHERE id=1').get()
const detail = (amount = 50000) => ({ amount, invoiceNo: 'test-001', payeeName: '单位', payeeBank: '银行', payeeAccount: '123', reimbursementSubject: '办公费', summary: '支付办公费', deptEcoClass: '30201', remark: '' })
const call = (name: string, ...args: any[]) => state.handlers.get(`reimbursement:${name}`)!(null, ...args)
beforeEach(() => {
  state.db = makeDb()
  state.dir = mkdtempSync(join(tmpdir(), 'invoice-installments-'))
  state.db.exec(`INSERT INTO invoice (id,invoice_no,total_amount,pay_amount,payee_name,payee_bank,payee_account,reimbursement_subject,summary,dept_eco_class)
    VALUES(1,'test-001',150000,150000,'单位','银行','123','办公费','支付办公费','30201');`)
  state.db.exec(`INSERT INTO app_settings (key, value) VALUES ('unit', '{"unitFullName":"沭阳塘沟高级中学","unitImportCode":"019124","unitShort":"塘沟高中"}')`)
  state.db.exec(readFileSync('src/main/reimbursement/db/migrations/032_invoice_installments.sql', 'utf8'))
  setupReimbursementIpc()
})
afterEach(() => {
  state.db.close()
  rmSync(state.dir, { recursive: true, force: true })
})

async function prepareAndConfirm(invoiceIds: number[], dateStr: string, overrides?: Record<string, any>) {
  const prepared = await call('prepareBatchPackage', invoiceIds, dateStr, overrides)
  if (!prepared.success) return prepared
  return call('confirmBatch', invoiceIds, dateStr, prepared.data.batchNo, overrides, {
    importPath: prepared.data.importPath,
    reportFingerprint: prepared.data.reportFingerprint,
  })
}

describe('报账导入表的单位代码', () => {
  // 单位设置写在 app_settings 的 unit 这个 JSON 里；这里原先直接读扁平的 unit_code 行，
  // 取不到就退回写死的 019052（另一所学校），款项会报到别人单位名下。
  it('取「单位设置」里的单位代码，不退回写死的默认值', async () => {
    const res = await call('prepareBatchPackage', [1], '2026-09-15')
    expect(res.success).toBe(true)
    expect(res.data.unitCode).toBe('019124')
    expect(res.data.importRows[0]['*单位代码']).toBe('019124')
  })

  it('没设置单位代码时明确报错，不拿别人的代码顶上', async () => {
    state.db.exec(`DELETE FROM app_settings WHERE key = 'unit'`)
    const res = await call('prepareBatchPackage', [1], '2026-09-15')
    expect(res.success).toBe(false)
    expect(String(res.error)).toContain('未设置单位代码')
  })

  // *单位名称 和 *单位代码 一样是导入表的必填列。原先只拦了代码，名称空着照样出表，
  // 报上去就是一张单位名为空的导入表。
  it('没设置单位名称时同样明确报错，不出一张单位名为空的导入表', async () => {
    state.db.exec(`UPDATE app_settings SET value = '{"unitImportCode":"019124"}' WHERE key = 'unit'`)
    const res = await call('prepareBatchPackage', [1], '2026-09-15')
    expect(res.success).toBe(false)
    expect(String(res.error)).toContain('未设置单位名称')
  })
})

describe('差旅等非发票来源的批次撤销', () => {
  // 这里原来见到差旅明细就抛「请先在来源业务中处理状态后再撤销」，但全仓库没有任何一处
  // 把 cancelled 置过 1 —— 那条提示指向的"来源业务处理"根本不存在，差旅批次一旦确认
  // 就再也撤不回来。撤销同时也是两台机器各自报了同一条时唯一的出口。
  const travel = (sourceId: number, batchNo: string) => ({
    batchNo, date: '2026-09-15', sourceType: 'travel', sourceId, sourceNo: `CL${sourceId}`,
    payeeName: '张三', amount: 360, payeeBank: '农行沭阳支行', payeeAccount: '6228001',
    reimbursementSubject: '差旅费', summary: '支付差旅费', deptEcoClass: '30213', remark: ''
  })

  it('撤销后能重新报账，且是软撤销：行留着，只是 cancelled 置 1', () => {
    saveSourceReimbursementItem(state.db, travel(5, 'T1'))
    expect(sourceAlreadyReimbursed(state.db, 'travel', 5)).toEqual({ batchNo: 'T1' })
    // 没撤销之前，唯一索引把重复报账挡死 —— 撤销是唯一的出口。
    expect(() => saveSourceReimbursementItem(state.db, travel(5, 'T2'))).toThrow('已进入报账批次 T1')

    expect(cancelInstallmentBatch(state.db, 'T1')).toBe(1)
    expect(sourceAlreadyReimbursed(state.db, 'travel', 5)).toBeNull()
    expect(activeBatchDetails(state.db, 'T1')).toHaveLength(0)

    const stored = state.db.prepare("SELECT * FROM reimbursement_source_item WHERE batch_no = 'T1'").get() as any
    expect(stored.cancelled).toBe(1)
    expect(String(stored.cancelled_at || '')).not.toBe('')
    expect(Number(stored.amount)).toBe(360)

    // 撤完就能重报，进新批次。
    expect(() => saveSourceReimbursementItem(state.db, travel(5, 'T2'))).not.toThrow()
    expect(sourceAlreadyReimbursed(state.db, 'travel', 5)).toEqual({ batchNo: 'T2' })
  })

  it('同一批次里的发票和差旅一起撤，撤销数是两者之和', () => {
    saveInstallment(state.db, 1, '2026-09-15', 'MIX', detail())
    saveSourceReimbursementItem(state.db, travel(7, 'MIX'))
    saveSourceReimbursementItem(state.db, travel(8, 'MIX'))
    expect(activeBatchDetails(state.db, 'MIX')).toHaveLength(3)

    expect(cancelInstallmentBatch(state.db, 'MIX')).toBe(3)
    expect(activeBatchDetails(state.db, 'MIX')).toHaveLength(0)
    expect(row().status).toBe('待报销')
    expect(cancelInstallmentBatch(state.db, 'MIX')).toBe(0)
  })
})

describe('分批报账完整流程', () => {
  it('覆盖导入保护所有匹配的已报发票，未报发票不受影响', () => {
    expect(() => assertInvoiceOverwriteAllowed(state.db, { invoice_no: 'test-001' })).not.toThrow()
    saveInstallment(state.db, 1, '2026-09-15', 'B1', detail())
    state.db.exec("INSERT INTO invoice (id,invoice_no,total_amount,file_hash) VALUES(2,'other',10,'other-hash')")
    expect(() => assertInvoiceOverwriteAllowed(state.db, { invoice_no: 'test-001', file_hash: 'other-hash' })).toThrow('已有报账记录')
    expect(() => assertInvoiceOverwriteAllowed(state.db, { invoice_no: 'new' })).not.toThrow()
    cancelInstallmentBatch(state.db, 'B1')
    expect(() => assertInvoiceOverwriteAllowed(state.db, { invoice_no: 'test-001' })).not.toThrow()
  })
  it('15万分三笔5万，第三次才进入已报，原金额不变，各批独立保留', async () => {
    for (let n = 1; n <= 3; n++) {
      const result = await prepareAndConfirm([1], '2026-09-15', { 1: { amount: 50000 } })
      expect(result.success, result.error).toBe(true)
      expect(row().status).toBe(n === 3 ? '已报销' : '待报销')
      expect(invoiceProgress(row()).remaining).toBe((3 - n) * 5000000)
      expect((await call('listArchived', {})).data).toHaveLength(n === 3 ? 1 : 0)
    }
    expect(row().total_amount).toBe(150000)
    expect(row().pay_amount).toBe(150000)
    expect((await call('listBatches')).data.map((b: any) => b.total_amount)).toEqual([50000, 50000, 50000])
    expect((await call('getBatchReport', '20260915001')).data.totalAmount).toBe(50000)
  })

  // 登记时填的备注写在 invoice.notes，从没进过分期快照和 report_json 缓存，
  // 所以批次报表只能按发票 ID 读时回补——老批次靠的就是这条路。
  it('批次报表带出登记时填的备注，且报账后改备注也跟着更新', async () => {
    state.db.exec(`UPDATE invoice SET notes = '一共两张  暂付1300' WHERE id = 1`)
    const confirmed = await prepareAndConfirm([1], '2026-09-15', { 1: { amount: 50000 } })
    expect(confirmed.success).toBe(true)
    const batchNo = confirmed.data.batchNo

    const report = await call('getBatchReport', batchNo)
    expect(report.data.detailRows[0].notes).toBe('一共两张  暂付1300')

    // report_json 里不留备注：它是当前值的副本，存进去只会过期，还会让同步的
    // 批次行因为改一条备注而产生无谓变更。
    const cached = state.db.prepare('SELECT report_json FROM reimbursement_batch WHERE batch_no = ?').get(batchNo) as any
    expect(JSON.parse(cached.report_json).detailRows[0]).not.toHaveProperty('notes')

    state.db.exec(`UPDATE invoice SET notes = '改过的备注' WHERE id = 1`)
    expect((await call('getBatchReport', batchNo)).data.detailRows[0].notes).toBe('改过的备注')
  })

  it('撤销中间批次只释放5万，重新报完恢复归档，撤销的批次不能重复使用', async () => {
    const batchNos: string[] = []
    for (let n = 1; n <= 3; n++) {
      const res = await prepareAndConfirm([1], '2026-09-15', { 1: { amount: 50000 } })
      expect(res.success).toBe(true)
      batchNos.push(res.data.batchNo)
    }
    expect(cancelInstallmentBatch(state.db, batchNos[1])).toBe(1)
    expect(cancelInstallmentBatch(state.db, batchNos[1])).toBe(0)
    expect(row().status).toBe('待报销')
    expect(invoiceProgress(row()).remaining).toBe(5000000)
    expect((await call('getBatchReport', batchNos[1])).success).toBe(false)
    const prepForReuse = await call('prepareBatchPackage', [1], '2026-09-15', { 1: { amount: 50000 } })
    expect((await call('confirmBatch', [1], '2026-09-15', batchNos[1], { 1: { amount: 50000 } }, {
      importPath: prepForReuse.data.importPath,
      reportFingerprint: prepForReuse.data.reportFingerprint,
    })).success).toBe(false)
    expect((await prepareAndConfirm([1], '2026-09-15', { 1: { amount: 50000 } })).success).toBe(true)
    expect(row().status).toBe('已报销')
    expect(activeBatchDetails(state.db).reduce((sum, d) => sum + d.amount, 0)).toBe(150000)
  })

  it('拒绝超额、零、负数、三位小数及重复发票', async () => {
    for (const amount of [150000.01, 0, -1, 0.001, NaN, Infinity]) {
      expect(() => selectInstallmentAmount(row(), amount)).toThrow()
    }
    expect((await call('confirmBatch', [1, 1], '2026-09-15', 'B', { 1: { amount: 50000 } })).success).toBe(false)
    expect(invoiceProgress(row()).used).toBe(0)
  })

  it('已生成报表内容变化则拒绝确认，避免导入表和入库金额不一致', async () => {
    expect((await call('confirmBatch', [1], '2026-09-15', 'B', { 1: { amount: 50000 } }, { importPath: 'old.xlsx', reportFingerprint: 'old' })).success).toBe(false)
    expect(invoiceProgress(row()).used).toBe(0)
  })

  it('报账事务中某张发票超额时整批回滚', () => {
    expect(() => state.db.transaction(() => {
      saveInstallment(state.db, 1, '2026-09-15', 'B1', detail())
      saveInstallment(state.db, 1, '2026-09-15', 'B2', detail(120000))
    })()).toThrow()
    expect(invoiceProgress(row()).used).toBe(0)
  })

  it('支付总额小于票面金额时沿用原支付总额口径，余额按分精确结清', () => {
    state.db.exec('UPDATE invoice SET pay_amount=0.3 WHERE id=1')
    saveInstallment(state.db, 1, '2026-09-15', 'B1', detail(0.1))
    expect(selectInstallmentAmount(row())).toBe(0.2)
    saveInstallment(state.db, 1, '2026-09-15', 'B2', detail(0.2))
    expect(invoiceProgress(row()).remaining).toBe(0)
    expect(row().status).toBe('已报销')
  })

  it('已报过的发票不能删除或改总额，普通备注可改且历史快照不变', () => {
    saveInstallment(state.db, 1, '2026-09-15', 'B1', detail())
    expect(() => repos.invoice.delete(1)).toThrow('报账记录')
    expect(() => repos.invoice.update(1, { pay_amount: 50000 })).toThrow()
    repos.invoice.update(1, { remark: '新备注' })
    expect(activeBatchDetails(state.db)[0].remark).toBe('')
    expect(repos.invoice.search({ status: '待报销' })[0].remaining_amount).toBe(100000)
  })

  it('历史已报发票升级后仍归档，并可撤销', () => {
    const db = makeDb()
    try {
      db.exec(`INSERT INTO invoice (id,total_amount,pay_amount,status,batch_no) VALUES(1,150000,50000,'已报销','old')`)
      db.exec(readFileSync('src/main/reimbursement/db/migrations/032_invoice_installments.sql', 'utf8'))
      const old = db.prepare('SELECT * FROM invoice').get()
      expect(invoiceProgress(old).remaining).toBe(0)
      expect(old.status).toBe('已报销')
      expect(cancelInstallmentBatch(db, 'old')).toBe(1)
    } finally { db.close() }
  })

  it('历史导入明细不含本机ID与文件路径', () => {
    const entries = historicalInvoiceEntries({ ...row(), batch_no: 'old', file_path: 'D:/private/a.pdf' })
    expect(entries).not.toContain('private')
    expect(JSON.parse(entries)[0]).not.toHaveProperty('id')
  })
})

describe('撤销已推送到一体化的批次', () => {
  // 回测发现：批次推送成功后在本地撤销，一体化里那批记录还在，界面却没有任何提示；
  // 发票退回「待报销」后再报一次，同一笔钱在一体化里就有两条。
  it('撤销已推送批次时返回 wasPushed，并在批次记录上留痕', async () => {
    const confirmed = await prepareAndConfirm([1], '2026-09-15', { 1: { amount: 50000 } })
    expect(confirmed.success).toBe(true)
    const batchNo = confirmed.data.batchNo
    state.db.prepare(`UPDATE reimbursement_batch SET push_status = 'success', push_message = '已推送 1 条' WHERE batch_no = ?`).run(batchNo)
    const res = await call('revertBatch', batchNo, 'ok')
    expect(res.success).toBe(true)
    expect(res.data).toEqual({ affected: 1, wasPushed: true })
    const batch = state.db.prepare(`SELECT push_status, push_message FROM reimbursement_batch WHERE batch_no = ?`).get(batchNo)
    expect(batch.push_status).toBe('success')
    expect(batch.push_message).toContain('需在一体化核对并删除对应记录')
    expect(row().status).toBe('待报销')
  })

  it('未推送批次撤销不打推送标记', async () => {
    const confirmed = await prepareAndConfirm([1], '2026-09-15', { 1: { amount: 50000 } })
    const batchNo = confirmed.data.batchNo
    const res = await call('revertBatch', batchNo, 'ok')
    expect(res.data).toEqual({ affected: 1, wasPushed: false })
    const batch = state.db.prepare(`SELECT push_message FROM reimbursement_batch WHERE batch_no = ?`).get(batchNo)
    expect(String(batch?.push_message ?? '')).not.toContain('一体化')
  })
})
