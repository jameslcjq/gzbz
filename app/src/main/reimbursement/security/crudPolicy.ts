export type CrudOperation = 'findAll' | 'search' | 'insert' | 'update' | 'delete'

export type CrudRepoPolicy = {
  operations: readonly CrudOperation[]
  sensitive?: boolean
  reason?: string
}

export const CRUD_REPO_POLICIES: Record<string, CrudRepoPolicy> = {
  invoice: {
    operations: ['findAll', 'search', 'insert', 'update', 'delete'],
    sensitive: true
  },
  bankAccount: {
    operations: ['findAll', 'search', 'insert', 'update', 'delete'],
    sensitive: true
  },
  accountSubject: {
    operations: ['findAll', 'search', 'insert', 'update', 'delete']
  },
  paymentVoucher: {
    operations: ['findAll', 'search', 'insert', 'update'],
    sensitive: true
  },
  voucherDetail: {
    operations: ['findAll', 'search', 'insert', 'update', 'delete'],
    sensitive: true
  },
  comparison: {
    operations: ['findAll', 'search', 'insert', 'update', 'delete']
  },
  integration: {
    operations: ['findAll', 'search', 'insert', 'update']
  },
  balance: {
    operations: ['findAll', 'search'],
    reason: '额度余额由业务服务计算，禁止通过通用 CRUD 写入'
  },
  integratedDirectPaymentEntry: {
    operations: ['findAll', 'search'],
    sensitive: true,
    reason: '一体化直接支付指标由同步服务维护，禁止通过通用 CRUD 写入'
  },
  integratedDirectPaymentNotice: {
    operations: ['findAll', 'search'],
    sensitive: true,
    reason: '一体化直接支付通知书由同步服务维护，禁止通过通用 CRUD 写入'
  },
  schoolRef: {
    operations: ['findAll', 'search'],
    reason: '学校对照表属于基础字典，禁止通过通用 CRUD 写入'
  }
}

export function normalizeRepoName(repoName: string): string {
  return String(repoName || '').trim()
}

export function assertCrudAllowed(repoName: string, operation: CrudOperation): CrudRepoPolicy {
  const normalized = normalizeRepoName(repoName)
  const policy = CRUD_REPO_POLICIES[normalized]
  if (!policy) throw new Error('Repo not allowed: ' + normalized)
  if (!policy.operations.includes(operation)) {
    throw new Error(policy.reason || `Repo operation not allowed: ${normalized}.${operation}`)
  }
  return policy
}
