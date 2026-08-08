import { existsSync, readFileSync } from 'node:fs'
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
      stream: true,
      bypassCSP: true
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
      const filePath = normalizePath(url.searchParams.get('p') || '')
      if (!isUnderAnyRoot(filePath, getSafeFileRoots()) || !existsSync(filePath)) {
        return new Response('Forbidden', { status: 403 })
      }
      const buffer = readFileSync(filePath)
      return new Response(buffer, {
        status: 200,
        headers: {
          'Content-Type': contentTypes[extname(filePath).toLowerCase()] || 'application/octet-stream',
          'Content-Length': String(buffer.length)
        }
      })
    } catch (error) {
      return new Response(error instanceof Error ? error.message : 'Bad request', { status: 400 })
    }
  })
}
