const assert = require('node:assert/strict')
const { createRequire } = require('node:module')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { once } = require('node:events')

// Only dependency resolution uses the deployed directory; all state is synthetic.
const dependencies = createRequire(path.resolve(process.argv[2], 'package.json'))
const express = dependencies('express')
const Database = dependencies('better-sqlite3')
const { registerFpglInvoiceSyncRoutes } = require('./src/fpgl-invoice-sync.js')
const root = mkdtempSync(path.join(tmpdir(), 'fpgl-compatibility-'))
const db = new Database(path.join(root, 'fixture.sqlite'))
const app = express()
app.use(express.json())
const token = 'fixture-desktop-token'
delete process.env.FPGL_ADMIN_TOKEN
registerFpglInvoiceSyncRoutes(app, db, {
  sessionSecret: 'fixture-session-secret', desktopToken: token,
  defaultTenantId: 'fixture-school-a', defaultTenantName: 'Fixture School A',
  defaultTenantCode: '999991', allowDesktopTenantOverride: true,
  wechatAppId: '', wechatAppSecret: '', verifyOnCapture: false,
  attachmentDir: path.join(root, 'attachments'),
})
const server = app.listen(0, '127.0.0.1')

async function main() {
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}/api/fpgl`
  async function request(route, { body, bearer, school, status = 200 } = {}) {
    const response = await fetch(base + route, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json',
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        ...(school ? { 'x-tenant-id': school } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const result = await response.json()
    assert.equal(response.status, status, `${route}: ${JSON.stringify(result)}`)
    return result
  }
  assert.equal((await request('/health')).ok, true)
  await request('/desktop/invoice-captures/pull', { status: 401 })
  await request('/admin/tenants', { bearer: token, status: 404 })
  const a = 'fixture-school-a', b = 'fixture-school-b'
  for (const school of [a, b]) {
    await request('/desktop/mobile-accounts', { bearer: token, school,
      body: { username: school, password: 'fixture-password', display_name: school } })
  }
  await request('/mp/session', { body: { account: a, password: 'incorrect' }, status: 401 })
  const login = await request('/mp/session', { body: { code: 'fixture-a', account: a, password: 'fixture-password' } })
  assert.deepEqual(login.units.map(unit => unit.id), [a])
  const bearer = login.token
  const capture = { tenant_id: a, client_request_id: 'fixture-request-1',
    fields: { invoice_no: '99999100000000000001', total_amount: 123.45, buyer_name: 'Fixture School A' } }
  await request('/mp/invoice-captures', { bearer, body: { ...capture, tenant_id: b }, status: 403 })
  const created = await request('/mp/invoice-captures', { bearer, body: capture, status: 201 })
  assert.equal(created.total_amount, 123.45)
  const repeated = await request('/mp/invoice-captures', { bearer, body: capture })
  assert.equal(repeated.id, created.id)
  assert.equal(db.prepare('SELECT count(*) n FROM fpgl_invoice_captures').get().n, 1)
  const pull = await request('/desktop/invoice-captures/pull', { bearer: token, school: a })
  assert.equal(pull.items.length, 1)
  assert.equal(pull.items[0].id, created.id)
  assert.equal(pull.items[0].version, created.version, 'reading does not change version')
  assert.equal((await request('/desktop/invoice-captures/pull', { bearer: token, school: b })).items.length, 0)
  await request(`/desktop/invoice-captures/${created.id}/ack`, { bearer: token, school: b,
    body: { version: created.version, status: 'imported' }, status: 404 })
  const ack = { version: created.version, status: 'imported', desktop_invoice_id: 'fixture-local-1', desktop_result: { note: 'fixture' } }
  await request(`/desktop/invoice-captures/${created.id}/ack`, { bearer: token, school: a, body: ack })
  await request(`/desktop/invoice-captures/${created.id}/ack`, { bearer: token, school: a, body: ack, status: 409 })
  const saved = db.prepare('SELECT * FROM fpgl_invoice_captures WHERE id = ?').get(created.id)
  assert.equal(saved.version, created.version + 1)
  assert.equal(saved.total_amount, 123.45)
  assert.deepEqual(JSON.parse(saved.desktop_result), { note: 'fixture' })
  console.log(JSON.stringify({ status: 'passed', fixtureDirectory: root,
    checks: ['authentication', 'admin-disabled', 'school-isolation', 'capture', 'request-idempotency', 'read-does-not-lock', 'ack-version-conflict', 'original-preserved'] }))
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(async () => {
  await new Promise(resolve => server.close(resolve))
  db.close()
})
