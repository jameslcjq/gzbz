const assert = require('node:assert/strict')
const path = require('node:path')
let DatabaseSync
try { ({ DatabaseSync } = require('node:sqlite')) } catch (error) {
  if (error.code !== 'ERR_UNKNOWN_BUILTIN_MODULE') throw error
  DatabaseSync = require('better-sqlite3')
}
const runtime = process.env.HR_PROFILE_TEST_RUNTIME
if (!runtime) throw Error('请指定待验收的发布目录')
const db = new DatabaseSync(':memory:')
const create = require(path.join(runtime, 'hr-collaboration.js')).createHrCollaboration
create({ db, profileEnabled: false })
db.prepare('INSERT INTO hr_people VALUES(?,?,?,?,?,?,?,?)').run(1, 'fixture-person', 'FICTIONAL-IDENTITY', '虚构人员', 1, 'fixture', '2026-01-01', '2026-01-01')
const quote = value => '"' + value.replaceAll('"', '""') + '"'
const names = () => db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => r.name)
const before = names().map(name => ({ name, columns: db.prepare('PRAGMA table_info(' + quote(name) + ')').all(), rows: db.prepare('SELECT * FROM ' + quote(name)).all() }))
create({ db, profileEnabled: true })
for (const table of before) {
  assert.deepEqual(db.prepare('PRAGMA table_info(' + quote(table.name) + ')').all(), table.columns, table.name)
  assert.deepEqual(db.prepare('SELECT * FROM ' + quote(table.name)).all(), table.rows, table.name)
}
const additions = names().filter(name => !before.some(t => t.name === name))
assert.ok(additions.includes('payroll_web_publications'))
assert.ok(additions.includes('verification_tasks'))
assert.ok(additions.includes('hr_profile_records'))
for (const name of additions) assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ' + quote(name)).get().n, 0)
create({ db, profileEnabled: true })
assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
console.log(JSON.stringify({ result: 'PASS release bundle additive migration, existing schema/rows preserved, repeat startup', additions }))
db.close()
