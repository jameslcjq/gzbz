import { spawnSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import electronPath from 'electron'
import { build } from 'esbuild'

const tempDir = await mkdtemp(resolve('.sync-capture-test-'))
const outfile = join(tempDir, 'harness.mjs')

try {
  await build({
    entryPoints: [resolve('scripts/unified-sync-capture-harness.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    banner: { js: "import { fileURLToPath as testFileURLToPath } from 'node:url'; import { dirname as testDirname } from 'node:path'; const __dirname = testDirname(testFileURLToPath(import.meta.url));" },
    external: ['electron', 'better-sqlite3', 'yauzl'],
    logLevel: 'silent'
  })
  const result = spawnSync(electronPath, [outfile], {
    cwd: process.cwd(),
    encoding: 'utf-8',
    windowsHide: true,
    timeout: 120_000
  })
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  if (result.error) throw result.error
    if (result.status !== 0) process.exitCode = result.status ?? 1
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
