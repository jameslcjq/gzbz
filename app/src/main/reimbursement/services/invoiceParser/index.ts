import fs from 'node:fs/promises';
import path from 'node:path';
import { pdfParser } from './pdfParser';
import { ofdParser } from './ofdParser';
import { mergeAndValidate } from './validator';
import type { FileSniffResult, MergedResult, ParseInvoiceOptions, ParseResult } from './types';
import { assertExternalArchiveForRead, assertExternalFileForRead } from '../../../security/externalFileGuard';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.bmp', '.webp', '.tif', '.tiff']);

/**
 * 自动识别只剩 PDF / OFD 两种结构化来源。
 *
 * 图片发票不再做自动识别：OCR 早已移除，照片扫二维码也于 2026-09-22 移除
 * （实测成功率不高，拍歪一点、二维码小一点就扫不出，人还得再核一遍）。
 * 图片仍然可以导入、归档、预览，字段一律手工录。
 */
export async function parseInvoiceFile(filePath: string, options: ParseInvoiceOptions = {}): Promise<MergedResult> {
  const opts: ParseInvoiceOptions = { ...options };
  const sniff = await sniffFile(filePath);
  const results: ParseResult[] = [];

  if (pdfParser.canParse(filePath, sniff)) {
    results.push(await pdfParser.parse(filePath, opts));
  } else if (ofdParser.canParse(filePath, sniff)) {
    results.push(await ofdParser.parse(filePath, opts));
  } else if (sniff.isImage) {
    // 图片是受支持的类型，只是没有自动识别——不能落到下面那条「暂不支持」里去。
    results.push({
      source: 'manual',
      fields: {},
      confidence: 0,
      errors: ['图片发票需要手工录入：请对照预览填写票面信息'],
      meta: { ...sniff },
    });
  } else {
    results.push({
      source: 'manual',
      fields: {},
      confidence: 0,
      errors: [`暂不支持的文件类型：${sniff.ext || 'unknown'}`],
      meta: { ...sniff },
    });
  }

  return mergeAndValidate(results);
}

export async function parseInvoiceFiles(filePaths: string[], options: ParseInvoiceOptions = {}): Promise<Array<{ filePath: string; result: MergedResult }>> {
  const output: Array<{ filePath: string; result: MergedResult }> = [];
  for (const filePath of filePaths) {
    output.push({ filePath, result: await parseInvoiceFile(filePath, options) });
  }
  return output;
}

export async function sniffFile(filePath: string): Promise<FileSniffResult> {
  assertExternalFileForRead(filePath, '发票文件');
  const ext = path.extname(filePath).toLowerCase();
  const fd = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(16);
    await fd.read(buffer, 0, buffer.length, 0);
    const magicHex = buffer.toString('hex');
    const ascii = buffer.toString('ascii');
    const isPdf = ascii.startsWith('%PDF') || ext === '.pdf';
    const isZipLike = magicHex.startsWith('504b0304') || magicHex.startsWith('504b0506') || magicHex.startsWith('504b0708');
    const isOfd = ext === '.ofd' || (isZipLike && await zipLooksLikeOfd(filePath));
    const isImage = IMAGE_EXTS.has(ext) || magicHex.startsWith('89504e47') || magicHex.startsWith('ffd8ff') || magicHex.startsWith('424d');
    return { ext, magicHex, isPdf, isZipLike, isOfd, isImage };
  } finally {
    await fd.close();
  }
}

async function zipLooksLikeOfd(filePath: string): Promise<boolean> {
  // 避免在 index.ts 强依赖 adm-zip 的类型。真正解析仍在 ofdParser。
  const AdmZip = (await import('adm-zip')).default;
  // 安全限制的拒绝原因必须向上返回，不能被“不是 OFD”的兼容分支吞掉。
  await assertExternalArchiveForRead(filePath, '发票压缩包');
  try {
    const zip = new AdmZip(filePath);
    return zip.getEntries().some((entry) => /(^|\/)OFD\.xml$/i.test(entry.entryName) || /Doc_\d+\//i.test(entry.entryName));
  } catch {
    return false;
  }
}

export * from './types';
export * from './validator';
export * from './pdfParser';
export * from './ofdParser';
