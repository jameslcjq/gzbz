import { getDb } from '../db/client'

export const reportService = {
  getTotalComparison(startDate: string, endDate: string) {
    const db = getDb()
    
    // 支付侧：payment_voucher
    const paymentList = db.prepare(`
      SELECT year_month,
             fund_nature,
             SUM(pay_amount) AS total
      FROM payment_voucher
      WHERE year_month BETWEEN ? AND ?
      GROUP BY year_month, fund_nature
      ORDER BY year_month
    `).all(startDate, endDate) as { year_month: string, fund_nature: string, total: number }[]

    // 账务侧：voucher_detail
    const voucherList = db.prepare(`
      SELECT p.year_month,
             p.fund_nature,
             SUM(v.debit) AS total
      FROM voucher_detail v
      JOIN payment_voucher p ON v.voucher_no = p.voucher_no
      WHERE p.year_month BETWEEN ? AND ?
      GROUP BY p.year_month, p.fund_nature
    `).all(startDate, endDate) as { year_month: string, fund_nature: string, total: number }[]

    return { paymentList, voucherList }
  },

  getEducationComparison(startDate: string, endDate: string) {
    const db = getDb()
    
    const paymentList = db.prepare(`
      SELECT year_month, fund_nature, SUM(pay_amount) AS total
      FROM payment_voucher
      WHERE func_subject LIKE '%2050203初中教育%' AND year_month BETWEEN ? AND ?
      GROUP BY year_month, fund_nature
      ORDER BY year_month
    `).all(startDate, endDate) as any[]

    const voucherList = db.prepare(`
      SELECT p.year_month, SUM(v.debit) AS total
      FROM voucher_detail v
      JOIN payment_voucher p ON v.voucher_no = p.voucher_no
      WHERE p.func_subject LIKE '%2050203初中教育%' AND p.year_month BETWEEN ? AND ?
      GROUP BY p.year_month
    `).all(startDate, endDate) as any[]

    return { paymentList, voucherList }
  },

  getRetirementComparison(startDate: string, endDate: string) {
    const db = getDb()
    
    const paymentList = db.prepare(`
      SELECT year_month, fund_nature, SUM(pay_amount) AS total
      FROM payment_voucher
      WHERE func_subject LIKE '%2210202提租补贴%' AND year_month BETWEEN ? AND ?
      GROUP BY year_month, fund_nature
      ORDER BY year_month
    `).all(startDate, endDate) as any[]

    const voucherList = db.prepare(`
      SELECT p.year_month, SUM(v.debit) AS total
      FROM voucher_detail v
      JOIN payment_voucher p ON v.voucher_no = p.voucher_no
      WHERE p.func_subject LIKE '%2210202提租补贴%' AND p.year_month BETWEEN ? AND ?
      GROUP BY p.year_month
    `).all(startDate, endDate) as any[]

    return { paymentList, voucherList }
  }
}
