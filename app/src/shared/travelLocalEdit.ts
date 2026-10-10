// 差旅登记的本地修改：申请人扫码提交后自己改不了，填错了在本机改，不回写服务器。
//
// 计算口径与 travel-web 的 normalizeLine / validateApplicationPayload 逐条一致，
// 改过的登记和服务器上的登记在打印、报账里必须是同一套算法，否则金额对不上。
import type { TravelApplication, TravelTripLine } from './travelReimbursement'

/** 一张登记最多几条明细，与 travel-web 的 MAX_TRIP_LINES 一致。 */
export const TRAVEL_EDIT_MAX_LINES = 50

/** 可以在本机修改的明细字段。每日补助标准沿用原登记，不在这里改。 */
export interface TravelEditLineInput {
  travel_date: string
  start_place: string
  end_place: string
  purpose: string
  days: number
  hotel_nights?: number | null
  allowance_standard?: number
  transport_fee?: number
  hotel_fee?: number
  meal_allowance?: number
  city_transport_fee?: number
  insurance_fee?: number
  ticket_fee?: number
  meeting_fee?: number
}

/** 可以在本机修改的表头字段 + 全部明细。 */
export interface TravelEditInput {
  applicant_name: string
  department?: string
  transport?: string
  traveler_count?: number
  remark?: string
  lines: TravelEditLineInput[]
}

/** 存进 travel_application_edit.edited_json 的内容：已按服务器口径算好金额。 */
export interface TravelEditedContent {
  applicant_name: string
  department: string
  transport: string
  traveler_count: number
  remark: string
  total_days: number
  total_amount: number
  lines: TravelTripLine[]
}

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function num(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function money(value: unknown): number {
  return Math.round(num(value) * 100) / 100
}

/**
 * 本地修改的 sync_uid 由服务器登记 ID 固定算出。
 *
 * 两台机器改同一条登记时得到的是同一个 sync_uid：同步把它当成同一条记录的两次修改，
 * 进冲突列表由人选；若各自随机生成，两行会撞 server_id 唯一索引，整包回滚。
 * 前 20 位是 "traveledit" 的十六进制，后 12 位是登记 ID，凑成与随机 sync_uid 同长的 32 位。
 */
export function travelEditSyncUid(serverId: number): string {
  const id = Number(serverId)
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('差旅登记编号无效')
  return '74726176656c65646974' + id.toString(16).padStart(12, '0')
}

/** 住宿晚数：填了就用，没填按「出差天数 − 1」（当天来回不住宿），与服务端 defaultHotelNights 一致。 */
function hotelNightsOf(line: TravelEditLineInput, days: number): number {
  const raw = line.hotel_nights
  if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    const value = Number(raw)
    if (Number.isFinite(value) && value >= 0) return value
  }
  return Math.max(days - 1, 0)
}

/**
 * 把界面送来的修改整理成可存储、可打印、可报账的内容；不合法直接抛错，错误文字与服务端同一口径。
 * @param input 界面上改后的表头与明细
 * @param base 被修改的那条登记（服务器版本或上一次本地修改后的版本），用来带出原明细 ID 与补助标准
 */
export function normalizeTravelEdit(input: TravelEditInput, base: TravelApplication): TravelEditedContent {
  const applicant = text(input.applicant_name)
  if (!applicant) throw new Error('缺少出差人')
  const rawLines = Array.isArray(input.lines) ? input.lines : []
  if (!rawLines.length) throw new Error('至少填写一条出差明细')
  if (rawLines.length > TRAVEL_EDIT_MAX_LINES) throw new Error(`出差明细不能超过${TRAVEL_EDIT_MAX_LINES}条`)

  const baseLines = Array.isArray(base.lines) ? base.lines : []
  const lines: TravelTripLine[] = rawLines.map((line, index) => {
    const prefix = `第${index + 1}条明细`
    const days = Math.max(0, num(line.days))
    const travelDate = text(line.travel_date)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(travelDate)) throw new Error(`${prefix}出差日期格式应为 年-月-日`)
    if (!text(line.start_place)) throw new Error(`${prefix}缺少起点`)
    if (!text(line.end_place)) throw new Error(`${prefix}缺少讫点`)
    if (!text(line.purpose)) throw new Error(`${prefix}缺少事由`)
    if (days <= 0) throw new Error(`${prefix}天数必须大于0`)
    const fees = {
      transport_fee: money(line.transport_fee),
      hotel_fee: money(line.hotel_fee),
      meal_allowance: money(line.meal_allowance),
      city_transport_fee: money(line.city_transport_fee),
      insurance_fee: money(line.insurance_fee),
      ticket_fee: money(line.ticket_fee),
      meeting_fee: money(line.meeting_fee)
    }
    for (const [key, value] of Object.entries(fees)) {
      if (value < 0) throw new Error(`${prefix}金额不能为负数（${key}）`)
    }
    const standard = num(line.allowance_standard ?? baseLines[index]?.allowance_standard ?? 0)
    const allowanceAmount = money(days * standard)
    const lineAmount = money(
      allowanceAmount + fees.transport_fee + fees.hotel_fee + fees.meal_allowance +
        fees.city_transport_fee + fees.insurance_fee + fees.ticket_fee + fees.meeting_fee
    )
    return {
      id: Number(baseLines[index]?.id ?? 0),
      application_id: Number(base.id),
      travel_date: travelDate,
      start_place: text(line.start_place),
      end_place: text(line.end_place),
      purpose: text(line.purpose),
      days,
      hotel_nights: hotelNightsOf(line, days),
      allowance_standard: standard,
      allowance_amount: allowanceAmount,
      ...fees,
      line_amount: lineAmount,
      sort_order: index + 1
    }
  })

  return {
    applicant_name: applicant,
    department: text(input.department),
    transport: text(input.transport),
    traveler_count: Math.max(1, Math.round(num(input.traveler_count)) || 1),
    remark: text(input.remark),
    total_days: money(lines.reduce((sum, line) => sum + line.days, 0)),
    total_amount: money(lines.reduce((sum, line) => sum + line.line_amount, 0)),
    lines
  }
}

/** 本地修改的元信息，存储时随修改内容一起保存。 */
export interface TravelEditRecord {
  serverId: number
  edited: TravelEditedContent
  baseServerUpdatedAt: string | null
  editedAt: string
}

/**
 * 把本地修改叠到接收时的填报原件上。网页后续修改不参与本地业务。
 */
export function applyTravelEdit(app: TravelApplication, edit: TravelEditRecord | undefined): TravelApplication {
  if (!edit) return app
  return {
    ...app,
    ...edit.edited,
    lines: edit.edited.lines.map((line) => ({ ...line, application_id: Number(app.id) })),
    local_edited: true,
    local_edited_at: edit.editedAt,
    server_changed_since_edit: false
  }
}

/** 列表的月份、关键字筛选在合并本地修改之后做：按服务器上的旧值筛，改过的登记会筛错。 */
export function matchesTravelQuery(app: TravelApplication, query: { month?: string; keyword?: string }): boolean {
  const month = text(query.month)
  if (month && !(app.lines || []).some((line) => text(line.travel_date).startsWith(month))) return false
  const keyword = text(query.keyword)
  if (keyword) {
    const haystack = [
      app.application_no, app.applicant_name, app.unit_name, app.department,
      ...(app.lines || []).flatMap((line) => [line.start_place, line.end_place, line.purpose])
    ].map(text).join('\n')
    if (!haystack.includes(keyword)) return false
  }
  return true
}

/**
 * 同步冲突界面里，把一条差旅本地修改说成人话：原样显示 edited_json 是一大串 JSON，
 * 财务看不出两边各改成了什么，也就没法选保留哪边。
 */
export function summarizeTravelEditForConflict(values: Record<string, unknown>): string {
  const no = text(values.application_no) || `登记 ${text(values.server_id)}`
  if (values.voided_at) return `${no}：已作废（填报内容保留，可展开核对）`
  const raw = values.edited_json
  if (raw === null || raw === undefined || text(raw) === '') return `${no}：填报原件（可展开核对全部内容）`
  try {
    const edited = JSON.parse(String(raw)) as Partial<TravelEditedContent>
    const amount = money(edited.total_amount).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const lines = Array.isArray(edited.lines) ? edited.lines.length : 0
    return `${no}：出差人 ${text(edited.applicant_name) || '（空）'}，合计 ¥${amount}，${lines} 条行程` +
      (text(values.edited_at) ? `（修改于 ${travelDisplayTime(values.edited_at)}）` : '')
  } catch {
    return `${no}：修改内容无法解析`
  }
}

function travelDisplayTime(value: unknown): string {
  const source = text(value)
  if (!source) return '—'
  const date = new Date(source)
  return Number.isNaN(date.getTime()) ? source : date.toLocaleString('zh-CN', { hour12: false })
}

const travelFieldLabels: Record<string, string> = {
  application_no: '登记单号', unit_name: '单位', school_name: '学校', school_code: '学校编码',
  applicant_name: '出差人', department: '部门', transport: '交通工具', traveler_count: '出差人数',
  total_days: '总天数', total_amount: '总金额', remark: '备注', created_at: '填报时间', updated_at: '填报更新时间',
  travel_date: '出差日期', start_place: '出发地', end_place: '目的地', purpose: '事由', days: '天数',
  hotel_nights: '住宿晚数', allowance_standard: '每日补助标准', allowance_amount: '每日补助金额',
  transport_fee: '城市间交通费', hotel_fee: '住宿费', meal_allowance: '伙食补助费', city_transport_fee: '市内交通费',
  insurance_fee: '交通保险费', ticket_fee: '订（退）票费', meeting_fee: '会务费', line_amount: '行程合计'
}

/** 冲突逐项对照：展示完整原件加本地修改后的内容，不按金额或行程条数裁剪。 */
function travelConflictFields(values: Record<string, unknown>): Map<string, { label: string; value: string }> {
  const fields = new Map<string, { label: string; value: string }>()
  const put = (key: string, label: string, value: unknown): void => {
    fields.set(key, { label, value: value === undefined || value === null || value === '' ? '—' : String(value) })
  }
  if (!Object.keys(values).length) { put('state', '记录状态', '无此记录'); return fields }
  put('state', '记录状态', values.voided_at ? '已作废' : values.edited_json ? '本地已修改' : '填报原件')
  put('edited_at', '本地修改时间', travelDisplayTime(values.edited_at))
  put('voided_at', '作废时间', travelDisplayTime(values.voided_at))
  try {
    const original = values.registration_json ? JSON.parse(String(values.registration_json)) : {}
    const edited = values.edited_json ? JSON.parse(String(values.edited_json)) : {}
    const app = { ...original, ...edited, application_no: values.application_no || original.application_no }
    for (const [key, value] of Object.entries(app)) {
      if (['id', 'school_id', 'status', 'lines', 'batch_no'].includes(key)) continue
      put(key, travelFieldLabels[key] || key, value)
    }
    if (!values.registration_json) put('original_missing', '填报原件', '旧记录未包含原件，需要接收原件后核对')
    for (const [i, line] of (Array.isArray(app.lines) ? app.lines : []).entries()) {
      for (const [key, value] of Object.entries(line)) {
        if (['id', 'application_id', 'sort_order'].includes(key)) continue
        put(`line.${i}.${key}`, `行程 ${i + 1} · ${travelFieldLabels[key] || key}`, value)
      }
    }
  } catch {
    put('invalid', '填报内容', '无法解析，请勿在未核实内容时选择版本')
  }
  return fields
}

export function compareTravelConflictValues(local: Record<string, unknown>, peer: Record<string, unknown>): Array<{
  key: string; label: string; local: string; peer: string; different: boolean
}> {
  const left = travelConflictFields(local), right = travelConflictFields(peer)
  return [...new Set([...left.keys(), ...right.keys()])].map(key => {
    const a = left.get(key), b = right.get(key)
    const localValue = a?.value ?? '—', peerValue = b?.value ?? '—'
    return { key, label: a?.label || b!.label, local: localValue, peer: peerValue, different: localValue !== peerValue }
  })
}
