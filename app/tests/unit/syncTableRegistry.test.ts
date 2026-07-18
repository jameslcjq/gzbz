import { describe, expect, it } from 'vitest'
import {
  SYNC_INFRA_TABLES,
  classifySyncTable,
  findUnclassifiedTables,
  isInfraOrInternalTable,
  listStaticSyncTableRules
} from '../../src/shared/syncTableRegistry'

// 当前系统中实际存在的工作表业务表（docs/data/worksheets-retained.json 的表名）。
const WORKSHEET_TABLES = new Set<string>([
  '在职工资', '退休工资', '其他工资',
  '预算在职', '预算退休', '预算其他', '预算行政在职', '预算行政离退休',
  '退休养老金', '工资年报', '绩效工资', '乡镇补贴', '新房补',
  '岗位工资对照', '薪级工资对照', '乡镇工作年限对照', '学校对照表',
  '人员明细导出',
  '在编教职工基本信息', '人事信息', '教职工学历', '教职工教师资格',
  '教职工任教信息', '教职工工作履历', '职级简历',
  '社保明细', '个税明细', '公积金明细'
])

// 系统表（db/connection.ts）+ 服务表 + 报账表（reimbursement/db/migrations）。
const NON_WORKSHEET_TABLES = [
  // 系统表
  'app_settings', 'import_batches', 'import_batch_rows', 'monthly_payroll_runs',
  'monthly_payroll_source_versions', 'monthly_payroll_identity_aliases', 'exchange_packages',
  'import_logs', 'workflow_runs', 'field_mappings', 'lookup_failures', 'personnel_status_index',
  'pivot_configs', 'mail_accounts', 'mail_download_rules', 'mail_download_records',
  'mail_download_logs', 'operation_batches', 'record_change_logs', 'file_operation_logs',
  // 服务表
  'history_salary_periods', 'history_salary_records', 'funding_report', 'funding_report_data',
  // 报账表
  'payment_voucher', 'voucher_detail', 'comparison', 'account_subject', 'invoice', 'balance',
  'integration', 'bank_account', 'school_ref', 'reimbursement_batch',
  'integrated_direct_payment_entry', 'integrated_direct_payment_notice', 'mobile_invoice_captures',
  'ocr_result_cache', 'ocr_quota_log', 'pending_files', 'reimbursement_push_inbox',
  'reimbursement_migrations'
]

describe('同步表分类登记', () => {
  it('全部已知表都已登记分类，无遗漏', () => {
    const live = [...WORKSHEET_TABLES, ...NON_WORKSHEET_TABLES]
    expect(findUnclassifiedTables(live, WORKSHEET_TABLES)).toEqual([])
  })

  it('未登记的新表会被检出', () => {
    const live = ['在职工资', 'some_new_unregistered_table']
    expect(findUnclassifiedTables(live, WORKSHEET_TABLES)).toEqual(['some_new_unregistered_table'])
  })

  it('工资三表归为同步', () => {
    for (const table of ['在职工资', '退休工资', '其他工资']) {
      expect(classifySyncTable(table, WORKSHEET_TABLES)?.syncClass).toBe('sync')
    }
  })

  it('机器绑定 / 缓存 / 导入台账归为本机', () => {
    for (const table of ['mail_accounts', 'ocr_result_cache', 'import_batches', 'lookup_failures']) {
      expect(classifySyncTable(table, WORKSHEET_TABLES)?.syncClass).toBe('local')
    }
  })

  it('可重算数据归为派生', () => {
    expect(classifySyncTable('personnel_status_index', WORKSHEET_TABLES)?.syncClass).toBe('derived')
  })

  it('业务确认需同步的表：透视配置、操作日志三件套、扫码发票、人员明细导出、比对结果', () => {
    for (const table of [
      'pivot_configs',
      'workflow_runs',
      'operation_batches',
      'record_change_logs',
      'file_operation_logs',
      'mobile_invoice_captures',
      '人员明细导出',
      'comparison'
    ]) {
      expect(classifySyncTable(table, WORKSHEET_TABLES)?.syncClass).toBe('sync')
    }
  })

  it('一体化直接支付两张表暂缓，不进同步（归 local）', () => {
    expect(classifySyncTable('integrated_direct_payment_entry', WORKSHEET_TABLES)?.syncClass).toBe('local')
    expect(classifySyncTable('integrated_direct_payment_notice', WORKSHEET_TABLES)?.syncClass).toBe('local')
  })

  it('dataSourceMode 载体 app_settings 登记为 sync 且标记 key 白名单拆分', () => {
    const rule = classifySyncTable('app_settings', WORKSHEET_TABLES)
    expect(rule?.syncClass).toBe('sync')
    expect(rule?.keyWhitelistSplit).toBe(true)
  })

  it('旧交换包链路标记为 deprecated', () => {
    expect(classifySyncTable('exchange_packages', WORKSHEET_TABLES)?.deprecated).toBe(true)
    expect(classifySyncTable('reimbursement_push_inbox', WORKSHEET_TABLES)?.deprecated).toBe(true)
  })

  it('含绝对路径列的表被标记，供附件库迁移', () => {
    for (const table of [
      'monthly_payroll_runs',
      'monthly_payroll_source_versions',
      'funding_report',
      'invoice',
      'reimbursement_batch'
    ]) {
      expect(classifySyncTable(table, WORKSHEET_TABLES)?.hasFilePathColumns).toBe(true)
    }
  })

  it('同步基础表与 SQLite 内部表被排除，不计入业务分类', () => {
    for (const table of SYNC_INFRA_TABLES) {
      expect(isInfraOrInternalTable(table)).toBe(true)
    }
    expect(isInfraOrInternalTable('sqlite_sequence')).toBe(true)
    expect(isInfraOrInternalTable('reimbursement_migrations')).toBe(true)
    // 基础设施表即使出现在 live 列表也不算未登记
    expect(findUnclassifiedTables(['sync_change_log', 'sqlite_sequence'], WORKSHEET_TABLES)).toEqual([])
  })

  it('每条静态规则的 note 非空，便于界面展示与审阅', () => {
    for (const rule of listStaticSyncTableRules()) {
      expect(rule.note.length).toBeGreaterThan(0)
    }
  })
})
