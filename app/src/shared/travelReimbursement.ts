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
  allowance_standard: number
  allowance_amount: number
  transport_fee: number
  hotel_fee: number
  meal_allowance: number
  city_transport_fee: number
  insurance_fee: number
  ticket_fee: number
  line_amount: number
  sort_order: number
}

export type TravelApplicationStatus =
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
  total_days: number
  total_amount: number
  remark?: string
  batch_no?: string
  approved_at?: string
  submitted_at?: string
  created_at: string
  updated_at: string
  lines: TravelTripLine[]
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
}

export interface TravelListQuery {
  status?: string
  month?: string
  school_code?: string
  keyword?: string
}
