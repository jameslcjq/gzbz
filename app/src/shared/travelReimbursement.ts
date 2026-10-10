// 报账业务 · 差旅审批集成的共享类型。
// 数据来源为差旅审批系统（travel-web）的集成接口，工资报账软件按令牌拉取已审批数据。

// 走授权中心中转：工资报账软件凭已有授权（license_key）拉取差旅数据，客户端不再配置任何令牌。
export interface TravelIntegrationStatus {
  // 授权中心地址（由 licenseService 解析，客户端不单独配置）
  centerUrl: string
  // 是否已保存有效授权 license_key
  licensed: boolean
}

export interface TravelTripLine {
  id: number
  application_id: number
  travel_date: string
  start_place: string
  end_place: string
  purpose: string
  days: number
  // 住宿晚数。登记表单里可以手改；没填时服务端按「出差天数 − 1」推算存下来
  // （当天来回不住宿，今天去明天回住一晚）。老数据没有这一列，读不到按同样规则兜底。
  hotel_nights?: number
  allowance_standard: number
  allowance_amount: number
  transport_fee: number
  hotel_fee: number
  meal_allowance: number
  city_transport_fee: number
  insurance_fee: number
  meeting_fee?: number
  ticket_fee: number
  line_amount: number
  sort_order: number
}

export type TravelApplicationStatus =
  | 'voided'
  | 'registered'
  | 'draft'
  | 'submitted'
  | 'approved'
  | 'returned'
  | 'reimbursed'
  | 'archived'

export interface TravelApplication {
  id: number
  application_no: string
  school_id: number | null
  school_code?: string
  school_name?: string
  unit_name: string
  applicant_name: string
  department?: string
  transport?: string
  status: TravelApplicationStatus
  /**
   * 出差人数，整单一个。伙食补助和市内交通补助按「日标准 × 天数 × 人数」算，
   * 住宿费、城市间交通费等实报实销，不乘人数。
   * 老登记没有这一列，读不到按 1 人兜底——和 hotel_nights 同一路子。
   */
  traveler_count?: number
  total_days: number
  total_amount: number
  remark?: string
  batch_no?: string
  approved_at?: string
  submitted_at?: string
  created_at: string
  updated_at: string
  lines: TravelTripLine[]
  /** 本机改过这条登记（不回写服务器）。打印、报账都以改后的为准。 */
  local_edited?: boolean
  local_edited_at?: string
  /** 本地整单作废，保留内容供核查。 */
  voided_at?: string
  /** 供本地核查用的接收时原件，不包含本地修改。 */
  registration_original?: TravelApplication
  /** 兼容旧结果字段；本地主本不再接受服务器后续变更。 */
  server_changed_since_edit?: boolean
}

// 每所学校的打印设置（标题、审批人、经手人、记账科目、说明等）。
export interface TravelSchoolSettings {
  unitName?: string
  approvalTitle?: string
  reimbursementTitle?: string
  defaultTransport?: string
  defaultAllowanceStandard?: string
  approverName?: string
  handlerName?: string
  reimbursementSubject?: string
  noteText?: string
  [key: string]: string | undefined
}

export interface TravelApplicationListResult {
  applications: TravelApplication[]
  settingsBySchool: Record<string, TravelSchoolSettings>
  /** server = 刚从服务器拉到；cache = 服务器连不上，用的是本机保存的副本。 */
  source?: 'server' | 'cache'
  /** source 为 cache 时：副本是什么时候拉的、为什么没连上。 */
  cachePulledAt?: string
  offlineReason?: string
}

export interface TravelListQuery {
  status?: string
  month?: string
  school_code?: string
  keyword?: string
}

// === 差旅执行报账 ===

// 差旅报账只能记这两个科目 —— 同一个城市、同一个财政局、同一套导入格式，
// 这是口径不是配置项。原先这份名单在主进程两处、渲染层一处各写了一遍，
// 改口径要同时改三处，漏一处就变成"界面选得出、后端存不进"。
// travel-web 那份（public/travel-subject-guard.js）是另一个部署单元，只能各留各的。
export const TRAVEL_REIMBURSEMENT_SUBJECTS = ['差旅费', '培训费'] as const
export type TravelReimbursementSubject = (typeof TRAVEL_REIMBURSEMENT_SUBJECTS)[number]

export function isTravelReimbursementSubject(value: unknown): value is TravelReimbursementSubject {
  const text = String(value ?? '').trim() as TravelReimbursementSubject
  return TRAVEL_REIMBURSEMENT_SUBJECTS.includes(text)
}

/** 记账科目选错时的统一提示，主进程和界面用同一句。 */
export const TRAVEL_SUBJECT_ERROR = '记账科目只能选择“差旅费”或“培训费”'

// 差旅系统是「登记+打印模式」，不记录报账状态。报账这件事只发生在本机的统一批次里
// （reimbursement_source_item + reimbursement_batch），差旅那边永远显示「已登记」。

/** 删除一条差旅登记后，服务端回报的摘要（用于提示与操作日志）。 */
export interface TravelApplicationDeleteResult {
  id: number
  application_no: string
  applicant_name: string
  unit_name: string
  total_amount: number
  deleted_at: string
}

// 缺银行信息的人：不把整批挡在外面，交回界面当场补录，存进「银行账号」表后重试。
export interface TravelMissingBankRow {
  payeeName: string
  payeeBank: string
  payeeAccount: string
  bankAccountId?: number
}

export interface TravelReimbursementDetailRow {
  seq: number
  id: number
  sourceType: string
  sourceId: number
  sourceNo: string
  invoiceNo: string
  payeeName: string
  reimbursementSubject: string
  amount: number
  summary: string
  remark: string
  payeeBank: string
  payeeAccount: string
  deptEcoClass: string
}

export interface TravelReimbursementPackage {
  batchNo: string
  date: string
  unitCode: string
  unitName: string
  unitShort: string
  count: number
  totalAmount: number
  detailRows: TravelReimbursementDetailRow[]
  importPath: string
  reportFingerprint: string
  needsBankInfo?: false
}

export interface TravelReimbursementBankGap {
  needsBankInfo: true
  missingBanks: TravelMissingBankRow[]
  batchNo: string
  date: string
}

// 生成报账表的两种结局：出表，或者"先把这几个人的银行信息补上"。
export type TravelReimbursementPreparation =
  | TravelReimbursementPackage
  | TravelReimbursementBankGap
