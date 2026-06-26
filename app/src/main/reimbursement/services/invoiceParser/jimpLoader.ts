import path from 'node:path'
import { fileURLToPath } from 'node:url'

let cachedJimp: any | undefined

export function loadJimpRuntime(): any {
  if (cachedJimp) return cachedJimp

  const globals = globalThis as any
  const hadDirname = typeof globals.__dirname !== 'undefined'
  const hadFilename = typeof globals.__filename !== 'undefined'
  const previousDirname = globals.__dirname
  const previousFilename = globals.__filename

  try {
    // Some ESM-transpiled image dependencies still assume CommonJS globals in
    // Electron worker/dev builds. Supplying them keeps QR decoding from
    // degrading to OCR-only when jimp is loaded in that environment.
    if (!hadFilename) globals.__filename = fileURLToPath(import.meta.url)
    if (!hadDirname) globals.__dirname = path.dirname(globals.__filename)

    cachedJimp = require('jimp')
    return cachedJimp
  } finally {
    if (!hadDirname) delete globals.__dirname
    else globals.__dirname = previousDirname

    if (!hadFilename) delete globals.__filename
    else globals.__filename = previousFilename
  }
}
