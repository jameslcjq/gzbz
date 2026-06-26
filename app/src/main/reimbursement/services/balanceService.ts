import { getDb, runInTransaction } from '../db/client'

export const balanceService = {
  recalculate() {
    return runInTransaction(() => {
      const db = getDb()
      // update remaining = plan_available - reimbursed_this_time
      db.prepare(`
        UPDATE balance 
        SET remaining = IFNULL(plan_available, 0) - IFNULL(reimbursed_this_time, 0)
      `).run()
    })
  },

  deleteNonPublicFund() {
    return runInTransaction(() => {
      getDb().prepare(`DELETE FROM balance WHERE is_public_fund = 0`).run()
    })
  }
}

export const integrationService = {
  beforeInsert(data: any) {
    if (!data.dept_eco_class) return;
    
    const db = getDb()
    // try to find matching balance
    const bal = db.prepare(`SELECT id, reimbursed_this_time FROM balance WHERE dept_eco_class = ? LIMIT 1`).get(data.dept_eco_class) as any;
    
    if (bal) {
      data.balance_id = bal.id
      // auto add to reimbursed_this_time
      db.prepare(`
        UPDATE balance 
        SET reimbursed_this_time = IFNULL(reimbursed_this_time, 0) + ? 
        WHERE id = ?
      `).run(data.pay_amount || 0, bal.id)
    }
  }
}

export const invoiceService = {
  archive(id: number) {
    getDb().prepare(`UPDATE invoice SET archived = 1 WHERE id = ?`).run(id)
  }
}

export const bankAccountService = {
  deduplicate() {
    // Usually done by INSERT OR REPLACE via import duplicateStrategy
    // The user requirement says: bankAccountService.afterImport()
  }
}
