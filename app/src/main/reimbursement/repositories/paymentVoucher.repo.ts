import { getDb } from '../db/client'
import type { PaymentVoucher } from '../../../shared/types/payment'

const PAYMENT_VOUCHER_COLUMNS = new Set([
  'seq_no', 'budget_unit', 'voucher_no', 'fund_source', 'func_subject', 'dept_eco_class',
  'gov_eco_class', 'project_name', 'pay_amount', 'pay_date', 'settle_date', 'pay_method',
  'settle_method', 'voucher_status', 'payee_name', 'payee_account', 'payee_bank', 'summary',
  'is_gov_procurement', 'created_date', 'operator', 'indicator_no', 'indicator_summary',
  'fund_nature', 'year_month', 'budget_unit_short',
])

function quoteIdent(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`
}

function getWritableKeys(data: Record<string, any>): string[] {
  const invalid = Object.keys(data).filter((key) => key !== 'id' && !PAYMENT_VOUCHER_COLUMNS.has(key))
  if (invalid.length) throw new Error(`支付凭证字段不允许写入：${invalid.join(', ')}`)
  return Object.keys(data).filter((key) => key !== 'id' && PAYMENT_VOUCHER_COLUMNS.has(key))
}

export const paymentVoucherRepo = {
  findAll() {
    const db = getDb()
    return db.prepare('SELECT * FROM payment_voucher').all()
  },

  insert(data: PaymentVoucher) {
    const db = getDb()
    const keys = getWritableKeys(data as Record<string, any>)
    if (keys.length === 0) throw new Error('没有可写入字段')
    const cols = keys.map(quoteIdent).join(', ')
    const placeholders = keys.map(() => '?').join(', ')
    const values = keys.map(k => (data as any)[k])
    
    const stmt = db.prepare(`INSERT INTO payment_voucher (${cols}) VALUES (${placeholders})`)
    const info = stmt.run(...values)
    return info.lastInsertRowid
  },

  update(id: number, data: Partial<PaymentVoucher>) {
    const db = getDb()
    const keys = getWritableKeys(data as Record<string, any>)
    if (keys.length === 0) return
    const setClause = keys.map(k => `${quoteIdent(k)} = ?`).join(', ')
    const values = keys.map(k => (data as any)[k])
    
    const stmt = db.prepare(`UPDATE payment_voucher SET ${setClause} WHERE id = ?`)
    stmt.run(...values, id)
  }
}
