import { paymentVoucherRepo } from '../repositories/paymentVoucher.repo'
import type { PaymentVoucher } from '../../../shared/types/payment'
import { runInTransaction } from '../db/client'

function extractYearMonth(settleDate?: string): string {
  // 兼容 2024-12-13 / 2024/12/13 / 20241213 等任意分隔符，抓「4位年 + 1~2位月」。
  const s = String(settleDate || '').trim()
  const m = s.match(/(\d{4})\D*(\d{1,2})/)
  return m ? m[1] + m[2].padStart(2, '0') : ''
}

function extractBudgetUnitShort(budgetUnit?: string): string {
  if (!budgetUnit) return ''
  return budgetUnit.length > 6 ? budgetUnit.slice(6) : budgetUnit
}

export const paymentService = {
  createVoucher(data: PaymentVoucher) {
    return runInTransaction(() => {
      // 工作流逻辑：beforeInsert 计算年月与预算单位简称
      data.year_month = extractYearMonth(data.settle_date)
      data.budget_unit_short = extractBudgetUnitShort(data.budget_unit)
      
      return paymentVoucherRepo.insert(data)
    })
  },

  updateVoucher(id: number, data: Partial<PaymentVoucher>) {
    return runInTransaction(() => {
      if (data.settle_date !== undefined) {
        data.year_month = extractYearMonth(data.settle_date)
      }
      if (data.budget_unit !== undefined) {
        data.budget_unit_short = extractBudgetUnitShort(data.budget_unit)
      }
      
      paymentVoucherRepo.update(id, data)
    })
  }
}
