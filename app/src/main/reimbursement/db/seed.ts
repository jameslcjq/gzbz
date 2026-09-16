import { getDb } from './client'
import { getWatchDir } from '../paths'

export function runSeed() {
  const db = getDb()
  const subjectCount = (db.prepare('SELECT COUNT(*) as c FROM account_subject').get() as any).c
  console.log(`[seed] account_subject count: ${subjectCount}`)
  if (subjectCount > 0) return

  const insertSubject = db.prepare(
    'INSERT INTO account_subject (name, sort_order, dept_eco_class, default_summary) VALUES (?, ?, ?, ?)'
  )
  const txn = db.transaction(() => {
    for (let i = 0; i < SUBJECTS.length; i++) {
      const [name, code] = SUBJECTS[i]
      insertSubject.run(name, i + 1, code, defaultSubjectSummary(name))
    }
  })
  txn()

  const upsertSetting = db.prepare(
    `INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING`
  )
  // 这里原来把「沭阳县扎下中心小学 / 019052」种进单位设置。新装的机器会带着别人的
  // 单位代码起步，而且因为有值，生成报账表时「未设置单位代码」的拦截根本不会触发，
  // 导入表会安安静静地报到别人单位名下。单位信息只能由用户在「单位设置」里填，
  // 不种任何默认值：没填就让它明确报错。
  upsertSetting.run('watch_dir', getWatchDir())
  console.log(`Seeded ${SUBJECTS.length} subjects`)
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
