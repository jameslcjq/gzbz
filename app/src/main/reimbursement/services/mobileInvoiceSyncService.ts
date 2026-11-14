import { flushPayeeOperations, parsePayeeRows, receivePayees, insertPayee } from './payeeDirectoryService'
import { validateRegistration } from '../../../shared/invoiceRegistration'
import { flushInvoiceCollaborationOutbox, queueInvoiceImportReceipt, listInvoiceCollaborationRequests, previewInvoiceCollaborationRetry, rebaseInvoiceCollaborationRequest } from './invoiceCollaborationOutbox'
import { getCurrentAuthSession } from '../../core/auth/authService'
import { resolveCollaborationCapture } from './invoiceCollaborationCapture'
import { assertDevelopmentExternalAction, isIsolatedDevelopment } from '../../config/developmentIsolation'
import { remoteSyncToken } from './mobileSyncSecrets'
import fs from 'node:fs'
import path from 'node:path'
import { getDb, runInTransaction } from '../db/client'
import { repos } from '../repositories'
import { getInvoiceArchiveDir } from '../paths'
import { getSetting } from './settingsService'
import { extractMobileProxyPayeeName, resolveMobileVendorPayeeName } from './mobileInvoicePayee'
import { splitBankAccount } from '../../../shared/invoiceRules'

const DEFAULT_SERVER_URL = 'https://jyj.yunbg.vip'

const DEFAULT_TENANT_ID = 'unt_demo'
const LOCAL_SERVER_HOSTS = new Set(['127.0.0.1', 'localhost', '::1'])

type MobileSyncConfig = {
  serverUrl: string
  desktopToken: string
  tenantId: string
  tenantName: string
  tenantCode: string
}

type ImportOptions = {
  captureId: string
  payeeType?: 'vendor' | 'advance'
  advancePayeeName?: string
  payeeBank?: string
  payeeAccount?: string
}

export type MobileAccountInput = {
  id?: string
  username: string
  displayName?: string
  password?: string
}

type DownloadedAttachment = {
  id: string
  fileName: string
  mimeType: string
  fileSize: number
  localPath?: string
  error?: string
}

function cleanBaseUrl(value: string): string {
  return String(value || '').trim().replace(/\/+$/, '')
}

function isLocalServerUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return LOCAL_SERVER_HOSTS.has(parsed.hostname.toLowerCase())
  } catch {
    return false
  }
}

function tenantIdFromUnitCode(unitCode: string): string {
  const code = String(unitCode || '').trim().replace(/[^0-9A-Za-z_-]/g, '').slice(0, 48)
  return code ? `unt_${code}` : DEFAULT_TENANT_ID
}

function getConfig(): MobileSyncConfig {
  assertDevelopmentExternalAction('手机远程收发')
  const tenantCode = getSetting('unit_code') || getSetting('mobile.sync.tenantCode') || ''
  const explicitTenantId = getSetting('mobile.sync.tenantId') || process.env.FPGL_DESKTOP_TENANT_ID || ''
  return {
    serverUrl: cleanBaseUrl(getSetting('mobile.sync.serverUrl') || process.env.FPGL_SYNC_SERVER_URL || DEFAULT_SERVER_URL),
    desktopToken: remoteSyncToken(),
    tenantId: explicitTenantId || tenantIdFromUnitCode(tenantCode),
    tenantName: getSetting('unit_name') || getSetting('mobile.sync.tenantName') || '',
    tenantCode,
  }
}

function resolveRemoteServerUrl(config: MobileSyncConfig, configured = ''): string {
  return cleanBaseUrl(configured || (isLocalServerUrl(config.serverUrl) ? DEFAULT_SERVER_URL : config.serverUrl) || DEFAULT_SERVER_URL)
}

function getCaptureConfig(): MobileSyncConfig {
  const config = getConfig()
  const configured = cleanBaseUrl(
    getSetting('mobile.sync.captureServerUrl') ||
      process.env.FPGL_CAPTURE_SERVER_URL ||
      getSetting('mobile.sync.accountServerUrl') ||
      process.env.FPGL_ACCOUNT_SERVER_URL ||
      ''
  )
  return { ...config, serverUrl: resolveRemoteServerUrl(config, configured) }
}

function getAccountConfig(): MobileSyncConfig {
  const config = getConfig()
  const configured = cleanBaseUrl(getSetting('mobile.sync.accountServerUrl') || process.env.FPGL_ACCOUNT_SERVER_URL || '')
  return { ...config, serverUrl: resolveRemoteServerUrl(config, configured) }
}

function mobileSyncHeaders(config: MobileSyncConfig, json = false): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.desktopToken}`,
    'x-tenant-id': config.tenantId,
  }
  if (config.tenantName) headers['x-tenant-name'] = encodeURIComponent(config.tenantName)
  if (config.tenantCode) headers['x-tenant-code'] = config.tenantCode
  if (json) headers['content-type'] = 'application/json'
  return headers
}

async function readJsonResponse(res: Response, fallback: string): Promise<any> {
  const body: any = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.message || body.error || `${fallback}：${res.status}`)
  return body
}

function sameUnitName(left: any, right: any): boolean {
  const a = text(left).replace(/\s+/g, '')
  const b = text(right).replace(/\s+/g, '')
  return Boolean(a && b && a === b)
}

function shouldPullLegacyTenant(config: MobileSyncConfig): boolean {
  if (config.tenantId === DEFAULT_TENANT_ID) return false
  if (getSetting('mobile.sync.tenantId') || process.env.FPGL_DESKTOP_TENANT_ID) return false
  return Boolean(config.tenantName)
}

function belongsToCurrentTenant(item: any, config: MobileSyncConfig): boolean {
  return sameUnitName(item?.buyer_name, config.tenantName)
}

const PULL_PAGE_SIZE = 200

async function fetchMobileCaptureItems(
  config: MobileSyncConfig,
  options: { status?: string; offset?: number } = {}
): Promise<any[]> {
  if (!config.serverUrl) throw new Error('未配置手机同步服务地址')
  const url = new URL('/api/fpgl/desktop/invoice-captures/pull', config.serverUrl)
  url.searchParams.set('status', options.status || 'pending,buyer_mismatch')
  url.searchParams.set('limit', String(PULL_PAGE_SIZE))
  url.searchParams.set('workflow', '1')
  url.searchParams.set('registration', '1')
  if (options.offset && options.offset > 0) url.searchParams.set('offset', String(options.offset))
  const res = await fetch(url, {
    headers: mobileSyncHeaders(config),
  })
  const body = await readJsonResponse(res, '手机同步失败')
  return Array.isArray(body.items) ? body.items : []
}

function parseJson(text: any): any {
  if (!text) return null
  if (typeof text === 'object') return text
  try { return JSON.parse(String(text)) } catch { return null }
}

function num(value: any): number | undefined {
  if (value === undefined || value === null || value === '') return undefined
  const n = Number(String(value).replace(/[,\s]/g, ''))
  return Number.isFinite(n) ? n : undefined
}

function text(value: any, fallback = ''): string {
  return value === undefined || value === null ? fallback : String(value).trim()
}

function safeNameSeg(value: any, maxLen = 30): string {
  const raw = text(value)
  if (!raw) return ''
  return raw.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/\s+/g, '_').slice(0, maxLen)
}

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
}

function uniquePath(dir: string, fileName: string): string {
  ensureDir(dir)
  const ext = path.extname(fileName)
  const stem = fileName.slice(0, fileName.length - ext.length)
  let candidate = path.join(dir, fileName)
  let index = 2
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${stem}_v${index}${ext}`)
    index += 1
  }
  return candidate
}

function attachmentExt(attachment: any): string {
  const ext = path.extname(text(attachment?.file_name)).toLowerCase()
  if (ext) return ext
  const mime = text(attachment?.mime_type).toLowerCase()
  if (mime.includes('jpeg') || mime.includes('jpg')) return '.jpg'
  if (mime.includes('png')) return '.png'
  if (mime.includes('webp')) return '.webp'
  if (mime.includes('bmp')) return '.bmp'
  if (mime.includes('pdf')) return '.pdf'
  return '.bin'
}

function mimeFromExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.png') return 'image/png'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.bmp') return 'image/bmp'
  if (ext === '.pdf') return 'application/pdf'
  if (ext === '.ofd') return 'application/octet-stream'
  return 'application/octet-stream'
}

function attachmentListFromCapture(capture: any): any[] {
  const parsed = parseJson(capture?.attachments_json)
  return Array.isArray(parsed) ? parsed : []
}

function findDeepValue(source: any, keys: string[]): any {
  if (!source || typeof source !== 'object') return null
  const queue = [source]
  const lowered = new Set(keys.map((key) => key.toLowerCase()))
  while (queue.length) {
    const current = queue.shift()
    if (!current || typeof current !== 'object') continue
    for (const [key, value] of Object.entries(current)) {
      if (lowered.has(key.toLowerCase()) && value !== undefined && value !== null && value !== '') return value
      if (value && typeof value === 'object') queue.push(value)
    }
  }
  return null
}

function itemListToRemark(verifyResult: any, fallback = ''): string {
  const items = findDeepValue(verifyResult, ['itemList'])
  if (!Array.isArray(items) || !items.length) return fallback
  return items
    .map((item) => [
      item.name,
      item.spec,
      item.unit,
      item.amount,
      item.priceAmt != null ? `金额${item.priceAmt}` : '',
      item.taxAmt != null ? `税额${item.taxAmt}` : '',
    ].filter(Boolean).join(' '))
    .filter(Boolean)
    .join('\n') || fallback
}

function exactBankAccount(payeeName: string): { payee_bank?: string; payee_account?: string } | null {
  if (!payeeName) return null
  const row = getDb().prepare("SELECT payee_bank, payee_account FROM bank_account WHERE directory_state='active' AND directory_conflict=0 AND payee_name = ? LIMIT 1").get(payeeName) as any
  return row || null
}

function upsertBankAccount(payeeName: string, bank?: string, account?: string) {
  if (!payeeName || !account) return
  insertPayee({payee_name:payeeName,payee_bank:bank||'',payee_account:account})
}

function defaultSubjectSummary(subjectName: string): string {
  const name = text(subjectName)
  return name ? `支付${name}` : ''
}

function localAccountSubjects(): any[] {
  return getDb().prepare(`
    SELECT name, dept_eco_class, default_summary, sort_order, is_common
    FROM account_subject
    ORDER BY is_common DESC, sort_order ASC, name ASC
  `).all() as any[]
}

// 按手机端选择的科目名匹配本地 account_subject，带出部门经济分类编码与默认摘要。
// 名称对不上本地科目时仍保留用户选择的名称，避免丢失录入意图。
function resolveAccountSubject(subjectName: string): {
  reimbursement_subject: string
  dept_eco_class: string
  summary: string
} | null {
  const name = text(subjectName)
  if (!name) return null
  const row = getDb()
    .prepare('SELECT name, dept_eco_class, default_summary FROM account_subject WHERE name = ? LIMIT 1')
    .get(name) as any
  if (row) {
    return {
      reimbursement_subject: text(row.name),
      dept_eco_class: text(row.dept_eco_class),
      summary: text(row.default_summary) || defaultSubjectSummary(row.name),
    }
  }
  return { reimbursement_subject: name, dept_eco_class: '', summary: defaultSubjectSummary(name) }
}

let subjectPushTimer: NodeJS.Timeout | null = null

// 科目增删改/导入后即时把最新科目推送到云端（防抖合并连续操作，失败静默）。
// 这样手机扫码端不必等到下一次"同步扫码发票"就能看到最新科目。
export function schedulePushAccountSubjects(delayMs = 1500): void {
  if (isIsolatedDevelopment()) return
  if (subjectPushTimer) clearTimeout(subjectPushTimer)
  subjectPushTimer = setTimeout(() => {
    subjectPushTimer = null
    void pushAccountSubjects().catch(() => {
      // 科目推送失败不影响本地操作，下次同步扫码发票时会再次推送。
    })
  }, delayMs)
  // 不阻塞进程退出。
  if (typeof subjectPushTimer.unref === 'function') subjectPushTimer.unref()
}

export async function pushAccountSubjects(): Promise<{ pushed: number }> {
  const config = getCaptureConfig()
  if (!config.serverUrl) throw new Error('未配置手机同步服务地址')
  const subjects = localAccountSubjects().map((row) => ({
    name: text(row.name),
    dept_eco_class: text(row.dept_eco_class),
    default_summary: text(row.default_summary),
    sort_order: num(row.sort_order) ?? null,
    is_common: Number(row.is_common || 0) ? 1 : 0,
  })).filter((row) => row.name)
  const url = new URL('/api/fpgl/desktop/account-subjects', config.serverUrl)
  const res = await fetch(url, {
    method: 'POST',
    headers: mobileSyncHeaders(config, true),
    body: JSON.stringify({ subjects }),
  })
  const body = await readJsonResponse(res, '同步记账科目失败')
  return { pushed: Number(body.count ?? subjects.length) }
}

export async function pushPayeeDirectory():Promise<{pushed:number;received:number;conflicts:string[]}> {
  const config=getCaptureConfig(),actor=getCurrentAuthSession(),db=getDb()
  const node=db.prepare("SELECT node_id FROM sync_nodes WHERE role='self'").get() as {node_id:string}|undefined
  const failures=await flushPayeeOperations(config.tenantId,async(input,originalActor,originNode)=>{
    if(!actor.authenticated||!actor.username||!node?.node_id)throw Error('缺少登录及本机同步身份')
    const response=await fetch(new URL('/api/fpgl/desktop/payee-directory/operations',config.serverUrl),{method:'POST',headers:mobileSyncHeaders(config,true),body:JSON.stringify({...input,transfer:{originalActor,originNode,senderActor:actor.username,senderNode:node.node_id}})})
    return readJsonResponse(response,'发送账户操作失败')
  })
  const items=(db.prepare("SELECT sync_uid,payee_name,payee_bank,payee_account FROM bank_account b WHERE directory_version=0 AND directory_state='active' AND directory_conflict=0 AND NOT EXISTS(SELECT 1 FROM payee_directory_outbox o WHERE o.account_sync_uid=b.sync_uid) ORDER BY id").all() as any[]).map(row=>{
    if(!row.sync_uid)throw Error('收款人缺少稳定同步标识，请先完成同步初始化')
    return {source_uid:String(row.sync_uid),payee_name:text(row.payee_name),payee_bank:text(row.payee_bank),payee_account:text(row.payee_account)}
  })
  const response=await fetch(new URL('/api/fpgl/desktop/payee-directory',config.serverUrl),{method:'POST',headers:mobileSyncHeaders(config,true),body:JSON.stringify({protocol:2,items})})
  const result=await readJsonResponse(response,'同步收款人资料失败')
  const received=receivePayees(parsePayeeRows(result.items))
  return {pushed:items.length,received:received.received,conflicts:[...failures,...received.conflicts]}
}

function findExistingInvoiceId(capture: any): number | null {
  const invoiceNo = text(capture.invoice_no)
  if (!invoiceNo) return null
  const invoiceCode = text(capture.invoice_code)
  const row = invoiceCode
    ? getDb().prepare(`
      SELECT id FROM invoice
      WHERE invoice_no = ? AND COALESCE(invoice_code, '') = ?
      LIMIT 1
    `).get(invoiceNo, invoiceCode) as any
    : getDb().prepare(`
      SELECT id FROM invoice
      WHERE invoice_no = ?
      LIMIT 1
    `).get(invoiceNo) as any
  return row?.id ? Number(row.id) : null
}

function markMobileCaptureImported(captureId: string, invoiceId: number) {
  getDb().prepare(`
    UPDATE mobile_invoice_captures
    SET sync_state = 'imported', local_invoice_id = ?, imported_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(invoiceId, captureId)
}

function rowToPending(row: any) {
  const verifyResult = parseJson(row.verify_result_json)
  const raw = parseJson(row.raw_json)
  const proxyPayeeName = extractMobileProxyPayeeName(row, verifyResult, raw)
  const sellerBank = splitBankAccount(findDeepValue(verifyResult, ['salerBank', 'sellerBankAccount', 'sellerBank']))
  const attachments = attachmentListFromCapture(row)
  const buyerMismatch = row.status === 'buyer_mismatch' || row.sync_state === 'buyer_mismatch'
  return {
    ...row,
    verify_result: verifyResult,
    raw,
    attachments,
    attachment_count: attachments.length,
    display_amount: row.total_amount ?? row.amount_without_tax ?? null,
    proxy_payee_name: proxyPayeeName,
    seller_bank: sellerBank.bank,
    seller_account: sellerBank.account,
    buyer_mismatch: buyerMismatch,
    buyer_mismatch_message: buyerMismatch
      ? `发票购方为“${text(row.buyer_name, '未返回购方')}”，与当前绑定单位不一致，已同步但不会自动入库。`
      : '',
  }
}

export function listPendingMobileCaptures() {
  const rows = getDb().prepare(`
    SELECT * FROM mobile_invoice_captures
    WHERE sync_state IN ('pending', 'buyer_mismatch')
    ORDER BY datetime(created_at) DESC, datetime(synced_at) DESC
  `).all() as any[]
  return rows.map(rowToPending)
}

function upsertMobileCapture(received: any) {
  const item = resolveCollaborationCapture(received)
  const now = new Date().toISOString()
  const nextSyncState = item.status === 'buyer_mismatch' ? 'buyer_mismatch' : 'pending'
  getDb().prepare(`
    INSERT INTO mobile_invoice_captures (
      id, tenant_id, status, qr_raw, invoice_type, invoice_code, invoice_no, issue_date,
      check_code, total_amount, amount_without_tax, tax_amount, seller_name, seller_tax_no,
      buyer_name, buyer_tax_no, remark, verify_status, verify_provider, verify_message,
      verify_result_json, raw_json, attachments_json, reimburser_name, account_subject, payee_type, payee_name, payee_bank, payee_account, pay_amount, summary, notes, version, sync_state, synced_at, created_at, updated_at
    ) VALUES (
      @id, @tenant_id, @status, @qr_raw, @invoice_type, @invoice_code, @invoice_no, @issue_date,
      @check_code, @total_amount, @amount_without_tax, @tax_amount, @seller_name, @seller_tax_no,
      @buyer_name, @buyer_tax_no, @remark, @verify_status, @verify_provider, @verify_message,
      @verify_result_json, @raw_json, @attachments_json, @reimburser_name, @account_subject, @payee_type, @payee_name, @payee_bank, @payee_account, @pay_amount, @summary, @notes, @version, @sync_state, @synced_at, @created_at, @updated_at
    )
    ON CONFLICT(id) DO UPDATE SET
      status = excluded.status,
      qr_raw = excluded.qr_raw,
      invoice_type = excluded.invoice_type,
      invoice_code = excluded.invoice_code,
      invoice_no = excluded.invoice_no,
      issue_date = excluded.issue_date,
      check_code = excluded.check_code,
      total_amount = excluded.total_amount,
      amount_without_tax = excluded.amount_without_tax,
      tax_amount = excluded.tax_amount,
      seller_name = excluded.seller_name,
      seller_tax_no = excluded.seller_tax_no,
      buyer_name = excluded.buyer_name,
      buyer_tax_no = excluded.buyer_tax_no,
      remark = excluded.remark,
      verify_status = excluded.verify_status,
      verify_provider = excluded.verify_provider,
      verify_message = excluded.verify_message,
      verify_result_json = excluded.verify_result_json,
      raw_json = excluded.raw_json,
      attachments_json = excluded.attachments_json,
      reimburser_name = excluded.reimburser_name,
      account_subject = excluded.account_subject,
      payee_type = excluded.payee_type,
      payee_name = excluded.payee_name,
      payee_bank = excluded.payee_bank,
      payee_account = excluded.payee_account,
      pay_amount = excluded.pay_amount,
      summary = excluded.summary,
      notes = excluded.notes,

      version = excluded.version,
      sync_state = CASE
        WHEN mobile_invoice_captures.sync_state IN ('imported', 'ignored', 'ack_failed')
          THEN mobile_invoice_captures.sync_state
        ELSE excluded.sync_state
      END,
      synced_at = excluded.synced_at,
      updated_at = excluded.updated_at
  `).run({
    id: item.id,
    tenant_id: item.tenant_id,
    status: item.status,
    qr_raw: item.qr_raw,
    invoice_type: item.invoice_type,
    invoice_code: item.invoice_code,
    invoice_no: item.invoice_no,
    issue_date: item.issue_date,
    check_code: item.check_code,
    total_amount: num(item.total_amount),
    amount_without_tax: num(item.amount_without_tax),
    tax_amount: num(item.tax_amount),
    seller_name: item.seller_name,
    seller_tax_no: item.seller_tax_no,
    buyer_name: item.buyer_name,
    buyer_tax_no: item.buyer_tax_no,
    remark: item.remark,
    verify_status: item.verify_status,
    verify_provider: item.verify_provider,
    verify_message: item.verify_message,
    verify_result_json: JSON.stringify(item.verify_result || null),
    raw_json: JSON.stringify(received),
    attachments_json: JSON.stringify(Array.isArray(item.attachments) ? item.attachments : []),
    reimburser_name: text(item.reimburser_name || item.advance_payee_name || item.paid_by),
    account_subject: text(item.account_subject || item.accountSubject),
    payee_type: item.payee_type ?? null,
    payee_name: item.payee_name ?? null,
    payee_bank: item.payee_bank ?? null,
    payee_account: item.payee_account ?? null,
    pay_amount: item.pay_amount ?? null,
    summary: item.summary ?? null,
    notes: item.notes ?? null,
    version: Number(item.version || 1),
    sync_state: nextSyncState,
    synced_at: now,
    created_at: item.created_at || now,
    updated_at: item.updated_at || now,
  })
}

type ImportResult = {
  invoiceId: number
  ackError: string
  // 本地已存在同号发票、仅回写状态而未新建时为 true。
  reused: boolean
}

type AutoImportFailure = {
  captureId: string
  invoiceNo: string
  sellerName: string
  error: string
}

function normalizeMobileAccountInput(payload: MobileAccountInput) {
  const source = payload || {} as MobileAccountInput
  return {
    id: text(source.id),
    username: text(source.username),
    display_name: text(source.displayName),
    password: text(source.password),
    role: 'staff',
  }
}

export async function listMobileAccounts() {
  const config = getAccountConfig()
  if (!config.serverUrl) throw new Error('未配置手机同步服务地址')
  const url = new URL('/api/fpgl/desktop/mobile-accounts', config.serverUrl)
  const res = await fetch(url, {
    headers: mobileSyncHeaders(config),
  })
  const body = await readJsonResponse(res, '读取扫码账号失败')
  return Array.isArray(body.accounts) ? body.accounts : []
}

export async function saveMobileAccount(payload: MobileAccountInput) {
  const config = getAccountConfig()
  if (!config.serverUrl) throw new Error('未配置手机同步服务地址')
  const url = new URL('/api/fpgl/desktop/mobile-accounts', config.serverUrl)
  const res = await fetch(url, {
    method: 'POST',
    headers: mobileSyncHeaders(config, true),
    body: JSON.stringify(normalizeMobileAccountInput(payload)),
  })
  const body = await readJsonResponse(res, '保存扫码账号失败')
  return Array.isArray(body.accounts) ? body.accounts : []
}

export async function resetMobileAccountPassword(accountId: string, password: string) {
  const safeId = text(accountId)
  if (!safeId) throw new Error('缺少扫码账号ID')
  const config = getAccountConfig()
  if (!config.serverUrl) throw new Error('未配置手机同步服务地址')
  const url = new URL(`/api/fpgl/desktop/mobile-accounts/${encodeURIComponent(safeId)}/reset-password`, config.serverUrl)
  const res = await fetch(url, {
    method: 'POST',
    headers: mobileSyncHeaders(config, true),
    body: JSON.stringify({ password: text(password) }),
  })
  const body = await readJsonResponse(res, '重置扫码账号密码失败')
  return Array.isArray(body.accounts) ? body.accounts : []
}

export async function disableMobileAccount(accountId: string) {
  const safeId = text(accountId)
  if (!safeId) throw new Error('缺少扫码账号ID')
  const config = getAccountConfig()
  if (!config.serverUrl) throw new Error('未配置手机同步服务地址')
  const url = new URL(`/api/fpgl/desktop/mobile-accounts/${encodeURIComponent(safeId)}/disable`, config.serverUrl)
  const res = await fetch(url, {
    method: 'POST',
    headers: mobileSyncHeaders(config, true),
    body: JSON.stringify({}),
  })
  const body = await readJsonResponse(res, '解绑扫码账号失败')
  return Array.isArray(body.accounts) ? body.accounts : []
}

async function sendInvoiceCollaborationOutbox(config: MobileSyncConfig) {
  const actor=getCurrentAuthSession(),node:any=getDb().prepare("SELECT node_id FROM sync_nodes WHERE role='self'").get()
  return flushInvoiceCollaborationOutbox(async(row,baseVersion)=>{
    if(!actor.authenticated||!actor.username||!node?.node_id)throw Error('请登录后回传发票协作结果')
    if(row.tenant_id!==config.tenantId)throw Error('待回传发票不属于当前学校，请核对单位配置')
    if(row.operation==='import-ack'){
      const url=new URL(`/api/fpgl/desktop/invoice-captures/${encodeURIComponent(row.capture_id)}/ack`,config.serverUrl)
      const response=await fetch(url,{method:'POST',headers:mobileSyncHeaders(config,true),signal:AbortSignal.timeout(15000),body:JSON.stringify({...JSON.parse(row.values_json),version:baseVersion,request_id:row.id})})
      const receipt=await readJsonResponse(response,'入库回执回传失败')
      if(receipt.id!==row.capture_id||!Number.isSafeInteger(receipt.version)||receipt.version<=baseVersion)throw Error('云端入库回执无效')
      return {applied:true,version:receipt.version}
    }
    const url=new URL(`/api/fpgl/desktop/invoice-captures/${encodeURIComponent(row.capture_id)}/workflow`,config.serverUrl)
    const response=await fetch(url,{method:'POST',headers:mobileSyncHeaders(config,true),signal:AbortSignal.timeout(15000),body:JSON.stringify({requestId:row.id,baseVersion,operation:row.operation,values:JSON.parse(row.values_json),transfer:{originalActor:row.original_actor,originNode:row.origin_node,senderActor:actor.username,senderNode:node.node_id}})})
    return readJsonResponse(response,'发票协作回传失败')
  })
}

export async function manageInvoiceCollaboration(payload:unknown){
  if(!payload||typeof payload!=='object'||Array.isArray(payload))throw Error('协作操作参数无效')
  const input=payload as Record<string,unknown>,config=getCaptureConfig()
  if(input.action==='list')return listInvoiceCollaborationRequests(config.tenantId)
  if(!['preview','rebase'].includes(String(input.action))||typeof input.id!=='string')throw Error('协作操作无效')
  const row:any=getDb().prepare('SELECT * FROM invoice_collaboration_outbox WHERE id=? AND tenant_id=?').get(input.id,config.tenantId)
  if(!row)throw Error('当前学校没有该待发送记录')
  const url=new URL(`/api/fpgl/desktop/invoice-captures/${encodeURIComponent(row.capture_id)}/workflow`,config.serverUrl)
  const response=await fetch(url,{headers:mobileSyncHeaders(config),signal:AbortSignal.timeout(15000)})
  const cloud=await readJsonResponse(response,'读取云端核对资料失败')
  if(input.action==='preview')return previewInvoiceCollaborationRetry(config.tenantId,input.id,cloud)
  if(typeof input.fingerprint!=='string')throw Error('请先预览核对资料')
  return rebaseInvoiceCollaborationRequest(config.tenantId,input.id,cloud,input.fingerprint)
}

export async function pullMobileCaptures() {
  const config = getCaptureConfig()
  const legacyAckFailures:any[]=getDb().prepare("SELECT * FROM mobile_invoice_captures WHERE sync_state='ack_failed' AND tenant_id=? AND NOT EXISTS(SELECT 1 FROM invoice_collaboration_outbox o WHERE o.capture_id=mobile_invoice_captures.id AND o.tenant_id=mobile_invoice_captures.tenant_id AND o.operation='import-ack')").all(config.tenantId)
  const legacyAckErrors:Array<{id:string;message:string}>=[]
  for(const capture of legacyAckFailures){
    const invoiceId=findExistingInvoiceId(capture)
    if(!invoiceId){legacyAckErrors.push({id:capture.id,message:'旧入库回执找不到对应本地发票，须核对，未重新入库'});continue}
    const invoice:any=getDb().prepare('SELECT * FROM invoice WHERE id=?').get(invoiceId)
    if(!invoice?.sync_uid){legacyAckErrors.push({id:capture.id,message:'本地发票缺少同步标识，未发送旧入库回执'});continue}
    queueInvoiceImportReceipt(capture,invoice.sync_uid,{status:'imported',desktop_invoice_id:invoice.sync_uid,desktop_result:{imported_by:'desktop_mobile_sync',payee_type:invoice.payee_type||'vendor',payee_name:invoice.payee_name||''}})
  }
  const collaboration = await sendInvoiceCollaborationOutbox(config)
  collaboration.failures.push(...legacyAckErrors)
  // 顺带把本地记账科目推送到云端，保证手机扫码时科目选择器可用且与电脑端一致。
  try {
    await pushAccountSubjects()
  } catch {
    // 科目推送失败不影响拉取扫码记录。
  }
  try {
    const directory=await pushPayeeDirectory()
    if(directory.conflicts.length)collaboration.failures.push({id:'payee-directory',message:`收款人账号资料冲突（${directory.conflicts.join('、')}），云端双方资料已保留，本地未覆盖，请核对`})
  } catch (error) { collaboration.failures.push({id:'payee-directory',message:'收款人资料同步失败：'+(error instanceof Error ? error.message : String(error))}) }
  const items = await fetchMobileCaptureItems(config)
  if (!items.length && shouldPullLegacyTenant(config)) {
    const existingIds = new Set(items.map((item) => text(item?.id)))
    const legacyItems = (await fetchMobileCaptureItems({ ...config, tenantId: DEFAULT_TENANT_ID }))
      .filter((item) => belongsToCurrentTenant(item, config))
    for (const item of legacyItems) {
      const id = text(item?.id)
      if (id && !existingIds.has(id)) {
        items.push(item)
        existingIds.add(id)
      }
    }
  }
  runInTransaction(() => {
    for (const item of items) upsertMobileCapture(item)
  })
  const imported = await autoImportPendingMobileCaptures()
  return {
    collaboration,
    pulled: items.length,
    imported: imported.imported,
    mismatched: items.filter((item) => item?.status === 'buyer_mismatch').length,
    ackWarnings: imported.ackWarnings,
    failed: imported.failed.length,
    failures: imported.failed,
    items: listPendingMobileCaptures()
  }
}

// 从云端找回历史扫码发票：常规同步只拉 pending/buyer_mismatch，电脑重装丢失本地库后，
// 云端已是 imported 状态的记录永远不会重新下发，这里专门拉 imported 补回来。
// 本地按发票号去重（findExistingInvoiceId）：已存在的发票只回写云端状态，不改本地发票
// 的任何字段（报销状态、金额等原样保留），所以没丢数据的机器重复点也安全。
export async function recoverMobileCaptures() {
  const config = getCaptureConfig()
  const collected: any[] = []
  const seen = new Set<string>()

  const pullAllImported = async (cfg: MobileSyncConfig, accept?: (item: any) => boolean) => {
    let offset = 0
    let prevFirstId = ''
    for (;;) {
      const batch = await fetchMobileCaptureItems(cfg, { status: 'imported', offset })
      if (!batch.length) break
      const firstId = text(batch[0]?.id)
      // 旧版云端不支持 offset 参数时会反复返回第一页，检测到重复页立即停止，避免死循环。
      if (firstId && firstId === prevFirstId) break
      prevFirstId = firstId
      for (const item of batch) {
        const id = text(item?.id)
        if (!id || seen.has(id)) continue
        if (accept && !accept(item)) continue
        seen.add(id)
        collected.push(item)
      }
      if (batch.length < PULL_PAGE_SIZE) break
      offset += batch.length
    }
  }

  await pullAllImported(config)
  if (shouldPullLegacyTenant(config)) {
    await pullAllImported({ ...config, tenantId: DEFAULT_TENANT_ID }, (item) => belongsToCurrentTenant(item, config))
  }

  runInTransaction(() => {
    for (const item of collected) upsertMobileCapture(item)
  })
  const imported = await autoImportPendingMobileCaptures()
  return {
    pulled: collected.length,
    imported: imported.imported,
    reusedExisting: imported.reused,
    ackWarnings: imported.ackWarnings,
    failed: imported.failed.length,
    failures: imported.failed,
    items: listPendingMobileCaptures(),
  }
}

export async function uploadMobileCaptureAttachment(captureId: string, filePath: string) {
  const safeCaptureId = text(captureId)
  if (!safeCaptureId) throw new Error('缺少扫码记录ID')
  const sourcePath = path.resolve(filePath)
  if (!fs.existsSync(sourcePath)) throw new Error('附件文件不存在')

  const config = getCaptureConfig()
  const form = new FormData()
  const fileBuffer = fs.readFileSync(sourcePath)
  form.set('file', new Blob([fileBuffer], { type: mimeFromExt(sourcePath) }), path.basename(sourcePath))
  const url = new URL(`/api/fpgl/desktop/invoice-captures/${encodeURIComponent(safeCaptureId)}/attachments`, config.serverUrl)
  const res = await fetch(url, {
    method: 'POST',
    headers: mobileSyncHeaders(config),
    body: form,
  })
  const body = await readJsonResponse(res, '附件上传失败')

  if (body.capture) {
    upsertMobileCapture(body.capture)
  } else if (Array.isArray(body.attachments)) {
    getDb().prepare(`
      UPDATE mobile_invoice_captures
      SET attachments_json = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(JSON.stringify(body.attachments), safeCaptureId)
  }
  return { attachments: body.attachments || [], items: listPendingMobileCaptures() }
}

async function downloadCaptureAttachments(capture: any): Promise<DownloadedAttachment[]> {
  const attachments = attachmentListFromCapture(capture)
  if (!attachments.length) return []
  const baseConfig = getCaptureConfig()
  const config = { ...baseConfig, tenantId: text(capture?.tenant_id) || baseConfig.tenantId }
  const ym = new Date().toISOString().slice(0, 7)
  const dir = path.join(getInvoiceArchiveDir(), 'mobile', ym)
  const downloaded: DownloadedAttachment[] = []

  for (let index = 0; index < attachments.length; index += 1) {
    const attachment = attachments[index]
    const info: DownloadedAttachment = {
      id: text(attachment.id),
      fileName: text(attachment.file_name, `手机附件${index + 1}`),
      mimeType: text(attachment.mime_type),
      fileSize: num(attachment.file_size) || 0,
    }
    try {
      if (!info.id) throw new Error('缺少附件ID')
      const url = new URL(
        `/api/fpgl/desktop/invoice-captures/${encodeURIComponent(capture.id)}/attachments/${encodeURIComponent(info.id)}`,
        config.serverUrl
      )
      const res = await fetch(url, {
        headers: mobileSyncHeaders(config),
      })
      if (!res.ok) {
        const body: any = await res.json().catch(() => ({}))
        throw new Error(body.message || body.error || `附件下载失败：${res.status}`)
      }
      const buffer = Buffer.from(await res.arrayBuffer())
      const ext = attachmentExt(attachment)
      const businessName = [
        safeNameSeg(capture.issue_date, 10),
        safeNameSeg(capture.invoice_no, 24),
        safeNameSeg(capture.seller_name, 20),
        `手机附件${index + 1}`,
      ].filter(Boolean).join('_')
      const fileName = `${businessName || `${capture.id}_${info.id}`}${ext}`
      const target = uniquePath(dir, fileName)
      fs.writeFileSync(target, buffer)
      info.localPath = target
      info.fileSize = buffer.length
    } catch (error: any) {
      info.error = error?.message || String(error)
    }
    downloaded.push(info)
  }

  return downloaded
}

async function ackRemoteImport(capture: any, invoiceId: number, options: ImportOptions) {
  const baseConfig = getCaptureConfig()
  const config = { ...baseConfig, tenantId: text(capture?.tenant_id) || baseConfig.tenantId }
  const vendorPayeeName = resolveMobileVendorPayeeName(
    capture,
    parseJson(capture.verify_result_json),
    parseJson(capture.raw_json)
  )
  const reimburserName = text(options.advancePayeeName) || text(capture.reimburser_name)
  const payeeType = (options.payeeType || (reimburserName ? 'advance' : 'vendor')) === 'advance' && reimburserName
    ? 'advance'
    : 'vendor'
  const invoice:any=getDb().prepare('SELECT sync_uid FROM invoice WHERE id=?').get(invoiceId)
  const requestId=queueInvoiceImportReceipt(capture,invoice?.sync_uid,{
    status:'imported',desktop_invoice_id:invoice?.sync_uid,
    desktop_result:{imported_by:'desktop_mobile_sync',payee_type:payeeType,payee_name:payeeType==='advance'?reimburserName:vendorPayeeName}
  })
  await sendInvoiceCollaborationOutbox(config)
  const row:any=getDb().prepare('SELECT receipt_json FROM invoice_collaboration_outbox WHERE id=?').get(requestId)
  const receipt=row?.receipt_json?JSON.parse(row.receipt_json):null
  if(!receipt?.applied&&!receipt?.unchanged)throw Error('入库已保存，回执仍待发送；下次同步会按原请求重试')
}

function buildInvoiceData(capture: any, options: ImportOptions, downloadedAttachments: DownloadedAttachment[]) {
  const verifyResult = parseJson(capture.verify_result_json)
  const raw = parseJson(capture.raw_json)
  const sellerName = text(capture.seller_name)
  const proxyPayeeName = extractMobileProxyPayeeName(capture, verifyResult, raw)
  const vendorPayeeName = proxyPayeeName || sellerName
  const totalAmount = num(capture.total_amount)
  const amountWithoutTax = num(capture.amount_without_tax)
  const taxAmount = num(capture.tax_amount)
  const sellerBank = splitBankAccount(findDeepValue(verifyResult, ['salerBank', 'sellerBankAccount', 'sellerBank']))
  const advancePayeeName = text(options.advancePayeeName) || text(capture.reimburser_name)
  const requestedPayeeType = options.payeeType || (advancePayeeName ? 'advance' : 'vendor')
  const payeeType = requestedPayeeType === 'advance' && !advancePayeeName ? 'vendor' : requestedPayeeType
  let payeeName = vendorPayeeName
  let payeeBank = sellerBank.bank
  let payeeAccount = sellerBank.account
  let reimburserName = ''
  const notes: string[] = []

  if (requestedPayeeType === 'advance' && !advancePayeeName) {
    notes.push('[代付款] 未填写代付款，按直接支付的收款人入库。')
  }

  if (payeeType === 'advance') {
    reimburserName = advancePayeeName
    payeeName = reimburserName
    const stored = exactBankAccount(payeeName)
    payeeBank = text(options.payeeBank) || stored?.payee_bank || ''
    payeeAccount = text(options.payeeAccount) || stored?.payee_account || ''
    notes.push(`[代付款] 发票销方"${sellerName || '未知'}"，实际收款人"${payeeName}"。`)
  } else {
    if (proxyPayeeName && proxyPayeeName !== sellerName) {
      notes.push(`[代开发票] 发票销方"${sellerName || '未知'}"，实际收款人"${proxyPayeeName}"。`)
    }
    const stored = exactBankAccount(payeeName)
    payeeBank = proxyPayeeName ? (stored?.payee_bank || '') : (sellerBank.bank || stored?.payee_bank || '')
    payeeAccount = proxyPayeeName ? (stored?.payee_account || '') : (sellerBank.account || stored?.payee_account || '')
  }

  const registration = capture.payee_type ? validateRegistration(capture) : null
  if(registration){
    payeeName=String(registration.payee_name);payeeBank=text(registration.payee_bank);payeeAccount=text(registration.payee_account)
    reimburserName=text(registration.reimburser_name)
  }
  if (payeeName && (!payeeBank || !payeeAccount)) {
    notes.push(`[银行账号缺失] 收款人"${payeeName}"缺少开户行或账号。`)
  }
  const subject = resolveAccountSubject(text(capture.account_subject))
  const savedAttachments = downloadedAttachments.filter((item) => item.localPath)
  const failedAttachments = downloadedAttachments.filter((item) => item.error)
  if (savedAttachments.length > 1) {
    notes.push(`[手机附件] 已同步 ${savedAttachments.length} 个附件，第一张作为发票主文件。`)
  }
  for (const item of failedAttachments) {
    notes.push(`[附件同步失败] ${item.fileName}: ${item.error}`)
  }

  return {
    invoice_code: text(capture.invoice_code),
    invoice_no: text(capture.invoice_no),
    invoice_date: text(capture.issue_date),
    check_code: text(capture.check_code),
    amount: amountWithoutTax,
    tax_amount: taxAmount,
    total_amount: totalAmount,
    seller_name: sellerName,
    seller_tax_no: text(capture.seller_tax_no),
    buyer_name: text(capture.buyer_name),
    buyer_tax_no: text(capture.buyer_tax_no),
    invoice_type: text(capture.invoice_type, '普通发票'),
    status: '待报销',
    reimbursement_subject: subject?.reimbursement_subject || '',
    dept_eco_class: subject?.dept_eco_class || '',
    summary: registration ? text(registration.summary) : subject?.summary || '',
    remark: itemListToRemark(verifyResult, text(capture.remark)),
    file_path: savedAttachments[0]?.localPath || '',
    payee_type: registration ? String(registration.payee_type) : payeeType,
    reimburser_name: reimburserName,
    payee_name: payeeName,
    pay_amount: registration ? Number(registration.pay_amount) : totalAmount ?? amountWithoutTax,
    payee_bank: payeeBank,
    payee_account: payeeAccount,
    qr_raw: text(capture.qr_raw),
    ocr_raw: JSON.stringify({
      source: 'mobile_sync',
      synced_at: new Date().toISOString(),
      remote_capture: raw,
      verify_result: verifyResult,
      mobile_attachments: downloadedAttachments,
    }),
    verify_status: capture.verify_status === 'verified' ? 'auto' : 'pending',
    verify_source: JSON.stringify([{ source: 'mobile_sync', provider: capture.verify_provider, status: capture.verify_status }]),
    amount_source: 'platform',
    amount_kind: 'with_tax',
    import_status: capture.verify_status === 'verified' ? 'PLATFORM_VERIFIED' : 'NEED_PLATFORM_VERIFY',
    notes: [registration ? text(registration.notes) : '',...notes].filter(Boolean).join('\n'),
  }
}

async function importMobileCaptureRow(capture: any, options: ImportOptions): Promise<ImportResult> {
  if (capture.status === 'buyer_mismatch' || capture.sync_state === 'buyer_mismatch') {
    throw new Error('发票购方单位与当前绑定单位不一致，不能自动入库')
  }
  const existingInvoiceId = findExistingInvoiceId(capture)
  if (existingInvoiceId) {
    markMobileCaptureImported(capture.id, existingInvoiceId)
    let ackError = ''
    try {
      await ackRemoteImport(capture, existingInvoiceId, options)
    } catch (error: any) {
      getDb().prepare(`
        UPDATE mobile_invoice_captures
        SET sync_state = 'ack_failed'
        WHERE id = ?
      `).run(capture.id)
      ackError = error.message || String(error)
    }
    return { invoiceId: existingInvoiceId, ackError, reused: true }
  }

  const downloadedAttachments = await downloadCaptureAttachments(capture)
  const data = buildInvoiceData(capture, options, downloadedAttachments)
  const invoiceId = runInTransaction(() => {
    const id = Number((repos as any).invoice.insert(data))
    markMobileCaptureImported(capture.id, id)
    if (!capture.payee_type) upsertBankAccount(data.payee_name, data.payee_bank, data.payee_account)
    return id
  })

  let ackError = ''
  try {
    await ackRemoteImport(capture, invoiceId, options)
  } catch (error: any) {
    getDb().prepare(`
      UPDATE mobile_invoice_captures
      SET sync_state = 'ack_failed'
      WHERE id = ?
    `).run(capture.id)
    ackError = error.message || String(error)
  }
  return { invoiceId, ackError, reused: false }
}

async function autoImportPendingMobileCaptures() {
  const captures = getDb().prepare(`
    SELECT * FROM mobile_invoice_captures
    WHERE sync_state = 'pending'
      AND COALESCE(status, '') != 'buyer_mismatch'
    ORDER BY datetime(created_at) ASC, datetime(synced_at) ASC
  `).all() as any[]
  const failed: AutoImportFailure[] = []
  let imported = 0
  let reused = 0
  let ackWarnings = 0

  for (const capture of captures) {
    try {
      const result = await importMobileCaptureRow(capture, {
        captureId: capture.id,
        payeeType: text(capture.reimburser_name) ? 'advance' : 'vendor',
        advancePayeeName: text(capture.reimburser_name),
      })
      imported += 1
      if (result.reused) reused += 1
      if (result.ackError) ackWarnings += 1
    } catch (error: any) {
      failed.push({
        captureId: text(capture.id),
        invoiceNo: text(capture.invoice_no),
        sellerName: text(capture.seller_name),
        error: error?.message || String(error)
      })
    }
  }

  return { imported, reused, ackWarnings, failed }
}

export async function importMobileCapture(options: ImportOptions) {
  const capture = getDb().prepare(`
    SELECT * FROM mobile_invoice_captures
    WHERE id = ? AND sync_state = 'pending' AND COALESCE(status, '') != 'buyer_mismatch'
  `).get(options.captureId) as any
  if (!capture) throw new Error('待入库记录不存在或已处理')

  const result = await importMobileCaptureRow(capture, options)
  return { ...result, items: listPendingMobileCaptures() }
}

export function ignoreMobileCapture(captureId: string) {
  getDb().prepare(`
    UPDATE mobile_invoice_captures
    SET sync_state = 'ignored', updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(captureId)
  return { items: listPendingMobileCaptures() }
}
