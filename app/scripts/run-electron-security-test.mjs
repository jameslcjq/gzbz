import { spawnSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import electronPath from 'electron'
import { build } from 'esbuild'
const dir = await mkdtemp(resolve('.electron-security-'))
try {
  const outfile = join(dir, 'harness.mjs')
  await build({ entryPoints: [resolve('scripts/electron-security-harness.ts')], outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external' })
  const result = spawnSync(electronPath, [outfile], { cwd: process.cwd(), encoding: 'utf8', windowsHide: true, timeout: 60_000 })
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} finally { await rm(dir, { recursive: true, force: true }) }
