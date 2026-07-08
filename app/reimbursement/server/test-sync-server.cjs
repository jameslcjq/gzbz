const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  createApp,
  DEFAULT_DESKTOP_TOKEN,
  DEFAULT_TENANT_ID
} = require('./sync-server.cjs')

async function request(baseUrl, path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers: {
      'content-type': 'application/json',
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers || {})
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  })
  const body = await res.json()
  if (!res.ok) {
    throw new Error(`${res.status} ${JSON.stringify(body)}`)
  }
  return body
}

async function uploadAttachment(baseUrl, path, token) {
  const form = new FormData()
  form.set('tenant_id', DEFAULT_TENANT_ID)
  form.set('file', new Blob([Buffer.from('fake image bytes')], { type: 'image/jpeg' }), 'invoice.jpg')
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`
    },
    body: form
  })
  const body = await res.json()
  if (!res.ok) {
    throw new Error(`${res.status} ${JSON.stringify(body)}`)
  }
  return body
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'invoice-sync-'))
  const server = createApp({
    dbPath: path.join(tmp, 'test.db'),
    sessionSecret: 'test-secret',
    desktopToken: DEFAULT_DESKTOP_TOKEN,
    desktopTenantId: DEFAULT_TENANT_ID,
    wechatAppId: '',
    wechatAppSecret: '',
    mobileDemoUsername: '13800000000',
    mobileDemoPassword: '123456',
    verifyOnCapture: false
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const baseUrl = `http://127.0.0.1:${address.port}`

  try {
    const health = await request(baseUrl, '/health')
    assert.equal(health.ok, true)

    const session = await request(baseUrl, '/api/fpgl/mp/session', {
      method: 'POST',
      body: { code: 'dev-code', account: '13800000000', password: '123456' }
    })
    assert.ok(session.token)
    assert.equal(session.units[0].id, DEFAULT_TENANT_ID)

    const passwordChanged = await request(baseUrl, '/api/fpgl/mp/password', {
      method: 'POST',
      token: session.token,
      body: { old_password: '123456', new_password: '654321' }
    })
    assert.equal(passwordChanged.ok, true)

    const relogin = await request(baseUrl, '/api/fpgl/mp/session', {
      method: 'POST',
      body: { code: 'dev-code', account: '13800000000', password: '654321' }
    })
    assert.ok(relogin.token)

    const created = await request(baseUrl, '/api/fpgl/mp/invoice-captures', {
      method: 'POST',
      token: session.token,
      body: {
        tenant_id: DEFAULT_TENANT_ID,
        client_request_id: 'req-1',
        qr_raw: '01,10,044001911211,12345678,128.00,20260528,98765432101234567890',
        fields: {
          invoice_type: '全电发票',
          invoice_code: '044001911211',
          invoice_no: '12345678',
          issue_date: '2026-05-28',
          total_amount: '128.00',
          seller_name: 'Test Seller'
        },
        reimburser_name: '张三',
        remark: 'dev test'
      }
    })
    assert.equal(created.status, 'pending')
    assert.equal(created.reimburser_name, '张三')

    const reused = await request(baseUrl, '/api/fpgl/mp/invoice-captures', {
      method: 'POST',
      token: session.token,
      body: {
        tenant_id: DEFAULT_TENANT_ID,
        client_request_id: 'req-duplicate',
        qr_raw: '01,10,044001911211,12345678,128.00,20260528,98765432101234567890',
        fields: {
          invoice_type: '全电发票',
          invoice_code: '044001911211',
          invoice_no: '12345678',
          issue_date: '2026-05-28',
          total_amount: '128.00',
          seller_name: 'Test Seller'
        }
      }
    })
    assert.equal(reused.id, created.id)
    assert.equal(reused.duplicate_reused, true)

    const uploaded = await uploadAttachment(
      baseUrl,
      `/api/fpgl/mp/invoice-captures/${created.id}/attachments`,
      session.token
    )
    assert.equal(uploaded.attachments.length, 1)

    const desktopUploaded = await uploadAttachment(
      baseUrl,
      `/api/fpgl/desktop/invoice-captures/${created.id}/attachments`,
      DEFAULT_DESKTOP_TOKEN
    )
    assert.equal(desktopUploaded.attachments.length, 2)
    assert.ok(desktopUploaded.capture.version > created.version)

    const list = await request(baseUrl, `/api/fpgl/mp/invoice-captures?tenant_id=${DEFAULT_TENANT_ID}`, {
      token: session.token
    })
    assert.equal(list.items.length, 1)
    assert.equal(list.items[0].attachment_count, 2)
    assert.equal(list.items[0].reimburser_name, '张三')

    const detail = await request(baseUrl, `/api/fpgl/mp/invoice-captures/${created.id}?tenant_id=${DEFAULT_TENANT_ID}`, {
      token: session.token
    })
    assert.equal(detail.attachments.length, 2)

    const pulled = await request(baseUrl, '/api/fpgl/desktop/invoice-captures/pull', {
      token: DEFAULT_DESKTOP_TOKEN
    })
    assert.equal(pulled.items.length, 1)
    assert.equal(pulled.items[0].invoice_no, '12345678')
    assert.equal(pulled.items[0].reimburser_name, '张三')
    assert.equal(pulled.items[0].attachments.length, 2)

    const fileRes = await fetch(`${baseUrl}/api/fpgl/desktop/invoice-captures/${pulled.items[0].id}/attachments/${pulled.items[0].attachments[0].id}`, {
      headers: { authorization: `Bearer ${DEFAULT_DESKTOP_TOKEN}` }
    })
    assert.equal(fileRes.ok, true)
    assert.equal(await fileRes.text(), 'fake image bytes')

    const ack = await request(baseUrl, `/api/fpgl/desktop/invoice-captures/${pulled.items[0].id}/ack`, {
      method: 'POST',
      token: DEFAULT_DESKTOP_TOKEN,
      body: {
        version: pulled.items[0].version,
        status: 'imported',
        desktop_invoice_id: '1',
        desktop_result: { message: 'imported in test' }
      }
    })
    assert.equal(ack.status, 'imported')
    assert.equal(ack.version, pulled.items[0].version + 1)

    // 恢复通道：按 imported 状态拉取 + offset 分页（电脑端"从云端恢复扫码发票"依赖）
    const importedPage = await request(baseUrl, '/api/fpgl/desktop/invoice-captures/pull?status=imported', {
      token: DEFAULT_DESKTOP_TOKEN
    })
    assert.equal(importedPage.items.length, 1)
    assert.equal(importedPage.items[0].invoice_no, '12345678')

    const offsetPage = await request(baseUrl, '/api/fpgl/desktop/invoice-captures/pull?status=imported&offset=1', {
      token: DEFAULT_DESKTOP_TOKEN
    })
    assert.equal(offsetPage.items.length, 0)

    console.log('sync server smoke test ok')
  } finally {
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
