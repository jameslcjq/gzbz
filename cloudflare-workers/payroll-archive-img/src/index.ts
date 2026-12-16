export interface Env {
  ARCHIVE_BUCKET: R2Bucket
  R2_SIGNING_SECRET: string
  R2_UPLOAD_SECRET: string
}

const MAX_KEY_LENGTH = 256
const MAX_TTL_SECONDS = 3600
const MAX_UPLOAD_BYTES = 512 * 1024 // 512 KiB（单人已打码查看图上限）
const SAFE_KEY_PATTERN = /^archive\/[A-Za-z0-9._/-]+$/
const HEX_SHA256_PATTERN = /^[0-9a-f]{64}$/
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow'
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS
    }
  })
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!HEX_SHA256_PATTERN.test(hex)) return null
  const out = new Uint8Array(32)
  for (let i = 0; i < 32; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

function bytesToHex(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let hex = ''
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0')
  }
  return hex
}

function isSafeArchiveKey(key: string): boolean {
  if (!key || key.length > MAX_KEY_LENGTH) return false
  if (key.includes('..') || key.includes('//') || key.includes('\\')) return false
  return SAFE_KEY_PATTERN.test(key)
}

async function verifySignature(
  secret: string,
  objectKey: string,
  expSeconds: number,
  sigHex: string
): Promise<boolean> {
  const sigBytes = hexToBytes(sigHex.toLowerCase())
  if (!sigBytes || !secret) return false

  const enc = new TextEncoder()
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  )
  return crypto.subtle.verify(
    'HMAC',
    cryptoKey,
    sigBytes,
    enc.encode(`${objectKey}:${expSeconds}`)
  )
}

/** 恒定时间校验服务端 Bearer Token（比较两者的 SHA-256 摘要，避免长度与字节时序泄露）。 */
async function verifyBearerSecret(request: Request, expectedSecret: string): Promise<boolean> {
  if (!expectedSecret) return false
  const auth = request.headers.get('Authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return false
  const provided = auth.slice(7).trim()
  if (!provided) return false

  const enc = new TextEncoder()
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(provided)),
    crypto.subtle.digest('SHA-256', enc.encode(expectedSecret))
  ])
  const ua = new Uint8Array(a)
  const ub = new Uint8Array(b)
  let diff = 0
  for (let i = 0; i < ua.length; i += 1) {
    diff |= ua[i] ^ ub[i]
  }
  return diff === 0
}

async function handleInternalObject(request: Request, env: Env, url: URL): Promise<Response> {
  if (!env.R2_UPLOAD_SECRET) {
    console.error(JSON.stringify({ event: 'missing_upload_secret' }))
    return jsonResponse({ error: 'service_misconfigured' }, 500)
  }

  const authorized = await verifyBearerSecret(request, env.R2_UPLOAD_SECRET)
  if (!authorized) {
    console.warn(JSON.stringify({ event: 'internal_unauthorized', method: request.method }))
    return jsonResponse({ error: 'unauthorized' }, 401)
  }

  const key = (url.searchParams.get('k') ?? '').trim()
  if (!isSafeArchiveKey(key)) {
    return jsonResponse({ error: 'invalid_key' }, 400)
  }

  if (request.method === 'HEAD') {
    const head = await env.ARCHIVE_BUCKET.head(key)
    if (!head) {
      return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store', ...SECURITY_HEADERS } })
    }
    return new Response(null, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
        ETag: head.httpEtag,
        'X-Object-Size': String(head.size),
        'X-Object-SHA256': head.customMetadata?.sha256 ?? '',
        ...SECURITY_HEADERS
      }
    })
  }

  if (request.method === 'PUT') {
    const rawContentType = (request.headers.get('Content-Type') ?? 'image/jpeg').split(';')[0].trim().toLowerCase()
    if (!ALLOWED_IMAGE_TYPES.has(rawContentType)) {
      return jsonResponse({ error: 'unsupported_content_type' }, 415)
    }

    const declaredLen = Number(request.headers.get('Content-Length') ?? '0')
    if (Number.isFinite(declaredLen) && declaredLen > MAX_UPLOAD_BYTES) {
      return jsonResponse({ error: 'payload_too_large', maxBytes: MAX_UPLOAD_BYTES }, 413)
    }

    const body = await request.arrayBuffer()
    if (body.byteLength === 0) {
      return jsonResponse({ error: 'empty_body' }, 400)
    }
    if (body.byteLength > MAX_UPLOAD_BYTES) {
      return jsonResponse({ error: 'payload_too_large', maxBytes: MAX_UPLOAD_BYTES }, 413)
    }

    const actualSha256 = bytesToHex(await crypto.subtle.digest('SHA-256', body))
    const expectedSha256 = (request.headers.get('X-Content-SHA256') ?? '').trim().toLowerCase()
    if (expectedSha256) {
      if (!HEX_SHA256_PATTERN.test(expectedSha256) || expectedSha256 !== actualSha256) {
        console.warn(JSON.stringify({ event: 'upload_sha256_mismatch', keyPrefix: key.slice(0, 32) }))
        return jsonResponse({ error: 'sha256_mismatch' }, 400)
      }
    }

    const putResult = await env.ARCHIVE_BUCKET.put(key, body, {
      httpMetadata: { contentType: rawContentType },
      customMetadata: { sha256: actualSha256 }
    })

    console.log(
      JSON.stringify({
        event: 'internal_upload_ok',
        keyPrefix: key.slice(0, 32),
        size: body.byteLength
      })
    )
    return jsonResponse(
      {
        ok: true,
        key,
        size: body.byteLength,
        sha256: actualSha256,
        etag: putResult?.etag ?? ''
      },
      200
    )
  }

  if (request.method === 'DELETE') {
    await env.ARCHIVE_BUCKET.delete(key)
    console.log(JSON.stringify({ event: 'internal_delete_ok', keyPrefix: key.slice(0, 32) }))
    return jsonResponse({ ok: true, key, deleted: true }, 200)
  }

  return jsonResponse({ error: 'method_not_allowed' }, 405)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/internal/object') {
      return handleInternalObject(request, env, url)
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse({ error: 'method_not_allowed' }, 405)
    }

    if (url.pathname === '/health') {
      return jsonResponse({ ok: true, service: 'payroll-archive-img' }, 200)
    }

    if (url.pathname !== '/archive-img') {
      return jsonResponse({ error: 'not_found' }, 404)
    }

    if (!env.R2_SIGNING_SECRET) {
      console.error(JSON.stringify({ event: 'missing_signing_secret' }))
      return jsonResponse({ error: 'service_misconfigured' }, 500)
    }

    const key = (url.searchParams.get('k') ?? '').trim()
    const expRaw = (url.searchParams.get('exp') ?? '').trim()
    const sig = (url.searchParams.get('sig') ?? '').trim()

    if (!isSafeArchiveKey(key) || !/^\d{10,12}$/.test(expRaw) || !sig) {
      return jsonResponse({ error: 'invalid_parameters' }, 403)
    }

    const expSeconds = Number(expRaw)
    const nowSeconds = Math.floor(Date.now() / 1000)
    if (!Number.isSafeInteger(expSeconds) || expSeconds < nowSeconds || expSeconds - nowSeconds > MAX_TTL_SECONDS) {
      return jsonResponse({ error: 'link_expired' }, 403)
    }

    const valid = await verifySignature(env.R2_SIGNING_SECRET, key, expSeconds, sig)
    if (!valid) {
      console.warn(JSON.stringify({ event: 'invalid_signature', keyPrefix: key.slice(0, 32) }))
      return jsonResponse({ error: 'invalid_signature' }, 403)
    }

    const object = await env.ARCHIVE_BUCKET.get(key, {
      onlyIf: request.headers
    })
    if (!object) {
      return jsonResponse({ error: 'image_not_found' }, 404)
    }

    const headers = new Headers(SECURITY_HEADERS)
    object.writeHttpMetadata(headers)
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'image/jpeg')
    }
    headers.set('ETag', object.httpEtag)
    headers.set('Content-Disposition', 'inline')
    headers.set('Cache-Control', 'private, max-age=60')

    if (!('body' in object) || object.body === null) {
      return new Response(null, { status: 304, headers })
    }

    return new Response(request.method === 'HEAD' ? null : object.body, {
      status: 200,
      headers
    })
  }
} satisfies ExportedHandler<Env>
