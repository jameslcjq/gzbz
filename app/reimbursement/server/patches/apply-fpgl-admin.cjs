// 在 /opt/stcw-license-server/dist/fpgl-invoice-sync.js 中插入管理端只读查询路由。
// 幂等：已插入（含 ADMIN-INVOICE-QUERY-V1 标记）时直接退出。
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const target = '/opt/stcw-license-server/dist/fpgl-invoice-sync.js'
const blockFile = process.argv[2] || '/tmp/fpgl-admin-routes.js'
const marker = 'ADMIN-INVOICE-QUERY-V1'
const anchor = '    app.get("/api/fpgl/desktop/invoice-captures/pull", asyncRoute(async (req, res) => {'

const source = fs.readFileSync(target, 'utf8')
if (source.includes(marker)) {
  console.log('already patched, nothing to do')
  process.exit(0)
}
if (!source.includes(anchor)) {
  console.error('anchor not found, aborting')
  process.exit(1)
}

const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15)
const backup = path.join('/opt/stcw-license-server/backups', `fpgl-invoice-sync-before-admin-query-${stamp}.js`)
fs.copyFileSync(target, backup)

const block = fs.readFileSync(blockFile, 'utf8')
const patched = source.replace(anchor, `${block}${anchor}`)
fs.writeFileSync(target, patched)
execFileSync('/usr/local/bin/node', ['--check', target])
console.log('patched ok, backup =', backup)
