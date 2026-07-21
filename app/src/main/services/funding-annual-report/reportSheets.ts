// 把 computeReport 的结果（computed）展开成「带标签的单元格行」，供落库与前端预览共用。
// 单元格清单移植自源项目 database.js 的 saveSheetData（综表 level=null 部分），保持字段/地址一致。
import type { FundingReportSheet } from '../../../shared/fundingReport'

type Computed = Record<string, Record<string, unknown>>

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? '').replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

export function buildReportSheets(computed: Computed): FundingReportSheet[] {
  const sheets: FundingReportSheet[] = []

  // ===== 人员情况表 =====
  const p = computed.人员情况表 || {}
  const personData: Array<[string, string]> = [
    ['J12', '年初在职教职工'], ['J13', '年初教学人员'], ['J14', '年末在职教职工'], ['J15', '年末教学人员'],
    ['J16', '年末编制外长期聘用人员'], ['J17', '年末离退休人员'],
    ['M12', '年末编制差'],
    ['J18', '年初学生数'], ['J19', '年初高中学生'], ['J20', '年初初中学生'], ['J21', '年初小学学生'],
    ['J22', '年初随班就读'], ['J23', '年初随班高中'], ['J24', '年初随班初中'], ['J25', '年初随班小学'],
    ['J26', '年初寄宿学生'], ['J27', '年初寄宿高中'], ['J28', '年初寄宿初中'], ['J29', '年初寄宿小学'],
    ['J30', '年末学生数'], ['J31', '年末高中学生'], ['J32', '年末初中学生'], ['J33', '年末小学学生'],
    ['J34', '年末随班就读'], ['J35', '年末随班高中'], ['J36', '年末随班初中'], ['J37', '年末随班小学'],
    ['J38', '年末寄宿学生'], ['J39', '年末寄宿高中'], ['J40', '年末寄宿初中'], ['J41', '年末寄宿小学'],
    ['J44', '年初学前一年在园儿童'], ['J45', '年末学前一年在园儿童'],
    ['J46', '年初托育幼儿'], ['J47', '年末托育幼儿']
  ]
  sheets.push({
    name: '人员情况表',
    rows: personData.map(([addr, label]) => ({ addr, label, value: num(p[addr]) }))
  })

  // ===== 收入情况表 =====
  const income = computed.收入情况表 || {}
  const incomeData: Array<[string, string]> = [
    ['J11', '收入合计'], ['J12', '一般公共预算安排的教育经费'], ['J13', '一般公共预算教育经费'],
    ['J14', '一般公共预算教育经费'], ['J26', '事业预算收入'], ['J27', '学费/保育教育费'],
    ['J36', '其他预算收入'], ['J41', '课后服务费收入'], ['J43', '民办学校中举办者投入'],
    ['J55', '其他收入-生均公用经费'], ['J56', '其他收入-随班就读经费'],
    ['J57', '其他收入-寄宿生公用经费'], ['J58', '其他收入-取暖经费']
  ]
  sheets.push({
    name: '收入情况表',
    rows: incomeData.map(([addr, label]) => ({ addr, label, value: num(income[addr]) }))
  })

  // ===== 支出情况表 =====
  const expKeys = [
    14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31,
    32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 45, 46,
    47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75,
    76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87,
    88, 89, 90, 91, 92, 93, 94, 95, 96, 97,
    98, 99, 100, 101, 102, 103, 104, 105, 106
  ]
  const expenseSheet = computed.支出情况表 || {}
  const expenseRows: FundingReportSheet['rows'] = []
  for (const row of expKeys) {
    const jVal = expenseSheet[`J${row}`]
    if (jVal != null) expenseRows.push({ addr: `J${row}`, label: `J${row}`, value: num(jVal) })
    const fVal = expenseSheet[`F${row}`]
    if (fVal != null) expenseRows.push({ addr: `F${row}`, label: `F${row}_总支出`, value: num(fVal) })
  }
  sheets.push({ name: '支出情况表', rows: expenseRows })

  // ===== 费用情况表 =====
  const fee = computed.费用情况表 || {}
  const feeData: Array<[string, string]> = [
    ['F12', '本年费用合计'], ['F13', '业务活动费用合计'], ['G13', '工资福利费用'],
    ['I13', '对个人和家庭补助'], ['K13', '补助中奖助学金'], ['L13', '商品和服务费用'],
    ['M13', '固定资产折旧'], ['F14', '单位管理费用合计'], ['G14', '外聘教职工工资福利'],
    ['I14', '离退休费'], ['J14', '单位管理费用-离退休费'], ['F16', '固定资产处置减少']
  ]
  sheets.push({
    name: '费用情况表',
    rows: feeData.map(([addr, label]) => ({ addr, label, value: num(fee[addr]) }))
  })

  // ===== 资产价值量情况表 =====
  const assetValue = computed.资产价值量情况表 || {}
  const assetValueRows: FundingReportSheet['rows'] = []
  for (let r = 12; r <= 36; r++) {
    for (const col of ['F', 'G', 'H', 'L', 'M']) {
      const key = `${col}${r}`
      const val = assetValue[key]
      if (val != null && num(val) !== 0) assetValueRows.push({ addr: key, label: key, value: num(val) })
    }
  }
  sheets.push({ name: '资产价值量情况表', rows: assetValueRows })

  // ===== 资产实物量情况表 =====
  const assetQty = computed.资产实物量情况表 || {}
  const assetQtyRows: FundingReportSheet['rows'] = []
  for (let r = 11; r <= 30; r++) {
    const val = assetQty[`J${r}`]
    if (val != null && num(val) !== 0) assetQtyRows.push({ addr: `J${r}`, label: `J${r}`, value: num(val) })
  }
  sheets.push({ name: '资产实物量情况表', rows: assetQtyRows })

  return sheets
}
