import { open, realpath } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { extname } from 'node:path'
import { protocol } from 'electron'
import { getSafeFileRoots, isUnderAnyRoot, normalizePath } from './security/paths'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'safe-file',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true
    }
  }
])

const contentTypes: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.webp': 'image/webp',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff'
}

export function registerSafeFileProtocol(): void {
  protocol.handle('safe-file', async (request) => {
    try {
      const url = new URL(request.url)
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 })
      if (url.hostname !== 'local' || url.pathname !== '/file') return new Response(null, { status: 403 })
      const filePath = await realpath(normalizePath(url.searchParams.get('p') || ''))
      const roots = await Promise.all(getSafeFileRoots().map(root => realpath(root)))
      const contentType = contentTypes[extname(filePath).toLowerCase()]
      if (!contentType || !isUnderAnyRoot(filePath, roots)) return new Response('Forbidden', { status: 403 })
      const file = await open(filePath, 'r')
      const stat = await file.stat().catch(async error => { await file.close(); throw error })
      if (!stat.isFile() || stat.size > 100 * 1024 * 1024) { await file.close(); return new Response(null, { status: 413 }) }
      const headers = { 'Content-Type': contentType, 'Content-Length': String(stat.size), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }
      if (request.method === 'HEAD') { await file.close(); return new Response(null, { headers }) }
      const body = Readable.toWeb(file.createReadStream({ autoClose: true })) as ReadableStream<Uint8Array>
      return new Response(body, { headers })
    } catch (error) {
      return new Response('文件不可预览', { status: 400 })
    }
  })
}
