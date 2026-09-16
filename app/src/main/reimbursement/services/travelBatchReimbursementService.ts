import ExcelJS from 'exceljs'
import fs from 'fs'
import path from 'path'
import { createHash } from 'crypto'
import type { TravelApplication, TravelApplicationListResult, TravelSchoolSettings } from '../../../shared/travelReimbursement'
import { getSetting as getUnitSetting } from './settingsService'
import { getDb } from '../db/client'
import { getReimbursementExportDir } from '../paths'
import { buildIntegratedMappingNotes, mapSubjectForIntegratedImport } from './integratedSubjectMapping'
import { saveSourceReimbursementItem, sourceAlreadyReimbursed } from './sourceReimbursementService'
import { listTravelApplications, markTravelReimbursed } from '../../services/travel-reimbursement/travelReimbursementService'

const IMPORT_HEADERS = [
  '*单位代码', '*单位名称', '*部门经济科目代码', '*部门经济科目名称', '摘要', '*金额',
  '*收款账户名称', '*收款账户开户行', '*收款账户账号', '经办人', '审核人', '支付业务类型',
  '确认不是政府采购项目支付'
]

const TRAVEL_REIMBURSEMENT_SUBJECTS = new Set(['差旅费', '培训费'])
export type TravelReimbursementSubjectSelections = Record<string, string>

function getSetting(db: any, key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as any
  return String(row?.value || fallback)
}

function nextBatchNo(dateStr: string): string {
  const prefix = String(dateStr || '').replace(/-/g, '')
  if (!/^\d{8}$/.test(prefix)) throw new Error('报账日期无效')
  const db = getDb()
  const row = db.prepare(`
    SELECT MAX(batch_no) AS max_no
    FROM (
      SELECT batch_no FROM invoice
      UNION ALL
      SELECT batch_no FROM reimbursement_batch
      UNION ALL
      SELECT batch_no FROM reimbursement_source_item
    )
    WHERE batch_no LIKE ?
  `).get(`${prefix}%`) as any
  if (!row?.max_no) return `${prefix}001`
  const seq = Number.parseInt(String(row.max_no).slice(-3), 10) + 1
  if (!Number.isFinite(seq) || seq > 999) throw new Error('当天报账批次已达上限')
  return `${prefix}${String(seq).padStart(3, '0')}`
}

function schoolSettings(settingsBySchool: Record<string, TravelSchoolSettings>, app: TravelApplication): TravelSchoolSettings {
  if (app.school_id == null) return {}
  return settingsBySchool[String(app.school_id)] || {}
}

function selectedSubject(
  app: TravelApplication,
  settingsBySchool: Record<string, TravelSchoolSettings>,
  selections: TravelReimbursementSubjectSelections = {}
): string {
  const selected = String(selections[String(app.id)] || '').trim()
  if (selected) return selected
  return String(schoolSettings(settingsBySchool, app).reimbursementSubject || '').trim()
}

function exactBankAccount(db: any, name: string): any {
  const rows = db.prepare(`
    SELECT * FROM bank_account
    WHERE TRIM(payee_name) = TRIM(?)
    ORDER BY id DESC
  `).all(name) as any[]
  if (!rows.length) return null
  const distinct = new Map(rows.map(row => [`${String(row.payee_account || '').trim()}|${String(row.payee_bank || '').trim()}`, row]))
  if (distinct.size > 1) throw new Error(`「${name}」匹配到多个银行账号，请先在银行账号表中确认后再报账`)
  return rows[0]
}

function reportFingerprint(data: any): string {
  return createHash('sha256').update(JSON.stringify([data.date, data.batchNo, data.detailRows])).digest('hex')
}

function hashFile(filePath: string): string {
  if (!filePath || !fs.existsSync(filePath)) return ''
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

function buildTravelPackage(
  result: TravelApplicationListResult,
  applicationIds: number[],
  dateStr: string,
  batchNo: string,
  subjectSelections: TravelReimbursementSubjectSelections = {}
): any {
  const db = getDb()
  const byId = new Map(result.applications.map(app => [Number(app.id), app]))
  const apps = applicationIds.map(id => byId.get(Number(id))).filter(Boolean) as TravelApplication[]
  if (apps.length !== applicationIds.length) throw new Error('部分差旅登记不存在或已不属于未报账状态，请刷新后重试')

  // 单位信息以「单位设置」里的统一 unit 配置为准（app_settings 的 unit 这个 JSON）。
  // 这里原先直接读扁平的 unit_code 行，而单位设置根本不写那一行，于是每次都退回
  // 写死的默认值 —— 那是另一所学校的代码，会把本单位的款项报到别人单位名下。
  // 取不到就明确报错，不允许拿别人的单位代码顶上。
  const unitCode = getUnitSetting('unit_code').trim()
  if (!unitCode) throw new Error('未设置单位代码，请先在「单位设置」里填写单位代码，再生成报账表')
  const unitName = getUnitSetting('unit_name').trim() || String(apps[0]?.unit_name || '')
  const unitShort = getUnitSetting('unit_short').trim() || unitName
  const subjectRows = db.prepare('SELECT * FROM account_subject').all() as any[]
  const subjectMap = new Map(subjectRows.map(row => [String(row.name || '').trim(), row]))
  const errors: string[] = []
  // 银行信息缺失单独收集：这不是数据填错，是这个人还没维护过收款账户。
  // 直接当错误抛出去，用户只能自己去「银行账号」页一条条补完再回来重试；
  // 收集成结构化清单，界面就能当场补录。
  const missingBanks: Array<{
    payeeName: string
    payeeBank: string
    payeeAccount: string
    bankAccountId?: number
  }> = []

  const detailRows = apps.map((app, index) => {
    const duplicated = sourceAlreadyReimbursed(db, 'travel', Number(app.id))
    if (duplicated) errors.push(`差旅登记 ${app.application_no || app.id} 已进入批次 ${duplicated.batchNo}`)
    if (!['registered', 'approved'].includes(String(app.status || ''))) {
      errors.push(`差旅登记 ${app.application_no || app.id} 当前状态不可报账`)
    }
    const subject = selectedSubject(app, result.settingsBySchool || {}, subjectSelections)
    const subjectInfo = subjectMap.get(subject) || {}
    const bank = exactBankAccount(db, String(app.applicant_name || '').trim())
    const amount = Number(app.total_amount || 0)
    const summary = String(subjectInfo.default_summary || (subject ? `支付${subject}` : '支付差旅费')).trim()
    const deptEcoClass = String(subjectInfo.dept_eco_class || '').trim()
    const item = {
      seq: index + 1,
      id: Number(app.id),
      sourceType: 'travel',
      sourceId: Number(app.id),
      sourceNo: app.application_no || '',
      invoiceNo: app.application_no || '',
      payeeName: String(app.applicant_name || '').trim(),
      reimbursementSubject: subject,
      amount,
      summary,
      remark: app.remark || '',
      payeeBank: String(bank?.payee_bank || '').trim(),
      payeeAccount: String(bank?.payee_account || '').trim(),
      deptEcoClass,
    }
    const prefix = `第${index + 1}行(${item.payeeName || item.sourceNo || item.id})`
    if (!item.payeeName) errors.push(`${prefix}缺姓名`)
    if (!item.amount || item.amount <= 0) errors.push(`${prefix}金额无效`)
    if (item.payeeName && (!bank || !item.payeeBank || !item.payeeAccount)) {
      if (!missingBanks.some(one => one.payeeName === item.payeeName)) {
        missingBanks.push({
          payeeName: item.payeeName,
          payeeBank: item.payeeBank,
          payeeAccount: item.payeeAccount,
          bankAccountId: bank?.id ? Number(bank.id) : undefined
        })
      }
    }
    if (!TRAVEL_REIMBURSEMENT_SUBJECTS.has(item.reimbursementSubject)) {
      errors.push(`${prefix}记账科目只能选择“差旅费”或“培训费”`)
    }
    if (item.reimbursementSubject && !subjectInfo.id) errors.push(`${prefix}记账科目「${item.reimbursementSubject}」不在报账科目表中`)
    if (!item.deptEcoClass) errors.push(`${prefix}缺部门经济科目代码`)
    return item
  })

  const voucherMap = new Map<string, any>()
  for (const row of detailRows) {
    const key = row.reimbursementSubject || '差旅费'
    const current = voucherMap.get(key) || {
      reimbursementSubject: key,
      amount: 0,
      deptEcoClass: row.deptEcoClass,
      summary: row.summary,
    }
    current.amount += row.amount
    voucherMap.set(key, current)
  }
  const voucherRows = Array.from(voucherMap.values()).map((row, index) => ({ seq: index + 1, ...row }))

  const mappingResults = detailRows.map(row =>
    mapSubjectForIntegratedImport(row.reimbursementSubject, row.deptEcoClass, name =>
      String(subjectMap.get(name)?.dept_eco_class || '')
    )
  )
  const importRows = detailRows.map((row, index) => ({
    '*单位代码': unitCode,
    '*单位名称': unitName,
    '*部门经济科目代码': mappingResults[index].deptEcoClass,
    '*部门经济科目名称': mappingResults[index].subject,
    '摘要': row.summary,
    '*金额': row.amount,
    '*收款账户名称': row.payeeName,
    '*收款账户开户行': row.payeeBank,
    '*收款账户账号': row.payeeAccount,
    '经办人': '',
    '审核人': '',
    '支付业务类型': '',
    '确认不是政府采购项目支付': '是',
  }))

  return {
    batchNo,
    date: dateStr,
    unitCode,
    unitName,
    unitShort,
    count: detailRows.length,
    totalAmount: detailRows.reduce((sum, row) => sum + Number(row.amount || 0), 0),
    detailRows,
    voucherRows,
    importHeaders: IMPORT_HEADERS,
    importRows,
    mappingNotes: buildIntegratedMappingNotes(mappingResults, detailRows.map(row => row.amount)),
    errors,
    missingBanks,
  }
}

async function writeImportWorkbook(data: any): Promise<string> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = '账务辅助'
  const sheet = workbook.addWorksheet('导入用')
  sheet.columns = IMPORT_HEADERS.map(header => ({ header, key: header, width: Math.max(14, header.length + 4) }))
  for (const row of data.importRows) sheet.addRow(row)
  sheet.getRow(1).font = { bold: true }
  sheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' }
  sheet.getColumn('*金额').numFmt = '#,##0.00'
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
  const outputDir = getReimbursementExportDir()
  const filePath = path.join(outputDir, `报账导入_${data.batchNo}.xlsx`)
  await workbook.xlsx.writeFile(filePath)
  return filePath
}

function upsertBatchReport(db: any, data: any, importPath: string): void {
  db.prepare(`
    INSERT INTO reimbursement_batch (
      batch_no, reimbursement_date, import_path, report_json,
      import_file_hash, import_status, push_status, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'ready', 'pending', datetime('now'))
    ON CONFLICT(batch_no) DO UPDATE SET
      reimbursement_date = excluded.reimbursement_date,
      import_path = excluded.import_path,
      report_json = excluded.report_json,
      import_file_hash = excluded.import_file_hash,
      import_status = 'ready',
      push_status = CASE WHEN reimbursement_batch.push_status = 'success' THEN 'success' ELSE 'pending' END,
      updated_at = datetime('now')
  `).run(data.batchNo, data.date, importPath, JSON.stringify(data), hashFile(importPath))
}

async function loadUnreimbursed(applicationIds: number[]): Promise<TravelApplicationListResult> {
  const result = await listTravelApplications({ status: 'registered,approved' })
  const wanted = new Set(applicationIds.map(Number))
  return {
    applications: result.applications.filter(app => wanted.has(Number(app.id))),
    settingsBySchool: result.settingsBySchool || {},
  }
}

export async function prepareTravelReimbursement(
  applicationIds: number[],
  dateStr: string,
  subjectSelections: TravelReimbursementSubjectSelections = {}
): Promise<any> {
  if (!Array.isArray(applicationIds) || !applicationIds.length) throw new Error('未选择差旅登记')
  if (applicationIds.length > 100) throw new Error('单次报账最多100条，请拆分批次')
  if (new Set(applicationIds.map(Number)).size !== applicationIds.length) throw new Error('差旅登记不能重复选择')
  const result = await loadUnreimbursed(applicationIds)
  const batchNo = nextBatchNo(dateStr)
  const data = buildTravelPackage(result, applicationIds.map(Number), dateStr, batchNo, subjectSelections)
  if (data.errors.length) throw new Error(data.errors.slice(0, 8).join('；') + (data.errors.length > 8 ? `；另有${data.errors.length - 8}项` : ''))
  // 只差银行信息时不报错退出：把缺的人交回界面补录，补完再重试即可。
  if (data.missingBanks.length) return { needsBankInfo: true, missingBanks: data.missingBanks, batchNo, date: dateStr }
  const importPath = await writeImportWorkbook(data)
  return { ...data, importPath, reportFingerprint: reportFingerprint(data) }
}

export async function confirmTravelReimbursement(
  applicationIds: number[],
  dateStr: string,
  batchNo: string,
  generated?: { importPath?: string; reportFingerprint?: string },
  subjectSelections: TravelReimbursementSubjectSelections = {}
): Promise<{ batchNo: string; count: number; syncWarnings: string[] }> {
  if (!Array.isArray(applicationIds) || !applicationIds.length) throw new Error('未选择差旅登记')
  if (!batchNo) throw new Error('批次号为空，请重新生成报账表')
  const db = getDb()
  const occupied = db.prepare('SELECT COUNT(*) AS c FROM reimbursement_batch WHERE batch_no = ?').get(batchNo) as any
  if (Number(occupied?.c || 0) > 0) throw new Error(`批次号 ${batchNo} 已存在，请重新生成报账表`)

  const result = await loadUnreimbursed(applicationIds)
  const data = buildTravelPackage(result, applicationIds.map(Number), dateStr, batchNo, subjectSelections)
  if (data.errors.length) throw new Error(data.errors.slice(0, 8).join('；') + (data.errors.length > 8 ? `；另有${data.errors.length - 8}项` : ''))
  // 银行信息在 prepare 阶段是「交回界面补录」，到确认这一步必须已经补齐 ——
  // 否则批次会带着空的开户行/账号落库，导入表也是空的。
  if (data.missingBanks.length) {
    throw new Error('以下人员仍缺银行信息：' + data.missingBanks.map((one: { payeeName: string }) => one.payeeName).join('、'))
  }
  if (generated?.reportFingerprint && generated.reportFingerprint !== reportFingerprint(data)) {
    throw new Error('差旅登记金额、银行信息或记账科目已改变，请重新生成报账表')
  }
  const importPath = generated?.importPath && fs.existsSync(generated.importPath)
    ? generated.importPath
    : await writeImportWorkbook(data)

  db.transaction(() => {
    for (const row of data.detailRows) {
      saveSourceReimbursementItem(db, {
        batchNo,
        date: dateStr,
        sourceType: 'travel',
        sourceId: row.sourceId,
        sourceNo: row.sourceNo,
        payeeName: row.payeeName,
        amount: row.amount,
        payeeBank: row.payeeBank,
        payeeAccount: row.payeeAccount,
        reimbursementSubject: row.reimbursementSubject,
        summary: row.summary,
        deptEcoClass: row.deptEcoClass,
        remark: row.remark,
      })
    }
    upsertBatchReport(db, data, importPath)
  })()

  const syncWarnings: string[] = []
  for (const id of applicationIds) {
    try {
      await markTravelReimbursed(Number(id), batchNo)
    } catch (error) {
      syncWarnings.push(`差旅登记 #${id} 状态回写失败：${(error as Error).message}`)
    }
  }
  return { batchNo, count: applicationIds.length, syncWarnings }
}

export async function syncKnownTravelReimbursementStatuses(result: TravelApplicationListResult): Promise<TravelApplicationListResult> {
  const db = getDb()
  await Promise.all(result.applications.map(async app => {
    if (app.status === 'reimbursed' || app.status === 'archived') return
    const local = sourceAlreadyReimbursed(db, 'travel', Number(app.id))
    if (!local?.batchNo) return
    try {
      const updated = await markTravelReimbursed(Number(app.id), local.batchNo)
      Object.assign(app, updated)
    } catch {
      // 本地批次已经是会计事实；远端偶发失败时下次刷新继续自动补写，不另造“待推送”业务状态。
    }
  }))
  return result
}
