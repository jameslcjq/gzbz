import { ipcMain as electronIpcMain, type IpcMain, type IpcMainInvokeEvent } from 'electron'
import { writeAuditLog } from '../core/audit/auditLog'
import { assertPermission, type ModuleName, type PermissionId } from '../core/permissions/permissions'
import { assertTrustedIpcSender } from './ipcGuard'
import { getCachedLicenseStatus } from '../services/licenseService'
import { moduleFeatures } from '../../shared/moduleFeatures'

export type IpcSensitiveLevel = 'public' | 'internal' | 'sensitive' | 'restricted'

export type IpcChannelPolicy = {
  module: ModuleName
  action: string
  permission?: PermissionId
  audit?: boolean
  sensitiveLevel?: IpcSensitiveLevel
  licenseFree?: boolean
}

const LICENSE_FREE_CHANNELS = new Set([
  'auth:get-session',
  'auth:login',
  'auth:logout',
  'app:get-version',
  'app:get-instance',
  'app:get-summary',
  'app:list-workflows',
  'import-watcher:get-status',
  'import-watcher:choose-folder',
  'import-watcher:open-folder',
  'import-watcher:clear-logs',
  'app-log:append',
  'unit-settings:get',
  'unit-settings:lock-state',
  'unit-settings:set',
  'unit-settings:resolve-school',
  'backup:list',
  'backup:list-full',
  'monthly-payroll:list-runs',
  'reimbursement:license:status',
  'reimbursement:license:check',
  'reimbursement:license:claimTrial',
  'reimbursement:license:getKey',
  'reimbursement:license:saveKey',
  'reimbursement:license:getServerUrl',
  'reimbursement:license:setServerUrl',
  'reimbursement:license:deviceInfo',
  'reimbursement:license:exportMachineRequest',
  'reimbursement:license:importOffline',
])

const CHANNEL_POLICIES: Record<string, Partial<IpcChannelPolicy>> = {
  'auth:get-session': { module: 'core', action: 'auth.get-session', licenseFree: true },
  'auth:login': { module: 'core', action: 'auth.login', audit: true, sensitiveLevel: 'restricted', licenseFree: true },
  'auth:logout': { module: 'core', action: 'auth.logout', audit: true, licenseFree: true },
  'app:get-version': { module: 'core', action: 'app.get-version', licenseFree: true },
  'app:get-instance': { module: 'core', action: 'app.get-instance', licenseFree: true },
  'sync:get-status': { module: 'core', action: 'sync.get-status', permission: 'core.read', sensitiveLevel: 'internal' },
  'sync:list-conflicts': { module: 'core', action: 'sync.list-conflicts', permission: 'core.read', sensitiveLevel: 'sensitive' },
  'sync:create-initial-package': { module: 'core', action: 'sync.create-initial-package', permission: 'system.admin', audit: true, sensitiveLevel: 'restricted' },
  'sync:import-initial-package': { module: 'core', action: 'sync.import-initial-package', permission: 'system.admin', audit: true, sensitiveLevel: 'restricted' },
  'sync:reset': { module: 'core', action: 'sync.reset', permission: 'system.admin', audit: true, sensitiveLevel: 'restricted' },
  'sync:choose-media': { module: 'core', action: 'sync.choose-media', permission: 'core.write', audit: true, sensitiveLevel: 'sensitive' },
  'sync:run': { module: 'core', action: 'sync.run', permission: 'core.write', audit: true, sensitiveLevel: 'restricted' },
  'sync:resolve-conflict': { module: 'core', action: 'sync.resolve-conflict', permission: 'system.admin', audit: true, sensitiveLevel: 'restricted' },
  'app-log:append': { module: 'core', action: 'append-log', permission: 'core.write', audit: true, sensitiveLevel: 'sensitive' },
  'backup:create': { module: 'core', action: 'backup.create', permission: 'core.backup', audit: true, sensitiveLevel: 'restricted' },
  'backup:create-full': { module: 'core', action: 'backup.create-full', permission: 'core.backup', audit: true, sensitiveLevel: 'restricted' },
  'backup:restore': { module: 'core', action: 'backup.restore', permission: 'system.admin', audit: true, sensitiveLevel: 'restricted' },
  'backup:restore-full': { module: 'core', action: 'backup.restore-full', permission: 'system.admin', audit: true, sensitiveLevel: 'restricted' },
  'system:wipe-all': { module: 'payroll', action: 'system.wipe-all', permission: 'system.admin', audit: true, sensitiveLevel: 'restricted' },
  'worksheet:export': { module: 'payroll', action: 'worksheet.export', permission: 'payroll.export', audit: true, sensitiveLevel: 'restricted' },
  'worksheet:list-records': { module: 'payroll', action: 'worksheet.list-records', permission: 'payroll.view', sensitiveLevel: 'sensitive' },
  'worksheet:create-record': { module: 'payroll', action: 'worksheet.create-record', permission: 'payroll.edit', audit: true, sensitiveLevel: 'sensitive' },
  'worksheet:update-record': { module: 'payroll', action: 'worksheet.update-record', permission: 'payroll.edit', audit: true, sensitiveLevel: 'sensitive' },
  'worksheet:delete-record': { module: 'payroll', action: 'worksheet.delete-record', permission: 'payroll.edit', audit: true, sensitiveLevel: 'sensitive' },
  'worksheet:delete-records': { module: 'payroll', action: 'worksheet.delete-records', permission: 'payroll.edit', audit: true, sensitiveLevel: 'sensitive' },
  'funding-report:pick-sources': { module: 'payroll', action: 'funding-report.pick-sources', permission: 'payroll.view', sensitiveLevel: 'sensitive' },
  'funding-report:generate': { module: 'payroll', action: 'funding-report.generate', permission: 'payroll.export', audit: true, sensitiveLevel: 'restricted' },
  'funding-report:open-file': { module: 'payroll', action: 'funding-report.open-file', permission: 'payroll.view', sensitiveLevel: 'sensitive' },
  'funding-report:list': { module: 'payroll', action: 'funding-report.list', permission: 'payroll.view', sensitiveLevel: 'sensitive' },
  'funding-report:years': { module: 'payroll', action: 'funding-report.years', permission: 'payroll.view', sensitiveLevel: 'internal' },
  'funding-report:detail': { module: 'payroll', action: 'funding-report.detail', permission: 'payroll.view', sensitiveLevel: 'sensitive' },
  'funding-report:delete': { module: 'payroll', action: 'funding-report.delete', permission: 'payroll.manage', audit: true, sensitiveLevel: 'restricted' },
  'funding-report:balance-template': { module: 'payroll', action: 'funding-report.balance-template', permission: 'payroll.view', sensitiveLevel: 'internal' },
  'funding-report:save-portal-export': { module: 'payroll', action: 'funding-report.save-portal-export', permission: 'payroll.export', audit: true, sensitiveLevel: 'restricted' },
  'funding-report:save-previous-report': { module: 'payroll', action: 'funding-report.save-previous-report', permission: 'payroll.export', audit: true, sensitiveLevel: 'restricted' },
  'funding-report:scan-source-dir': { module: 'payroll', action: 'funding-report.scan-source-dir', permission: 'payroll.view', sensitiveLevel: 'sensitive' },
  'travel-reimb:status': { module: 'reimbursement', action: 'travel-reimb.status', permission: 'reimbursement.view', sensitiveLevel: 'internal' },
  'travel-reimb:test': { module: 'reimbursement', action: 'travel-reimb.test', permission: 'reimbursement.view', audit: true, sensitiveLevel: 'sensitive' },
  'travel-reimb:list': { module: 'reimbursement', action: 'travel-reimb.list', permission: 'reimbursement.view', sensitiveLevel: 'sensitive' },
  'travel-reimb:mark-reimbursed': { module: 'reimbursement', action: 'travel-reimb.mark-reimbursed', permission: 'reimbursement.submit', audit: true, sensitiveLevel: 'restricted' },
  'recycle-bin:list-records': { module: 'payroll', action: 'recycle-bin.list-records', permission: 'audit.read', audit: true, sensitiveLevel: 'restricted' },
  'recycle-bin:restore-batch': { module: 'payroll', action: 'recycle-bin.restore-batch', permission: 'payroll.manage', audit: true, sensitiveLevel: 'restricted' },
  'operation-history:list-undoable': { module: 'payroll', action: 'operation-history.list-undoable', permission: 'audit.read', sensitiveLevel: 'sensitive' },
  'operation-history:undo-batch': { module: 'payroll', action: 'operation-history.undo-batch', permission: 'payroll.manage', audit: true, sensitiveLevel: 'restricted' },
}

function reimbursementPolicy(innerChannel: string): Partial<IpcChannelPolicy> {
  if (innerChannel.startsWith('license:')) {
    return { module: 'core', action: innerChannel, permission: 'core.read', licenseFree: true }
  }
  if (innerChannel.startsWith('integration:')) {
    const record = /recorder|recording|capture/.test(innerChannel)
    return {
      module: 'automation',
      action: innerChannel,
      permission: record ? 'automation.record' : 'automation.execute',
      audit: true,
      sensitiveLevel: record ? 'restricted' : 'sensitive',
    }
  }
  if (innerChannel.startsWith('push-log:')) {
    return { module: 'automation', action: innerChannel, permission: 'automation.execute', audit: true, sensitiveLevel: 'sensitive' }
  }
  if (innerChannel.startsWith('export:')) {
    return { module: 'reimbursement', action: innerChannel, permission: 'reimbursement.export', audit: true, sensitiveLevel: 'restricted' }
  }
  if (innerChannel.startsWith('import:')) {
    return { module: 'reimbursement', action: innerChannel, permission: 'reimbursement.manage', audit: true, sensitiveLevel: 'sensitive' }
  }
  if (innerChannel.startsWith('crud:findAll') || innerChannel.startsWith('crud:search')) {
    return { module: 'reimbursement', action: innerChannel, permission: 'reimbursement.view', sensitiveLevel: 'sensitive' }
  }
  if (innerChannel.startsWith('crud:')) {
    return { module: 'reimbursement', action: innerChannel, permission: 'reimbursement.edit', audit: true, sensitiveLevel: 'sensitive' }
  }
  if (innerChannel.startsWith('settings:restore') || innerChannel.startsWith('settings:create')) {
    return { module: 'core', action: innerChannel, permission: 'core.backup', audit: true, sensitiveLevel: 'restricted' }
  }
  if (innerChannel === 'settings:get' || innerChannel === 'settings:getBatch' || innerChannel === 'settings:openBackupDir') {
    return { module: 'core', action: innerChannel, permission: 'core.read', sensitiveLevel: 'internal' }
  }
  if (innerChannel.startsWith('settings:')) {
    return { module: 'core', action: innerChannel, permission: 'core.write', audit: true, sensitiveLevel: 'sensitive' }
  }
  if (innerChannel.startsWith('invoice:') || innerChannel.startsWith('mobileSync:')) {
    return { module: 'reimbursement', action: innerChannel, permission: 'reimbursement.edit', audit: /delete|archive|import|upload|parse|process/i.test(innerChannel), sensitiveLevel: 'sensitive' }
  }
  if (innerChannel.startsWith('reimbursement:prepare') || innerChannel.startsWith('reimbursement:confirm') || innerChannel.startsWith('reimbursement:batchSubmit') || innerChannel.startsWith('reimbursement:revert')) {
    return { module: 'reimbursement', action: innerChannel, permission: 'reimbursement.submit', audit: true, sensitiveLevel: 'restricted' }
  }
  if (innerChannel.startsWith('reimbursement:markBatchImportPushResult') || innerChannel.startsWith('reimbursement:prepareBatchImportPush')) {
    return { module: 'reimbursement', action: innerChannel, permission: 'reimbursement.submit', audit: true, sensitiveLevel: 'restricted' }
  }
  if (innerChannel.startsWith('report:') || innerChannel.startsWith('print:')) {
    return { module: 'reimbursement', action: innerChannel, permission: 'reimbursement.view' }
  }
  return { module: 'reimbursement', action: innerChannel, permission: 'reimbursement.view', sensitiveLevel: 'internal' }
}

function inferPolicy(channel: string): IpcChannelPolicy {
  const explicit = CHANNEL_POLICIES[channel]
  if (explicit) {
    return {
      module: explicit.module ?? 'core',
      action: explicit.action ?? channel,
      permission: explicit.permission,
      audit: explicit.audit,
      sensitiveLevel: explicit.sensitiveLevel ?? 'internal',
      licenseFree: explicit.licenseFree,
    }
  }
  if (channel.startsWith('reimbursement:')) {
    const inner = channel.slice('reimbursement:'.length)
    const policy = reimbursementPolicy(inner)
    return {
      module: policy.module ?? 'reimbursement',
      action: policy.action ?? inner,
      permission: policy.permission,
      audit: policy.audit,
      sensitiveLevel: policy.sensitiveLevel ?? 'internal',
      licenseFree: policy.licenseFree,
    }
  }
  if (channel.startsWith('monthly-payroll:')) {
    return { module: 'payroll', action: channel, permission: 'payroll.view', audit: /delete|archive|cancel|update|generate|confirm|export/i.test(channel), sensitiveLevel: 'sensitive' }
  }
  if (/^integration:|^portal-recorder:|^salary-|^push-log:/.test(channel)) {
    const record = /recorder|recording|capture/.test(channel)
    return { module: 'automation', action: channel, permission: record ? 'automation.record' : 'automation.execute', audit: true, sensitiveLevel: record ? 'restricted' : 'sensitive' }
  }
  if (/export|print|package|receipt/i.test(channel)) {
    return { module: 'payroll', action: channel, permission: 'payroll.export', audit: true, sensitiveLevel: 'restricted' }
  }
  if (/import|delete|wipe|restore|retire|apply|update|write|save|set|clear|commit|sync/i.test(channel)) {
    return { module: 'payroll', action: channel, permission: 'payroll.edit', audit: true, sensitiveLevel: 'sensitive' }
  }
  return { module: 'core', action: channel, permission: 'core.read', sensitiveLevel: 'internal' }
}

async function assertLicenseForPolicy(channel: string, policy: IpcChannelPolicy): Promise<void> {
  if (policy.licenseFree || LICENSE_FREE_CHANNELS.has(channel)) return
  const status = await getCachedLicenseStatus()
  if (status.valid) return
  throw new Error(status.message || '授权无效，请先完成授权校验')
}

export async function assertIpcSecurity(event: IpcMainInvokeEvent, channel: string): Promise<IpcChannelPolicy> {
  assertTrustedIpcSender(event)
  const policy = inferPolicy(channel)
  if (policy.module === 'payroll' && !moduleFeatures.payroll) throw new Error('工资模块已关闭')
  if (policy.module === 'reimbursement' && !moduleFeatures.reimbursement) throw new Error('报账模块已关闭')
  await assertLicenseForPolicy(channel, policy)
  if (policy.permission) assertPermission(policy.permission)
  return policy
}

export function createSecureIpcMain(base: Pick<IpcMain, 'handle'> = electronIpcMain): Pick<IpcMain, 'handle'> {
  return {
    handle(channel, listener) {
      base.handle(channel, async (event, ...args) => {
        const policy = await assertIpcSecurity(event, channel)
        if (policy.audit) writeAuditLog({ channel, module: policy.module, action: policy.action, args })
        try {
          const result = await listener(event, ...args)
          if (policy.audit) writeAuditLog({ channel, module: policy.module, action: policy.action, success: true })
          return result
        } catch (error) {
          writeAuditLog({ channel, module: policy.module, action: policy.action, success: false, error })
          throw error
        }
      })
    }
  }
}
