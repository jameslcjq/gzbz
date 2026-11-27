// 报账批次「出表」这一段的共用实现：批次号、单位信息、凭证汇总、导入表、指纹。
//
// 发票报账和差旅报账的明细来源完全不同（一个来自发票登记、一个来自差旅登记服务端），
// 但从明细行往后的每一步都是同一件事。这里原本是两份逐字抄写的副本，并且已经开始漂移：
// 差旅那份的导入表没有表头底色和边框、批次号 union 的表比发票那份多一张、凭证汇总的
// 兜底科目一个是「未分类」一个是「差旅费」。副本漂移意味着同一个业务动作在两条路上
// 产出不同的东西，所以合成一份。各自保留的只有「怎么把来源变成明细行」。
import ExcelJS from 'exceljs'
import { createHash } from 'crypto'
import { getDb } from '../db/client'
import { getUniqueReimbursementExportPath } from '../paths'
import { getSetting as getAppSetting } from './settingsService'
import { buildIntegratedMappingNotes, mapSubjectForIntegratedImport } from './integratedSubjectMapping'

export const IMPORT_HEADERS = [
  '*单位代码',
  '*单位名称',
  '*部门经济科目代码',
  '*部门经济科目名称',
  '摘要',
  '*金额',
  '*收款账户名称',
  '*收款账户开户行',
  '*收款账户账号',
  '经办人',
  '审核人',
  '支付业务类型',
  '确认不是政府采购项目支付'
]

export type ReimbursementPackageRow = {
  seq: number
  id: number
  invoiceNo: string
  payeeName: string
  reimbursementSubject: string
  amount: number
  summary: string
  remark: string
  payeeBank: string
  payeeAccount: string
  deptEcoClass: string
  // 人工备注，由 batchReportNotes 在读批次报表时按发票号对到本机本批次的发票再回补，不落 report_json。
  notes?: string
  // 非发票来源（当前是差旅登记）多带的来源标识，发票行没有。
  sourceType?: string
  sourceId?: number
  sourceNo?: string
}

export type ReimbursementUnit = {
  unitCode: string
  unitName: string
  unitShort: string
}

/**
 * 单位信息以「单位设置」里的统一 unit 配置为准（app_settings 的 unit 这个 JSON）。
 * 这里原先直接读扁平的 unit_code 行，而单位设置根本不写那一行，于是每次都退回写死的
 * 默认值 —— 那是另一所学校的代码，会把本单位的款项报到别人单位名下。取不到就明确报错，
 * 不允许拿别人的单位代码顶上。单位名称同理：它是导入表的必填列，空着报上去一样是错的。
 */
export function readReimbursementUnit(fallbackName = ''): ReimbursementUnit {
  const unitCode = getAppSetting('unit_code').trim()
  if (!unitCode) throw new Error('未设置单位代码，请先在「单位设置」里填写单位代码，再生成报账表')
  const unitName = getAppSetting('unit_name').trim() || String(fallbackName || '').trim()
  if (!unitName) throw new Error('未设置单位名称，请先在「单位设置」里填写单位名称，再生成报账表')
  const unitShort = getAppSetting('unit_short').trim() || unitName
  return { unitCode, unitName, unitShort }
}

/**
 * 批次号格式：YYYYMMDD + 3 位序号，取当天已用的最大序号 + 1。
 * 三张表都要看：发票行、批次报表、非发票来源明细，漏掉任何一张都会发出重号批次。
 */
export function nextBatchNo(dateStr: string): string {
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
  `).get(`${prefix}%`) as { max_no?: string } | undefined
  if (!row?.max_no) return `${prefix}001`
  const seq = Number.parseInt(String(row.max_no).slice(-3), 10) + 1
  if (!Number.isFinite(seq) || seq > 999) throw new Error('当天报账批次已达上限')
  return `${prefix}${String(seq).padStart(3, '0')}`
}

/** 生成与确认之间的防改动指纹：人员明细、金额、收款人、银行信息、科目、日期变了就得重新出表。 */
export function reportFingerprint(
  data: { date: string; batchNo: string; detailRows: unknown; importRows?: unknown },
  extra?: unknown
): string {
  return createHash('sha256')
    .update(JSON.stringify([data.date, data.batchNo, data.detailRows, data.importRows ?? null, extra ?? null]))
    .digest('hex')
}

/**
 * 明细行 → 整包报账数据。调用方只负责把自己的来源变成 detailRows 和 errors。
 *
 * 凭证汇总按记账科目合并；兜底科目写「未分类」，实际走不到 —— 科目为空在各自的明细
 * 构造里已经记了错误，调用方见到 errors 就不会用到 voucherRows。
 */
export function buildReimbursementPackage(input: {
  batchNo: string
  date: string
  unit: ReimbursementUnit
  detailRows: ReimbursementPackageRow[]
  errors: string[]
  lookupDeptEcoClass: (subjectName: string) => string
}) {
  const { batchNo, date, unit, detailRows, errors, lookupDeptEcoClass } = input

  const voucherMap = new Map<string, any>()
  for (const row of detailRows) {
    const key = row.reimbursementSubject || '未分类'
    const current = voucherMap.get(key) || {
      reimbursementSubject: key,
      amount: 0,
      deptEcoClass: row.deptEcoClass,
      summary: row.summary
    }
    current.amount = Math.round((current.amount + Number(row.amount || 0)) * 100) / 100
    voucherMap.set(key, current)
  }
  const voucherRows = Array.from(voucherMap.values()).map((row, index) => ({ seq: index + 1, ...row }))

  // 导入表/推送数据用映射后的科目（一体化不认办公设备购置等科目），
  // detailRows/voucherRows/发票行保留真实科目，作为固定资产跟踪的检查依据。
  const mappingResults = detailRows.map(row =>
    mapSubjectForIntegratedImport(row.reimbursementSubject, row.deptEcoClass, lookupDeptEcoClass)
  )
  const importRows = detailRows.map((row, index) => ({
    '*单位代码': unit.unitCode,
    '*单位名称': unit.unitName,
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
    '确认不是政府采购项目支付': '是'
  }))

  return {
    batchNo,
    date,
    unitCode: unit.unitCode,
    unitName: unit.unitName,
    unitShort: unit.unitShort,
    count: detailRows.length,
    totalAmount: Math.round(detailRows.reduce((sum, row) => sum + Math.round(Number(row.amount || 0) * 100), 0)) / 100,
    detailRows,
    voucherRows,
    importHeaders: IMPORT_HEADERS,
    importRows,
    mappingNotes: buildIntegratedMappingNotes(mappingResults, detailRows.map(row => row.amount)),
    errors
  }
}

function styleHeaderRow(row: ExcelJS.Row): void {
  row.font = { bold: true }
  row.alignment = { vertical: 'middle', horizontal: 'center' }
  row.eachCell(cell => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF2FF' } }
    cell.border = {
      top: { style: 'thin' }, left: { style: 'thin' },
      bottom: { style: 'thin' }, right: { style: 'thin' }
    }
  })
}

function styleDataRange(sheet: ExcelJS.Worksheet, startRow: number, endRow: number, endCol: number): void {
  for (let r = startRow; r <= endRow; r++) {
    for (let c = 1; c <= endCol; c++) {
      const cell = sheet.getCell(r, c)
      cell.border = {
        top: { style: 'thin' }, left: { style: 'thin' },
        bottom: { style: 'thin' }, right: { style: 'thin' }
      }
      cell.alignment = { vertical: 'middle', wrapText: true }
    }
  }
}

export function writeImportSheet(workbook: ExcelJS.Workbook, data: any): void {
  const sheet = workbook.addWorksheet('导入用')
  sheet.columns = IMPORT_HEADERS.map(header => ({ header, key: header, width: Math.max(14, header.length + 4) }))
  for (const row of data.importRows) sheet.addRow(row)
  styleHeaderRow(sheet.getRow(1))
  sheet.getColumn('*金额').numFmt = '#,##0.00'
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
  styleDataRange(sheet, 1, Math.max(1, data.importRows.length + 1), IMPORT_HEADERS.length)
}

/**
 * 报账导入表落「数据输出」：平铺、不覆盖，重名自动加 (n)。确认前重新生成拿到的是同一个
 * 批次号，固定文件名会把上一份直接覆盖掉；实际路径由调用方记进 import_path，之后只认那条记录。
 */
export async function writeImportWorkbook(data: any): Promise<string> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = '账务辅助'
  workbook.created = new Date()
  workbook.modified = new Date()
  writeImportSheet(workbook, data)
  const filePath = getUniqueReimbursementExportPath(`报账导入_${data.batchNo}.xlsx`)
  await workbook.xlsx.writeFile(filePath)
  return filePath
}
