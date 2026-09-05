import { ipcMain } from 'electron'
import { writeAuditLog } from '../../core/audit/auditLog'
import {
  assertCrudAllowed,
  normalizeRepoName,
  type CrudOperation
} from '../security/crudPolicy'
import { repos } from '../repositories'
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
      } else {
        const repo = getRepo(normalizedRepoName, 'update')
        repo.update(id, data)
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
