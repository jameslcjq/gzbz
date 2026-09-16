import { mkdtempSync, mkdirSync, writeFileSync, truncateSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ roots: [] as string[], handler: undefined as any, schemes: [] as any[] }))
vi.mock('electron', () => ({ protocol: {
  registerSchemesAsPrivileged: (schemes: any[]) => { state.schemes = schemes },
  handle: (_scheme: string, handler: any) => { state.handler = handler }
} }))
vi.mock('../../src/main/reimbursement/security/paths', () => ({
  getSafeFileRoots: () => state.roots,
  normalizePath: (value: string) => path.resolve(value),
  isUnderAnyRoot: (value: string, roots: string[]) => roots.some(root => {
    const relative = path.relative(root, value)
    return !relative.startsWith('..') && !path.isAbsolute(relative)
  })
}))
import { registerSafeFileProtocol } from '../../src/main/reimbursement/safeFileProtocol'
let root: string
beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), 'safe-preview-')); const allowed = path.join(root, 'attachments'); mkdirSync(allowed); state.roots = [allowed]; registerSafeFileProtocol() })
afterEach(() => rmSync(root, { recursive: true, force: true }))
const request = (file: string, method = 'GET') => state.handler(new Request('safe-file://local/file?p=' + encodeURIComponent(file), { method })) as Promise<Response>
describe('附件预览协议', () => {
  it('流式展示附件并遵守 CSP', async () => {
    const file = path.join(state.roots[0], 'invoice.pdf'); writeFileSync(file, '%PDF-test')
    const response = await request(file)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(await response.text()).toBe('%PDF-test')
    expect(state.schemes[0].privileges.bypassCSP).not.toBe(true)
  })
  it('拒绝根外文件、非预览类型、超大文件和写方法', async () => {
    const outside = path.join(root, 'private.pdf'); writeFileSync(outside, 'private')
    const secret = path.join(state.roots[0], 'salary.sqlite'); writeFileSync(secret, 'secret')
    const large = path.join(state.roots[0], 'large.pdf'); writeFileSync(large, ''); truncateSync(large, 100 * 1024 * 1024 + 1)
    expect((await request(outside)).status).toBe(403)
    expect((await request(secret)).status).toBe(403)
    expect((await request(large)).status).toBe(413)
    expect((await request(secret, 'POST')).status).toBe(405)
  })
})
