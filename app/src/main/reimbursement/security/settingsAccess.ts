// 通用 IPC 只开放当前界面使用的普通设置；凭据和服务端配置仅供主进程内部读取。
export const RENDERER_SETTING_KEYS = new Set([
  'unit_name', 'unit_code', 'unit_short',
  'reimbursement.print.reportPrinterName',
  'reimbursement.print.voucherPrinterName',
  'reimbursement.print.voucherOffsetX',
  'reimbursement.print.voucherOffsetY',
  'reimbursement.print.reportOffsetX',
  'reimbursement.print.reportOffsetY',
  'reimbursement.print.reportMargin',
  'reimbursement.print.reportScale',
  'reimbursement.print.reportSideMargin',
  'reimbursement.print.showA4Frame',
  'reimbursement.print.layoutProfiles',
  // 差旅四种单据的套打版面（纸张尺寸 + 偏移），一条 JSON
  'reimbursement.print.travel.layout',
  // 差旅单据用哪台打印机。加版面那次漏了这一条，于是「保存差旅打印机失败：
  // 该设置不允许通过通用接口访问」，而读取那一侧是静默失败，表现成每次都退回
  // 默认打印机。新增渲染层设置键时，tests/unit/rendererSettingsKeys.test.ts
  // 会扫一遍有没有漏登记。
  'reimbursement.print.travel.printer',
  // 本校实际在用哪几种差旅单据（JSON 数组）。多数学校只有登记单和报销单。
  'reimbursement.print.travel.forms',
])

export const READONLY_RENDERER_SETTING_KEYS = new Set([
  'unit_name',
  'unit_code',
  'unit_short'
])

export function assertRendererSettingKey(key: unknown): asserts key is string {
  if (typeof key !== 'string' || !RENDERER_SETTING_KEYS.has(key)) {
    throw new Error('该设置不允许通过通用接口访问')
  }
}

export function assertWritableRendererSettingKey(key: unknown): asserts key is string {
  assertRendererSettingKey(key)
  if (READONLY_RENDERER_SETTING_KEYS.has(key)) {
    throw new Error('单位基础信息受锁定规则保护，请通过「系统设置 → 单位设置」修改')
  }
}

export function assertRendererSettingKeys(keys: unknown): asserts keys is string[] {
  if (!Array.isArray(keys) || keys.length > RENDERER_SETTING_KEYS.size) {
    throw new Error('设置键列表无效')
  }
  keys.forEach(assertRendererSettingKey)
}
