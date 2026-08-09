import type { ItemResult } from './invoiceProcessor'
import type { InvoiceParseBundle } from './invoiceParsingWorkerCore'

export interface InvoiceProcessorFlowDependencies {
  lookupCached: (filePath: string) => Promise<ItemResult | null>
  parse: (filePath: string) => Promise<InvoiceParseBundle>
  complete: (parsed: InvoiceParseBundle) => Promise<ItemResult>
}

/** 缓存命中时不再启动文件解析，避免同一张发票被反复读取。 */
export async function processInvoiceWithCache(
  filePath: string,
  dependencies: InvoiceProcessorFlowDependencies
): Promise<ItemResult> {
  const cached = await dependencies.lookupCached(filePath)
  if (cached) return cached
  return dependencies.complete(await dependencies.parse(filePath))
}
