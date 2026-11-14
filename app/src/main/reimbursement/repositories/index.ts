import { insertPayee, changePayee, listManagedPayees, assertPayeeActive } from '../services/payeeDirectoryService'
import { assertPermission } from '../../core/permissions/permissions'
import { queueInvoiceCollaborationChange } from '../services/invoiceCollaborationOutbox'
import { developmentCheckedPath } from '../../config/developmentIsolation'
import { getDb } from '../db/client'
import fs from 'node:fs'
import { historicalInvoiceEntries, invoiceInstallments, withInvoiceProgress } from '../../../shared/invoiceInstallments'
import { SOFT_DUP_KEY_COLUMNS, findSoftDuplicate, normalizeBlanksForInsert } from '../services/invoiceDedup'
import { moveManagedFileToTrash } from '../services/invoiceTrash'
import { normalizePath } from '../security/paths'

const columnCache = new Map<string, Set<string>>()

function quoteIdent(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`
}

function getTableColumns(tableName: string): Set<string> {
  const cached = columnCache.get(tableName)
  if (cached) return cached
  const rows = getDb().prepare(`PRAGMA table_info(${quoteIdent(tableName)})`).all() as Array<{ name: string }>
  const columns = new Set(rows.map((row) => row.name))
  columnCache.set(tableName, columns)
  return columns
}

function getWritableKeys(tableName: string, data: Record<string, any>): string[] {
  const columns = getTableColumns(tableName)
  const invalid = Object.keys(data).filter((key) => key !== 'id' && !columns.has(key))
  if (invalid.length) {
    throw new Error(`字段不属于 ${tableName}: ${invalid.join(', ')}`)
  }
  return Object.keys(data).filter((key) => key !== 'id' && columns.has(key))
}

export function createRepo<T>(tableName: string) {
  const tableSql = quoteIdent(tableName)
  return {
    findAll() {
      return getDb().prepare(`SELECT * FROM ${tableSql} ORDER BY id DESC`).all()
    },
    findById(id: number) {
      return getDb().prepare(`SELECT * FROM ${tableSql} WHERE id = ?`).get(id)
    },
    insert(data: Partial<T>) {
      const keys = getWritableKeys(tableName, data as Record<string, any>)
      if (keys.length === 0) throw new Error('没有可写入字段')
      const cols = keys.map(quoteIdent).join(', ')
      const placeholders = keys.map(() => '?').join(', ')
      const values = keys.map(k => (data as any)[k])
      
      const stmt = getDb().prepare(`INSERT INTO ${tableSql} (${cols}) VALUES (${placeholders})`)
      const info = stmt.run(...values)
      return info.lastInsertRowid
    },
    update(id: number, data: Partial<T>) {
      const keys = getWritableKeys(tableName, data as Record<string, any>)
      if (keys.length === 0) return
      const setClause = keys.map(k => `${quoteIdent(k)} = ?`).join(', ')
      const values = keys.map(k => (data as any)[k])
      
      getDb().prepare(`UPDATE ${tableSql} SET ${setClause} WHERE id = ?`).run(...values, id)
    },
    delete(id: number) {
      getDb().prepare(`DELETE FROM ${tableSql} WHERE id = ?`).run(id)
    }
  }
}

function createInvoiceRepo() {
  const base = createRepo('invoice')
  return {
    ...base,
    findAll() {
      return base.findAll().map(withInvoiceProgress)
    },
    findById(id: number) {
      const row = base.findById(id)
      return row ? withInvoiceProgress(row) : row
    },
    delete(id: number) {
      const moved: { original: string; trash: string | null } = { original: '', trash: null }
      try {
        return getDb().transaction(() => {
          const row = base.findById(id) as { file_path?: string } | undefined
          if (row && invoiceInstallments(row).some(entry => !entry.cancelled)) throw new Error('该发票已有报账记录，请先撤销相关批次')
          moved.original = row?.file_path ? normalizePath(row.file_path) : ''
          // R-GZ-20261014-44: reject the record operation before moving its file;
          // a failed file move rolls the delete back, and a failed commit restores it.
          base.delete(id)
          if (moved.original) moved.trash = moveManagedFileToTrash(moved.original)
        })()
      } catch (error) {
        if (moved.trash) {
          try {
            if (fs.existsSync(moved.original)) throw new Error('原附件路径已被占用，不能覆盖恢复')
            fs.renameSync(developmentCheckedPath(moved.trash), developmentCheckedPath(moved.original))
          } catch (restoreError) {
            const message = (value: unknown) => value instanceof Error ? value.message : String(value)
            throw new AggregateError([error, restoreError], `删除发票失败：${message(error)}；附件恢复失败：${message(restoreError)}。附件保留在：${moved.trash}`)
          }
        }
        throw error
      }
    },
    // 重写 insert：1) 空值规范化，让 UNIQUE 行为正确；2) 软挡查重，疑似重复打 dup_warning_id 标记。
    insert(data: any) {
      const normalized = normalizeBlanksForInsert(data)
      if(normalized.status!=='已报销')assertPayeeActive(normalized.payee_account)
      delete normalized.reimbursement_entries
      delete normalized.reimbursed_amount
      delete normalized.remaining_amount
      if (normalized.status === '已报销') normalized.reimbursement_entries = historicalInvoiceEntries(normalized)
      // sync_uid 归同步基础设施所有，由 AFTER INSERT 触发器生成。
      // 渲染层表单可能残留上一条记录的值，带进来会撞 uniq_sync_uid_invoice。
      delete normalized.sync_uid
      if (!normalized.dup_warning_id) {
        const hit = findSoftDuplicate({
          payeeName: normalized.payee_name,
          invoiceDate: normalized.invoice_date,
          payAmount: typeof normalized.pay_amount === 'number'
            ? normalized.pay_amount
            : Number(normalized.pay_amount),
        })
        if (hit) normalized.dup_warning_id = hit.id
      }
      return base.insert(normalized)
    },
    // 编辑后字段变化也可能产生新的疑似重复，刷新一下。
    update(id: number, data: any) {
      const normalized = normalizeBlanksForInsert(data)
      const existing: any = base.findById(id)
      if('payee_account' in normalized&&normalized.payee_account!==existing?.payee_account)assertPayeeActive(normalized.payee_account)
      delete normalized.reimbursement_entries
      delete normalized.reimbursed_amount
      delete normalized.remaining_amount
      // 金额与发票身份不能在报过账后改变；历史明细只由确认/撤销报账写入。
      const protectedFields = ['status', 'batch_no', 'reimbursement_date']
      if (existing && invoiceInstallments(existing).some(entry => !entry.cancelled)) {
        protectedFields.push('pay_amount', 'total_amount', 'invoice_no', 'invoice_code', 'seller_tax_no', 'seller_name')
      }
      for (const key of protectedFields) {
        if (key in normalized && String(normalized[key] ?? '') !== String(existing?.[key] ?? '')) {
          throw new Error('该字段关联报账记录，请先撤销相关批次再修改')
        }
      }
      // 只有当编辑动到了三要素之一才重新查（三项即 SOFT_DUP_KEY_COLUMNS）
      const keysTouched = SOFT_DUP_KEY_COLUMNS.some((k) => k in normalized)
      if (keysTouched && !('dup_warning_id' in normalized)) {
        const current = getDb().prepare(
          `SELECT ${SOFT_DUP_KEY_COLUMNS.join(', ')} FROM invoice WHERE id = ?`
        ).get(id) as any
        const merged = { ...current, ...normalized }
        const hit = findSoftDuplicate({
          payeeName: merged.payee_name,
          invoiceDate: merged.invoice_date,
          payAmount: typeof merged.pay_amount === 'number'
            ? merged.pay_amount
            : Number(merged.pay_amount),
          excludeId: id,
        })
        normalized.dup_warning_id = hit ? hit.id : null
      }
      return getDb().transaction(() => {
        queueInvoiceCollaborationChange(existing, normalized)
        return base.update(id, normalized)
      })()
    },
    search(conditions: Record<string, any>) {
      const clauses: string[] = []
      const values: any[] = []

      if (conditions.keyword) {
        clauses.push('(invoice_no LIKE ? OR seller_name LIKE ? OR payee_name LIKE ? OR remark LIKE ?)')
        const kw = `%${conditions.keyword}%`
        values.push(kw, kw, kw, kw)
      }
      if (conditions.status) {
        clauses.push('status = ?')
        values.push(conditions.status)
      }
      if (conditions.startDate) {
        clauses.push('invoice_date >= ?')
        values.push(conditions.startDate)
      }
      if (conditions.endDate) {
        clauses.push('invoice_date <= ?')
        values.push(conditions.endDate)
      }

      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
      return getDb().prepare(`SELECT * FROM invoice ${where} ORDER BY id DESC`).all(...values).map(withInvoiceProgress)
    }
  }
}

function createIntegratedDirectPaymentEntryRepo() {
  return {
    ...createRepo('integrated_direct_payment_entry'),
    findAll() {
      return getDb().prepare(`
        SELECT * FROM integrated_direct_payment_entry
        ORDER BY CASE sync_status WHEN 'active' THEN 0 ELSE 1 END, last_synced_at DESC, id DESC
      `).all()
    },
    search(conditions: Record<string, any>) {
      const clauses: string[] = []
      const values: any[] = []
      if (conditions.syncStatus) {
        clauses.push('sync_status = ?')
        values.push(conditions.syncStatus)
      }
      if (conditions.keyword) {
        const kw = `%${conditions.keyword}%`
        clauses.push(`(
          indicator_doc_no LIKE ? OR project_name LIKE ? OR budget_unit_name LIKE ? OR
          fund_nature LIKE ? OR functional_subject LIKE ? OR dept_economic_subject LIKE ? OR
          gov_economic_subject LIKE ? OR indicator_description LIKE ?
        )`)
        values.push(kw, kw, kw, kw, kw, kw, kw, kw)
      }
      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
      return getDb().prepare(`
        SELECT * FROM integrated_direct_payment_entry
        ${where}
        ORDER BY CASE sync_status WHEN 'active' THEN 0 ELSE 1 END, last_synced_at DESC, id DESC
      `).all(...values)
    },
  }
}

function createIntegratedDirectPaymentNoticeRepo() {
  return {
    ...createRepo('integrated_direct_payment_notice'),
    findAll() {
      return getDb().prepare(`
        SELECT * FROM integrated_direct_payment_notice
        ORDER BY CASE sync_status WHEN 'active' THEN 0 ELSE 1 END, voucher_date DESC, last_synced_at DESC, id DESC
      `).all()
    },
    search(conditions: Record<string, any>) {
      const clauses: string[] = []
      const values: any[] = []
      if (conditions.syncStatus) {
        clauses.push('sync_status = ?')
        values.push(conditions.syncStatus)
      }
      if (conditions.keyword) {
        const kw = `%${conditions.keyword}%`
        clauses.push(`(
          notice_no LIKE ? OR payment_voucher_no LIKE ? OR summary LIKE ? OR budget_unit_name LIKE ? OR
          budget_project LIKE ? OR payee_account LIKE ? OR payee_bank LIKE ? OR payee_name LIKE ? OR purpose LIKE ?
        )`)
        values.push(kw, kw, kw, kw, kw, kw, kw, kw, kw)
      }
      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
      return getDb().prepare(`
        SELECT * FROM integrated_direct_payment_notice
        ${where}
        ORDER BY CASE sync_status WHEN 'active' THEN 0 ELSE 1 END, voucher_date DESC, last_synced_at DESC, id DESC
      `).all(...values)
    },
  }
}

export const repos = {
  paymentVoucher: createRepo('payment_voucher'),
  voucherDetail: createRepo('voucher_detail'),
  comparison: createRepo('comparison'),
  invoice: createInvoiceRepo(),
  integration: createRepo('integration'),
  balance: createRepo('balance'),
  bankAccount: {
    ...createRepo('bank_account'),
    insert(data:Record<string,unknown>){return insertPayee(data)},
    update(id:number,data:Record<string,unknown>){changePayee(id,data)},
    delete(id:number){changePayee(id,{operation:'delete',reason:'本地账号管理留痕删除'})},
    findAll() {
      return getDb().prepare("SELECT * FROM bank_account WHERE directory_state='active' AND directory_conflict=0 ORDER BY payee_name").all()
    },
    search(conditions: Record<string, any>) {
      if(conditions.manage){assertPermission('reimbursement.manage');return listManagedPayees()}
      if (conditions.keyword) {
        const kw = `%${conditions.keyword}%`
        return getDb().prepare("SELECT * FROM bank_account WHERE directory_state='active' AND directory_conflict=0 AND payee_name LIKE ? ORDER BY payee_name LIMIT 20").all(kw)
      }
      return getDb().prepare("SELECT * FROM bank_account WHERE directory_state='active' AND directory_conflict=0 ORDER BY payee_name LIMIT 50").all()
    },
  },
  accountSubject: {
    ...createRepo('account_subject'),
    findAll() {
      return getDb().prepare('SELECT * FROM account_subject ORDER BY is_common DESC, sort_order, name').all()
    },
  },
  integratedDirectPaymentEntry: createIntegratedDirectPaymentEntryRepo(),
  integratedDirectPaymentNotice: createIntegratedDirectPaymentNoticeRepo(),
  schoolRef: createRepo('school_ref')
}
