// 经费年报历史落库。表结构镜像源项目 database.js（reports/report_data），但改为「按年份保留历史」：
// 唯一键 (unit_name, year)——同校同年重算覆盖，不同年份并存，可按 学校+年份 查历史。
// 复用工资报账统一 SQLite（salary-system.sqlite），不另开 reports.db。
import { getDatabaseSync } from '../../db/connection'
import { buildReportSheets } from './reportSheets'
import type { FundingHistoryRow, FundingReportMeta, FundingReportSheet } from '../../../shared/fundingReport'

let tablesReady = false

// 建表走工资报账统一风格（CREATE TABLE IF NOT EXISTS），不引入编号 SQL 迁移。
export function ensureFundingReportTables(): void {
  if (tablesReady) return
  const db = getDatabaseSync()
  db.exec(`
    CREATE TABLE IF NOT EXISTS funding_report (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      unit_name TEXT NOT NULL,
      year INTEGER NOT NULL,
      generated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      bxlx TEXT,
      school_type TEXT,
      output_path TEXT,
      meta_json TEXT
    );

    CREATE TABLE IF NOT EXISTS funding_report_data (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL,
      sheet_name TEXT NOT NULL,
      cell_addr TEXT NOT NULL,
      field_label TEXT,
      value REAL,
      FOREIGN KEY (report_id) REFERENCES funding_report(id) ON DELETE CASCADE
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_funding_report_unit_year
      ON funding_report(unit_name, year);
    CREATE INDEX IF NOT EXISTS idx_funding_report_data_report
      ON funding_report_data(report_id);
  `)
  tablesReady = true
}

type SaveInput = {
  unitName: string
  year: number
  computed: Record<string, Record<string, unknown>>
  bxlx?: string | null
  schoolType?: string | null
  outputPath?: string | null
  // 校验结论/说明文件/学段记录摘要，JSON 存 meta_json（建表即有的列）。
  meta?: FundingReportMeta | null
}

// 保存一条报表（覆盖同校同年旧记录），返回 reportId 与展开后的表数据。
export function saveFundingReport(input: SaveInput): { reportId: number; sheets: FundingReportSheet[] } {
  ensureFundingReportTables()
  const db = getDatabaseSync()
  const sheets = buildReportSheets(input.computed)

  const tx = db.transaction(() => {
    db.prepare('DELETE FROM funding_report WHERE unit_name = ? AND year = ?').run(input.unitName, input.year)
    const info = db
      .prepare(
        'INSERT INTO funding_report (unit_name, year, bxlx, school_type, output_path, meta_json) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(
        input.unitName,
        input.year,
        input.bxlx ?? null,
        input.schoolType ?? null,
        input.outputPath ?? null,
        input.meta ? JSON.stringify(input.meta) : null
      )
    const reportId = Number(info.lastInsertRowid)

    const insertData = db.prepare(
      'INSERT INTO funding_report_data (report_id, sheet_name, cell_addr, field_label, value) VALUES (?, ?, ?, ?, ?)'
    )
    for (const sheet of sheets) {
      for (const row of sheet.rows) {
        insertData.run(reportId, sheet.name, row.addr, row.label, row.value)
      }
    }
    return reportId
  })

  const reportId = tx() as number
  return { reportId, sheets }
}

type HistoryDbRow = {
  id: number
  unit_name: string
  year: number
  generated_at: string
  bxlx: string | null
  school_type: string | null
  output_path: string | null
}

export function listFundingReports(year?: number): FundingHistoryRow[] {
  ensureFundingReportTables()
  const db = getDatabaseSync()
  const rows = (
    year != null
      ? db
          .prepare(
            'SELECT id, unit_name, year, generated_at, bxlx, school_type, output_path FROM funding_report WHERE year = ? ORDER BY generated_at DESC'
          )
          .all(year)
      : db
          .prepare(
            'SELECT id, unit_name, year, generated_at, bxlx, school_type, output_path FROM funding_report ORDER BY year DESC, generated_at DESC'
          )
          .all()
  ) as HistoryDbRow[]

  return rows.map((r) => ({
    id: r.id,
    unitName: r.unit_name,
    year: r.year,
    generatedAt: r.generated_at,
    bxlx: r.bxlx,
    schoolType: r.school_type,
    outputPath: r.output_path
  }))
}

export function listFundingReportYears(): number[] {
  ensureFundingReportTables()
  const db = getDatabaseSync()
  const rows = db
    .prepare('SELECT DISTINCT year FROM funding_report ORDER BY year DESC')
    .all() as Array<{ year: number }>
  return rows.map((r) => r.year)
}

export function getFundingReportDetail(
  reportId: number
): { row: FundingHistoryRow; sheets: FundingReportSheet[]; meta: FundingReportMeta | null } | null {
  ensureFundingReportTables()
  const db = getDatabaseSync()
  const meta = db
    .prepare(
      'SELECT id, unit_name, year, generated_at, bxlx, school_type, output_path, meta_json FROM funding_report WHERE id = ?'
    )
    .get(reportId) as (HistoryDbRow & { meta_json: string | null }) | undefined
  if (!meta) return null

  let parsedMeta: FundingReportMeta | null = null
  if (meta.meta_json) {
    try {
      parsedMeta = JSON.parse(meta.meta_json) as FundingReportMeta
    } catch {
      parsedMeta = null
    }
  }

  const dataRows = db
    .prepare(
      'SELECT sheet_name, cell_addr, field_label, value FROM funding_report_data WHERE report_id = ? ORDER BY id'
    )
    .all(reportId) as Array<{ sheet_name: string; cell_addr: string; field_label: string | null; value: number }>

  const sheetMap = new Map<string, FundingReportSheet>()
  for (const d of dataRows) {
    let sheet = sheetMap.get(d.sheet_name)
    if (!sheet) {
      sheet = { name: d.sheet_name, rows: [] }
      sheetMap.set(d.sheet_name, sheet)
    }
    sheet.rows.push({ addr: d.cell_addr, label: d.field_label ?? d.cell_addr, value: d.value })
  }

  return {
    row: {
      id: meta.id,
      unitName: meta.unit_name,
      year: meta.year,
      generatedAt: meta.generated_at,
      bxlx: meta.bxlx,
      schoolType: meta.school_type,
      outputPath: meta.output_path
    },
    sheets: [...sheetMap.values()],
    meta: parsedMeta
  }
}

export function deleteFundingReport(reportId: number): void {
  ensureFundingReportTables()
  const db = getDatabaseSync()
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM funding_report_data WHERE report_id = ?').run(reportId)
    db.prepare('DELETE FROM funding_report WHERE id = ?').run(reportId)
  })
  tx()
}
