// 仅供开发版试打单据版式用的示例数据。
//
// 差旅数据来自 travel-web 的生产库，上面挂着十几所真实学校 —— 往那里塞测试登记会进到
// 真实学校的列表里，还可能被误报账。所以试版式用这里造的假数据，一条真实记录都不碰。
//
// 这个模块只在 `import.meta.env.DEV` 分支里动态 import，生产构建整段剔除，
// 打包出来的程序里不存在这段代码，也不存在那个按钮。
import type { TravelApplication, TravelSchoolSettings, TravelTripLine } from '../../../../../../shared/travelReimbursement'

const NAMES = ['张建国', '李秀兰', '王海涛', '陈玉梅', '刘志强', '赵雪松']
// 与真实录入格式一致：空格分级，打印时只取末级并去掉行政区划后缀。
const PLACES = [
  '江苏省 宿迁市 沭阳县 扎下镇',
  '江苏省 宿迁市 沭阳县 桑墟镇',
  '江苏省 南京市 鼓楼区',
  '江苏省 苏州市 姑苏区',
  '北京市',
  '江苏省 宿迁市 泗阳县',
  '山东省 济南市',
  '江苏省 徐州市 云龙区'
]
// 故意放一条很长的：真实登记里事由是老师自己填的自由文本，几条拼起来很容易
// 超过一格的宽度。示例数据全是短词的话，就测不出「换行把下面所有行顶下去」
// 这个问题——开发版打得好好的，装机版一上真数据就偏 5mm，就是这么漏掉的。
const PURPOSES = [
  '参加教材培训',
  '送报表',
  '参加县教育局组织的中小学教师教学能力提升专项培训并报送年度财务报表',
  '财务业务培训',
  '参加会议'
]

function pick<T>(list: T[], seed: number): T {
  return list[seed % list.length]
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * 造 8 条差旅登记。刻意安排成能把各条分支都走到：
 * - 同一个人有多条 → 差旅费报销单按人合并（6 行明细一张，超了自动再开一张）
 * - 既有当天来回（住宿晚数 0），也有跨天（住宿晚数 = 天数 − 1）
 * - 地点既有四级（省市县镇）也有直辖市和两级，检验末级截取
 * - 金额有整有零，检验大写按位对齐和金额格
 */
export function buildTravelSampleApplications(count = 8): {
  applications: TravelApplication[]
  settingsBySchool: Record<string, TravelSchoolSettings>
} {
  const applications: TravelApplication[] = []
  for (let i = 0; i < count; i++) {
    // 前 7 条全压在同一个人身上。报销单按「学校 + 出差人」一人一张：
    // 6 行明细正好塞满第一张，第 7 行溢出到第二张 —— 这样「满页 + 自动分单」才测得到。
    // 原来写的是 i % 2 在两个人之间交替，每人只有 3 条，这两条分支一条都走不到，
    // 而上面的注释却声称"正好塞满并溢出"。改成真的压在一个人身上。
    // （启用学校报销单时每页 4 行，同一份数据就是 4 + 3 两张，与学校表页页配对。）
    const name = i < 7 ? NAMES[0] : NAMES[1]
    const days = (i % 3) + 1
    const nights = Math.max(days - 1, 0)
    const day = String(10 + i).padStart(2, '0')
    const transport = round2(80 + i * 37.5)
    const hotel = round2(nights * 180)
    const meal = round2(days * 100)
    const city = round2(20 + i * 5)
    const allowance = round2(days * 80)
    const insurance = i % 2 === 0 ? 5 : 0
    const ticket = i % 3 === 0 ? 2.5 : 0
    const amount = round2(transport + hotel + meal + city + allowance + insurance + ticket)

    const line: TravelTripLine = {
      id: 1000 + i,
      application_id: 1000 + i,
      travel_date: `2026-09-${day}`,
      start_place: pick(PLACES, i),
      end_place: pick(PLACES, i + 3),
      purpose: pick(PURPOSES, i),
      days,
      hotel_nights: nights,
      allowance_standard: 80,
      allowance_amount: allowance,
      transport_fee: transport,
      hotel_fee: hotel,
      meal_allowance: meal,
      city_transport_fee: city,
      insurance_fee: insurance,
      ticket_fee: ticket,
      line_amount: amount,
      sort_order: 0
    }

    applications.push({
      id: 1000 + i,
      application_no: `CL2026SAMPLE${String(i + 1).padStart(4, '0')}`,
      school_id: 1,
      school_name: '示例学校',
      unit_name: '示例学校',
      applicant_name: name,
      department: '教务处',
      transport: '汽车',
      status: 'registered',
      total_days: days,
      total_amount: amount,
      remark: '',
      created_at: `2026-09-${day} 09:00:00`,
      updated_at: `2026-09-${day} 09:00:00`,
      lines: [line]
    })
  }

  return {
    applications,
    settingsBySchool: {
      '1': { unitName: '示例学校', reimbursementSubject: '差旅费' }
    }
  }
}
