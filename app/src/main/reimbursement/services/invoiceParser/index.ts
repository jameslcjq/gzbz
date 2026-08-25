import fs from 'node:fs/promises';
import path from 'node:path';
import { pdfParser } from './pdfParser';
import { ofdParser } from './ofdParser';
import { qrParser } from './qrParser';
import { mergeAndValidate } from './validator';
import type { FileSniffResult, MergedResult, ParseInvoiceOptions, ParseResult } from './types';
import { assertExternalArchiveForRead, assertExternalFileForRead } from '../../../security/externalFileGuard';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.bmp', '.webp', '.tif', '.tiff']);

export async function parseInvoiceFile(filePath: string, options: ParseInvoiceOptions = {}): Promise<MergedResult> {
  const opts: ParseInvoiceOptions = {
    enableQrDecode: true,
    ...options,
  };
  const sniff = await sniffFile(filePath);
  const results: ParseResult[] = [];

  if (pdfParser.canParse(filePath, sniff)) {
    results.push(await pdfParser.parse(filePath, opts));
  } else if (ofdParser.canParse(filePath, sniff)) {
    results.push(await ofdParser.parse(filePath, opts));
  } else if (sniff.isImage) {
    if (opts.enableQrDecode) {
      try {
        results.push(await qrParser.parse(filePath, opts));
      } catch {
        // QR 解码失败不回传错误
      }
    }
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
export * from './qrParser';
