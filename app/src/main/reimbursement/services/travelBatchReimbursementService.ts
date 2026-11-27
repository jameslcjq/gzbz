import fs from 'fs'
import { createHash } from 'crypto'
import type {
  TravelApplication,
  TravelApplicationDeleteResult,
  TravelApplicationListResult,
  TravelSchoolSettings
} from '../../../shared/travelReimbursement'
import { TRAVEL_SUBJECT_ERROR, isTravelReimbursementSubject } from '../../../shared/travelReimbursement'
import { getDb } from '../db/client'
import { assertUnderAnyRoot } from '../security/paths'
import { getReimbursementExportDir } from '../paths'
import { saveSourceReimbursementItem, sourceAlreadyReimbursed } from './sourceReimbursementService'
import {
  buildReimbursementPackage,
  nextBatchNo,
  readReimbursementUnit,
  reportFingerprint,
  writeImportWorkbook
} from './reimbursementPackage'
import { readTravelCachedResult, voidTravelApplication } from './travelLocalCopyService'

export type TravelReimbursementSubjectSelections = Record<string, string>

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


/**
 * 多人出差时「申请人」一格里写的是全部出差人（空格、逗号、顿号分隔都有）。
 * 业务规则：整笔差旅费付给第一个人，其余人只记进备注。以前直接拿整格当收款人，
 * 银行账号永远匹配不上，补录后导入表的收款账户名称也是几个人名连在一起。
 */
export function splitTravelPayee(applicantName: unknown): { payeeName: string; companions: string[] } {
  const names = String(applicantName ?? '').split(/[\s,，、;；]+/).map(name => name.trim()).filter(Boolean)
  return { payeeName: names[0] || '', companions: names.slice(1) }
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

  // 单位设置没填就报错；差旅这边额外允许用差旅登记带回来的单位名兜底。
  const unit = readReimbursementUnit(String(apps[0]?.unit_name || ''))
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
    const { payeeName, companions } = splitTravelPayee(app.applicant_name)
    const bank = payeeName ? exactBankAccount(db, payeeName) : null
    const amount = Number(app.total_amount || 0)
    const remark = [companions.length ? `同行：${companions.join('、')}` : '', String(app.remark || '').trim()]
      .filter(Boolean).join('；')
    const summary = String(subjectInfo.default_summary || (subject ? `支付${subject}` : '支付差旅费')).trim()
    const deptEcoClass = String(subjectInfo.dept_eco_class || '').trim()
    const item = {
      seq: index + 1,
      id: Number(app.id),
      sourceType: 'travel',
      sourceId: Number(app.id),
      sourceNo: app.application_no || '',
      invoiceNo: app.application_no || '',
      payeeName,
      reimbursementSubject: subject,
      amount,
      summary,
      remark,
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
    if (!isTravelReimbursementSubject(item.reimbursementSubject)) {
      errors.push(`${prefix}${TRAVEL_SUBJECT_ERROR}`)
    }
    if (item.reimbursementSubject && !subjectInfo.id) errors.push(`${prefix}记账科目「${item.reimbursementSubject}」不在报账科目表中`)
    if (!item.deptEcoClass) errors.push(`${prefix}缺部门经济科目代码`)
    return item
  })

  return {
    ...buildReimbursementPackage({
      batchNo,
      date: dateStr,
      unit,
      detailRows,
      errors,
      lookupDeptEcoClass: name => String(subjectMap.get(name)?.dept_eco_class || '')
    }),
    missingBanks
  }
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

// 登记接收后报账只读本地主本；断网、网页改动或删除不影响本地审核结果。
async function loadUnreimbursed(applicationIds: number[]): Promise<TravelApplicationListResult> {
  const merged = readTravelCachedResult()
  const result = {
    ...merged,
    applications: merged.applications.filter(app => ['registered', 'approved'].includes(String(app.status || '')))
  }
  const wanted = new Set(applicationIds.map(Number))
  return {
    applications: result.applications.filter(app => wanted.has(Number(app.id))),
    settingsBySchool: result.settingsBySchool || {},
  }
}

function travelFingerprintExtra(apps: TravelApplication[]) {
  return apps.map(app => ({
    id: Number(app.id),
    application_no: String(app.application_no || ''),
    applicant_name: String(app.applicant_name || ''),
    department: String(app.department || ''),
    transport: String(app.transport || ''),
    traveler_count: Number(app.traveler_count || 0),
    total_days: Number(app.total_days || 0),
    total_amount: Number(app.total_amount || 0),
    remark: String(app.remark || ''),
    lines: Array.isArray(app.lines) ? app.lines : [],
  }))
}

function orderedTravelApps(result: TravelApplicationListResult, applicationIds: number[]): TravelApplication[] {
  const byId = new Map(result.applications.map(app => [Number(app.id), app]))
  return applicationIds.map(id => byId.get(Number(id))).filter(Boolean) as TravelApplication[]
}

export async function prepareTravelReimbursement(
  applicationIds: number[],
  dateStr: string,
  subjectSelections: TravelReimbursementSubjectSelections = {}
): Promise<any> {
  if (!Array.isArray(applicationIds) || !applicationIds.length) throw new Error('未选择差旅登记')
  if (applicationIds.length > 100) throw new Error('单次报账最多100条，请拆分批次')
  if (new Set(applicationIds.map(Number)).size !== applicationIds.length) throw new Error('差旅登记不能重复选择')
  const ids = applicationIds.map(Number)
  const result = await loadUnreimbursed(ids)
  const batchNo = nextBatchNo(dateStr)
  const data = buildTravelPackage(result, ids, dateStr, batchNo, subjectSelections)
  if (data.errors.length) throw new Error(data.errors.slice(0, 8).join('；') + (data.errors.length > 8 ? `；另有${data.errors.length - 8}项` : ''))
  // 只差银行信息时不报错退出：把缺的人交回界面补录，补完再重试即可。
  if (data.missingBanks.length) return { needsBankInfo: true, missingBanks: data.missingBanks, batchNo, date: dateStr }
  const importPath = await writeImportWorkbook(data)
  const extra = travelFingerprintExtra(orderedTravelApps(result, ids))
  return { ...data, importPath, reportFingerprint: reportFingerprint(data, extra) }
}

export async function confirmTravelReimbursement(
  applicationIds: number[],
  dateStr: string,
  batchNo: string,
  generated?: { importPath?: string; reportFingerprint?: string },
  subjectSelections: TravelReimbursementSubjectSelections = {}
): Promise<{ batchNo: string; count: number }> {
  if (!Array.isArray(applicationIds) || !applicationIds.length) throw new Error('未选择差旅登记')
  if (!batchNo) throw new Error('批次号为空，请重新生成报账表')
  if (!generated?.importPath || !generated?.reportFingerprint) {
    throw new Error('缺少已生成的报账导入表或报表指纹，请重新生成报账表')
  }
  const db = getDb()
  const occupied = db.prepare('SELECT COUNT(*) AS c FROM reimbursement_batch WHERE batch_no = ?').get(batchNo) as any
  if (Number(occupied?.c || 0) > 0) throw new Error(`批次号 ${batchNo} 已存在，请重新生成报账表`)

  const ids = applicationIds.map(Number)
  const result = await loadUnreimbursed(ids)
  const data = buildTravelPackage(result, ids, dateStr, batchNo, subjectSelections)
  if (data.errors.length) throw new Error(data.errors.slice(0, 8).join('；') + (data.errors.length > 8 ? `；另有${data.errors.length - 8}项` : ''))
  // 银行信息在 prepare 阶段是「交回界面补录」，到确认这一步必须已经补齐 ——
  // 否则批次会带着空的开户行/账号落库，导入表也是空的。
  if (data.missingBanks.length) {
    throw new Error('以下人员仍缺银行信息：' + data.missingBanks.map((one: { payeeName: string }) => one.payeeName).join('、'))
  }
  const extra = travelFingerprintExtra(orderedTravelApps(result, ids))
  if (generated.reportFingerprint !== reportFingerprint(data, extra)) {
    throw new Error('差旅报账人员及明细、金额、收款人、开户行/账号、记账科目或报账日期已改变，请重新生成报账表')
  }
  const safeGeneratedImportPath = assertUnderAnyRoot(generated.importPath, [getReimbursementExportDir()], '报账导入表')
  if (!fs.existsSync(safeGeneratedImportPath)) {
    throw new Error('原生成的报账导入表文件已缺失，请重新生成报账表')
  }
  const importPath = safeGeneratedImportPath

  // 落批次就是报账这件事的全部。差旅系统不记录报账状态（登记+打印模式），
  // 不往回写，也就没有"回写失败"这种半成品状态要处理。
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

  return { batchNo, count: applicationIds.length }
}

// 差旅列表里的「已报账」按本机批次标注：唯一的事实来源就是 reimbursement_source_item。
export function applyLocalReimbursedStatus(result: TravelApplicationListResult): TravelApplicationListResult {
  const db = getDb()
  for (const app of result.applications) {
    const local = sourceAlreadyReimbursed(db, 'travel', Number(app.id))
    if (!local?.batchNo) continue
    app.status = 'reimbursed'
    app.batch_no = local.batchNo
  }
  return result
}

/** 沿用原 IPC 名称，业务行为改为本地整单作废并保留记录。 */
export async function removeTravelApplication(id: number): Promise<TravelApplicationDeleteResult> {
  return voidTravelApplication(Number(id))
}
