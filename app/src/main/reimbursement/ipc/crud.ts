import { ipcMain } from 'electron'
import { writeAuditLog } from '../../core/audit/auditLog'
import {
  assertCrudAllowed,
  normalizeRepoName,
  type CrudOperation
} from '../security/crudPolicy'
import { repos } from '../repositories'
import { integrationService } from '../services/balanceService'
import { paymentService } from '../services/paymentService'
import { schedulePushAccountSubjects } from '../services/mobileInvoiceSyncService'

// 记账科目变动后即时同步到云端，供手机扫码端选择。
function pushSubjectsIfNeeded(repoName: string): void {
  if (repoName === 'accountSubject') schedulePushAccountSubjects()
}

function writeCrudAudit(
  operation: CrudOperation,
  repoName: string,
  success: boolean,
  detail: Record<string, unknown> = {}
): void {
  writeAuditLog({
    channel: `reimbursement:crud:${operation}`,
    module: 'reimbursement',
    action: `crud.${operation}.${repoName}`,
    success,
    args: [detail],
    error: success ? undefined : detail.error
  })
}

function getRepo(repoName: string, operation: CrudOperation) {
  const normalized = normalizeRepoName(repoName)
  assertCrudAllowed(normalized, operation)
  const repo = (repos as any)[normalized]
  if (!repo) throw new Error('Repo not found: ' + normalized)
  return repo
}

export function setupCrudIpc() {
  ipcMain.handle('crud:findAll', async (_event, repoName: string) => {
    const normalizedRepoName = normalizeRepoName(repoName)
    try {
      const repo = getRepo(normalizedRepoName, 'findAll')
      const data = repo.findAll()
      return { success: true, data }
    } catch (error: any) {
      writeCrudAudit('findAll', normalizedRepoName, false, { repoName: normalizedRepoName, error: error.message })
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('crud:insert', async (_event, repoName: string, data: any) => {
    const normalizedRepoName = normalizeRepoName(repoName)
    try {
      let id;
      assertCrudAllowed(normalizedRepoName, 'insert')
      if (normalizedRepoName === 'paymentVoucher') {
        id = paymentService.createVoucher(data)
      } else if (normalizedRepoName === 'integration') {
        const repo = getRepo(normalizedRepoName, 'insert')
        id = integrationService.insertWithQuota((payload) => repo.insert(payload), data)
      } else {
        const repo = getRepo(normalizedRepoName, 'insert')
        id = repo.insert(data)
      }
      writeCrudAudit('insert', normalizedRepoName, true, { repoName: normalizedRepoName, id })
      pushSubjectsIfNeeded(normalizedRepoName)
      return { success: true, data: id }
    } catch (error: any) {
      writeCrudAudit('insert', normalizedRepoName, false, { repoName: normalizedRepoName, error: error.message })
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('crud:update', async (_event, repoName: string, id: number, data: any) => {
    const normalizedRepoName = normalizeRepoName(repoName)
    try {
      assertCrudAllowed(normalizedRepoName, 'update')
      if (normalizedRepoName === 'paymentVoucher') {
        paymentService.updateVoucher(id, data)
      } else if (normalizedRepoName === 'integration') {
        const repo = getRepo(normalizedRepoName, 'update')
        integrationService.updateWithQuota((rowId, payload) => repo.update(rowId, payload), id, data)
      } else {
        const repo = getRepo(normalizedRepoName, 'update')
        let payload = data
        if (normalizedRepoName === 'invoice' && data && typeof data === 'object' && ('payee_name' in data || 'payee_account' in data)) {
          const current = repo.findById ? repo.findById(id) : null
          if (current && String(current.payee_match_status || '').trim() === 'bank_conflict') {
            const nextPayee = String(data.payee_name ?? current.payee_name ?? '').trim()
            const nextAccount = String(data.payee_account ?? current.payee_account ?? '').trim()
            const { getDb } = await import('../db/client')
            const ownerRow = nextAccount
              ? (getDb().prepare('SELECT payee_name FROM bank_account WHERE payee_account = ? LIMIT 1').get(nextAccount) as { payee_name?: string } | undefined)
              : undefined
            const owner = String(ownerRow?.payee_name || '').trim()
            if (!owner || owner === nextPayee) {
              const cleanedNotes = String(data.notes ?? current.notes ?? '')
                .split('\n')
                .filter((line) => !line.includes('[银行收款信息冲突，待人工核实]'))
                .join('\n')
              payload = { ...data, payee_match_status: '', notes: cleanedNotes }
            }
          }
        }
        repo.update(id, payload)
      }
      writeCrudAudit('update', normalizedRepoName, true, { repoName: normalizedRepoName, id })
      pushSubjectsIfNeeded(normalizedRepoName)
      return { success: true }
    } catch (error: any) {
      writeCrudAudit('update', normalizedRepoName, false, { repoName: normalizedRepoName, id, error: error.message })
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('crud:delete', async (_event, repoName: string, id: number) => {
    const normalizedRepoName = normalizeRepoName(repoName)
    try {
      const repo = getRepo(normalizedRepoName, 'delete')
      repo.delete(id)
      writeCrudAudit('delete', normalizedRepoName, true, { repoName: normalizedRepoName, id })
      pushSubjectsIfNeeded(normalizedRepoName)
      return { success: true }
    } catch (error: any) {
      writeCrudAudit('delete', normalizedRepoName, false, { repoName: normalizedRepoName, id, error: error.message })
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('crud:search', async (_event, repoName: string, conditions: Record<string, any>) => {
    const normalizedRepoName = normalizeRepoName(repoName)
    try {
      const repo = getRepo(normalizedRepoName, 'search')
      const data = repo.search ? repo.search(conditions) : repo.findAll()
      return { success: true, data }
    } catch (error: any) {
      writeCrudAudit('search', normalizedRepoName, false, { repoName: normalizedRepoName, error: error.message })
      return { success: false, error: error.message }
    }
  })
}
