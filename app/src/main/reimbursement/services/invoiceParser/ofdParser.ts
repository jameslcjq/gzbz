import fs from 'node:fs/promises';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { XMLParser } from 'fast-xml-parser';
import { calculateFieldConfidence, extractFieldsFromText, normalizeText } from './patterns';
import type { InvoiceFields, InvoiceItem, ParseInvoiceOptions, ParseResult, ParserAdapter } from './types';
import { assertExternalFileForRead } from '../../../security/externalFileGuard';

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  ignoreDeclaration: true,
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: false,
  parseAttributeValue: false,
});

export const ofdParser: ParserAdapter = {
  canParse(filePath, sniff) {
    return Boolean(sniff?.isOfd || filePath.toLowerCase().endsWith('.ofd'));
  },

  async parse(filePath: string, _options?: ParseInvoiceOptions): Promise<ParseResult> {
    const errors: string[] = [];
    try {
      await fs.access(filePath);
      assertExternalFileForRead(filePath, 'OFD 发票', { inspectArchive: true });
      const zip = new AdmZip(filePath);
      const xmlEntries = zip.getEntries().filter((e) => !e.isDirectory && e.entryName.toLowerCase().endsWith('.xml'));

      if (!xmlEntries.length) {
        return {
          source: 'ofd',
          fields: {},
          confidence: 0,
          errors: ['OFD 内未找到 XML 文件，文件可能损坏或不是标准 OFD。'],
        };
      }

      const parsedDocs: Array<{ name: string; xml: string; data?: unknown }> = [];
      for (const entry of xmlEntries) {
        const xml = entry.getData().toString('utf8');
        try {
          parsedDocs.push({ name: entry.entryName, xml, data: xmlParser.parse(xml) });
        } catch (error) {
          errors.push(`${entry.entryName} XML 解析失败：${error instanceof Error ? error.message : String(error)}`);
          parsedDocs.push({ name: entry.entryName, xml });
        }
      }

      const customFields = extractStructuredCustomData(parsedDocs);
      const pageTexts = parsedDocs.flatMap((doc) => collectTextNodes(doc.data)).filter(Boolean);
      const rawTextFromTags = parsedDocs.map((doc) => xmlToPlainText(doc.xml)).join('\n');
      const rawText = normalizeText([...pageTexts, rawTextFromTags].join('\n'));
      // CustomData 已抽到 4+ 个核心字段时跳过纯文本解析，节省 CPU；否则用文本补全。
      const coreCount = ['invoiceNo', 'issueDate', 'sellerName', 'totalAmount']
        .filter((k) => Boolean((customFields as Record<string, unknown>)[k])).length;
      const textFields = coreCount >= 4 ? {} : extractFieldsFromText(rawText, 'ofd');
      const fields = mergeFields(textFields, customFields);

      return {
        source: 'ofd',
        fields,
        confidence: calculateFieldConfidence(fields, 'ofd'),
        rawText,
        errors,
        meta: {
          xmlCount: xmlEntries.length,
          fileName: path.basename(filePath),
          hasCustomData: Object.keys(customFields).length > 0,
        },
      };
    } catch (error) {
      return {
        source: 'ofd',
        fields: {},
        confidence: 0,
        errors: [error instanceof Error ? error.message : String(error)],
      };
    }
  },
};

export async function parseOfdInvoice(filePath: string, options?: ParseInvoiceOptions): Promise<ParseResult> {
  return ofdParser.parse(filePath, options);
}

function extractStructuredCustomData(docs: Array<{ name: string; xml: string; data?: unknown }>): Partial<InvoiceFields> {
  const fields: Partial<InvoiceFields> = {};
  const candidates: Record<string, string> = {};

  for (const doc of docs) {
    collectKeyValuePairs(doc.data, candidates);
    collectKeyValuePairsFromXml(doc.xml, candidates);
  }

  const get = (...keys: string[]) => {
    for (const key of keys) {
      const value = lookupCandidate(candidates, key);
      if (value) return value;
    }
    return undefined;
  };

  fields.invoiceType = get('发票类型', '票种', 'invoiceType') || undefined;
  fields.invoiceCode = digits(get('发票代码', 'invoiceCode'), 10, 12);
  fields.invoiceNo = digits(get('发票号码', '发票号', 'invoiceNo', 'fphm'), 8, 20);
  fields.issueDate = dateLike(get('开票日期', '填开日期', 'issueDate', 'kprq'));
  fields.checkCode = digits(get('校验码', 'checkCode'), 6, 30);
  fields.buyerName = get('购买方名称', '购方名称', 'buyerName', 'gfmc');
  fields.buyerTaxNo = taxNoLike(get('购买方纳税人识别号', '购方税号', 'buyerTaxNo', 'gfsh'));
  fields.sellerName = get('销售方名称', '销方名称', '代开企业名称', '代开企业', 'sellerName', 'xfmc');
  fields.sellerTaxNo = taxNoLike(get('销售方纳税人识别号', '销方税号', 'sellerTaxNo', 'xfsh'));
  fields.amountWithoutTax = moneyLike(get('合计金额', '不含税金额', 'amountWithoutTax', 'hjje'));
  fields.taxAmount = moneyLike(get('合计税额', 'taxAmount', 'hjse'));
  fields.totalAmount = moneyLike(get('价税合计', '价税合计小写', 'totalAmount', 'jshj'));
  fields.totalAmountCn = get('价税合计大写', '大写金额', 'totalAmountCn');
  fields.drawer = get('开票人', 'drawer', 'kpr');
  fields.reviewer = get('复核人', 'reviewer', 'fhr');
  // payee = 收款单位 = sellerName。OFD 里的 "收款人/skr" 字段是经办出纳人名。
  fields.payee = fields.sellerName;
  fields.remarks = get('备注', 'remarks', 'bz');

  const items = extractItemsFromCandidates(candidates);
  if (items.length) fields.items = items;

  return compact(fields);
}

function collectKeyValuePairs(node: unknown, out: Record<string, string>, parentKey = ''): void {
  if (node === null || node === undefined) return;
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
    const key = normalizeKey(parentKey);
    const value = String(node).trim();
    if (key && value && value.length <= 500) out[key] = value;
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((item, idx) => collectKeyValuePairs(item, out, `${parentKey}_${idx}`));
    return;
  }
  if (typeof node === 'object') {
    const record = node as Record<string, unknown>;
    const maybeName = stringValue(record['@_Name'] ?? record['@_name'] ?? record['Name'] ?? record['name'] ?? record['@_Key'] ?? record['Key']);
    const maybeValue = stringValue(record['@_Value'] ?? record['Value'] ?? record['value'] ?? record['#text']);
    if (maybeName && maybeValue) out[normalizeKey(maybeName)] = maybeValue;
    for (const [key, value] of Object.entries(record)) {
      if (key.startsWith('@_')) continue;
      collectKeyValuePairs(value, out, maybeName || key || parentKey);
    }
  }
}

function collectKeyValuePairsFromXml(xml: string, out: Record<string, string>): void {
  const attrPairs = xml.matchAll(/(?:Name|Key|name|key)=["']([^"']+)["'][^>]*(?:Value|value)=["']([^"']+)["']/g);
  for (const match of attrPairs) {
    out[normalizeKey(match[1])] = decodeXml(match[2]);
  }

  const tagPairs = xml.matchAll(/<([^>\/\s:]+:)?([^>\/\s]+)[^>]*>([^<]{1,500})<\/([^>]+)>/g);
  for (const match of tagPairs) {
    const key = normalizeKey(match[2]);
    const value = decodeXml(match[3]).trim();
    if (key && value) out[key] = value;
  }
}

function collectTextNodes(node: unknown): string[] {
  const values: string[] = [];
  const walk = (current: unknown, key = '') => {
    if (current === null || current === undefined) return;
    if (typeof current === 'string' || typeof current === 'number') {
      const value = String(current).trim();
      if (value && !key.startsWith('@_')) values.push(value);
      return;
    }
    if (Array.isArray(current)) {
      current.forEach((item) => walk(item, key));
      return;
    }
    if (typeof current === 'object') {
      for (const [childKey, childValue] of Object.entries(current as Record<string, unknown>)) {
        if (childKey.startsWith('@_')) continue;
        walk(childValue, childKey);
      }
    }
  };
  walk(node);
  return values;
}

function xmlToPlainText(xml: string): string {
  return decodeXml(
    xml
      .replace(/<\?xml[^>]*>/g, ' ')
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<[^>]+>/g, '\n')
      .replace(/\n{2,}/g, '\n'),
  );
}

function extractItemsFromCandidates(candidates: Record<string, string>): InvoiceItem[] {
  const rows: Record<string, InvoiceItem> = {};
  for (const [key, value] of Object.entries(candidates)) {
    const idx = key.match(/(?:明细|项目|item|mx|sp).*?(\d+)/i)?.[1] || key.match(/_(\d+)$/)?.[1];
    if (!idx) continue;
    rows[idx] ||= {};
    if (/名称|项目|货物|劳务|service|name|xmmc/i.test(key)) rows[idx].name = value;
    else if (/规格|型号|spec/i.test(key)) rows[idx].spec = value;
    else if (/单位|unit/i.test(key)) rows[idx].unit = value;
    else if (/数量|quantity|sl/i.test(key)) rows[idx].quantity = value;
    else if (/单价|unitprice|dj/i.test(key)) rows[idx].unitPrice = moneyLike(value) || value;
    else if (/金额|amount|je/i.test(key)) rows[idx].amount = moneyLike(value) || value;
    else if (/税率|rate|slv/i.test(key)) rows[idx].taxRate = value;
    else if (/税额|tax/i.test(key)) rows[idx].taxAmount = moneyLike(value) || value;
  }
  return Object.values(rows).filter((item) => item.name || item.amount).slice(0, 100);
}

function lookupCandidate(candidates: Record<string, string>, key: string): string | undefined {
  const normalized = normalizeKey(key);
  if (candidates[normalized]) return candidates[normalized];
  const found = Object.entries(candidates).find(([candidateKey]) => candidateKey.includes(normalized) || normalized.includes(candidateKey));
  return found?.[1];
}

function normalizeKey(key: string): string {
  return String(key || '')
    .replace(/^@_/, '')
    .replace(/[\s:_\-\.]/g, '')
    .toLowerCase();
}

function stringValue(value: unknown): string | undefined {
  if (typeof value === 'string' || typeof value === 'number') {
    const text = String(value).trim();
    return text || undefined;
  }
  return undefined;
}

function digits(input?: string, min = 1, max = 30): string | undefined {
  if (!input) return undefined;
  const match = String(input).replace(/\s/g, '').match(new RegExp(`\\d{${min},${max}}`));
  return match?.[0];
}

function taxNoLike(input?: string): string | undefined {
  if (!input) return undefined;
  return String(input).toUpperCase().replace(/\s/g, '').match(/[A-Z0-9]{15,20}/)?.[0];
}

function moneyLike(input?: string): string | undefined {
  if (!input) return undefined;
  const match = String(input).replace(/,/g, '').match(/[-+]?\d+(?:\.\d+)?/);
  if (!match) return undefined;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num.toFixed(2) : undefined;
}

function dateLike(input?: string): string | undefined {
  if (!input) return undefined;
  const match = String(input).match(/(\d{4})\D?(\d{1,2})\D?(\d{1,2})/);
  if (!match) return undefined;
  return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
}

function mergeFields(primary: Partial<InvoiceFields>, secondary: Partial<InvoiceFields>): Partial<InvoiceFields> {
  const merged: Partial<InvoiceFields> = { ...primary };
  for (const [key, value] of Object.entries(secondary) as Array<[keyof InvoiceFields, unknown]>) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    merged[key] = value as never;
  }
  return compact(merged);
}

function compact<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out as T;
}

function decodeXml(input: string): string {
  return String(input || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}
