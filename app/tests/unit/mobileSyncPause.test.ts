import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ child: undefined as any, spawned: 0 }))
vi.mock('node:child_process', () => ({ spawn: () => { state.spawned++; return state.child } }))
vi.mock('node:fs', () => ({ default: { existsSync: () => true, mkdirSync: () => {} } }))
vi.mock('node:http', () => ({ default: { get: (_url: string, cb: any) => {
  cb({ statusCode: 200, resume: () => {} }); return { on: () => {}, setTimeout: () => {} }
} } }))
vi.mock('../../src/main/reimbursement/paths', () => ({ getDatabasePath: () => 'fictional-test.sqlite' }))
vi.mock('../../src/main/reimbursement/services/settingsService', () => ({ getSetting: () => '', setSetting: () => {} }))
vi.mock('../../src/main/reimbursement/services/mobileSyncSecrets', () => ({ remoteSyncToken: () => 'fictional' }))
beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers(); state.spawned = 0
  state.child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), exitCode: null, killed: false, kill: vi.fn(() => true) })
})
afterEach(() => vi.useRealTimers())
it('R-GZ-20261013-27: sync waits for child exit, then explicitly resumes the receiver', async () => {
  const service = await import('../../src/main/reimbursement/services/mobileSyncServer')
  await service.startMobileSyncServer()
  let resolved = false
  const pausing = service.pauseMobileSyncServerForDatabaseWork().then(resume => { resolved = true; return resume })
  await Promise.resolve()
  expect(state.child.kill).toHaveBeenCalledOnce()
  expect(resolved).toBe(false)
  state.child.emit('exit', 0)
  const resume = await pausing
  expect(state.spawned).toBe(1)
  await resume()
  expect(state.spawned).toBe(2)
})
it('R-GZ-20261013-27: inability to stop the receiver aborts the database operation', async () => {
  const service = await import('../../src/main/reimbursement/services/mobileSyncServer')
  await service.startMobileSyncServer()
  const rejected = expect(service.pauseMobileSyncServerForDatabaseWork()).rejects.toThrow('未停止')
  await vi.advanceTimersByTimeAsync(5000)
  await rejected
  expect(state.spawned).toBe(1)
})
