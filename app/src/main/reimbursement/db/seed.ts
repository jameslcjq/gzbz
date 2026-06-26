import { getDb } from './client'
import { BANK_ACCOUNTS } from './seedData'
import { getWatchDir } from '../paths'

export function runSeed() {
  const db = getDb()
  const subjectCount = (db.prepare('SELECT COUNT(*) as c FROM account_subject').get() as any).c
  console.log(`[seed] account_subject count: ${subjectCount}`)
  if (subjectCount > 0) return

  const insertSubject = db.prepare(
    'INSERT INTO account_subject (name, sort_order, dept_eco_class, default_summary) VALUES (?, ?, ?, ?)'
  )
  const insertBank = db.prepare(
    `INSERT OR IGNORE INTO bank_account (payee_name, payee_bank, payee_account, created_at) VALUES (?, ?, ?, datetime('now'))`
  )

  const txn = db.transaction(() => {
    for (let i = 0; i < SUBJECTS.length; i++) {
      const [name, code] = SUBJECTS[i]
      insertSubject.run(name, i + 1, code, defaultSubjectSummary(name))
    }
    for (const [name, bank, account] of BANK_ACCOUNTS) {
      if (name && account) insertBank.run(name, bank, account)
    }
  })
  txn()

  const upsertSetting = db.prepare(
    `INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING`
  )
  upsertSetting.run('unit', JSON.stringify({
    unitFullName: '沭阳县扎下中心小学',
    unitImportCode: '019052',
    unitShort: '扎下中心小学',
  }))
  upsertSetting.run('watch_dir', getWatchDir())
  console.log(`Seeded ${SUBJECTS.length} subjects, ${BANK_ACCOUNTS.length} bank accounts`)
}

function defaultSubjectSummary(name: string): string {
  return `支付${String(name || '').trim()}`
}

const SUBJECTS: [string, string][] = [
  ['办公费', '30201'],
  ['印刷费', '30202'],
  ['手续费', '30204'],
  ['水费', '30205'],
  ['电费', '30206'],
  ['邮电费', '30207'],
  ['取暖费', '30208'],
  ['物业管理费', '30209'],
  ['差旅费', '30211'],
  ['因公出国（境）费用', '30212'],
  ['维修（护）费', '30213'],
  ['租赁费', '30214'],
  ['会议费', '30215'],
  ['培训费', '30216'],
  ['公务接待费', '30217'],
  ['专用材料费', '30218'],
  ['被装购置费', '30224'],
  ['专用燃料费', '30225'],
  ['劳务费', '30226'],
  ['委托业务费', '30227'],
  ['工会经费', '30228'],
  ['福利费', '30229'],
  ['公务用车运行维护费', '30231'],
  ['其他交通费用', '30239'],
  ['税金及附加费用', '30240'],
  ['其他商品和服务支出', '30299'],
  ['办公设备购置', '31002'],
  ['班主任费', '30107'],
  ['绩效工资', '30107'],
]
