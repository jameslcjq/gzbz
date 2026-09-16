// 通用 IPC 只开放当前界面使用的普通设置；凭据和服务端配置仅供主进程内部读取。
const readableKeys = new Set([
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
  // 差旅四种单据的套打版面（纸张尺寸 + 偏移），一条 JSON
  'reimbursement.print.travel.layout',
])

export function assertRendererSettingKey(key: unknown): asserts key is string {
  if (typeof key !== 'string' || !readableKeys.has(key)) {
    throw new Error('该设置不允许通过通用接口访问')
  }
}

export function assertRendererSettingKeys(keys: unknown): asserts keys is string[] {
  if (!Array.isArray(keys) || keys.length > readableKeys.size) {
    throw new Error('设置键列表无效')
  }
  keys.forEach(assertRendererSettingKey)
}
