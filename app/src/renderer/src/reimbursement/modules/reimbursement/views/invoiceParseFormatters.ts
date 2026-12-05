export function fieldCount(result: any): number {
  return Object.keys(result?.fields || {}).filter(
    (key) => result.fields[key] !== undefined && result.fields[key] !== null && result.fields[key] !== ''
  ).length
}

export function sourceLabel(source?: string, meta?: any): string {
  const labels: Record<string, string> = {
    qr: '二维码',
    ocr: 'OCR(本地)',
    api: 'OCR(百度云)',
    pdf: 'PDF文本',
    ofd: 'OFD',
    manual: '手工'
  }
  if (source === 'ocr' && meta?.provider === 'baidu') return 'OCR(百度云)'
  return labels[source || ''] || (source || '未知')
}

export function buildOcrRawLocal(results: any[], mergedFields: any): string {
  const sources: Record<string, any> = {}
  for (const r of results) {
    if (r.fields && Object.keys(r.fields).length > 0) {
      sources[r.source] = {
        fields: r.fields,
        confidence: r.confidence,
        errors: r.errors || [],
        timeMs: r.meta?.timeMs,
        blockCount: r.meta?.blockCount,
        engine: r.meta?.engine
      }
    }
  }
  return JSON.stringify({ merged: mergedFields, sources }, null, 2)
}

export function escapeHtml(value: any): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function detailHtml(lines: string[]): string {
  return lines.filter(Boolean).map(escapeHtml).join('<br />')
}

export function plainParseDetail(raw: string | null | undefined): string {
  if (!raw) return ''
  return String(raw)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

export function formatDetailValue(value: any): string {
  if (value === undefined || value === null || value === '') return ''
  if (Array.isArray(value)) {
    return value.map(formatDetailValue).filter(Boolean).join('，')
  }
  if (typeof value === 'object') {
    const word = value.word ?? value.words ?? value.value ?? value.text
    if (word !== undefined && word !== null && word !== '') return String(word)
    return JSON.stringify(value)
  }
  return String(value)
}

export function extractOcrRaw(raw: any): any {
  if (!raw) return null
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (typeof raw === 'object') return raw
  return null
}

export function convertLegacyOcrRaw(raw: any): any {
  const sourceMap: Record<string, string> = {
    qr: 'qr',
    pdf: 'pdf',
    ofd: 'ofd',
    api: 'platform_verify'
  }
  const steps: any[] = []
  for (const [src, data] of Object.entries(raw.sources || {})) {
    if (src === 'ocr') continue
    const d: any = data
    const hasFields = d.fields && Object.keys(d.fields).length > 0
    steps.push({
      step: sourceMap[src] || src,
      status: hasFields ? (d.errors?.length ? 'partial' : 'success') : 'fail',
      fields: d.fields || {},
      confidence: d.confidence,
      errors: d.errors || [],
      engine: d.engine,
      timeMs: d.timeMs
    })
  }
  return { steps, merged: raw.merged || {}, classification: null }
}

export function buildStepsFromMergedResult(merged: any): any {
  if (!merged || !Array.isArray(merged.results)) return null
  const stepMap: Record<string, string> = {
    qr: 'qr',
    pdf: 'pdf',
    ofd: 'ofd',
    api: 'platform_verify'
  }
  const steps = merged.results
    .filter((r: any) => r?.source !== 'ocr')
    .map((r: any) => ({
      step: stepMap[r.source] || r.source,
      status: r.errors?.length
        ? Object.keys(r.fields || {}).length
          ? 'partial'
          : 'fail'
        : Object.keys(r.fields || {}).length
          ? 'success'
          : 'fail',
      fields: r.fields || {},
      confidence: r.confidence,
      errors: r.errors || [],
      engine: r.meta?.engine,
      timeMs: r.meta?.timeMs
    }))
  if (!steps.some((s: any) => s.step === 'platform_verify')) {
    steps.push({ step: 'platform_verify', status: 'not_called', reason: '未触发', fields: {} })
  }
  return { steps, merged: merged.fields || {}, classification: null }
}
