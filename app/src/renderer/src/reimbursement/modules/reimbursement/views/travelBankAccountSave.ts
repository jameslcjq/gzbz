// 差旅报账「补录收款银行信息」的保存循环。
// 从 TravelReimbursementList.vue 里抽出来，是为了能真跑一遍"中途失败后重试"这条路径 ——
// 它正是修过的那个 bug：前面几条已经落库但 id 没回填，用户改完再点一次，
// 这几条又被当成新增插一遍，而 bank_account.payee_account 是唯一索引，
// 第二次必然失败，错误还指向一个明明已经存好的人，人就被锁在对话框里出不去。

export type BankAccountRow = {
  payeeName: string
  payeeBank: string
  payeeAccount: string
  bankAccountId?: number
}

export type CrudResult = { success: boolean; data?: unknown; error?: string }

export type BankAccountCrud = {
  insert(repoName: string, data: Record<string, unknown>): Promise<CrudResult>
  update(repoName: string, id: number, data: Record<string, unknown>): Promise<CrudResult>
}

// bank_account.payee_account 是唯一索引，账号被别人占用时 SQLite 抛的是一句英文，
// 直接贴给经办人看不懂，这里翻成"账号已被另一条记录占用"。
export function bankSaveError(row: BankAccountRow, error?: string): Error {
  const text = String(error || '保存失败')
  if (/UNIQUE/i.test(text) && /payee_account/i.test(text)) {
    return new Error(
      `${row.payeeName}：账号 ${row.payeeAccount.trim()} 已被「银行账号」表里的另一条记录占用，请核对账号`
    )
  }
  return new Error(`${row.payeeName}：${text}`)
}

/**
 * 逐条落库，失败即抛。已有记录只是缺字段就更新，没有记录才新增，避免同名重复行。
 * 关键点是新增成功后把 id 回填到行上：这样任何一次重试都走 update，整体幂等。
 */
export async function saveBankAccountRows(
  rows: BankAccountRow[],
  crud: BankAccountCrud,
  now: () => string = () => new Date().toISOString()
): Promise<void> {
  for (const row of rows) {
    const payload = {
      payee_name: row.payeeName,
      payee_bank: row.payeeBank.trim(),
      payee_account: row.payeeAccount.trim()
    }
    if (row.bankAccountId) {
      const res = await crud.update('bankAccount', row.bankAccountId, {...payload,reason:'差旅报账核对银行资料'})
      if (!res.success) throw bankSaveError(row, res.error)
      continue
    }
    const res = await crud.insert('bankAccount', { ...payload, created_at: now() })
    if (!res.success) throw bankSaveError(row, res.error)
    row.bankAccountId = Number(res.data) || undefined
  }
}
