import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  bankSaveError,
  saveBankAccountRows,
  type BankAccountCrud,
  type BankAccountRow,
  type CrudResult
} from '../../src/renderer/src/reimbursement/modules/reimbursement/views/travelBankAccountSave'

const VIEW_DIR = 'src/renderer/src/reimbursement/modules/reimbursement/views'

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8')
}

// 行注释里会照抄这些标识符来解释为什么，扫描前先去掉，免得注释把断言喂饱了。
function codeLines(text: string): string[] {
  return text.split('\n').filter((line) => !line.trim().startsWith('//'))
}

describe('差旅单据打印的学校设置来源', () => {
  // 组件不拉数据，学校设置只能来自父页面。曾经有两个来源（自己拉的 / 父页面传的），
  // 两张学校表漏走了判断，于是从工具栏打印时「报销内容（按照会计科目分类）」是空白。
  // 「查看全部单据」抽屉删掉后，组件自带的那套列表也没了，来源只剩一个。
  const doc = codeLines(source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`))

  it('两张学校表用与 settingsFor 相同的来源', () => {
    expect(doc.join('\n')).toContain('renderSchoolForms(type, list, schoolSettingsSource())')
  })

  it('组件不再自己拉列表，学校设置只有父页面这一个来源', () => {
    const text = doc.join('\n')
    expect(text).toContain('return props.schoolSettings || {}')
    expect(text).not.toContain('settingsBySchool')
    expect(text).not.toContain('listTravelApplications')
  })

  it('父页面把自己那份学校设置传给了打印组件', () => {
    const list = source(`${VIEW_DIR}/TravelReimbursementList.vue`)
    expect(list).toContain(':school-settings="settingsBySchool"')
  })
})

describe('差旅系统不记录报账状态（登记+打印模式）', () => {
  // travel-web 的 setStatus / markIntegrationReimbursed 在 b76e9d6 就整体关掉了，
  // 桌面端却一度把 POST /reimbursed 恢复了：每次确认报账都 100% 回写失败，界面还提示
  // "将在刷新时继续自动回写"，而刷新时那条重试对每条本地已入批次的记录都再发一次，
  // 永远不会成功。报账事实只在本机批次里，不回写，也就没有"回写失败"这种半成品状态。
  const service = source('src/main/services/travel-reimbursement/travelReimbursementService.ts')
  const batch = source('src/main/reimbursement/services/travelBatchReimbursementService.ts')
  const api = source('src/main/ipc/travelReimbursementApi.ts')

  it('集成服务不往差旅系统回写报账状态', () => {
    expect(service).not.toContain('/reimbursed')
    expect(service).not.toContain('markTravelReimbursed')
  })

  it('确认报账不产生"回写失败"这种半成品状态', () => {
    expect(batch).not.toContain('syncWarnings')
    expect(batch).not.toContain('markTravelReimbursed')
  })

  it('没有 mark-reimbursed 频道，prepare/confirm 各走各的口', () => {
    expect(api).not.toContain('travel-reimb:mark-reimbursed')
    expect(api).toContain('travel-reimb:prepare-reimbursement')
    expect(api).toContain('travel-reimb:confirm-reimbursement')

    // 频道策略表要跟着一起清，别留一条指向不存在动作的审计记录。
    const policies = source('src/main/ipc/ipcChannelPolicies.ts')
    expect(policies).not.toContain('travel-reimb:mark-reimbursed')
    expect(policies).toContain('"travel-reimb:prepare-reimbursement"')
    expect(policies).toContain('"travel-reimb:confirm-reimbursement"')
  })

  it('渲染层直接调专用频道，不再借 markTravelReimbursed 复用', () => {
    const list = source(`${VIEW_DIR}/TravelReimbursementList.vue`)
    expect(list).not.toContain('markTravelReimbursed')
    expect(list).toContain('window.salaryApi.prepareTravelReimbursement(')
    expect(list).toContain('window.salaryApi.confirmTravelReimbursement(')
  })
})

describe('补录收款银行信息', () => {
  function makeCrud(overrides: Partial<BankAccountCrud> = {}) {
    const calls: Array<{ op: 'insert' | 'update'; id?: number; data: Record<string, unknown> }> = []
    let nextId = 100
    const crud: BankAccountCrud = {
      async insert(_repo, data): Promise<CrudResult> {
        calls.push({ op: 'insert', data })
        return { success: true, data: nextId++ }
      },
      async update(_repo, id, data): Promise<CrudResult> {
        calls.push({ op: 'update', id, data })
        return { success: true }
      },
      ...overrides
    }
    return { crud, calls }
  }

  const rows = (): BankAccountRow[] => [
    { payeeName: '张三', payeeBank: '农行沭阳支行', payeeAccount: ' 6228001 ' },
    { payeeName: '李四', payeeBank: '农行沭阳支行', payeeAccount: '6228002' },
    { payeeName: '王五', payeeBank: '农行沭阳支行', payeeAccount: '6228003', bankAccountId: 7 }
  ]

  it('没有记录的新增、已有记录的更新，账号两头的空格去掉', async () => {
    const { crud, calls } = makeCrud()
    const list = rows()
    await saveBankAccountRows(list, crud)
    expect(calls.map((one) => one.op)).toEqual(['insert', 'insert', 'update'])
    expect(calls[0].data.payee_account).toBe('6228001')
    expect(calls[2].id).toBe(7)
    expect(list[0].bankAccountId).toBe(100)
    expect(list[1].bankAccountId).toBe(101)
  })

  // 这是修过的那个 bug：中途失败时前面几条已经落库，如果 id 不回填，
  // 用户改完再点一次会把它们当新增再插一遍，唯一索引必然拦下，
  // 错误还指向一个明明已经存好的人 —— 人就被锁在对话框里出不去。
  it('中途失败后重试不会把已经存好的人再插一遍，能顺利走完', async () => {
    const list = rows()
    let failLiSi = true
    const { crud, calls } = makeCrud({
      async insert(_repo, data) {
        if (failLiSi && data.payee_name === '李四') {
          return { success: false, error: '数据库忙' }
        }
        calls.push({ op: 'insert', data })
        return { success: true, data: data.payee_name === '张三' ? 100 : 101 }
      }
    })

    await expect(saveBankAccountRows(list, crud)).rejects.toThrow('李四：数据库忙')
    expect(list[0].bankAccountId).toBe(100)

    failLiSi = false
    await expect(saveBankAccountRows(list, crud)).resolves.toBeUndefined()
    // 张三第一次是 insert，重试时已有 id，走的是 update。
    expect(calls.filter((one) => one.op === 'insert' && one.data.payee_name === '张三')).toHaveLength(1)
    expect(calls.filter((one) => one.op === 'update' && one.data.payee_name === '张三')).toHaveLength(1)
    expect(list[1].bankAccountId).toBe(101)
  })

  it('账号被别人占用时给出看得懂的话，而不是 SQLite 的英文', () => {
    const row: BankAccountRow = { payeeName: '张三', payeeBank: '农行', payeeAccount: '6228001' }
    const message = bankSaveError(row, 'UNIQUE constraint failed: bank_account.payee_account').message
    expect(message).toContain('6228001')
    expect(message).toContain('已被「银行账号」表里的另一条记录占用')
    expect(bankSaveError(row, '数据库忙').message).toBe('张三：数据库忙')
  })
})

describe('发票报账与差旅报账共用同一份出表实现', () => {
  // 这两条路的明细来源不同，但从明细行往后（凭证汇总、导入表、批次号、指纹）是同一件事。
  // 原先是两份逐字副本，并且已经在漂移：差旅那份的导入表没有表头底色和边框、
  // 批次号 union 的表比发票那份多一张、凭证兜底科目一个「未分类」一个「差旅费」。
  // 副本漂移意味着同一个业务动作在两条路上产出不同的东西。
  const invoiceSide = source('src/main/reimbursement/ipc/reimbursement.ts')
  const travelSide = source('src/main/reimbursement/services/travelBatchReimbursementService.ts')
  const shared = source('src/main/reimbursement/services/reimbursementPackage.ts')

  it('两条路都调共用的 buildReimbursementPackage，不再各拼各的', () => {
    expect(invoiceSide).toContain('buildReimbursementPackage({')
    expect(travelSide).toContain('buildReimbursementPackage({')
  })

  it('导入表表头、批次号、指纹、导入表写盘各只剩一份', () => {
    for (const side of [invoiceSide, travelSide]) {
      expect(side).not.toContain("'*单位代码',")
      expect(side).not.toContain('function nextBatchNo')
      expect(side).not.toContain('function reportFingerprint')
      expect(side).not.toContain('new ExcelJS.Workbook()')
    }
    expect(shared).toContain("'*单位代码',")
    expect(shared).toContain('export function nextBatchNo')
    expect(shared).toContain('export function reportFingerprint')
  })

  it('批次号要同时看三张表，漏一张就会发出重号批次', () => {
    expect(shared).toContain('SELECT batch_no FROM invoice')
    expect(shared).toContain('SELECT batch_no FROM reimbursement_batch')
    expect(shared).toContain('SELECT batch_no FROM reimbursement_source_item')
  })
})

describe('差旅记账科目白名单只有一份', () => {
  // 同一个城市、同一个财政局、同一套导入格式，这是口径不是配置项。
  // 原先主进程两处、渲染层一处各写了一遍，改口径漏一处就变成"界面选得出、后端存不进"。
  // travel-web 那份是另一个部署单元，只能各留各的。
  it('主进程和渲染层都从 shared 取，不各自写死', () => {
    for (const path of [
      'src/main/reimbursement/services/travelBatchReimbursementService.ts',
      'src/main/reimbursement/services/sourceReimbursementService.ts',
      `${VIEW_DIR}/TravelReimbursementList.vue`
    ]) {
      const text = source(path)
      expect(text, `${path} 不应再自己写死科目名单`).not.toMatch(/\[\s*'差旅费'\s*,\s*'培训费'\s*\]/)
      expect(text).toContain('travelReimbursement')
    }
    expect(source('src/shared/travelReimbursement.ts'))
      .toContain("export const TRAVEL_REIMBURSEMENT_SUBJECTS = ['差旅费', '培训费'] as const")
  })
})

describe('人民币大写只有一份实现', () => {
  // 两份大写算法迟早会分岔，而分岔的后果是同一笔钱在两张纸上写出不同的大写金额。
  it('学校样表和桌面端单据都用 travelFormPrimitives 那一份', () => {
    for (const path of [
      'src/shared/travelSchoolForms.ts',
      `${VIEW_DIR}/TravelReimbursementDocuments.vue`
    ]) {
      const text = source(path)
      expect(text, `${path} 不应再自己实现大写金额`).not.toContain('function rmbUpper')
      expect(text).toContain('travelFormPrimitives')
    }
  })

  it('金额显示格式没有被顺手合并 —— 两张纸的要求本来就不同', () => {
    // 学校样表两位小数；登记单/报销单整数不带小数位，对齐印刷好的格子。
    expect(source('src/shared/travelSchoolForms.ts')).toContain('num(value).toFixed(2)')
    expect(source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)).toContain('Number.isInteger(n) ? String(n)')
  })
})

describe('单据打印范围只认勾选', () => {
  // 四张单据是套打在印刷好的纸上的，误打整批直接废掉几十张空白单据。
  // 抽屉里那条拦截是后来专门加的，工具栏那条路没跟着改 —— 同一个按钮两种行为。
  it('没勾选就不打印，且规则在组件里，不靠嗅探 DOM 里有几个勾', () => {
    const docs = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)
    expect(docs).toContain('const list = props.rows || []')
    expect(docs).toContain('请先勾选需要打印的差旅登记')

    const list = source(`${VIEW_DIR}/TravelReimbursementList.vue`)
    expect(list).not.toContain('guardDocumentPrint')
    expect(list).not.toContain('is-checked')
    expect(list).toContain('const rowsForPrint = computed(() => selectedRows.value)')
  })

  it('「查看全部单据」抽屉已删除：主界面的筛选已经覆盖它', () => {
    const list = source(`${VIEW_DIR}/TravelReimbursementList.vue`)
    expect(list).not.toContain('查看全部单据')
    expect(list).not.toContain('el-drawer')
    // 主界面仍然能按未报账/已报账/全部筛选 —— 这是抽屉可以删掉的前提。
    expect(list).toContain('value="unreimbursed"')
    expect(list).toContain('value="reimbursed"')
    expect(list).toContain('value="all"')
  })
})

describe('出差登记单的套打口径', () => {
  // 单据是印刷好的：整页 visibility:hidden，只放行 .tv-v 包起来的值。
  // 所以「打什么」= 哪些内容被 v() 包着，「不打什么」= 留在 v() 外面（仍然占位，保证对格）。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('登记单与报销单的地点只打末一级', () => {
    // 录入值是空格分级的「江苏省 宿迁市 沭阳县 扎下镇」，格子很窄，只打「扎下镇」。
    expect(doc).toContain('v(esc(lastPlaceSegment(line.start_place)))')
    expect(doc).toContain('v(esc(lastPlaceSegment(line.end_place)))')
    // 报销单抬头的到达地点同样只取末级。
    expect(doc).toContain('lastPlaceSegment(lines[0].end_place)')
    // 不能再有裸取地点的写法。
    expect(doc).not.toMatch(/esc\((?:line|l)\.(?:start|end)_place\)/)
  })

  it('审批意见栏的日期不打，留空手填', () => {
    expect(doc).toContain('<span class="sp-approve-date"></span>')
    expect(doc).not.toContain('sp-approve-date">${v(')
  })

  it('最下方申请日期只打数字，年月日三个字留在 v() 外面', () => {
    // 年月日三个字留在 v()/vAt() 外面：不打印，但仍然占位，数字才落得准。
    // 位移参数是对纸调出来的，这里只关心「三个字没被包进值里」。
    expect(doc).toMatch(/申请日期：\$\{vAt\(applyParts[^}]*\}\s*年\s*\$\{vAt\(applyParts[^}]*\}\s*月\s*\$\{vAt\(applyParts[^}]*\}\s*日/)
    // 拼好的「2026年9月16日」整串打进去会和纸上印好的年月日重叠。
    expect(doc).not.toContain('function dateCn')
  })
})

describe('桌面端单据的打印字体', () => {
  it('登记单与报销单也用微软雅黑，字号不动', () => {
    const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)
    expect(doc).toContain('font-family: "Microsoft YaHei", "微软雅黑", "Microsoft YaHei UI", sans-serif;')
    expect(doc).not.toContain('"SimSun"')
    // 套打格子是印死的，字号一改就可能顶出格 —— 这几个尺寸不许跟着字体一起动。
    expect(doc).toContain('font-size: 22pt')
    expect(doc).toContain('font-size: 24pt')
  })
})

describe('已报账的差旅单可以补打，但不能再次报账', () => {
  // 原来列表用 :selectable 把已报账的行挡住了，于是筛出「已报账」后一条也勾不上，
  // 打印范围只认勾选 —— 结果就是已报账的单据根本没法补打。
  // 能不能报账应该由报账那一步把关，而不是靠禁止勾选顺带实现。
  const list = source(`${VIEW_DIR}/TravelReimbursementList.vue`)

  it('列表不再按状态禁止勾选', () => {
    expect(list).not.toContain(':selectable=')
  })

  it('勾选里掺了已报账的，「执行报账」不可点，并说明原因', () => {
    expect(list).toContain('const canReimburseSelection = computed(')
    expect(list).toContain(':disabled="!canReimburseSelection"')
    expect(list).toContain('可以补打单据，但不能再次报账')
  })

  it('主进程那一侧的重复报账防线还在，不是只靠界面', () => {
    const source_ = source('src/main/reimbursement/services/sourceReimbursementService.ts')
    expect(source_).toContain('已进入报账批次')
    // 分部唯一索引是最后一道：界面绕过去了，库也挡得住。
    const migration = source('src/main/reimbursement/db/migrations/033_reimbursement_source_items.sql')
    expect(migration).toContain('CREATE UNIQUE INDEX')
    expect(migration).toContain('WHERE cancelled = 0')
  })
})

describe('按学校启用哪几种单据', () => {
  // 多数学校只用出差登记单 + 差旅费报销单，两张学校表是另一部分学校才有的。
  // 默认只开这两张：工具栏只出这两个按钮，「全部打印」也只打这两张。本机一份设置。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('默认只启用登记单和报销单', () => {
    expect(doc).toContain("const DEFAULT_ENABLED_FORMS: SingleFormType[] = ['approval', 'reimbursement']")
  })

  it('工具栏按钮和「全部打印」都跟着启用集合走，不再写死四个', () => {
    expect(doc).toContain('v-for="type in activeForms"')
    expect(doc).toContain("const types = type === 'all' ? activeForms.value : [type]")
    // 写死四个按钮的老写法不该再出现。
    expect(doc).not.toContain(">学校报销单</el-button>")
    expect(doc).not.toContain(">财务支出审核监督表</el-button>")
  })

  it('按固定顺序输出，不跟着勾选先后跑', () => {
    expect(doc).toContain('ALL_PRINT_ORDER.filter((type) => enabledForms.value.includes(type))')
  })

  it('一张都不勾会退回默认，避免工具栏空掉没法自救', () => {
    expect(doc).toContain('至少要启用一种单据，已恢复为默认的两张')
    expect(doc).toContain('valid.length ? valid : [...DEFAULT_ENABLED_FORMS]')
  })

  it('设置键已登记进允许清单', () => {
    const access = source('src/main/reimbursement/security/settingsAccess.ts')
    expect(access).toContain("'reimbursement.print.travel.forms'")
  })
})

describe('A4 套打（激光打印机不用建自定义纸张）', () => {
  // 思路取自 stcw 的凭证打印：voucher-paper（页=单据尺寸）/ a4-top-left（页=A4，内容贴角）。
  // 单据宽 230mm 超过 A4 纵向的 210mm，所以纵向送纸时内容必须转 90° 才放得下 ——
  // 这正是「单据纵向放进打印机」的物理含义：短边先进。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('每张单据各自选纸张模式，默认仍是单据纸', () => {
    expect(doc).toContain("type FormPaper = 'sheet' | 'a4'")
    expect(doc).toContain("paper: 'sheet',")
    expect(doc).toContain('<el-option label="A4" value="a4" />')
  })

  it('A4 模式按 A4 纵向提交，不再用单据尺寸当纸张', () => {
    expect(doc).toContain("layout.paper === 'a4'")
    expect(doc).toContain('const A4_WIDTH_MM = 210')
    expect(doc).toContain('const A4_HEIGHT_MM = 297')
    expect(doc).toContain('`${A4_WIDTH_MM}mm ${A4_HEIGHT_MM}mm`')
  })

  it('A4 模式把内容转 90° 并右移一个单据高度推回页面内', () => {
    expect(doc).toContain("'--tv-rotate': activeLayout.value.paper === 'a4' ? '90deg' : '0deg'")
    expect(doc).toContain('`${activeLayout.value.height}mm`')
    // 旋转要排在缩放之前、平移之后，否则偏移量就不是纸面毫米了。
    expect(doc).toMatch(/translate\(var\(--tv-offset-x[\s\S]*?translateX\(var\(--tv-rotate-shift[\s\S]*?rotate\(var\(--tv-rotate[\s\S]*?scale\(var\(--tv-scale-x/)
  })

  it('A4 模式不再把 landscape 传给驱动，避免转回去', () => {
    expect(doc).toContain("landscape: layout.paper === 'a4' ? undefined : (layout.landscape || undefined)")
  })

  it('单据纸模式行为不变：不转、不位移', () => {
    // 默认值里 rotate 是 0deg、shift 是 0mm，transform 退化成原来的「平移+缩放」。
    expect(doc).toContain("'0deg'")
    expect(doc).toContain("'0mm'")
    expect(doc).toContain('var(--tv-rotate, 0deg)')
    expect(doc).toContain('var(--tv-rotate-shift, 0mm)')
  })
})

describe('差旅费报销单的三个天数列', () => {
  // 子表头 21 列里有三个「天数」：第 10 列住宿费、第 12 列伙食补助费、第 14 列市内交通费。
  // 原来只填了第 14 列（每日补助并入市内交通费时顺带放的），10 和 12 是空的 ——
  // 结果伙食补助费有金额没天数，看着像漏打。三列都要填。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('三个天数列都填：住宿取住宿晚数，伙食与市内交通取出差天数', () => {
    expect(doc).toContain('<td>${v(amt(stayDays))}</td><td>${v(amt(line.hotel_fee))}</td>')
    expect(doc).toContain('<td>${v(amt(line.days))}</td><td>${v(amt(line.meal_allowance))}</td>')
    expect(doc).toContain('<td>${v(amt(line.days))}</td><td>${v(amt(cityAmount))}</td>')
  })

  it('小计行的三个天数也跟着合计', () => {
    expect(doc).toContain('<td>${v(amt(totalStayDays))}</td><td>${v(amt(totalHotel))}</td>')
    expect(doc).toContain('<td>${v(amt(totalDays))}</td><td>${v(amt(totalMeal))}</td>')
    expect(doc).toContain('const totalStayDays = sum((l) => lodgingNights(l))')
  })

  it('住宿晚数以登记时填的为准，没有才按出差天数减一兜底', () => {
    expect(doc).toContain('const nights = Number(line.hotel_nights)')
    expect(doc).toContain('if (Number.isFinite(nights) && nights >= 0) return nights')
    expect(doc).toContain('return Math.max(numVal(line.days) - 1, 0)')
  })
})

describe('住宿晚数要能从登记表单一路传到打印', () => {
  // 表单里一直算得出也能手改，但服务端从来没存过这一列，于是桌面端打印时
  // 「住宿费·天数」永远是空的。链路：表单输入 → server 落库 → 集成接口 → 打印。
  it('共享类型里有 hotel_nights', () => {
    expect(source('src/shared/travelReimbursement.ts')).toContain('hotel_nights?: number')
  })

  it('travel-web 建了列、写了值，并且默认按出差天数减一推算', () => {
    const server = readFileSync(resolve(process.cwd(), '../travel-web/server.js'), 'utf8')
    expect(server).toContain("ensureColumn('travel_trip_lines', 'hotel_nights', 'REAL')")
    expect(server).toContain('line_amount, sort_order, hotel_nights')
    expect(server).toContain('defaultHotelNights(line)')
    expect(server).toContain('Math.max(days - 1, 0)')
  })

  it('登记表单里这一格可以手填', () => {
    const form = readFileSync(resolve(process.cwd(), '../travel-web/public/public-form.js'), 'utf8')
    expect(form).toContain('住宿晚数<input type="number"')
    expect(form).toContain('name="hotel_nights"')
    // 手改过就不再被自动推算覆盖。
    expect(form).toContain("const manualInputs = ['hotel_nights', 'meal_allowance', 'city_transport_fee']")
  })
})
