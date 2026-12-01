const http = require('node:http')
const https = require('node:https')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { URL } = require('node:url')
const { DatabaseSync } = require('node:sqlite')

const DEFAULT_PORT = 8787
const DEFAULT_TENANT_ID = 'unt_demo'
const DEFAULT_TENANT_NAME = '演示单位'
const DEFAULT_DESKTOP_TOKEN = 'dev-desktop-token'

function loadLocalEnv(filePath) {
  if (!fs.existsSync(filePath)) return
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(trimmed)
    if (!match) continue
    const [, key, rawValue] = match
    if (process.env[key] !== undefined) continue
    process.env[key] = rawValue.replace(/^(['"])(.*)\1$/, '$2')
  }
}

loadLocalEnv(path.join(__dirname, '.env.local'))

function nowIso() {
  return new Date().toISOString()
}

const ALLOWED_ATTACHMENT_EXTS = new Set(['.pdf', '.ofd', '.jpg', '.jpeg', '.png', '.webp', '.bmp'])

function corsHeaders() {
  const allowedOrigin = process.env.FPGL_CORS_ORIGIN || 'http://127.0.0.1'
  return {
    'access-control-allow-origin': allowedOrigin,
    'access-control-allow-headers': 'authorization, content-type, x-tenant-id, x-tenant-name, x-tenant-code',
    'access-control-allow-methods': 'GET, POST, OPTIONS'
  }
}

function jsonResponse(res, statusCode, body) {
  const text = JSON.stringify(body)
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    ...corsHeaders()
  })
  res.end(text)
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let rejected = false
    req.on('data', (chunk) => {
      if (rejected) return
      size += chunk.length
      if (size > 2 * 1024 * 1024) {
        rejected = true
        reject(new HttpError(413, 'Payload too large'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (rejected) return
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new HttpError(400, 'Invalid JSON body'))
      }
    })
    req.on('error', (err) => {
      if (!rejected) reject(err)
    })
  })
}

function readRequestBuffer(req, maxBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let rejected = false
    req.on('data', (chunk) => {
      if (rejected) return
      size += chunk.length
      if (size > maxBytes) {
        rejected = true
        reject(new HttpError(413, '文件不能超过 10MB'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!rejected) resolve(Buffer.concat(chunks))
    })
    req.on('error', (err) => {
      if (!rejected) reject(err)
    })
  })
}

function parseContentDisposition(value) {
  const result = {}
  for (const part of String(value || '').split(';')) {
    const [rawKey, ...rawValue] = part.trim().split('=')
    if (!rawKey || !rawValue.length) continue
    result[rawKey.toLowerCase()] = rawValue.join('=').replace(/^"|"$/g, '')
  }
  return result
}

async function readMultipart(req) {
  const contentType = String(req.headers['content-type'] || '')
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i)
  if (!match) throw new HttpError(400, 'Missing multipart boundary')
  const boundaryText = match[1] || match[2]
  const body = await readRequestBuffer(req)
  const boundary = Buffer.from(`--${boundaryText}`)
  const headerSep = Buffer.from('\r\n\r\n')
  const fields = {}
  const files = []
  let cursor = body.indexOf(boundary)

  while (cursor !== -1) {
    cursor += boundary.length
    if (body[cursor] === 45 && body[cursor + 1] === 45) break
    if (body[cursor] === 13 && body[cursor + 1] === 10) cursor += 2

    const headerEnd = body.indexOf(headerSep, cursor)
    if (headerEnd === -1) break
    const headersText = body.slice(cursor, headerEnd).toString('utf8')
    const dataStart = headerEnd + headerSep.length
    const next = body.indexOf(Buffer.from(`\r\n--${boundaryText}`), dataStart)
    if (next === -1) break

    const headers = {}
    for (const line of headersText.split(/\r\n/)) {
      const pos = line.indexOf(':')
      if (pos > 0) headers[line.slice(0, pos).trim().toLowerCase()] = line.slice(pos + 1).trim()
    }
    const disposition = parseContentDisposition(headers['content-disposition'])
    const name = disposition.name || ''
    const data = body.slice(dataStart, next)
    if (disposition.filename) {
      files.push({
        fieldName: name,
        fileName: path.basename(disposition.filename),
        mimeType: headers['content-type'] || 'application/octet-stream',
        data
      })
    } else if (name) {
      fields[name] = data.toString('utf8')
    }
    cursor = next + 2
  }

  return { fields, files }
}

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message)
    this.statusCode = statusCode
  }
}

function base64url(input) {
  return Buffer.from(input).toString('base64url')
}

function signToken(payload, secret) {
  const body = base64url(JSON.stringify(payload))
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url')
  return `${body}.${sig}`
}

function verifyToken(token, secret) {
  const [body, sig] = String(token || '').split('.')
  if (!body || !sig) throw new HttpError(401, 'Invalid token')
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url')
  if (Buffer.byteLength(sig) !== Buffer.byteLength(expected)) throw new HttpError(401, 'Invalid token')
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    throw new HttpError(401, 'Invalid token')
  }
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
  if (payload.exp && Date.now() / 1000 > payload.exp) throw new HttpError(401, 'Token expired')
  return payload
}

function getBearer(req) {
  const header = req.headers.authorization || ''
  const match = String(header).match(/^Bearer\s+(.+)$/i)
  return match ? match[1].trim() : ''
}

function safeDecodePathParam(value) {
  try {
    return decodeURIComponent(String(value || ''))
  } catch {
    throw new HttpError(400, '请求路径编码无效')
  }
}

function requireMiniProgramUser(req, ctx) {
  const token = getBearer(req)
  if (!token) throw new HttpError(401, 'Missing token')
  const payload = verifyToken(token, ctx.sessionSecret)
  if (payload.kind !== 'mp' || !payload.sub) throw new HttpError(401, 'Invalid mini program token')
  if (payload.account_id) {
    const account = ctx.db.prepare('SELECT status FROM mobile_accounts WHERE id = ?').get(payload.account_id)
    if (!account || account.status !== 'active') {
      throw new HttpError(401, '扫码账号已停用或不存在')
    }
  }
  return payload
}

function requireDesktopClient(req, ctx) {
  const token = getBearer(req)
  const expected = ctx.desktopToken
  if (!token || token !== expected) throw new HttpError(401, 'Invalid desktop token')
  const tenantId = ctx.allowDesktopTenantOverride
    ? String(req.headers['x-tenant-id'] || ctx.desktopTenantId || DEFAULT_TENANT_ID)
    : ctx.desktopTenantId || DEFAULT_TENANT_ID
  const rawName = req.headers['x-tenant-name']
  const rawCode = req.headers['x-tenant-code']
  if (rawName) {
    let decodedName = ''
    try {
      decodedName = decodeURIComponent(String(rawName)).trim()
    } catch {
      decodedName = String(rawName).trim()
    }
    if (decodedName) {
      seedUnit(ctx.db, tenantId, decodedName, stringOrNull(rawCode, 80) || '')
      ctx.db.prepare(`
        UPDATE units
        SET name = ?, code = CASE WHEN ? != '' THEN ? ELSE code END, updated_at = ?
        WHERE id = ? AND (name = ? OR name = '')
      `).run(
        decodedName,
        stringOrNull(rawCode, 80) || '',
        stringOrNull(rawCode, 80) || '',
        nowIso(),
        tenantId,
        DEFAULT_TENANT_NAME
      )
    }
  }
  return {
    tenant_id: tenantId
  }
}

function requireAdminClient(req, ctx) {
  // 未配置 FPGL_ADMIN_TOKEN 时整组管理端接口视为不存在，避免默认口令暴露全租户数据。
  if (!ctx.adminToken) throw new HttpError(404, 'Not found')
  const token = getBearer(req)
  const expected = ctx.adminToken
  const left = Buffer.from(String(token || ''))
  const right = Buffer.from(String(expected))
  const ok = left.length === right.length && crypto.timingSafeEqual(left, right)
  if (!ok) throw new HttpError(401, 'Invalid admin token')
  return { kind: 'admin' }
}

function stringOrNull(value, max = 500) {
  if (value === undefined || value === null) return null
  const text = String(value).trim()
  return text ? text.slice(0, max) : null
}

function numberOrNull(value) {
  if (value === undefined || value === null || value === '') return null
  const num = Number(String(value).replace(/[,\s]/g, ''))
  return Number.isFinite(num) ? num : null
}

function normalizeStatus(value) {
  const allowed = new Set(['pending', 'buyer_mismatch', 'pulled', 'imported', 'duplicate', 'rejected', 'error'])
  const status = stringOrNull(value, 32) || 'pending'
  if (!allowed.has(status)) throw new HttpError(400, 'Invalid status')
  return status
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
}

function sanitizeFileName(name) {
  const fallback = `attachment_${Date.now()}`
  return path.basename(String(name || fallback))
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 120) || fallback
}

function extensionFromFile(fileName, mimeType) {
  const ext = path.extname(fileName || '').toLowerCase()
  if (ext) {
    if (!ALLOWED_ATTACHMENT_EXTS.has(ext)) {
      throw new HttpError(400, `不支持的附件格式「${ext}」，仅允许 PDF、OFD 或常见图片`)
    }
    return ext
  }
  const map = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/bmp': '.bmp',
    'application/pdf': '.pdf',
    'application/ofd': '.ofd'
  }
  const resolved = map[String(mimeType || '').toLowerCase()]
  if (!resolved) {
    throw new HttpError(400, '不支持的附件类型，仅允许 PDF、OFD 或常见图片')
  }
  return resolved
}

function streamAttachmentFile(res, filePath, row, disposition) {
  const safeContentType = ALLOWED_ATTACHMENT_EXTS.has(path.extname(filePath).toLowerCase())
    ? (row.mime_type || 'application/octet-stream')
    : 'application/octet-stream'
  const safeDisposition = safeContentType.startsWith('image/') || safeContentType === 'application/pdf'
    ? disposition
    : 'attachment'
  const stat = fs.statSync(filePath)
  res.writeHead(200, {
    'content-type': safeContentType,
    'content-length': stat.size,
    'x-content-type-options': 'nosniff',
    'content-disposition': `${safeDisposition}; filename="${encodeURIComponent(row.file_name || row.id)}"`
  })
  const stream = fs.createReadStream(filePath)
  stream.on('error', () => {
    if (!res.headersSent) {
      jsonResponse(res, 500, { ok: false, error: '附件读取失败' })
    } else {
      res.destroy()
    }
  })
  stream.pipe(res)
}

function attachmentStorageKey(tenantId, captureId, attachmentId, ext) {
  const safeTenant = sanitizeFileName(tenantId)
  const safeCapture = sanitizeFileName(captureId)
  return path.join(safeTenant, safeCapture, `${attachmentId}${ext}`)
}

function attachmentAbsolutePath(ctx, storageKey) {
  const base = path.resolve(ctx.attachmentDir)
  const target = path.resolve(base, storageKey)
  if (!target.startsWith(base + path.sep) && target !== base) {
    throw new HttpError(400, 'Invalid attachment path')
  }
  return target
}

function attachmentView(row) {
  return {
    id: row.id,
    capture_id: row.capture_id,
    file_name: row.file_name,
    mime_type: row.mime_type,
    file_size: row.file_size,
    sha256: row.sha256,
    created_at: row.created_at
  }
}

function listAttachments(db, captureId) {
  return db.prepare(`
    SELECT * FROM invoice_attachments
    WHERE capture_id = ?
    ORDER BY created_at ASC
  `).all(captureId).map(attachmentView)
}

function openDb(dbPath) {
  ensureDir(path.dirname(dbPath))
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA synchronous = NORMAL;')
  db.exec('PRAGMA busy_timeout = 5000;')
  db.exec('PRAGMA foreign_keys = ON;')
  migrate(db)
  seedDemoTenant(db)
  return db
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS units (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      wechat_openid TEXT NOT NULL UNIQUE,
      wechat_unionid TEXT,
      name TEXT,
      phone TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS unit_members (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(tenant_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS mobile_accounts (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mobile_account_units (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(account_id, tenant_id)
    );

    CREATE TABLE IF NOT EXISTS desktop_clients (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      device_id TEXT NOT NULL,
      device_name TEXT,
      license_key TEXT,
      status TEXT NOT NULL,
      last_seen_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(tenant_id, device_id)
    );

    CREATE TABLE IF NOT EXISTS invoice_captures (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      created_by TEXT NOT NULL,
      source TEXT NOT NULL,
      status TEXT NOT NULL,
      qr_raw TEXT,
      invoice_type TEXT,
      invoice_code TEXT,
      invoice_no TEXT,
      issue_date TEXT,
      check_code TEXT,
      total_amount NUMERIC,
      amount_without_tax NUMERIC,
      tax_amount NUMERIC,
      seller_name TEXT,
      seller_tax_no TEXT,
      buyer_name TEXT,
      buyer_tax_no TEXT,
      reimburser_name TEXT,
      remark TEXT,
      client_request_id TEXT NOT NULL,
      desktop_invoice_id TEXT,
      desktop_result TEXT,
      duplicate_reason TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(tenant_id, client_request_id)
    );

    CREATE TABLE IF NOT EXISTS account_subjects (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      dept_eco_class TEXT,
      default_summary TEXT,
      sort_order INTEGER,
      is_common INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      UNIQUE(tenant_id, name)
    );

    CREATE INDEX IF NOT EXISTS idx_account_subjects_tenant
      ON account_subjects(tenant_id, is_common DESC, sort_order, name);

    CREATE TABLE IF NOT EXISTS invoice_attachments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      capture_id TEXT NOT NULL,
      storage_key TEXT NOT NULL,
      file_name TEXT,
      mime_type TEXT,
      file_size INTEGER,
      sha256 TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_invoice_attachments_capture
      ON invoice_attachments(capture_id, created_at);

    CREATE TABLE IF NOT EXISTS sync_events (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_invoice_captures_tenant_status_updated
      ON invoice_captures(tenant_id, status, updated_at);

    CREATE INDEX IF NOT EXISTS idx_invoice_captures_tenant_invoice_no
      ON invoice_captures(tenant_id, invoice_no);

    CREATE INDEX IF NOT EXISTS idx_invoice_captures_tenant_qr_raw
      ON invoice_captures(tenant_id, qr_raw);
  `)
  ensureColumn(db, 'invoice_captures', 'verify_status', 'TEXT')
  ensureColumn(db, 'invoice_captures', 'verify_provider', 'TEXT')
  ensureColumn(db, 'invoice_captures', 'verify_message', 'TEXT')
  ensureColumn(db, 'invoice_captures', 'verify_raw', 'TEXT')
  ensureColumn(db, 'invoice_captures', 'verified_at', 'TEXT')
  ensureColumn(db, 'invoice_captures', 'reimburser_name', 'TEXT')
  ensureColumn(db, 'invoice_captures', 'account_subject', 'TEXT')
}

function ensureColumn(db, tableName, columnName, columnSql) {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all()
  if (!rows.some((row) => row.name === columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnSql}`)
  }
}

function seedDemoTenant(db) {
  seedUnit(db, DEFAULT_TENANT_ID, DEFAULT_TENANT_NAME, 'DEMO')
}

function seedUnit(db, id, name, code) {
  const now = nowIso()
  db.prepare(`
    INSERT OR IGNORE INTO units (id, name, code, status, created_at, updated_at)
    VALUES (?, ?, ?, 'active', ?, ?)
  `).run(id, name, code || '', now, now)
}

function randomId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`
}

function event(db, tenantId, entityType, entityId, eventType, payload) {
  db.prepare(`
    INSERT INTO sync_events (id, tenant_id, entity_type, entity_id, event_type, payload_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(randomId('evt'), tenantId, entityType, entityId, eventType, JSON.stringify(payload || {}), nowIso())
}

function getMembership(db, tenantId, userId) {
  return db.prepare(`
    SELECT * FROM unit_members
    WHERE tenant_id = ? AND user_id = ? AND status = 'active'
  `).get(tenantId, userId)
}

function ensureMembership(db, tenantId, userId, role) {
  const now = nowIso()
  db.prepare(`
    INSERT OR IGNORE INTO unit_members (id, tenant_id, user_id, role, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'active', ?, ?)
  `).run(randomId('mem'), tenantId, userId, role || 'staff', now, now)
  db.prepare(`
    UPDATE unit_members
    SET role = ?, status = 'active', updated_at = ?
    WHERE tenant_id = ? AND user_id = ?
  `).run(role || 'staff', now, tenantId, userId)
}

function listUnitsForUser(db, userId) {
  return db.prepare(`
    SELECT u.id, u.name, u.code, m.role
    FROM unit_members m
    JOIN units u ON u.id = m.tenant_id
    WHERE m.user_id = ? AND m.status = 'active' AND u.status = 'active'
    ORDER BY u.created_at ASC
  `).all(userId)
}

function normalizeAccountName(value) {
  const text = stringOrNull(value, 80)
  return text ? text.toLowerCase() : null
}

function hashPassword(password) {
  const iterations = 120000
  const salt = crypto.randomBytes(16).toString('base64url')
  const hash = crypto.pbkdf2Sync(String(password), salt, iterations, 32, 'sha256').toString('base64url')
  return `pbkdf2_sha256$${iterations}$${salt}$${hash}`
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split('$')
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false
  const iterations = Number(parts[1])
  if (!Number.isSafeInteger(iterations) || iterations < 10000) return false
  const expected = Buffer.from(parts[3], 'base64url')
  const actual = crypto.pbkdf2Sync(String(password), parts[2], iterations, expected.length, 'sha256')
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
}

function ensureAccountUnitMembership(db, accountId, tenantId, role) {
  const now = nowIso()
  db.prepare(`
    INSERT OR IGNORE INTO mobile_account_units (id, account_id, tenant_id, role, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'active', ?, ?)
  `).run(randomId('mau'), accountId, tenantId, role || 'staff', now, now)
  db.prepare(`
    UPDATE mobile_account_units
    SET role = ?, status = 'active', updated_at = ?
    WHERE account_id = ? AND tenant_id = ?
  `).run(role || 'staff', now, accountId, tenantId)
}

function seedConfiguredMobileAccount(db, ctx) {
  const username = normalizeAccountName(ctx.mobileDemoUsername)
  const password = stringOrNull(ctx.mobileDemoPassword, 200)
  if (!username || !password) return
  const now = nowIso()
  const existing = db.prepare('SELECT * FROM mobile_accounts WHERE username = ?').get(username)
  const displayName = stringOrNull(ctx.mobileDemoDisplayName, 80) || username
  let accountId = existing && existing.id
  if (existing) {
    db.prepare(`
      UPDATE mobile_accounts
      SET display_name = ?, status = 'active', updated_at = ?
      WHERE id = ?
    `).run(displayName, now, existing.id)
  } else {
    accountId = randomId('acct')
    db.prepare(`
      INSERT INTO mobile_accounts (id, username, password_hash, display_name, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'active', ?, ?)
    `).run(accountId, username, hashPassword(password), displayName, now, now)
  }
  ensureAccountUnitMembership(db, accountId, ctx.defaultTenantId, 'owner')
}

function authenticateMobileAccount(db, username, password) {
  const accountName = normalizeAccountName(username)
  const rawPassword = stringOrNull(password, 200)
  if (!accountName || !rawPassword) return null
  const account = db.prepare(`
    SELECT * FROM mobile_accounts WHERE username = ? AND status = 'active'
  `).get(accountName)
  if (!account || !verifyPassword(rawPassword, account.password_hash)) return null
  return account
}

function changeMobileAccountPassword(db, accountId, oldPassword, newPassword) {
  const oldRaw = stringOrNull(oldPassword, 200)
  const nextRaw = stringOrNull(newPassword, 200)
  if (!oldRaw || !nextRaw) throw new HttpError(400, '请输入原密码和新密码')
  if (nextRaw.length < 6) throw new HttpError(400, '新密码至少 6 位')
  const account = db.prepare(`
    SELECT * FROM mobile_accounts WHERE id = ? AND status = 'active'
  `).get(accountId)
  if (!account) throw new HttpError(404, '账号不存在')
  if (!verifyPassword(oldRaw, account.password_hash)) throw new HttpError(401, '原密码错误')
  db.prepare(`
    UPDATE mobile_accounts SET password_hash = ?, updated_at = ? WHERE id = ?
  `).run(hashPassword(nextRaw), nowIso(), account.id)
  return account
}

function syncUserMembershipsFromAccount(db, userId, accountId) {
  const now = nowIso()
  const units = db.prepare(`
    SELECT tenant_id, role
    FROM mobile_account_units
    WHERE account_id = ? AND status = 'active'
  `).all(accountId)
  db.prepare('UPDATE unit_members SET status = ?, updated_at = ? WHERE user_id = ?')
    .run('disabled', now, userId)
  for (const unit of units) {
    ensureMembership(db, unit.tenant_id, userId, unit.role)
  }
  return listUnitsForUser(db, userId)
}

function upsertUser(db, openid, unionid, displayName) {
  const now = nowIso()
  const safeName = stringOrNull(displayName, 80)
  const existing = db.prepare('SELECT * FROM users WHERE wechat_openid = ?').get(openid)
  if (existing) {
    db.prepare(`
      UPDATE users
      SET wechat_unionid = COALESCE(?, wechat_unionid),
          name = COALESCE(?, name),
          updated_at = ?
      WHERE id = ?
    `).run(unionid || null, safeName, now, existing.id)
    return db.prepare('SELECT * FROM users WHERE id = ?').get(existing.id)
  }
  const user = {
    id: randomId('usr'),
    wechat_openid: openid,
    wechat_unionid: unionid || null,
    name: safeName,
    phone: null,
    status: 'active',
    created_at: now,
    updated_at: now
  }
  db.prepare(`
    INSERT INTO users (id, wechat_openid, wechat_unionid, name, phone, status, created_at, updated_at)
    VALUES (@id, @wechat_openid, @wechat_unionid, @name, @phone, @status, @created_at, @updated_at)
  `).run(user)
  return user
}

function requestWechatSession(code, ctx) {
  return new Promise((resolve, reject) => {
    if (!ctx.wechatAppId || !ctx.wechatAppSecret) {
      const hash = crypto.createHash('sha256').update(String(code || 'dev')).digest('hex').slice(0, 24)
      resolve({ openid: `dev_${hash}`, unionid: null, dev: true })
      return
    }
    const url = new URL('https://api.weixin.qq.com/sns/jscode2session')
    url.searchParams.set('appid', ctx.wechatAppId)
    url.searchParams.set('secret', ctx.wechatAppSecret)
    url.searchParams.set('js_code', String(code || ''))
    url.searchParams.set('grant_type', 'authorization_code')
    const req = https.get(url, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => {
        try {
          const data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (data.errcode) {
            reject(new HttpError(401, data.errmsg || 'WeChat login failed'))
            return
          }
          resolve({ openid: data.openid, unionid: data.unionid || null, dev: false })
        } catch (error) {
          reject(error)
        }
      })
    })
    req.setTimeout(10000, () => {
      req.destroy(new HttpError(504, '微信登录验证超时'))
    })
    req.on('error', reject)
  })
}

function captureView(row) {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    created_by: row.created_by,
    status: row.status,
    qr_raw: row.qr_raw,
    invoice_type: row.invoice_type,
    invoice_code: row.invoice_code,
    invoice_no: row.invoice_no,
    issue_date: row.issue_date,
    check_code: row.check_code,
    total_amount: row.total_amount,
    amount_without_tax: row.amount_without_tax,
    tax_amount: row.tax_amount,
    seller_name: row.seller_name,
    seller_tax_no: row.seller_tax_no,
    buyer_name: row.buyer_name,
    buyer_tax_no: row.buyer_tax_no,
    reimburser_name: row.reimburser_name,
    account_subject: row.account_subject,
    remark: row.remark,
    desktop_invoice_id: row.desktop_invoice_id,
    desktop_result: row.desktop_result ? JSON.parse(row.desktop_result) : null,
    duplicate_reason: row.duplicate_reason,
    verify_status: row.verify_status,
    verify_provider: row.verify_provider,
    verify_message: row.verify_message,
    verify_result: row.verify_raw ? safeJsonParse(row.verify_raw) : null,
    verified_at: row.verified_at,
    attachment_count: Number(row.attachment_count || 0),
    attachments: Array.isArray(row.attachments) ? row.attachments : undefined,
    version: row.version,
    created_at: row.created_at,
    updated_at: row.updated_at
  }
}

function safeJsonParse(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function findDeepValue(source, keys) {
  if (!source || typeof source !== 'object') return null
  const queue = [source]
  const lowered = new Set(keys.map((key) => String(key).toLowerCase()))
  while (queue.length) {
    const current = queue.shift()
    if (!current || typeof current !== 'object') continue
    for (const [key, value] of Object.entries(current)) {
      if (lowered.has(String(key).toLowerCase()) && value !== undefined && value !== null && value !== '') {
        return value
      }
      if (value && typeof value === 'object') queue.push(value)
    }
  }
  return null
}

function normalizeVerifiedInvoice(raw, fallbackFields) {
  const amountWithoutTax = numberOrNull(findDeepValue(raw, [
    'amount_without_tax', 'amountWithoutTax', 'invoiceAmt', 'hjje', 'jehj', 'bhsje', '金额合计', '不含税金额'
  ]))
  const taxAmount = numberOrNull(findDeepValue(raw, [
    'tax_amount', 'taxAmount', 'totalTaxAmt', 'sehj', 'tax', '税额合计', '税额'
  ]))
  const totalAmount = numberOrNull(findDeepValue(raw, [
    'total_amount', 'totalAmount', 'totalAmt', 'jshj', '价税合计', '价税合计金额'
  ]))
  return {
    invoice_type: stringOrNull(findDeepValue(raw, ['invoice_type', 'invoiceType', 'fpzl', 'fplx', '发票类型']), 80) || fallbackFields.invoice_type,
    invoice_code: stringOrNull(findDeepValue(raw, ['invoice_code', 'invoiceCode', 'fpdm', '发票代码']), 40) || fallbackFields.invoice_code,
    invoice_no: stringOrNull(findDeepValue(raw, ['invoice_no', 'invoiceNo', 'fphm', '发票号码']), 80) || fallbackFields.invoice_no,
    issue_date: stringOrNull(findDeepValue(raw, ['issue_date', 'issueDate', 'kprq', '开票日期']), 20) || fallbackFields.issue_date,
    check_code: stringOrNull(findDeepValue(raw, ['check_code', 'checkCode', 'jym', '校验码']), 80) || fallbackFields.check_code,
    amount_without_tax: amountWithoutTax ?? fallbackFields.amount_without_tax,
    tax_amount: taxAmount ?? fallbackFields.tax_amount,
    total_amount: totalAmount ?? fallbackFields.total_amount,
    seller_name: stringOrNull(findDeepValue(raw, ['seller_name', 'sellerName', 'salerName', 'xfmc', 'xhdwmc', '销方名称', '销售方名称']), 200) || fallbackFields.seller_name,
    seller_tax_no: stringOrNull(findDeepValue(raw, ['seller_tax_no', 'sellerTaxNo', 'salerTaxNo', 'xfsbh', 'xhdwsbh', '销方税号', '销售方税号']), 80) || fallbackFields.seller_tax_no,
    buyer_name: stringOrNull(findDeepValue(raw, ['buyer_name', 'buyerName', 'gfmc', 'ghdwmc', '购方名称', '购买方名称']), 200) || fallbackFields.buyer_name,
    buyer_tax_no: stringOrNull(findDeepValue(raw, ['buyer_tax_no', 'buyerTaxNo', 'gfsbh', 'ghdwsbh', '购方税号', '购买方税号']), 80) || fallbackFields.buyer_tax_no,
    invoice_status: stringOrNull(findDeepValue(raw, ['invoice_status', 'invoiceStatus', 'fpzt', 'status', '发票状态']), 80),
  }
}

function buildShulianyunQuery(fields) {
  const invoiceNo = stringOrNull(fields.invoice_no, 80)
  const invoiceDate = stringOrNull(fields.issue_date, 20)
  const hasInvoiceCode = Boolean(stringOrNull(fields.invoice_code, 40))
  const primaryAmount = hasInvoiceCode ? fields.amount_without_tax : fields.total_amount
  const secondaryAmount = hasInvoiceCode ? fields.total_amount : fields.amount_without_tax
  const invoiceAmt = primaryAmount !== null && primaryAmount !== undefined
    ? String(primaryAmount)
    : secondaryAmount !== null && secondaryAmount !== undefined
      ? String(secondaryAmount)
      : ''
  if (!invoiceNo || !invoiceDate || !invoiceAmt) {
    return { error: '缺少发票号码、开票日期或查验金额' }
  }
  const query = new URLSearchParams()
  if (fields.invoice_code) query.set('invoiceCode', fields.invoice_code)
  query.set('invoiceNo', invoiceNo)
  query.set('invoiceDate', invoiceDate)
  query.set('invoiceAmt', invoiceAmt)
  if (fields.check_code) query.set('verCode', fields.check_code)
  return { query }
}

function requestJson(url, headers = {}, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        try {
          const json = text ? JSON.parse(text) : {}
          if (res.statusCode < 200 || res.statusCode >= 300) {
            const error = new Error(json.message || json.error || `HTTP ${res.statusCode}`)
            error.raw = json
            reject(error)
            return
          }
          resolve(json)
        } catch (error) {
          reject(error)
        }
      })
    })
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('发票查验接口响应超时'))
    })
    req.on('error', reject)
  })
}

function isVerifySuccess(raw) {
  const successValue = findDeepValue(raw, ['success', 'ok', 'valid'])
  if (successValue === true || successValue === 'true' || successValue === 1 || successValue === '1') return true
  const code = String(findDeepValue(raw, ['code', 'status', 'errcode', 'errorCode']) ?? '').toLowerCase()
  if (['0', '200', 'success', 'ok'].includes(code)) return true
  return Boolean(findDeepValue(raw, ['xfmc', 'sellerName', 'seller_name', 'jshj', 'totalAmount']))
}

function extractVerifyMessage(raw, fallback) {
  return stringOrNull(findDeepValue(raw, ['message', 'msg', 'reason', 'error', 'errmsg', '错误信息']), 500) || fallback || ''
}

async function verifyInvoiceWithProvider(fields, ctx) {
  if (!ctx.verifyOnCapture || !ctx.shulianyunAppCode) {
    return null
  }
  if (ctx.invoiceVerifyProvider !== 'shulianyun') {
    return null
  }
  const built = buildShulianyunQuery(fields)
  if (built.error) {
    return {
      status: 'skipped',
      provider: 'shulianyun',
      message: built.error,
      raw: null,
      fields,
    }
  }
  const url = `https://slyreceipt.market.alicloudapi.com/invoice/check?${built.query.toString()}`
  try {
    const raw = await requestJson(url, {
      Authorization: `APPCODE ${ctx.shulianyunAppCode}`,
    })
    const verifiedFields = normalizeVerifiedInvoice(raw, fields)
    return {
      status: isVerifySuccess(raw) ? 'verified' : 'failed',
      provider: 'shulianyun',
      message: extractVerifyMessage(raw, isVerifySuccess(raw) ? '查验成功' : '查验失败'),
      raw,
      fields: verifiedFields,
    }
  } catch (error) {
    return {
      status: 'error',
      provider: 'shulianyun',
      message: error.message || String(error),
      raw: error.raw || null,
      fields,
    }
  }
}

function updateCaptureVerification(db, id, tenantId, verification) {
  if (!verification) return
  const fields = verification.fields || {}
  db.prepare(`
    UPDATE invoice_captures
    SET invoice_type = COALESCE(?, invoice_type),
        invoice_code = COALESCE(?, invoice_code),
        invoice_no = COALESCE(?, invoice_no),
        issue_date = COALESCE(?, issue_date),
        check_code = COALESCE(?, check_code),
        total_amount = COALESCE(?, total_amount),
        amount_without_tax = COALESCE(?, amount_without_tax),
        tax_amount = COALESCE(?, tax_amount),
        seller_name = COALESCE(?, seller_name),
        seller_tax_no = COALESCE(?, seller_tax_no),
        buyer_name = COALESCE(?, buyer_name),
        buyer_tax_no = COALESCE(?, buyer_tax_no),
        verify_status = ?,
        verify_provider = ?,
        verify_message = ?,
        verify_raw = ?,
        verified_at = ?,
        updated_at = ?
    WHERE id = ? AND tenant_id = ?
  `).run(
    fields.invoice_type,
    fields.invoice_code,
    fields.invoice_no,
    fields.issue_date,
    fields.check_code,
    fields.total_amount,
    fields.amount_without_tax,
    fields.tax_amount,
    fields.seller_name,
    fields.seller_tax_no,
    fields.buyer_name,
    fields.buyer_tax_no,
    verification.status,
    verification.provider,
    verification.message,
    verification.raw ? JSON.stringify(verification.raw) : null,
    nowIso(),
    nowIso(),
    id,
    tenantId
  )
}

function findDuplicateHint(db, tenantId, fields, qrRaw, excludeId) {
  const exclude = excludeId || ''
  if (qrRaw) {
    const hit = db.prepare(`
      SELECT id FROM invoice_captures
      WHERE tenant_id = ? AND qr_raw = ? AND id != ? LIMIT 1
    `).get(tenantId, qrRaw, exclude)
    if (hit) return { layer: 'qr_raw', existing_id: hit.id }
  }
  if (fields.invoice_no) {
    const code = fields.invoice_code || ''
    const hit = db.prepare(`
      SELECT id FROM invoice_captures
      WHERE tenant_id = ? AND invoice_no = ? AND COALESCE(invoice_code, '') = ? AND id != ? LIMIT 1
    `).get(tenantId, fields.invoice_no, code, exclude)
    if (hit) return { layer: 'invoice_no', existing_id: hit.id }
  }
  if (fields.seller_name && fields.issue_date && fields.total_amount !== null) {
    const hit = db.prepare(`
      SELECT id FROM invoice_captures
      WHERE tenant_id = ? AND seller_name = ? AND issue_date = ? AND total_amount = ? AND id != ? LIMIT 1
    `).get(tenantId, fields.seller_name, fields.issue_date, fields.total_amount, exclude)
    if (hit) return { layer: 'seller_date_amount', existing_id: hit.id }
  }
  return null
}

function findReusableCapture(db, tenantId, fields, qrRaw) {
  if (qrRaw) {
    const row = db.prepare(`
      SELECT * FROM invoice_captures
      WHERE tenant_id = ? AND qr_raw = ?
      ORDER BY created_at ASC
      LIMIT 1
    `).get(tenantId, qrRaw)
    if (row) return { row, hint: { layer: 'qr_raw', existing_id: row.id } }
  }
  if (fields.invoice_no) {
    const code = fields.invoice_code || ''
    const row = db.prepare(`
      SELECT * FROM invoice_captures
      WHERE tenant_id = ? AND invoice_no = ? AND COALESCE(invoice_code, '') = ?
      ORDER BY created_at ASC
      LIMIT 1
    `).get(tenantId, fields.invoice_no, code)
    if (row) return { row, hint: { layer: 'invoice_no', existing_id: row.id } }
  }
  return null
}

function normalizeCaptureFields(payload) {
  const fields = payload && typeof payload.fields === 'object' ? payload.fields : {}
  return {
    invoice_type: stringOrNull(fields.invoice_type || fields.invoiceType, 80),
    invoice_code: stringOrNull(fields.invoice_code || fields.invoiceCode, 40),
    invoice_no: stringOrNull(fields.invoice_no || fields.invoiceNo, 80),
    issue_date: stringOrNull(fields.issue_date || fields.issueDate, 20),
    check_code: stringOrNull(fields.check_code || fields.checkCode, 80),
    total_amount: numberOrNull(fields.total_amount || fields.totalAmount),
    amount_without_tax: numberOrNull(fields.amount_without_tax || fields.amountWithoutTax),
    tax_amount: numberOrNull(fields.tax_amount || fields.taxAmount),
    seller_name: stringOrNull(fields.seller_name || fields.sellerName, 200),
    seller_tax_no: stringOrNull(fields.seller_tax_no || fields.sellerTaxNo, 80),
    buyer_name: stringOrNull(fields.buyer_name || fields.buyerName, 200),
    buyer_tax_no: stringOrNull(fields.buyer_tax_no || fields.buyerTaxNo, 80)
  }
}

function normalizeUnitCompareName(value) {
  return String(value || '')
    .replace(/\s+/g, '')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .trim()
}

function isBuyerMismatchForTenant(db, tenantId, buyerName) {
  const buyer = normalizeUnitCompareName(buyerName)
  if (!buyer) return false
  const unit = db.prepare('SELECT name FROM units WHERE id = ?').get(tenantId)
  const unitName = normalizeUnitCompareName(unit && unit.name)
  if (!unitName) return false
  return buyer !== unitName
}

async function handleMiniProgramSession(req, res, ctx) {
  const body = await readJson(req)
  const account = authenticateMobileAccount(ctx.db, body.account || body.username, body.password)
  if (!account) throw new HttpError(401, '账号或密码错误')
  const wxSession = await requestWechatSession(body.code, ctx)
  if (!wxSession.openid) throw new HttpError(401, 'Missing WeChat OpenID')
  const user = upsertUser(ctx.db, wxSession.openid, wxSession.unionid, account.display_name || account.username)
  const units = syncUserMembershipsFromAccount(ctx.db, user.id, account.id)
  if (!units.length) throw new HttpError(403, '账号未绑定单位')
  const token = signToken({
    kind: 'mp',
    sub: user.id,
    account_id: account.id,
    openid: wxSession.openid,
    exp: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60
  }, ctx.sessionSecret)
  jsonResponse(res, 200, {
    token,
    user: {
      id: user.id,
      name: account.display_name || user.name || account.username,
      account: account.username,
      dev_login: Boolean(wxSession.dev)
    },
    units
  })
}

async function handleChangePassword(req, res, ctx, user) {
  const body = await readJson(req)
  if (!user.account_id) throw new HttpError(401, 'Invalid account token')
  changeMobileAccountPassword(
    ctx.db,
    user.account_id,
    body.old_password || body.oldPassword,
    body.new_password || body.newPassword
  )
  jsonResponse(res, 200, { ok: true })
}

async function handleCreateCapture(req, res, ctx, user) {
  const body = await readJson(req)
  const tenantId = stringOrNull(body.tenant_id, 80)
  if (!tenantId) throw new HttpError(400, 'Missing tenant_id')
  if (!getMembership(ctx.db, tenantId, user.sub)) throw new HttpError(403, 'No access to tenant')

  const clientRequestId = stringOrNull(body.client_request_id, 120)
  if (!clientRequestId) throw new HttpError(400, 'Missing client_request_id')

  const existing = ctx.db.prepare(`
    SELECT * FROM invoice_captures WHERE tenant_id = ? AND client_request_id = ?
  `).get(tenantId, clientRequestId)
  if (existing) {
    jsonResponse(res, 200, {
      ...captureView(existing),
      duplicate_hint: findDuplicateHint(ctx.db, tenantId, normalizeCaptureFields({ fields: existing }), existing.qr_raw, existing.id)
    })
    return
  }

  const fields = normalizeCaptureFields(body)
  const qrRaw = stringOrNull(body.qr_raw || body.qrRaw, 4000)
  if (!qrRaw && !fields.invoice_no) throw new HttpError(400, 'Missing qr_raw or invoice_no')
  const reusable = findReusableCapture(ctx.db, tenantId, fields, qrRaw)
  if (reusable) {
    event(ctx.db, tenantId, 'invoice_capture', reusable.row.id, 'duplicate_reused', {
      by: user.sub,
      client_request_id: clientRequestId,
      duplicate_hint: reusable.hint
    })
    jsonResponse(res, 200, {
      ...captureView(reusable.row),
      duplicate_hint: reusable.hint,
      duplicate_reused: true
    })
    return
  }
  const verification = await verifyInvoiceWithProvider(fields, ctx)
  const verifiedFields = verification && verification.fields ? verification.fields : {}
  const finalFields = {
    invoice_type: verifiedFields.invoice_type ?? fields.invoice_type,
    invoice_code: verifiedFields.invoice_code ?? fields.invoice_code,
    invoice_no: verifiedFields.invoice_no ?? fields.invoice_no,
    issue_date: verifiedFields.issue_date ?? fields.issue_date,
    check_code: verifiedFields.check_code ?? fields.check_code,
    total_amount: verifiedFields.total_amount ?? fields.total_amount,
    amount_without_tax: verifiedFields.amount_without_tax ?? fields.amount_without_tax,
    tax_amount: verifiedFields.tax_amount ?? fields.tax_amount,
    seller_name: verifiedFields.seller_name ?? fields.seller_name,
    seller_tax_no: verifiedFields.seller_tax_no ?? fields.seller_tax_no,
    buyer_name: verifiedFields.buyer_name ?? fields.buyer_name,
    buyer_tax_no: verifiedFields.buyer_tax_no ?? fields.buyer_tax_no
  }
  const reusableAfterVerify = (finalFields.invoice_no && finalFields.invoice_no !== fields.invoice_no)
    ? findReusableCapture(ctx.db, tenantId, finalFields, qrRaw)
    : null
  if (reusableAfterVerify) {
    event(ctx.db, tenantId, 'invoice_capture', reusableAfterVerify.row.id, 'duplicate_reused', {
      by: user.sub,
      client_request_id: clientRequestId,
      duplicate_hint: reusableAfterVerify.hint
    })
    jsonResponse(res, 200, {
      ...captureView(reusableAfterVerify.row),
      duplicate_hint: reusableAfterVerify.hint,
      duplicate_reused: true
    })
    return
  }

  const duplicateHint = findDuplicateHint(ctx.db, tenantId, finalFields, qrRaw)
  const id = randomId('cap')
  const now = nowIso()
  const duplicateReason = duplicateHint ? JSON.stringify(duplicateHint) : null
  const initialStatus = isBuyerMismatchForTenant(ctx.db, tenantId, finalFields.buyer_name)
    ? 'buyer_mismatch'
    : 'pending'

  ctx.db.prepare(`
    INSERT INTO invoice_captures (
      id, tenant_id, created_by, source, status, qr_raw, invoice_type, invoice_code, invoice_no,
      issue_date, check_code, total_amount, amount_without_tax, tax_amount, seller_name,
      seller_tax_no, buyer_name, buyer_tax_no, reimburser_name, account_subject, remark, client_request_id, duplicate_reason,
      verify_status, verify_provider, verify_message, verify_raw, verified_at,
      version, created_at, updated_at
    ) VALUES (
      @id, @tenant_id, @created_by, 'mini_program', @status, @qr_raw, @invoice_type,
      @invoice_code, @invoice_no, @issue_date, @check_code, @total_amount, @amount_without_tax,
      @tax_amount, @seller_name, @seller_tax_no, @buyer_name, @buyer_tax_no, @reimburser_name, @account_subject, @remark,
      @client_request_id, @duplicate_reason,
      @verify_status, @verify_provider, @verify_message, @verify_raw, @verified_at,
      1, @created_at, @updated_at
    )
  `).run({
    id,
    tenant_id: tenantId,
    created_by: user.sub,
    status: initialStatus,
    qr_raw: qrRaw,
    ...finalFields,
    reimburser_name: stringOrNull(body.reimburser_name || body.advance_payee_name || body.paid_by, 120),
    account_subject: stringOrNull(body.account_subject || body.accountSubject, 120),
    remark: stringOrNull(body.remark, 500),
    client_request_id: clientRequestId,
    duplicate_reason: duplicateReason,
    verify_status: verification ? verification.status : null,
    verify_provider: verification ? verification.provider : null,
    verify_message: verification ? verification.message : null,
    verify_raw: verification && verification.raw ? JSON.stringify(verification.raw) : null,
    verified_at: verification ? now : null,
    created_at: now,
    updated_at: now
  })
  event(ctx.db, tenantId, 'invoice_capture', id, 'created', { by: user.sub, status: initialStatus, duplicate_hint: duplicateHint })
  if (verification) {
    event(ctx.db, tenantId, 'invoice_capture', id, 'verified', {
      provider: verification.provider,
      status: verification.status,
      message: verification.message,
    })
  }
  const row = ctx.db.prepare('SELECT * FROM invoice_captures WHERE id = ?').get(id)
  jsonResponse(res, 201, { ...captureView(row), duplicate_hint: duplicateHint })
}

function handleListCaptures(req, res, ctx, url, user) {
  const tenantId = stringOrNull(url.searchParams.get('tenant_id'), 80)
  if (!tenantId) throw new HttpError(400, 'Missing tenant_id')
  if (!getMembership(ctx.db, tenantId, user.sub)) throw new HttpError(403, 'No access to tenant')
  const status = stringOrNull(url.searchParams.get('status'), 32)
  const mineOnly = url.searchParams.get('all') !== '1'
  const limit = Math.max(1, Math.min(200, Number(url.searchParams.get('limit') || 100)))
  const values = [tenantId]
  let where = 'tenant_id = ?'
  if (status) {
    where += ' AND status = ?'
    values.push(status)
  }
  if (mineOnly) {
    where += ' AND created_by = ?'
    values.push(user.sub)
  }
  values.push(limit)
  const items = ctx.db.prepare(`
    SELECT c.*,
      (SELECT COUNT(1) FROM invoice_attachments a WHERE a.capture_id = c.id) AS attachment_count
    FROM invoice_captures c
    WHERE ${where}
    ORDER BY created_at DESC
    LIMIT ?
  `).all(...values).map(captureView)
  jsonResponse(res, 200, { items })
}

function getAccessibleCapture(db, id, tenantId, userId) {
  const row = db.prepare(`
    SELECT c.*,
      (SELECT COUNT(1) FROM invoice_attachments a WHERE a.capture_id = c.id) AS attachment_count
    FROM invoice_captures c
    WHERE c.id = ? AND c.tenant_id = ?
  `).get(id, tenantId)
  if (!row) throw new HttpError(404, '扫码记录不存在')
  if (!getMembership(db, tenantId, userId)) throw new HttpError(403, 'No access to tenant')
  row.attachments = listAttachments(db, row.id)
  return row
}

function handleGetCapture(req, res, ctx, url, user, id) {
  const tenantId = stringOrNull(url.searchParams.get('tenant_id'), 80)
  if (!tenantId) throw new HttpError(400, 'Missing tenant_id')
  const row = getAccessibleCapture(ctx.db, id, tenantId, user.sub)
  jsonResponse(res, 200, captureView(row))
}

async function handleUploadAttachment(req, res, ctx, url, user, id) {
  const { fields, files } = await readMultipart(req)
  const tenantId = stringOrNull(fields.tenant_id || url.searchParams.get('tenant_id'), 80)
  if (!tenantId) throw new HttpError(400, 'Missing tenant_id')
  getAccessibleCapture(ctx.db, id, tenantId, user.sub)

  const file = files.find((item) => item.fieldName === 'file') || files[0]
  if (!file || !file.data || !file.data.length) throw new HttpError(400, '请选择要上传的附件')
  const safeName = sanitizeFileName(file.fileName || 'invoice.jpg')
  const attachmentId = randomId('att')
  const ext = extensionFromFile(safeName, file.mimeType)
  const storageKey = attachmentStorageKey(tenantId, id, attachmentId, ext)
  const target = attachmentAbsolutePath(ctx, storageKey)
  ensureDir(path.dirname(target))
  fs.writeFileSync(target, file.data)
  const sha256 = crypto.createHash('sha256').update(file.data).digest('hex')
  const now = nowIso()
  ctx.db.prepare(`
    INSERT INTO invoice_attachments (
      id, tenant_id, capture_id, storage_key, file_name, mime_type, file_size, sha256, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    attachmentId,
    tenantId,
    id,
    storageKey,
    safeName,
    file.mimeType,
    file.data.length,
    sha256,
    now
  )
  ctx.db.prepare(`
    UPDATE invoice_captures
    SET status = CASE WHEN status = 'imported' THEN 'pending' ELSE status END,
        version = version + 1,
        updated_at = ?
    WHERE id = ? AND tenant_id = ?
  `).run(now, id, tenantId)
  event(ctx.db, tenantId, 'invoice_attachment', attachmentId, 'created', { capture_id: id, file_name: safeName })
  const row = ctx.db.prepare('SELECT * FROM invoice_attachments WHERE id = ?').get(attachmentId)
  jsonResponse(res, 201, { attachment: attachmentView(row), attachments: listAttachments(ctx.db, id) })
}

async function handleDesktopUploadAttachment(req, res, ctx, desktop, id) {
  const { files } = await readMultipart(req)
  const capture = ctx.db.prepare(`
    SELECT * FROM invoice_captures WHERE id = ? AND tenant_id = ?
  `).get(id, desktop.tenant_id)
  if (!capture) throw new HttpError(404, '扫码记录不存在')

  const file = files.find((item) => item.fieldName === 'file') || files[0]
  if (!file || !file.data || !file.data.length) throw new HttpError(400, '请选择要上传的附件')
  const safeName = sanitizeFileName(file.fileName || 'invoice.jpg')
  const attachmentId = randomId('att')
  const ext = extensionFromFile(safeName, file.mimeType)
  const storageKey = attachmentStorageKey(desktop.tenant_id, id, attachmentId, ext)
  const target = attachmentAbsolutePath(ctx, storageKey)
  ensureDir(path.dirname(target))
  fs.writeFileSync(target, file.data)
  const sha256 = crypto.createHash('sha256').update(file.data).digest('hex')
  const now = nowIso()
  ctx.db.prepare(`
    INSERT INTO invoice_attachments (
      id, tenant_id, capture_id, storage_key, file_name, mime_type, file_size, sha256, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    attachmentId,
    desktop.tenant_id,
    id,
    storageKey,
    safeName,
    file.mimeType,
    file.data.length,
    sha256,
    now
  )
  ctx.db.prepare(`
    UPDATE invoice_captures
    SET version = version + 1, updated_at = ?
    WHERE id = ? AND tenant_id = ?
  `).run(now, id, desktop.tenant_id)
  event(ctx.db, desktop.tenant_id, 'invoice_attachment', attachmentId, 'desktop_uploaded', { capture_id: id, file_name: safeName })

  const row = ctx.db.prepare('SELECT * FROM invoice_attachments WHERE id = ?').get(attachmentId)
  const next = ctx.db.prepare(`
    SELECT c.*,
      (SELECT COUNT(1) FROM invoice_attachments a WHERE a.capture_id = c.id) AS attachment_count
    FROM invoice_captures c
    WHERE c.id = ?
  `).get(id)
  next.attachments = listAttachments(ctx.db, id)
  jsonResponse(res, 201, {
    attachment: attachmentView(row),
    attachments: next.attachments,
    capture: captureView(next)
  })
}

function handleDesktopPull(req, res, ctx, url, desktop) {
  const limit = Math.max(1, Math.min(200, Number(url.searchParams.get('limit') || 100)))
  const rawOffset = Number(url.searchParams.get('offset') || 0)
  const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? Math.floor(rawOffset) : 0
  const statuses = String(url.searchParams.get('status') || 'pending')
    .split(',')
    .map((s) => normalizeStatus(s.trim()))
  const placeholders = statuses.map(() => '?').join(', ')
  const rows = ctx.db.prepare(`
    SELECT c.*, u.name AS created_by_name,
      (SELECT COUNT(1) FROM invoice_attachments a WHERE a.capture_id = c.id) AS attachment_count
    FROM invoice_captures c
    LEFT JOIN users u ON u.id = c.created_by
    WHERE c.tenant_id = ? AND c.status IN (${placeholders})
    ORDER BY c.created_at ASC, c.id ASC
    LIMIT ? OFFSET ?
  `).all(desktop.tenant_id, ...statuses, limit, offset)
  const items = rows.map((row) => ({
    ...captureView(row),
    created_by_name: row.created_by_name,
    attachments: listAttachments(ctx.db, row.id)
  }))
  jsonResponse(res, 200, { cursor: nowIso(), items })
}

function handleDesktopDownloadAttachment(_req, res, ctx, desktop, captureId, attachmentId) {
  const row = ctx.db.prepare(`
    SELECT a.*
    FROM invoice_attachments a
    JOIN invoice_captures c ON c.id = a.capture_id
    WHERE a.id = ? AND a.capture_id = ? AND c.tenant_id = ?
  `).get(attachmentId, captureId, desktop.tenant_id)
  if (!row) throw new HttpError(404, '附件不存在')
  const filePath = attachmentAbsolutePath(ctx, row.storage_key)
  if (!fs.existsSync(filePath)) throw new HttpError(404, '附件文件不存在')
  streamAttachmentFile(res, filePath, row, 'attachment')
}

async function handleDesktopAck(req, res, ctx, desktop, id) {
  const body = await readJson(req)
  const status = normalizeStatus(body.status)
  const version = Number(body.version)
  if (!Number.isInteger(version) || version < 1) throw new HttpError(400, 'Invalid version')
  const row = ctx.db.prepare(`
    SELECT * FROM invoice_captures WHERE id = ? AND tenant_id = ?
  `).get(id, desktop.tenant_id)
  if (!row) throw new HttpError(404, 'Capture not found')
  if (row.version !== version) throw new HttpError(409, 'Capture version conflict')

  const now = nowIso()
  const desktopResult = body.desktop_result ? JSON.stringify(body.desktop_result) : null
  ctx.db.prepare(`
    UPDATE invoice_captures
    SET status = ?, desktop_invoice_id = ?, desktop_result = ?, version = version + 1, updated_at = ?
    WHERE id = ? AND tenant_id = ? AND version = ?
  `).run(
    status,
    stringOrNull(body.desktop_invoice_id, 80),
    desktopResult,
    now,
    id,
    desktop.tenant_id,
    version
  )
  event(ctx.db, desktop.tenant_id, 'invoice_capture', id, 'desktop_ack', {
    status,
    desktop_invoice_id: body.desktop_invoice_id || null
  })
  const next = ctx.db.prepare('SELECT * FROM invoice_captures WHERE id = ?').get(id)
  jsonResponse(res, 200, captureView(next))
}

function accountSubjectView(row) {
  return {
    id: row.id,
    name: row.name,
    dept_eco_class: row.dept_eco_class,
    default_summary: row.default_summary,
    sort_order: row.sort_order,
    is_common: Number(row.is_common || 0)
  }
}

function listAccountSubjects(db, tenantId) {
  return db.prepare(`
    SELECT * FROM account_subjects
    WHERE tenant_id = ?
    ORDER BY is_common DESC, sort_order ASC, name ASC
  `).all(tenantId).map(accountSubjectView)
}

async function handleDesktopPushAccountSubjects(req, res, ctx, desktop) {
  const body = await readJson(req)
  const tenantId = desktop.tenant_id
  const subjects = Array.isArray(body.subjects) ? body.subjects : []
  const now = nowIso()
  const insert = ctx.db.prepare(`
    INSERT INTO account_subjects (id, tenant_id, name, dept_eco_class, default_summary, sort_order, is_common, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(tenant_id, name) DO UPDATE SET
      dept_eco_class = excluded.dept_eco_class,
      default_summary = excluded.default_summary,
      sort_order = excluded.sort_order,
      is_common = excluded.is_common,
      updated_at = excluded.updated_at
  `)
  const seen = new Set()
  // 全量覆盖：先清掉该单位旧科目，再写入本次推送。node:sqlite 没有 better-sqlite3 的
  // db.transaction()，这里用 BEGIN/COMMIT 手动控制事务。
  ctx.db.exec('BEGIN')
  try {
    ctx.db.prepare('DELETE FROM account_subjects WHERE tenant_id = ?').run(tenantId)
    for (const subject of subjects) {
      const name = stringOrNull(subject && subject.name, 120)
      if (!name || seen.has(name)) continue
      seen.add(name)
      insert.run(
        randomId('subj'),
        tenantId,
        name,
        stringOrNull(subject.dept_eco_class || subject.deptEcoClass, 120),
        stringOrNull(subject.default_summary || subject.defaultSummary, 200),
        numberOrNull(subject.sort_order ?? subject.sortOrder),
        subject.is_common || subject.isCommon ? 1 : 0,
        now
      )
    }
    ctx.db.exec('COMMIT')
  } catch (error) {
    ctx.db.exec('ROLLBACK')
    throw error
  }
  jsonResponse(res, 200, { count: seen.size, subjects: listAccountSubjects(ctx.db, tenantId) })
}

function handleMpListAccountSubjects(req, res, ctx, url, user) {
  const tenantId = stringOrNull(url.searchParams.get('tenant_id'), 80)
  if (!tenantId) throw new HttpError(400, 'Missing tenant_id')
  if (!getMembership(ctx.db, tenantId, user.sub)) throw new HttpError(403, 'No access to tenant')
  jsonResponse(res, 200, { subjects: listAccountSubjects(ctx.db, tenantId) })
}

function listMobileAccountsForTenant(db, tenantId) {
  const rows = db.prepare(`
    SELECT a.id, a.username, a.display_name, a.status AS account_status,
           u.role, u.status AS binding_status, a.created_at, a.updated_at
    FROM mobile_account_units u
    JOIN mobile_accounts a ON a.id = u.account_id
    WHERE u.tenant_id = ?
    ORDER BY u.status ASC, a.created_at DESC
  `).all(tenantId)
  return rows.map((row) => {
    const countRow = db.prepare(`
      SELECT COUNT(1) AS cnt
      FROM invoice_captures c
      LEFT JOIN users usr ON usr.id = c.created_by
      WHERE c.tenant_id = ?
        AND (usr.name = ? OR usr.name = ?)
    `).get(tenantId, row.display_name || '', row.username || '')
    return {
      id: row.id,
      username: row.username,
      display_name: row.display_name || '',
      role: row.role || 'staff',
      account_status: row.account_status,
      binding_status: row.binding_status,
      capture_count: Number(countRow?.cnt || 0),
      created_at: row.created_at,
      updated_at: row.updated_at,
    }
  })
}

function handleDesktopListMobileAccounts(_req, res, ctx, desktop) {
  jsonResponse(res, 200, { accounts: listMobileAccountsForTenant(ctx.db, desktop.tenant_id) })
}

async function handleDesktopSaveMobileAccount(req, res, ctx, desktop) {
  const body = await readJson(req)
  const tenantId = desktop.tenant_id
  seedUnit(ctx.db, tenantId, ctx.defaultTenantName, ctx.defaultTenantCode)
  const editId = stringOrNull(body.id, 80)
  const username = normalizeAccountName(body.username)
  if (!username) throw new HttpError(400, '请输入手机号或账号名')
  const displayName = stringOrNull(body.display_name || body.displayName, 80) || username
  const rawPassword = stringOrNull(body.password, 200)
  if (rawPassword && rawPassword.length < 6) throw new HttpError(400, '密码至少 6 位')
  const role = stringOrNull(body.role, 32) || 'staff'
  const now = nowIso()

  let accountId = editId
  if (editId) {
    const bound = ctx.db.prepare(`
      SELECT a.* FROM mobile_accounts a
      JOIN mobile_account_units u ON u.account_id = a.id
      WHERE a.id = ? AND u.tenant_id = ?
    `).get(editId, tenantId)
    if (!bound) throw new HttpError(404, '扫码账号不存在')
    const conflict = ctx.db.prepare('SELECT id FROM mobile_accounts WHERE username = ? AND id != ?').get(username, editId)
    if (conflict) throw new HttpError(409, '该手机号已被其他账号使用')
    if (rawPassword) {
      ctx.db.prepare(`
        UPDATE mobile_accounts
        SET username = ?, display_name = ?, password_hash = ?, status = 'active', updated_at = ?
        WHERE id = ?
      `).run(username, displayName, hashPassword(rawPassword), now, editId)
    } else {
      ctx.db.prepare(`
        UPDATE mobile_accounts
        SET username = ?, display_name = ?, status = 'active', updated_at = ?
        WHERE id = ?
      `).run(username, displayName, now, editId)
    }
  } else {
    const existing = ctx.db.prepare('SELECT * FROM mobile_accounts WHERE username = ?').get(username)
    if (existing) {
      accountId = existing.id
      if (rawPassword) {
        ctx.db.prepare(`
          UPDATE mobile_accounts
          SET display_name = ?, password_hash = ?, status = 'active', updated_at = ?
          WHERE id = ?
        `).run(displayName, hashPassword(rawPassword), now, accountId)
      } else {
        ctx.db.prepare(`
          UPDATE mobile_accounts
          SET display_name = ?, status = 'active', updated_at = ?
          WHERE id = ?
        `).run(displayName, now, accountId)
      }
    } else {
      accountId = randomId('acct')
      const initialPassword = rawPassword || '123456'
      ctx.db.prepare(`
        INSERT INTO mobile_accounts (id, username, password_hash, display_name, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'active', ?, ?)
      `).run(accountId, username, hashPassword(initialPassword), displayName, now, now)
    }
  }
  ensureAccountUnitMembership(ctx.db, accountId, tenantId, role)
  jsonResponse(res, 200, { accounts: listMobileAccountsForTenant(ctx.db, tenantId) })
}

async function handleDesktopResetMobileAccountPassword(req, res, ctx, desktop, accountId) {
  const body = await readJson(req)
  const rawPassword = stringOrNull(body.password, 200)
  if (!rawPassword || rawPassword.length < 6) throw new HttpError(400, '密码至少 6 位')
  const bound = ctx.db.prepare(`
    SELECT a.id FROM mobile_accounts a
    JOIN mobile_account_units u ON u.account_id = a.id
    WHERE a.id = ? AND u.tenant_id = ?
  `).get(accountId, desktop.tenant_id)
  if (!bound) throw new HttpError(404, '扫码账号不存在')
  ctx.db.prepare(`
    UPDATE mobile_accounts SET password_hash = ?, updated_at = ? WHERE id = ?
  `).run(hashPassword(rawPassword), nowIso(), accountId)
  jsonResponse(res, 200, { accounts: listMobileAccountsForTenant(ctx.db, desktop.tenant_id) })
}

function handleDesktopDisableMobileAccount(_req, res, ctx, desktop, accountId) {
  const bound = ctx.db.prepare(`
    SELECT id FROM mobile_account_units WHERE account_id = ? AND tenant_id = ?
  `).get(accountId, desktop.tenant_id)
  if (!bound) throw new HttpError(404, '扫码账号不存在')
  const now = nowIso()
  ctx.db.prepare(`
    UPDATE mobile_account_units SET status = 'disabled', updated_at = ?
    WHERE account_id = ? AND tenant_id = ?
  `).run(now, accountId, desktop.tenant_id)
  const otherActive = ctx.db.prepare(`
    SELECT 1 FROM mobile_account_units WHERE account_id = ? AND status = 'active' LIMIT 1
  `).get(accountId)
  if (!otherActive) {
    ctx.db.prepare(`
      UPDATE mobile_accounts SET status = 'disabled', updated_at = ? WHERE id = ?
    `).run(now, accountId)
  }
  jsonResponse(res, 200, { accounts: listMobileAccountsForTenant(ctx.db, desktop.tenant_id) })
}

// ---------------------------------------------------------------------------
// 管理端（跨单位只读查询，供 /admin-portal 使用）
// ---------------------------------------------------------------------------

const ADMIN_LOCAL_DATE = "substr(datetime(c.created_at, '+8 hours'), 1, 10)"
const ADMIN_ISSUE_DATE = "replace(replace(replace(ifnull(c.issue_date, ''), '-', ''), '/', ''), '.', '')"

function normalizeDateInput(value) {
  const text = String(value || '').trim()
  if (!text) return null
  const digits = text.replace(/[^0-9]/g, '')
  if (digits.length !== 8) return null
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
}

function buildAdminCaptureFilter(url) {
  const values = []
  const clauses = []

  const tenantId = stringOrNull(url.searchParams.get('tenant_id'), 80)
  if (tenantId) {
    clauses.push('c.tenant_id = ?')
    values.push(tenantId)
  }

  const statusParam = stringOrNull(url.searchParams.get('status'), 200)
  if (statusParam) {
    const statuses = statusParam
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => normalizeStatus(item))
    if (statuses.length) {
      clauses.push(`c.status IN (${statuses.map(() => '?').join(', ')})`)
      values.push(...statuses)
    }
  }

  const keyword = stringOrNull(url.searchParams.get('keyword'), 80)
  if (keyword) {
    const like = `%${keyword.replace(/[%_]/g, (ch) => `\\${ch}`)}%`
    clauses.push(`(
      ifnull(c.invoice_no, '') LIKE ? ESCAPE '\\'
      OR ifnull(c.invoice_code, '') LIKE ? ESCAPE '\\'
      OR ifnull(c.seller_name, '') LIKE ? ESCAPE '\\'
      OR ifnull(c.buyer_name, '') LIKE ? ESCAPE '\\'
      OR ifnull(c.reimburser_name, '') LIKE ? ESCAPE '\\'
      OR ifnull(c.account_subject, '') LIKE ? ESCAPE '\\'
      OR ifnull(c.remark, '') LIKE ? ESCAPE '\\'
    )`)
    values.push(like, like, like, like, like, like, like)
  }

  const byIssueDate = url.searchParams.get('date_field') === 'issue'
  const from = normalizeDateInput(url.searchParams.get('from'))
  const to = normalizeDateInput(url.searchParams.get('to'))
  if (from) {
    clauses.push(byIssueDate ? `${ADMIN_ISSUE_DATE} >= ?` : `${ADMIN_LOCAL_DATE} >= ?`)
    values.push(byIssueDate ? from.replace(/-/g, '') : from)
  }
  if (to) {
    clauses.push(byIssueDate ? `${ADMIN_ISSUE_DATE} <= ?` : `${ADMIN_LOCAL_DATE} <= ?`)
    values.push(byIssueDate ? to.replace(/-/g, '') : to)
  }

  return { where: clauses.length ? clauses.join(' AND ') : '1 = 1', values }
}

function handleAdminListTenants(_req, res, ctx) {
  const rows = ctx.db.prepare(`
    SELECT u.id, u.name, u.code, u.status,
      (SELECT COUNT(1) FROM invoice_captures c WHERE c.tenant_id = u.id) AS capture_count,
      (SELECT MAX(c.created_at) FROM invoice_captures c WHERE c.tenant_id = u.id) AS last_capture_at
    FROM units u
    ORDER BY capture_count DESC, u.name ASC
  `).all()
  jsonResponse(res, 200, { items: rows })
}

function handleAdminListCaptures(_req, res, ctx, url) {
  const { where, values } = buildAdminCaptureFilter(url)
  const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit') || 50)))
  const rawOffset = Number(url.searchParams.get('offset') || 0)
  const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? Math.floor(rawOffset) : 0

  const summary = ctx.db.prepare(`
    SELECT COUNT(1) AS total, ifnull(SUM(c.total_amount), 0) AS total_amount
    FROM invoice_captures c
    WHERE ${where}
  `).get(...values)

  const statusRows = ctx.db.prepare(`
    SELECT c.status, COUNT(1) AS count
    FROM invoice_captures c
    WHERE ${where}
    GROUP BY c.status
    ORDER BY count DESC
  `).all(...values)

  const rows = ctx.db.prepare(`
    SELECT c.*, t.name AS tenant_name, t.code AS tenant_code, u.name AS created_by_name,
      (SELECT COUNT(1) FROM invoice_attachments a WHERE a.capture_id = c.id) AS attachment_count
    FROM invoice_captures c
    LEFT JOIN units t ON t.id = c.tenant_id
    LEFT JOIN users u ON u.id = c.created_by
    WHERE ${where}
    ORDER BY c.created_at DESC, c.id DESC
    LIMIT ? OFFSET ?
  `).all(...values, limit, offset)

  jsonResponse(res, 200, {
    total: Number(summary?.total || 0),
    total_amount: Number(summary?.total_amount || 0),
    status_counts: statusRows,
    limit,
    offset,
    items: rows.map((row) => ({
      ...captureView(row),
      tenant_name: row.tenant_name,
      tenant_code: row.tenant_code,
      created_by_name: row.created_by_name,
      attachments: listAttachments(ctx.db, row.id)
    }))
  })
}

function handleAdminGetCapture(_req, res, ctx, id) {
  const row = ctx.db.prepare(`
    SELECT c.*, t.name AS tenant_name, t.code AS tenant_code, u.name AS created_by_name,
      (SELECT COUNT(1) FROM invoice_attachments a WHERE a.capture_id = c.id) AS attachment_count
    FROM invoice_captures c
    LEFT JOIN units t ON t.id = c.tenant_id
    LEFT JOIN users u ON u.id = c.created_by
    WHERE c.id = ?
  `).get(id)
  if (!row) throw new HttpError(404, 'Capture not found')
  jsonResponse(res, 200, {
    capture: {
      ...captureView(row),
      tenant_name: row.tenant_name,
      tenant_code: row.tenant_code,
      created_by_name: row.created_by_name,
      attachments: listAttachments(ctx.db, row.id)
    }
  })
}

function handleAdminDownloadAttachment(_req, res, ctx, captureId, attachmentId) {
  const row = ctx.db.prepare(`
    SELECT a.*
    FROM invoice_attachments a
    WHERE a.id = ? AND a.capture_id = ?
  `).get(attachmentId, captureId)
  if (!row) throw new HttpError(404, '附件不存在')
  const filePath = attachmentAbsolutePath(ctx, row.storage_key)
  if (!fs.existsSync(filePath)) throw new HttpError(404, '附件文件不存在')
  streamAttachmentFile(res, filePath, row, 'inline')
}

function createApp(options = {}) {
  const dbPath = options.dbPath || process.env.INVOICE_SYNC_DB || path.join(__dirname, 'data', 'invoice-sync.db')
  const db = options.db || openDb(dbPath)
  const defaultTenantId = options.defaultTenantId || process.env.FPGL_DEFAULT_TENANT_ID || DEFAULT_TENANT_ID
  const ctx = {
    db,
    defaultTenantId,
    defaultTenantName: options.defaultTenantName || process.env.FPGL_DEFAULT_TENANT_NAME || DEFAULT_TENANT_NAME,
    defaultTenantCode: options.defaultTenantCode || process.env.FPGL_DEFAULT_TENANT_CODE || 'DEMO',
    sessionSecret: options.sessionSecret || process.env.SESSION_SECRET || 'dev-session-secret',
    desktopToken: options.desktopToken || process.env.DESKTOP_SYNC_TOKEN || DEFAULT_DESKTOP_TOKEN,
    adminToken: options.adminToken || process.env.FPGL_ADMIN_TOKEN || '',
    desktopTenantId: options.desktopTenantId || process.env.DESKTOP_TENANT_ID || defaultTenantId,
    allowDesktopTenantOverride: options.allowDesktopTenantOverride || process.env.ALLOW_DESKTOP_TENANT_OVERRIDE === '1',
    wechatAppId: options.wechatAppId ?? process.env.WECHAT_APP_ID ?? '',
    wechatAppSecret: options.wechatAppSecret ?? process.env.WECHAT_APP_SECRET ?? '',
    mobileDemoUsername: options.mobileDemoUsername || process.env.FPGL_MOBILE_DEMO_USERNAME || '',
    mobileDemoPassword: options.mobileDemoPassword || process.env.FPGL_MOBILE_DEMO_PASSWORD || '',
    mobileDemoDisplayName: options.mobileDemoDisplayName || process.env.FPGL_MOBILE_DEMO_DISPLAY_NAME || '',
    invoiceVerifyProvider: options.invoiceVerifyProvider || process.env.FPGL_INVOICE_VERIFY_PROVIDER || 'shulianyun',
    shulianyunAppCode: options.shulianyunAppCode || process.env.FPGL_SHULIANYUN_APPCODE || '',
    verifyOnCapture: options.verifyOnCapture ?? process.env.FPGL_INVOICE_VERIFY_ON_CAPTURE !== '0',
    attachmentDir: options.attachmentDir || process.env.INVOICE_ATTACHMENT_DIR || path.join(__dirname, 'data', 'attachments')
  }
  seedUnit(ctx.db, ctx.defaultTenantId, ctx.defaultTenantName, ctx.defaultTenantCode)
  seedConfiguredMobileAccount(ctx.db, ctx)

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, corsHeaders())
        res.end()
        return
      }

      let url
      try {
        url = new URL(req.url || '/', 'http://127.0.0.1')
      } catch {
        throw new HttpError(400, 'Invalid URL')
      }
      if (req.method === 'GET' && url.pathname === '/health') {
        jsonResponse(res, 200, { ok: true, time: nowIso() })
        return
      }

      // 桌面首次同步未完成时，不让手机入口读取或写入半套业务资料。
      if (ctx.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_local_state'").get()) {
        const baselineState = new Map(ctx.db.prepare("SELECT key,value FROM sync_local_state WHERE key IN ('baseline_role','baseline_status')").all().map(row => [row.key, row.value]))
        if (baselineState.get('baseline_role') === 'receiver' && baselineState.get('baseline_status') !== 'complete') {
          throw new HttpError(503, '首次同步尚未完成，请先在电脑上继续同步或恢复备份')
        }
      }

      if (req.method === 'POST' && (url.pathname === '/api/fpgl/mp/session' || url.pathname === '/api/mp/session')) {
        await handleMiniProgramSession(req, res, ctx)
        return
      }

      if (req.method === 'POST' && (url.pathname === '/api/fpgl/mp/password' || url.pathname === '/api/mp/password')) {
        const user = requireMiniProgramUser(req, ctx)
        await handleChangePassword(req, res, ctx, user)
        return
      }

      if (req.method === 'GET' && (url.pathname === '/api/fpgl/mp/account-subjects' || url.pathname === '/api/mp/account-subjects')) {
        const user = requireMiniProgramUser(req, ctx)
        handleMpListAccountSubjects(req, res, ctx, url, user)
        return
      }

      if (req.method === 'POST' && (url.pathname === '/api/fpgl/desktop/account-subjects' || url.pathname === '/api/desktop/account-subjects')) {
        const desktop = requireDesktopClient(req, ctx)
        await handleDesktopPushAccountSubjects(req, res, ctx, desktop)
        return
      }

      if (url.pathname === '/api/fpgl/desktop/mobile-accounts' || url.pathname === '/api/desktop/mobile-accounts') {
        const desktop = requireDesktopClient(req, ctx)
        if (req.method === 'GET') {
          handleDesktopListMobileAccounts(req, res, ctx, desktop)
          return
        }
        if (req.method === 'POST') {
          await handleDesktopSaveMobileAccount(req, res, ctx, desktop)
          return
        }
      }

      const resetPwdMatch = url.pathname.match(/^\/api\/fpgl\/desktop\/mobile-accounts\/([^/]+)\/reset-password$/) ||
        url.pathname.match(/^\/api\/desktop\/mobile-accounts\/([^/]+)\/reset-password$/)
      if (req.method === 'POST' && resetPwdMatch) {
        const desktop = requireDesktopClient(req, ctx)
        await handleDesktopResetMobileAccountPassword(req, res, ctx, desktop, safeDecodePathParam(resetPwdMatch[1]))
        return
      }

      const disableAcctMatch = url.pathname.match(/^\/api\/fpgl\/desktop\/mobile-accounts\/([^/]+)\/disable$/) ||
        url.pathname.match(/^\/api\/desktop\/mobile-accounts\/([^/]+)\/disable$/)
      if (req.method === 'POST' && disableAcctMatch) {
        const desktop = requireDesktopClient(req, ctx)
        handleDesktopDisableMobileAccount(req, res, ctx, desktop, safeDecodePathParam(disableAcctMatch[1]))
        return
      }

      if (url.pathname === '/api/fpgl/mp/invoice-captures' || url.pathname === '/api/mp/invoice-captures') {
        const user = requireMiniProgramUser(req, ctx)
        if (req.method === 'POST') {
          await handleCreateCapture(req, res, ctx, user)
          return
        }
        if (req.method === 'GET') {
          handleListCaptures(req, res, ctx, url, user)
          return
        }
      }

      const mpCaptureMatch = url.pathname.match(/^\/api\/fpgl\/mp\/invoice-captures\/([^/]+)$/) ||
        url.pathname.match(/^\/api\/mp\/invoice-captures\/([^/]+)$/)
      if (req.method === 'GET' && mpCaptureMatch) {
        const user = requireMiniProgramUser(req, ctx)
        handleGetCapture(req, res, ctx, url, user, safeDecodePathParam(mpCaptureMatch[1]))
        return
      }

      const uploadMatch = url.pathname.match(/^\/api\/fpgl\/mp\/invoice-captures\/([^/]+)\/attachments$/) ||
        url.pathname.match(/^\/api\/mp\/invoice-captures\/([^/]+)\/attachments$/)
      if (req.method === 'POST' && uploadMatch) {
        const user = requireMiniProgramUser(req, ctx)
        await handleUploadAttachment(req, res, ctx, url, user, safeDecodePathParam(uploadMatch[1]))
        return
      }

      if (req.method === 'GET' && (url.pathname === '/api/fpgl/desktop/invoice-captures/pull' || url.pathname === '/api/desktop/invoice-captures/pull')) {
        const desktop = requireDesktopClient(req, ctx)
        handleDesktopPull(req, res, ctx, url, desktop)
        return
      }

      const desktopUploadMatch = url.pathname.match(/^\/api\/fpgl\/desktop\/invoice-captures\/([^/]+)\/attachments$/) ||
        url.pathname.match(/^\/api\/desktop\/invoice-captures\/([^/]+)\/attachments$/)
      if (req.method === 'POST' && desktopUploadMatch) {
        const desktop = requireDesktopClient(req, ctx)
        await handleDesktopUploadAttachment(req, res, ctx, desktop, safeDecodePathParam(desktopUploadMatch[1]))
        return
      }

      const downloadMatch = url.pathname.match(/^\/api\/fpgl\/desktop\/invoice-captures\/([^/]+)\/attachments\/([^/]+)$/) ||
        url.pathname.match(/^\/api\/desktop\/invoice-captures\/([^/]+)\/attachments\/([^/]+)$/)
      if (req.method === 'GET' && downloadMatch) {
        const desktop = requireDesktopClient(req, ctx)
        handleDesktopDownloadAttachment(
          req,
          res,
          ctx,
          desktop,
          safeDecodePathParam(downloadMatch[1]),
          safeDecodePathParam(downloadMatch[2])
        )
        return
      }

      const ackMatch = url.pathname.match(/^\/api\/fpgl\/desktop\/invoice-captures\/([^/]+)\/ack$/) ||
        url.pathname.match(/^\/api\/desktop\/invoice-captures\/([^/]+)\/ack$/)
      if (req.method === 'POST' && ackMatch) {
        const desktop = requireDesktopClient(req, ctx)
        await handleDesktopAck(req, res, ctx, desktop, safeDecodePathParam(ackMatch[1]))
        return
      }

      if (req.method === 'GET' && (url.pathname === '/api/fpgl/admin/tenants' || url.pathname === '/api/admin/tenants')) {
        requireAdminClient(req, ctx)
        handleAdminListTenants(req, res, ctx)
        return
      }

      if (
        req.method === 'GET' &&
        (url.pathname === '/api/fpgl/admin/invoice-captures' || url.pathname === '/api/admin/invoice-captures')
      ) {
        requireAdminClient(req, ctx)
        handleAdminListCaptures(req, res, ctx, url)
        return
      }

      const adminAttachmentMatch =
        url.pathname.match(/^\/api\/fpgl\/admin\/invoice-captures\/([^/]+)\/attachments\/([^/]+)$/) ||
        url.pathname.match(/^\/api\/admin\/invoice-captures\/([^/]+)\/attachments\/([^/]+)$/)
      if (req.method === 'GET' && adminAttachmentMatch) {
        requireAdminClient(req, ctx)
        handleAdminDownloadAttachment(
          req,
          res,
          ctx,
          safeDecodePathParam(adminAttachmentMatch[1]),
          safeDecodePathParam(adminAttachmentMatch[2])
        )
        return
      }

      const adminCaptureMatch = url.pathname.match(/^\/api\/fpgl\/admin\/invoice-captures\/([^/]+)$/) ||
        url.pathname.match(/^\/api\/admin\/invoice-captures\/([^/]+)$/)
      if (req.method === 'GET' && adminCaptureMatch) {
        requireAdminClient(req, ctx)
        handleAdminGetCapture(req, res, ctx, safeDecodePathParam(adminCaptureMatch[1]))
        return
      }

      throw new HttpError(404, 'Not found')
    } catch (error) {
      const statusCode = error instanceof HttpError ? error.statusCode : 500
      jsonResponse(res, statusCode, {
        error: error.message || String(error)
      })
    }
  })
  server.on('close', () => {
    try {
      ctx.db.close()
    } catch {
      // Ignore close errors during local development shutdown.
    }
  })
  return server
}

if (require.main === module) {
  const port = Number(process.env.PORT || DEFAULT_PORT)
  const host = process.env.HOST || '127.0.0.1'
  const server = createApp()
  server.listen(port, host, () => {
    console.log(`invoice sync server listening on http://${host}:${port}`)
  })
}

module.exports = {
  createApp,
  openDb,
  migrate,
  DEFAULT_DESKTOP_TOKEN,
  DEFAULT_TENANT_ID
}
