import { assertDevelopmentExternalAction, isIsolatedDevelopment } from '../../config/developmentIsolation'
import {
  clearAccountSession,
  readAccountSessionMeta,
  readAccountSessionToken,
  remoteSyncToken,
  saveAccountSession,
  type MobileSyncAccountMeta,
} from './mobileSyncSecrets'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { getDb, runInTransaction } from '../db/client'
import { repos } from '../repositories'
import { getInvoiceArchiveDir } from '../paths'
import { getSetting } from './settingsService'
import { findHardDuplicate, normalizeBlanksForInsert } from './invoiceDedup'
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
  confirmedTotalAmount?: number | string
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
  fileHash?: string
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
  if (!res.ok) {
    const rawMsg = String(body.message || body.error || '').trim()
    if (res.status === 401 && (!rawMsg || /invalid desktop token/i.test(rawMsg))) {
      throw new Error('服务中台财务账号未配对或登录已失效，请点击「财务账号配对」重新登录')
    }
    throw new Error(rawMsg || `${fallback}：${res.status}`)
  }
  return body
}

export type MobileSyncAuthStatus = {
  paired: boolean
  expired: boolean
  loginName: string
  displayName: string
  schoolCode: string
  schoolName: string
  expiresAt: number
}

export function getMobileSyncAuthStatus(): MobileSyncAuthStatus {
  const token = readAccountSessionToken()
  const meta = readAccountSessionMeta()
  const expiresAt = Number(meta?.expiresAt || 0)
  const expired = Boolean(token && expiresAt > 0 && Date.now() >= expiresAt)
  return {
    paired: Boolean(token && !expired),
    expired,
    loginName: meta?.loginName || '',
    displayName: meta?.displayName || '',
    schoolCode: meta?.schoolCode || '',
    schoolName: meta?.schoolName || '',
    expiresAt,
  }
}

export async function loginMobileSyncAccount(input: {
  loginName: string
  password: string
}): Promise<MobileSyncAuthStatus> {
  const loginName = String(input.loginName || '').trim()
  const password = String(input.password || '')
  if (!loginName || !password) {
    throw new Error('请输入服务中台财务账号（手机号/登录名）和密码')
  }
  const config = getCaptureConfig()
  const res = await fetch(`${config.serverUrl}/api/fpgl/desktop/session`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(config.tenantCode ? { 'x-tenant-code': config.tenantCode } : {}),
    },
    body: JSON.stringify({
      loginName,
      password,
      unitCode: config.tenantCode || undefined,
    }),
  })
  const body = await readJsonResponse(res, '财务账号配对登录失败')
  const token = String(body?.token || '').trim()
  if (!token) {
    throw new Error('服务端未返回有效会话令牌')
  }
  const meta: MobileSyncAccountMeta = {
    loginName: String(body.loginName || loginName),
    displayName: String(body.displayName || loginName),
    schoolCode: String(body.schoolCode || config.tenantCode || ''),
    schoolName: String(body.schoolName || config.tenantName || ''),
    expiresAt: Number(body.expiresAt || 0),
  }
  saveAccountSession(token, meta)
  return getMobileSyncAuthStatus()
}

export async function logoutMobileSyncAccount(): Promise<{ paired: boolean }> {
  const token = readAccountSessionToken()
  if (token) {
    try {
      const config = getCaptureConfig()
      await fetch(`${config.serverUrl}/api/fpgl/desktop/session`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
    } catch {
      // 网络不可用时仍清除本机配对状态
    }
  }
  clearAccountSession()
  return { paired: false }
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

const ALLOWED_MOBILE_ATTACHMENT_EXTS = new Set(['.pdf', '.ofd', '.jpg', '.jpeg', '.png', '.webp', '.bmp'])

function attachmentExt(attachment: any): string {
  const ext = path.extname(text(attachment?.file_name)).toLowerCase()
  if (ext && ALLOWED_MOBILE_ATTACHMENT_EXTS.has(ext)) return ext
  const mime = text(attachment?.mime_type).toLowerCase()
  if (mime.includes('jpeg') || mime.includes('jpg')) return '.jpg'
  if (mime.includes('png')) return '.png'
  if (mime.includes('webp')) return '.webp'
  if (mime.includes('bmp')) return '.bmp'
  if (mime.includes('pdf')) return '.pdf'
  if (mime.includes('ofd')) return '.ofd'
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
  const row = getDb().prepare('SELECT payee_bank, payee_account FROM bank_account WHERE payee_name = ? LIMIT 1').get(payeeName) as any
  return row || null
}

type BankReconcileResult =
  | { conflict: false }
  | { conflict: true; existingOwner: string }

/**
 * 银行账号与发票入库解耦：
 * - 同收款人同卡号：沿用（缺开户行则补全）
 * - 同收款人不同卡号：允许新增另一账户记录，不覆写原有卡号
 * - 同卡号不同收款人：严禁覆盖原持有人，返回冲突由发票标记「银行收款信息冲突，待人工核实」
 */
function reconcileMobileBankAccount(payeeName: string, bank?: string, account?: string): BankReconcileResult {
  const cleanPayee = text(payeeName)
  const cleanBank = text(bank)
  const cleanAccount = text(account)
  if (!cleanPayee || !cleanAccount) return { conflict: false }
  const db = getDb()
  const existingByAccount = db.prepare(
    'SELECT id, payee_name, payee_bank, payee_account FROM bank_account WHERE payee_account = ? LIMIT 1'
  ).get(cleanAccount) as { id: number; payee_name?: string; payee_bank?: string; payee_account?: string } | undefined
  if (existingByAccount) {
    const owner = text(existingByAccount.payee_name)
    if (owner && owner !== cleanPayee) {
      return { conflict: true, existingOwner: owner }
    }
    if (!text(existingByAccount.payee_bank) && cleanBank) {
      db.prepare('UPDATE bank_account SET payee_bank = ? WHERE id = ?').run(cleanBank, existingByAccount.id)
    }
    return { conflict: false }
  }
  db.prepare(`
    INSERT INTO bank_account (payee_name, payee_bank, payee_account, created_at, source)
    VALUES (?, ?, ?, datetime('now', 'localtime'), 'mobile_sync')
  `).run(cleanPayee, cleanBank, cleanAccount)
  return { conflict: false }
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

function findExistingInvoiceRow(capture: any): { id: number; file_path: string; status: string; notes: string } | null {
  const localId = Number(capture?.local_invoice_id || 0)
  if (Number.isInteger(localId) && localId > 0) {
    const byLocalId = getDb().prepare(`
      SELECT id, COALESCE(file_path, '') AS file_path, COALESCE(status, '') AS status, COALESCE(notes, '') AS notes
      FROM invoice
      WHERE id = ?
      LIMIT 1
    `).get(localId) as any
    if (byLocalId?.id) {
      return {
        id: Number(byLocalId.id),
        file_path: text(byLocalId.file_path),
        status: text(byLocalId.status),
        notes: text(byLocalId.notes),
      }
    }
  }
  const invoiceNo = text(capture.invoice_no)
  if (!invoiceNo) return null
  const invoiceCode = text(capture.invoice_code)
  const row = invoiceCode
    ? getDb().prepare(`
      SELECT id, COALESCE(file_path, '') AS file_path, COALESCE(status, '') AS status, COALESCE(notes, '') AS notes
      FROM invoice
      WHERE invoice_no = ? AND COALESCE(invoice_code, '') = ?
      LIMIT 1
    `).get(invoiceNo, invoiceCode) as any
    : getDb().prepare(`
      SELECT id, COALESCE(file_path, '') AS file_path, COALESCE(status, '') AS status, COALESCE(notes, '') AS notes
      FROM invoice
      WHERE invoice_no = ?
      LIMIT 1
    `).get(invoiceNo) as any
  if (!row?.id) return null
  return {
    id: Number(row.id),
    file_path: text(row.file_path),
    status: text(row.status),
    notes: text(row.notes),
  }
}

function cleanupDownloadedAttachments(items: DownloadedAttachment[], keepPaths = new Set<string>()) {
  for (const item of items) {
    if (!item.localPath || keepPaths.has(item.localPath)) continue
    try {
      if (fs.existsSync(item.localPath)) fs.unlinkSync(item.localPath)
    } catch {
      // 临时清理失败不覆盖主业务错误
    }
  }
}

function localYearMonth(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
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

function upsertMobileCapture(item: any) {
  const now = new Date().toISOString()
  const nextSyncState = item.status === 'buyer_mismatch' ? 'buyer_mismatch' : 'pending'
  getDb().prepare(`
    INSERT INTO mobile_invoice_captures (
      id, tenant_id, status, qr_raw, invoice_type, invoice_code, invoice_no, issue_date,
      check_code, total_amount, amount_without_tax, tax_amount, seller_name, seller_tax_no,
      buyer_name, buyer_tax_no, remark, verify_status, verify_provider, verify_message,
      verify_result_json, raw_json, attachments_json, reimburser_name, account_subject, version, sync_state, synced_at, created_at, updated_at
    ) VALUES (
      @id, @tenant_id, @status, @qr_raw, @invoice_type, @invoice_code, @invoice_no, @issue_date,
      @check_code, @total_amount, @amount_without_tax, @tax_amount, @seller_name, @seller_tax_no,
      @buyer_name, @buyer_tax_no, @remark, @verify_status, @verify_provider, @verify_message,
      @verify_result_json, @raw_json, @attachments_json, @reimburser_name, @account_subject, @version, @sync_state, @synced_at, @created_at, @updated_at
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
      version = excluded.version,
      sync_state = CASE
        WHEN mobile_invoice_captures.sync_state = 'ignored'
          THEN mobile_invoice_captures.sync_state
        WHEN mobile_invoice_captures.sync_state IN ('imported', 'ack_failed') AND excluded.status != 'pending'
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
    raw_json: JSON.stringify(item),
    attachments_json: JSON.stringify(Array.isArray(item.attachments) ? item.attachments : []),
    reimburser_name: text(item.reimburser_name || item.advance_payee_name || item.paid_by),
    account_subject: text(item.account_subject || item.accountSubject),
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

export async function pullMobileCaptures() {
  const config = getCaptureConfig()
  // 顺带把本地记账科目推送到云端，保证手机扫码时科目选择器可用且与电脑端一致。
  try {
    await pushAccountSubjects()
  } catch {
    // 科目推送失败不影响拉取扫码记录。
  }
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
  const ym = localYearMonth()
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
      info.fileHash = createHash('sha256').update(buffer).digest('hex')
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
  const url = new URL(`/api/fpgl/desktop/invoice-captures/${encodeURIComponent(capture.id)}/ack`, config.serverUrl)
  const res = await fetch(url, {
    method: 'POST',
    headers: mobileSyncHeaders(config, true),
    body: JSON.stringify({
      version: Number(capture.version || 1),
      status: 'imported',
      desktop_invoice_id: String(invoiceId),
      desktop_result: {
        imported_by: 'desktop_mobile_sync',
        payee_type: payeeType,
        payee_name: payeeType === 'advance' ? reimburserName : vendorPayeeName,
      },
    }),
  })
  if (!res.ok) {
    const body: any = await res.json().catch(() => ({}))
    throw new Error(body.message || body.error || `云端回写失败：${res.status}`)
  }
}

function resolveValidatedMobileTotalAmount(capture: any, options: ImportOptions): {
  totalAmount: number
  manualConfirmed: boolean
} {
  const manualOverride = num(options.confirmedTotalAmount)
  const capturedTotal = num(capture.total_amount)
  const amountWithoutTax = num(capture.amount_without_tax)
  if (manualOverride !== undefined) {
    if (manualOverride <= 0) {
      throw new Error('人工确认的含税总额必须大于 0 元')
    }
    return { totalAmount: Math.round(manualOverride * 100) / 100, manualConfirmed: true }
  }
  if (capturedTotal !== undefined && capturedTotal <= 0) {
    throw new Error('零金额或红字负数发票不能直接入库，请在待核实列表核对处理或忽略')
  }
  const isTraditionalUnverifiedOnlyNet =
    Boolean(text(capture.invoice_code)) &&
    text(capture.verify_status) !== 'verified' &&
    !text(capture.qr_raw).startsWith('MANUAL:') &&
    capturedTotal === undefined &&
    amountWithoutTax !== undefined
  if (isTraditionalUnverifiedOnlyNet || capturedTotal === undefined) {
    throw new Error('缺少已核实的含税总额（仅含不含税金额或尚未查验成功），已留在手机待核实列表，请核对票面补填含税总额后再写入')
  }
  return { totalAmount: Math.round(capturedTotal * 100) / 100, manualConfirmed: false }
}

function buildInvoiceData(capture: any, options: ImportOptions, downloadedAttachments: DownloadedAttachment[]) {
  const verifyResult = parseJson(capture.verify_result_json)
  const raw = parseJson(capture.raw_json)
  const sellerName = text(capture.seller_name)
  const proxyPayeeName = extractMobileProxyPayeeName(capture, verifyResult, raw)
  const vendorPayeeName = proxyPayeeName || sellerName
  const { totalAmount, manualConfirmed } = resolveValidatedMobileTotalAmount(capture, options)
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
  if (manualConfirmed && num(capture.total_amount) === undefined) {
    notes.push(`[人工确认含税总额] 扫码未返回含税总额（不含税金额 ${amountWithoutTax ?? '-'}），人工核对补填价税合计 ${totalAmount.toFixed(2)} 元。`)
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
    summary: subject?.summary || '',
    remark: itemListToRemark(verifyResult, text(capture.remark)),
    file_path: savedAttachments[0]?.localPath || '',
    file_hash: savedAttachments[0]?.fileHash || null,
    payee_type: payeeType,
    reimburser_name: reimburserName,
    payee_name: payeeName,
    pay_amount: totalAmount,
    payee_bank: payeeBank,
    payee_account: payeeAccount,
    payee_match_status: '',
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
    notes: notes.join('\n'),
  }
}

async function backfillMissingInvoiceAttachment(
  existing: { id: number; file_path: string; status: string; notes: string },
  capture: any
): Promise<void> {
  if (existing.file_path && fs.existsSync(existing.file_path)) return
  if (existing.status === '已报销') return
  const expected = attachmentListFromCapture(capture)
  if (!expected.length) return
  const downloaded = await downloadCaptureAttachments(capture)
  const saved = downloaded.filter((item) => item.localPath)
  const failed = downloaded.filter((item) => item.error)
  if (!saved.length && failed.length) {
    cleanupDownloadedAttachments(downloaded)
    throw new Error(`手机附件下载失败：${failed[0].error}`)
  }
  if (!saved.length) return
  const primary = saved[0]
  const keepPaths = new Set(saved.map((item) => item.localPath!).filter(Boolean))
  try {
    const cleanedNotes = existing.notes
      .split('\n')
      .filter((line) => !line.startsWith('[附件同步失败]'))
      .join('\n')
      .trim()
    getDb().prepare(`
      UPDATE invoice
      SET file_path = ?, file_hash = COALESCE(?, file_hash), notes = ?
      WHERE id = ? AND COALESCE(file_path, '') = ''
    `).run(primary.localPath || '', primary.fileHash || null, cleanedNotes, existing.id)
  } catch (error) {
    cleanupDownloadedAttachments(downloaded)
    throw error
  }
  cleanupDownloadedAttachments(downloaded, keepPaths)
}

async function importMobileCaptureRow(capture: any, options: ImportOptions): Promise<ImportResult> {
  if (capture.status === 'buyer_mismatch' || capture.sync_state === 'buyer_mismatch') {
    throw new Error('发票购方单位与当前绑定单位不一致，不能自动入库')
  }
  const existingInvoice = findExistingInvoiceRow(capture)
  if (existingInvoice) {
    await backfillMissingInvoiceAttachment(existingInvoice, capture)
    markMobileCaptureImported(capture.id, existingInvoice.id)
    let ackError = ''
    try {
      await ackRemoteImport(capture, existingInvoice.id, options)
    } catch (error: any) {
      getDb().prepare(`
        UPDATE mobile_invoice_captures
        SET sync_state = 'ack_failed'
        WHERE id = ?
      `).run(capture.id)
      ackError = error.message || String(error)
    }
    return { invoiceId: existingInvoice.id, ackError, reused: true }
  }

  // 入库前先校验含税总额有效且为正数，避免查验失败仅含不含税额或零/负金额票提前下载附件或静默入库。
  resolveValidatedMobileTotalAmount(capture, options)

  const expectedAttachments = attachmentListFromCapture(capture)
  const downloadedAttachments = await downloadCaptureAttachments(capture)
  const savedAttachments = downloadedAttachments.filter((item) => item.localPath)
  const failedAttachments = downloadedAttachments.filter((item) => item.error)
  if (expectedAttachments.length > 0 && failedAttachments.length > 0 && savedAttachments.length === 0) {
    cleanupDownloadedAttachments(downloadedAttachments)
    throw new Error(`手机附件下载失败：${failedAttachments[0].error}`)
  }

  const data = normalizeBlanksForInsert(buildInvoiceData(capture, options, downloadedAttachments))
  const hardDup = findHardDuplicate({
    qrRaw: data.qr_raw,
    fileHash: data.file_hash,
    invoiceNo: data.invoice_no,
    invoiceCode: data.invoice_code
  })
  if (hardDup?.existing?.id) {
    const reusedId = Number(hardDup.existing.id)
    const existingFilePath = text(hardDup.existing.file_path)
    if (!existingFilePath && savedAttachments.length > 0 && text(hardDup.existing.status) !== '已报销') {
      getDb().prepare(`
        UPDATE invoice
        SET file_path = ?, file_hash = COALESCE(?, file_hash)
        WHERE id = ? AND COALESCE(file_path, '') = ''
      `).run(savedAttachments[0].localPath || '', savedAttachments[0].fileHash || null, reusedId)
    } else {
      cleanupDownloadedAttachments(downloadedAttachments)
    }
    markMobileCaptureImported(capture.id, reusedId)
    let ackError = ''
    try {
      await ackRemoteImport(capture, reusedId, options)
    } catch (error: any) {
      getDb().prepare(`
        UPDATE mobile_invoice_captures
        SET sync_state = 'ack_failed'
        WHERE id = ?
      `).run(capture.id)
      ackError = error.message || String(error)
    }
    return { invoiceId: reusedId, ackError, reused: true }
  }
  let invoiceId = 0
  try {
    invoiceId = runInTransaction(() => {
      const bankResult = reconcileMobileBankAccount(data.payee_name, data.payee_bank, data.payee_account)
      if (bankResult.conflict) {
        data.payee_match_status = 'bank_conflict'
        const conflictNote = `[银行收款信息冲突，待人工核实] 卡号"${data.payee_account}"已登记于"${bankResult.existingOwner}"，与当前收款人"${data.payee_name}"不一致，核实修正前禁止生成报账支付数据。`
        data.notes = data.notes ? `${data.notes}\n${conflictNote}` : conflictNote
      }
      const id = Number((repos as any).invoice.insert(data))
      markMobileCaptureImported(capture.id, id)
      return id
    })
  } catch (error) {
    cleanupDownloadedAttachments(downloadedAttachments)
    throw error
  }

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
