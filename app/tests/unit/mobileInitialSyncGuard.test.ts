import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
const require = createRequire(import.meta.url)
const { createApp, openDb } = require('../../reimbursement/server/sync-server.cjs')

it('R-GZ-20261013-27: phone requests pause while baseline is incomplete but health remains available', async () => {
  const db = openDb(':memory:')
  db.exec("CREATE TABLE sync_local_state(key TEXT PRIMARY KEY,value TEXT); INSERT INTO sync_local_state VALUES ('baseline_role','receiver'),('baseline_status','failed')")
  const server = createApp({ db })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}`
  try {
    expect((await fetch(`${url}/health`)).status).toBe(200)
    const blocked = await fetch(`${url}/api/mp/account-subjects`)
    expect(blocked.status).toBe(503)
    expect(await blocked.text()).toContain('首次同步尚未完成')
    db.exec("UPDATE sync_local_state SET value='complete' WHERE key='baseline_status'")
    expect((await fetch(`${url}/api/mp/account-subjects`)).status).toBe(401)
  } finally { await new Promise<void>((resolve, reject) => server.close((error: Error | undefined) => error ? reject(error) : resolve())) }
})
