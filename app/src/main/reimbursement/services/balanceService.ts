import { getDb, runInTransaction } from '../db/client'

type QuotaSnapshot = {
  balance_id?: number | null
  dept_eco_class?: string | null
  pay_amount?: unknown
}

function toCents(value: unknown): number {
  const num = Number(value)
  if (!Number.isFinite(num)) return 0
  return Math.round((num + Number.EPSILON) * 100)
}

function fromCents(cents: number): number {
  return Math.round(cents) / 100
}

function resolveBalanceId(db: ReturnType<typeof getDb>, deptEcoClass?: string | null, explicitBalanceId?: number | null): number | null {
  if (explicitBalanceId != null && Number.isFinite(Number(explicitBalanceId))) {
    const existing = db.prepare('SELECT id FROM balance WHERE id = ? LIMIT 1').get(Number(explicitBalanceId)) as { id?: number } | undefined
    if (existing?.id != null) return Number(existing.id)
  }
  const key = String(deptEcoClass ?? '').trim()
  if (!key) return null
  const bal = db.prepare('SELECT id FROM balance WHERE dept_eco_class = ? LIMIT 1').get(key) as { id?: number } | undefined
  return bal?.id != null ? Number(bal.id) : null
}

function applyBalanceDeltaCents(db: ReturnType<typeof getDb>, balanceId: number | null, deltaCents: number): void {
  if (balanceId == null || deltaCents === 0) return
  const bal = db.prepare('SELECT id, plan_available, reimbursed_this_time FROM balance WHERE id = ? LIMIT 1').get(balanceId) as
    | { id: number; plan_available: number | null; reimbursed_this_time: number | null }
    | undefined
  if (!bal) return
  const nextReimbursedCents = toCents(bal.reimbursed_this_time) + deltaCents
  const nextRemainingCents = toCents(bal.plan_available) - nextReimbursedCents
  db.prepare('UPDATE balance SET reimbursed_this_time = ?, remaining = ? WHERE id = ?').run(
    fromCents(nextReimbursedCents),
    fromCents(nextRemainingCents),
    bal.id
  )
}

export const balanceService = {
  recalculate() {
    return runInTransaction(() => {
      const db = getDb()
      const rows = db.prepare('SELECT id, plan_available, reimbursed_this_time FROM balance').all() as Array<{
        id: number
        plan_available: number | null
        reimbursed_this_time: number | null
      }>
      const updateStmt = db.prepare('UPDATE balance SET reimbursed_this_time = ?, remaining = ? WHERE id = ?')
      for (const row of rows) {
        const reimbursedCents = toCents(row.reimbursed_this_time)
        const remainingCents = toCents(row.plan_available) - reimbursedCents
        updateStmt.run(fromCents(reimbursedCents), fromCents(remainingCents), row.id)
      }
    })
  },

  deleteNonPublicFund() {
    return runInTransaction(() => {
      getDb().prepare(`DELETE FROM balance WHERE is_public_fund = 0`).run()
    })
  }
}

export const integrationService = {
  /** 只读解析目标科目对应的额度行 ID，不修改任何额度（写入成功后由 applyInserted / applyUpdated 扣减）。 */
  resolveBalanceId(db: ReturnType<typeof getDb>, deptEcoClass?: string | null): number | null {
    return resolveBalanceId(db, deptEcoClass, null)
  },

  applyInserted(db: ReturnType<typeof getDb>, row: QuotaSnapshot): void {
    const balanceId = resolveBalanceId(db, row.dept_eco_class, row.balance_id)
    const amountCents = toCents(row.pay_amount)
    applyBalanceDeltaCents(db, balanceId, amountCents)
  },

  applyUpdated(db: ReturnType<typeof getDb>, before: QuotaSnapshot, after: QuotaSnapshot): void {
    const oldBalanceId = resolveBalanceId(db, before.dept_eco_class, before.balance_id)
    const newBalanceId = resolveBalanceId(db, after.dept_eco_class, after.balance_id)
    const oldCents = toCents(before.pay_amount)
    const newCents = toCents(after.pay_amount)
    if (oldBalanceId === newBalanceId) {
      applyBalanceDeltaCents(db, newBalanceId, newCents - oldCents)
      return
    }
    applyBalanceDeltaCents(db, oldBalanceId, -oldCents)
    applyBalanceDeltaCents(db, newBalanceId, newCents)
  },

  /** 有效撤销（删除）一体化支付记录：仅当记录真实存在并删除成功时按分恢复对应额度。 */
  revoke(id: number): boolean {
    return runInTransaction(() => {
      const db = getDb()
      const existing = db.prepare('SELECT id, balance_id, dept_eco_class, pay_amount FROM integration WHERE id = ?').get(id) as
        | { id: number; balance_id: number | null; dept_eco_class: string | null; pay_amount: number | null }
        | undefined
      if (!existing) return false
      const res = db.prepare('DELETE FROM integration WHERE id = ?').run(id)
      if (res.changes <= 0) return false
      const balanceId = resolveBalanceId(db, existing.dept_eco_class, existing.balance_id)
      applyBalanceDeltaCents(db, balanceId, -toCents(existing.pay_amount))
      return true
    })
  },

  insertWithQuota(insertFn: (data: Record<string, any>) => unknown, data: Record<string, any>): unknown {
    return runInTransaction(() => {
      const db = getDb()
      const payload = { ...data }
      if (payload.dept_eco_class !== undefined) {
        payload.balance_id = resolveBalanceId(db, payload.dept_eco_class, payload.balance_id)
      }
      const id = insertFn(payload)
      this.applyInserted(db, payload)
      return id
    })
  },

  updateWithQuota(updateFn: (id: number, data: Record<string, any>) => void, id: number, data: Record<string, any>): void {
    return runInTransaction(() => {
      const db = getDb()
      const before = db.prepare('SELECT id, balance_id, dept_eco_class, pay_amount FROM integration WHERE id = ?').get(id) as
        | { id: number; balance_id: number | null; dept_eco_class: string | null; pay_amount: number | null }
        | undefined
      if (!before) return
      const payload = { ...data }
      const nextDeptEcoClass = 'dept_eco_class' in payload ? payload.dept_eco_class : before.dept_eco_class
      const nextPayAmount = 'pay_amount' in payload ? payload.pay_amount : before.pay_amount
      const nextBalanceId = 'dept_eco_class' in payload
        ? resolveBalanceId(db, nextDeptEcoClass, null)
        : resolveBalanceId(db, nextDeptEcoClass, 'balance_id' in payload ? payload.balance_id : before.balance_id)
      if ('dept_eco_class' in payload || 'balance_id' in payload) {
        payload.balance_id = nextBalanceId
      }
      updateFn(id, payload)
      this.applyUpdated(db, before, {
        balance_id: nextBalanceId,
        dept_eco_class: nextDeptEcoClass,
        pay_amount: nextPayAmount
      })
    })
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
