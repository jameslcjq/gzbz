import fs from 'node:fs'
import path from 'node:path'
import { builtinModules } from 'node:module'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const workerFile = path.resolve(__dirname, '..', 'dist-electron', 'invoiceProcessorWorker.js')

if (!fs.existsSync(workerFile)) {
  console.error('[patch-reimbursement-worker-imports] 文件不存在:', workerFile)
  process.exit(1)
}

let code = fs.readFileSync(workerFile, 'utf-8')
let patched = 0

for (const mod of builtinModules) {
  const re = new RegExp(
    `(from\\s+)"(${mod.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')})"`,
    'gm'
  )
  const nextCode = code.replace(re, `$1"node:${mod}"`)
  if (nextCode !== code) {
    patched += 1
    code = nextCode
  }
}

if (patched > 0) {
  fs.writeFileSync(workerFile, code, 'utf-8')
  console.log(`[patch-reimbursement-worker-imports] 已修补 ${patched} 个裸内置模块导入`)
} else {
  console.log('[patch-reimbursement-worker-imports] 无需修补')
}
