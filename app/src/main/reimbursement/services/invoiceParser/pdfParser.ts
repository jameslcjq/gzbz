import fs from 'node:fs/promises';
// 直接引入内部实现，避开 pdf-parse/index.js 在 bundler 环境下误进入 debug 模式去读 ./test/data 的坑。
import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import { calculateFieldConfidence, extractFieldsFromText, normalizeText } from './patterns';
import type { ParseInvoiceOptions, ParseResult, ParserAdapter } from './types';

export const pdfParser: ParserAdapter = {
  canParse(filePath, sniff) {
    return Boolean(sniff?.isPdf || filePath.toLowerCase().endsWith('.pdf'));
  },

  async parse(filePath: string, _options?: ParseInvoiceOptions): Promise<ParseResult> {
    const errors: string[] = [];
    try {
      const buffer = await fs.readFile(filePath);
      const parsed = await pdfParse(buffer);
      const rawText = normalizeText(parsed.text || '');

      if (!rawText) {
        return {
          source: 'pdf',
          fields: {},
          confidence: 0.05,
          rawText,
          errors: ['PDF 未抽取到文本，可能是扫描件。建议回落到 pdfToImage + OCR。'],
          meta: { pages: parsed.numpages, info: parsed.info },
        };
      }

      const fields = extractFieldsFromText(rawText, 'pdf');
      return {
        source: 'pdf',
        fields,
        confidence: calculateFieldConfidence(fields, 'pdf'),
        rawText,
        errors,
        meta: { pages: parsed.numpages, info: parsed.info },
      };
    } catch (error) {
      return {
        source: 'pdf',
        fields: {},
        confidence: 0,
        errors: [error instanceof Error ? error.message : String(error)],
      };
    }
  },
};

export async function parsePdfInvoice(filePath: string, options?: ParseInvoiceOptions): Promise<ParseResult> {
  return pdfParser.parse(filePath, options);
}
