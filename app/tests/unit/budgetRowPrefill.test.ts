import { describe, expect, it } from 'vitest'
import { BudgetRowBuilder, inheritableColumns } from '../../src/shared/budgetRowPrefill'

// 更新预算 · 新增人员预填回归。
// 取值优先级必须稳定：迁移继承 > 历史工资 > 身份证推导 > 人事信息 > 对照反查 > 计算 > 众数 > 固定值。
// 众数兜底有误填风险，因此「先到先得、绝不覆盖」是硬要求。

const COLUMNS = new Set([
  '姓名*', '证件号码*', '性别*', '出生日期*', '民族*', '学历*',
  '参加工作时间*', '岗位工资', '薪级工资', '基本工资*',
  '岗位工资级别*', '是否教师*', '在编类别*', '职务*', '变动类型*'
])

describe('新增行取值优先级', () => {
  it('先到先得：高优先级来源写入后，低优先级不得覆盖', () => {
    const builder = new BudgetRowBuilder(COLUMNS)
    builder.put('民族*', '回族', 'inherited')
    builder.put('民族*', '汉族', 'hr-info')
    expect(builder.toValues()['民族*']).toBe('回族')
    expect(builder.toSources()['民族*']).toBe('inherited')
  })

  it('空值不占位，后续来源仍可补上', () => {
    const builder = new BudgetRowBuilder(COLUMNS)
    builder.put('学历*', '', 'inherited')
    builder.put('学历*', '   ', 'hr-info')
    builder.put('学历*', '大学毕业', 'lookup')
    expect(builder.toValues()['学历*']).toBe('大学毕业')
    expect(builder.toSources()['学历*']).toBe('lookup')
  })

  it('表里没有的列一律忽略', () => {
    const builder = new BudgetRowBuilder(COLUMNS)
    builder.put('不存在的列', 'x', 'history')
    expect(builder.toValues()['不存在的列']).toBeUndefined()
  })

  it('数字 0 是有效值，NaN 不是', () => {
    const builder = new BudgetRowBuilder(COLUMNS)
    builder.put('岗位工资', 0, 'history')
    builder.put('薪级工资', Number.NaN, 'history')
    expect(builder.toValues()['岗位工资']).toBe(0)
    expect(builder.toValues()['薪级工资']).toBeUndefined()
  })

  it('众数只兜底空列，不覆盖已填值', () => {
    const builder = new BudgetRowBuilder(COLUMNS)
    builder.put('是否教师*', '否', 'inherited')
    builder.applyModeDefaults(new Map([['是否教师*', '是'], ['在编类别*', '正式在编']]))
    expect(builder.toValues()['是否教师*']).toBe('否')
    expect(builder.toValues()['在编类别*']).toBe('正式在编')
    expect(builder.toSources()['在编类别*']).toBe('mode-default')
  })

  it('★必须留空的列：任何来源都不填，众数也不填', () => {
    const columns = new Set(['在职教职工类型', '工资薪级*', '是否参加工伤保险*'])
    const builder = new BudgetRowBuilder(columns, ['在职教职工类型'])
    builder.put('在职教职工类型', '教师', 'inherited')
    builder.put('在职教职工类型', '教师', 'hr-info')
    builder.applyModeDefaults(new Map([['在职教职工类型', '教师'], ['工资薪级*', '16档']]))
    expect(builder.toValues()['在职教职工类型']).toBeUndefined()
    // 未列入留空的列照常兜底
    expect(builder.toValues()['工资薪级*']).toBe('16档')
  })

  it('留空的列不计入「仍缺必填项」，避免误报与误标红', () => {
    const columns = new Set(['在职教职工类型*', '姓名*'])
    const builder = new BudgetRowBuilder(columns, ['在职教职工类型*'])
    builder.put('姓名*', '张三', 'history')
    expect(builder.missingRequired()).toEqual([])
  })

  it('固定业务规则优先于后续所有推导（预算退休：工资薪级＝无）', () => {
    const columns = new Set(['工资薪级*', '是否参加工伤保险*'])
    const builder = new BudgetRowBuilder(columns)
    builder.putAll({ '工资薪级*': '无', '是否参加工伤保险*': '否' }, 'fixed')
    builder.put('工资薪级*', '16档', 'lookup')
    builder.applyModeDefaults(new Map([['是否参加工伤保险*', '是']]))
    expect(builder.toValues()['工资薪级*']).toBe('无')
    expect(builder.toValues()['是否参加工伤保险*']).toBe('否')
  })

  it('列出仍缺的必填项，供人工补全', () => {
    const builder = new BudgetRowBuilder(COLUMNS)
    builder.put('姓名*', '张三', 'history')
    builder.put('证件号码*', '320823196110010817', 'history')
    const missing = builder.missingRequired()
    expect(missing).toContain('职务*')
    expect(missing).toContain('在编类别*')
    expect(missing).not.toContain('姓名*')
    expect(missing).not.toContain('岗位工资') // 非必填不计入
  })
})

describe('跨表迁移的字段继承', () => {
  const targetColumns = new Set([
    '姓名*', '民族*', '学历*', '参加工作时间*', '进入本单位时间*', '人员身份*',
    '工资卡开户银行*', '岗位工资', '退休费', '变动类型*', '人员序号*', '核对情况'
  ])

  const sourceRow = {
    id: 7,
    '姓名*': '鲍俊峰',
    '民族*': '汉族',
    '学历*': '专科毕业',
    '参加工作时间*': '198109',
    '进入本单位时间*': '198109',
    '人员身份*': '事业',
    '工资卡开户银行*': '农商行',
    '岗位工资': 2669,
    '变动类型*': '信息调整',
    '人员序号*': '0041',
    '核对情况': '姓名匹配'
  }

  it('继承人事类字段', () => {
    const inherited = inheritableColumns(sourceRow, targetColumns)
    expect(inherited['民族*']).toBe('汉族')
    expect(inherited['学历*']).toBe('专科毕业')
    expect(inherited['进入本单位时间*']).toBe('198109')
    expect(inherited['人员身份*']).toBe('事业')
    expect(inherited['工资卡开户银行*']).toBe('农商行')
  })

  it('★金额类不继承：目标表金额必须按自己的映射重算', () => {
    const inherited = inheritableColumns(sourceRow, targetColumns)
    expect(inherited['岗位工资']).toBeUndefined()
  })

  it('★流程自有状态不继承：变动类型/序号/核对情况必须重置', () => {
    const inherited = inheritableColumns(sourceRow, targetColumns)
    expect(inherited['变动类型*']).toBeUndefined()
    expect(inherited['人员序号*']).toBeUndefined()
    expect(inherited['核对情况']).toBeUndefined()
    expect(inherited['id']).toBeUndefined()
  })

  it('目标表没有的列不继承', () => {
    const inherited = inheritableColumns({ ...sourceRow, '仅在职有的列': 'x' }, targetColumns)
    expect(inherited['仅在职有的列']).toBeUndefined()
  })

  it('含「工资/保险」字样但属于属性的列必须照常继承', () => {
    const columns = new Set([
      '工资卡开户银行*', '工资卡卡号*', '工资类别*', '岗位工资级别*', '工资薪级*',
      '是否参加养老保险*', '人员经费保障方式*', '是否工资统发*',
      '岗位工资', '住房补贴', '医疗保险', '应发工资小计'
    ])
    const row = {
      '工资卡开户银行*': '农商行', '工资卡卡号*': '62×××', '工资类别*': '事业',
      '岗位工资级别*': '九级', '工资薪级*': '16档', '是否参加养老保险*': '是',
      '人员经费保障方式*': '全额', '是否工资统发*': '是',
      '岗位工资': 2669, '住房补贴': 320, '医疗保险': 100, '应发工资小计': 4022
    }
    const inherited = inheritableColumns(row, columns)
    // 属性列：继承
    expect(inherited['工资卡开户银行*']).toBe('农商行')
    expect(inherited['工资卡卡号*']).toBe('62×××')
    expect(inherited['工资类别*']).toBe('事业')
    expect(inherited['岗位工资级别*']).toBe('九级')
    expect(inherited['工资薪级*']).toBe('16档')
    expect(inherited['是否参加养老保险*']).toBe('是')
    expect(inherited['人员经费保障方式*']).toBe('全额')
    expect(inherited['是否工资统发*']).toBe('是')
    // 金额列：不继承
    expect(inherited['岗位工资']).toBeUndefined()
    expect(inherited['住房补贴']).toBeUndefined()
    expect(inherited['医疗保险']).toBeUndefined()
    expect(inherited['应发工资小计']).toBeUndefined()
  })
})
