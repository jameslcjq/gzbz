import path from 'node:path';
import fs from 'node:fs/promises';
import { calculateFieldConfidence } from './patterns';
import { loadJimpRuntime } from './jimpLoader';
import type { InvoiceFields, ParseInvoiceOptions, ParseResult, ParserAdapter } from './types';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.bmp', '.webp', '.tif', '.tiff']);

export const qrParser: ParserAdapter = {
  canParse(filePath, sniff) {
    const ext = path.extname(filePath).toLowerCase();
    return Boolean(sniff?.isImage || IMAGE_EXTS.has(ext));
  },

  async parse(filePath: string, _options?: ParseInvoiceOptions): Promise<ParseResult> {
    try {
      const raw = await decodeQrFromImage(filePath);
      if (!raw) {
        return {
          source: 'qr',
          fields: {},
          confidence: 0,
          errors: ['未识别到二维码。可能是图片倾斜、二维码区域太小或图片清晰度不足。'],
          meta: { fileName: path.basename(filePath) },
        };
      }

      const fields = parseInvoiceQrText(raw);
      return {
        source: 'qr',
        fields,
        confidence: calculateQrConfidence(fields, raw),
        rawText: raw,
        errors: Object.keys(fields).length ? [] : ['二维码已解码，但不是可识别的发票二维码格式。'],
        meta: { fileName: path.basename(filePath), raw },
      };
    } catch (error) {
      return {
        source: 'qr',
        fields: {},
        confidence: 0,
        errors: [error instanceof Error ? error.message : String(error)],
        meta: { fileName: path.basename(filePath) },
      };
    }
  },
};

export async function parseQrInvoice(filePath: string, options?: ParseInvoiceOptions): Promise<ParseResult> {
  return qrParser.parse(filePath, options);
}

let _jimpLoaded: { ok: true; mod: any } | { ok: false; err: string } | undefined

function loadJimp(): any {
  if (_jimpLoaded) {
    if (_jimpLoaded.ok) return _jimpLoaded.mod
    throw new Error(_jimpLoaded.err)
  }
  try {
    const mod = loadJimpRuntime()
    _jimpLoaded = { ok: true, mod }
    return mod
  } catch (e: any) {
    const msg = `jimp 加载失败（QR 解码不可用，回退纯 OCR）：${e?.message || e}`
    _jimpLoaded = { ok: false, err: msg }
    throw new Error(msg)
  }
}

export async function decodeQrFromImage(filePath: string): Promise<string | null> {
  // Jimp 0.22.x 用 default 导出，1.x 用 Jimp 命名导出，这里两边兼容，免得改包版本时炸。
  // 注意：worker 进程在 ELECTRON_RUN_AS_NODE 下运行时，动态 ESM import('jimp')
  // 会触发 Node.js ESM/CJS interop bug（Cannot read properties of undefined reading 'exports'），
  // 改用 createRequire 加载规避此问题。
  const mod: any = loadJimp();
  const Jimp = mod.Jimp || mod.default;
  const original = await readImageWithJpegFallback(Jimp, filePath);

  // 顺序：原图→zxing → 原图→jsqr → normalize→zxing → ...
  // 大多数发票第一轮就能解出来，避免一次性 clone 5 份做无用功。
  const debug = process.env.QR_DEBUG === '1';
  let triedCount = 0;
  for (const variant of variantGenerator(original)) {
    triedCount++;
    const zxingText = await decodeWithZxing(variant.image).catch(() => null);
    if (zxingText) {
      if (debug) console.log(`[qr] HIT zxing/${variant.label} after ${triedCount} variants`);
      return zxingText;
    }
    const jsQrText = await decodeWithJsQr(variant.image).catch(() => null);
    if (jsQrText) {
      if (debug) console.log(`[qr] HIT jsqr/${variant.label} after ${triedCount} variants`);
      return jsQrText;
    }
  }
  if (debug) console.log(`[qr] FAIL after ${triedCount} variants`);

  return null;
}

async function readImageWithJpegFallback(Jimp: any, filePath: string): Promise<any> {
  try {
    return await Jimp.read(filePath);
  } catch (error) {
    const buffer = await fs.readFile(filePath);
    const sanitized = sanitizeJpegPadding(buffer);
    if (sanitized === buffer) throw error;
    return Jimp.read(sanitized);
  }
}

function sanitizeJpegPadding(buffer: Buffer): Buffer {
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) return buffer;

  const chunks: Buffer[] = [buffer.subarray(0, 2)];
  let offset = 2;
  let changed = false;

  while (offset < buffer.length) {
    const beforePadding = offset;
    while (offset < buffer.length && buffer[offset] === 0x00) offset += 1;
    if (offset !== beforePadding) changed = true;
    if (offset >= buffer.length) break;

    if (buffer[offset] !== 0xff) {
      chunks.push(buffer.subarray(offset));
      break;
    }

    while (offset < buffer.length && buffer[offset] === 0xff && buffer[offset + 1] === 0xff) {
      offset += 1;
      changed = true;
    }
    if (offset + 1 >= buffer.length) break;

    const marker = buffer[offset + 1];
    if (marker === 0xd9 || marker === 0xda) {
      chunks.push(buffer.subarray(offset));
      break;
    }

    if (marker >= 0xd0 && marker <= 0xd7) {
      chunks.push(buffer.subarray(offset, offset + 2));
      offset += 2;
      continue;
    }

    if (offset + 4 > buffer.length) {
      chunks.push(buffer.subarray(offset));
      break;
    }

    const length = buffer.readUInt16BE(offset + 2);
    if (length < 2 || offset + 2 + length > buffer.length) {
      chunks.push(buffer.subarray(offset));
      break;
    }

    chunks.push(buffer.subarray(offset, offset + 2 + length));
    offset += 2 + length;
  }

  return changed ? Buffer.concat(chunks) : buffer;
}

function* variantGenerator(image: any): Generator<{ image: any; label: string }> {
  const w = image.bitmap?.width || 0;
  const h = image.bitmap?.height || 0;

  // ─── 第一轮：原图 + 缩放，纯快速尝试 ───
  yield { image, label: 'original' };
  const downscaled = scaleToMaxSide(image, 1600);
  if (downscaled) yield { image: downscaled, label: 'downscaled-1600' };

  // ─── 第二轮：裁剪到 QR 常见区域（中国发票 QR 在左上角 / 数电票在右上角） ───
  // 左上 1/4
  const topLeft = cropRect(image, 0, 0, Math.floor(w * 0.5), Math.floor(h * 0.5));
  if (topLeft) yield { image: topLeft, label: 'crop-topleft' };
  // 左上 1/3（更紧）
  const topLeftTight = cropRect(image, 0, 0, Math.floor(w * 0.35), Math.floor(h * 0.4));
  if (topLeftTight) yield { image: topLeftTight, label: 'crop-topleft-tight' };
  // 右上 1/3（数电票）
  const topRight = cropRect(image, Math.floor(w * 0.6), 0, Math.floor(w * 0.4), Math.floor(h * 0.4));
  if (topRight) yield { image: topRight, label: 'crop-topright' };

  // ─── 第三轮：对比度/灰度强化 ───
  yield { image: image.clone().normalize(), label: 'normalize' };
  yield { image: image.clone().greyscale().contrast(0.35).normalize(), label: 'grey-c0.35' };
  yield { image: image.clone().greyscale().contrast(0.5).normalize(), label: 'grey-c0.5' };

  // 裁剪 + 灰度对比度（最有效的组合）
  if (topLeft) yield { image: topLeft.clone().greyscale().contrast(0.35).normalize(), label: 'crop-tl+grey' };
  if (topLeftTight) yield { image: topLeftTight.clone().greyscale().contrast(0.5).normalize(), label: 'crop-tlt+grey-c0.5' };

  // ─── 第四轮：旋转校正（透视照片常见的轻微倾斜）───
  for (const deg of [-5, 5, -10, 10, -15, 15]) {
    try {
      yield { image: image.clone().rotate(deg, false).greyscale().contrast(0.35).normalize(), label: `rot${deg}` };
    } catch { /* jimp rotate 偶尔失败 */ }
  }

  // 裁剪 + 旋转
  if (topLeft) {
    for (const deg of [-8, 8]) {
      try {
        yield { image: topLeft.clone().rotate(deg, false).greyscale().contrast(0.4).normalize(), label: `crop-tl+rot${deg}` };
      } catch { /* ignore */ }
    }
  }

  // 90° 倍数旋转（手机拍照可能旋转过）
  for (const deg of [90, 180, 270]) {
    try {
      yield { image: image.clone().rotate(deg, false), label: `rot${deg}` };
    } catch { /* ignore */ }
  }

  // ─── 第五轮：放大（小图）───
  if (w && w < 900) {
    yield { image: image.clone().scale(2).greyscale().contrast(0.35).normalize(), label: 'upscale2x' };
  }

  // 裁剪后强力放大
  if (topLeftTight && (topLeftTight.bitmap?.width || 0) < 800) {
    try {
      yield { image: topLeftTight.clone().scale(2).greyscale().contrast(0.4).normalize(), label: 'crop-tlt+up2x' };
    } catch { /* ignore */ }
  }
}

function cropRect(image: any, x: number, y: number, w: number, h: number): any | null {
  const iw = image.bitmap?.width || 0;
  const ih = image.bitmap?.height || 0;
  if (!iw || !ih) return null;
  const cx = Math.max(0, Math.min(x, iw - 1));
  const cy = Math.max(0, Math.min(y, ih - 1));
  const cw = Math.max(50, Math.min(w, iw - cx));
  const ch = Math.max(50, Math.min(h, ih - cy));
  if (cw < 80 || ch < 80) return null;
  try {
    return image.clone().crop(cx, cy, cw, ch);
  } catch {
    return null;
  }
}

function scaleToMaxSide(image: any, maxSide: number): any | null {
  const width = image.bitmap?.width || 0;
  const height = image.bitmap?.height || 0;
  if (!width || !height || Math.max(width, height) <= maxSide) return null;
  const factor = maxSide / Math.max(width, height);
  try {
    return image.clone().scale(factor);
  } catch {
    return image.clone().resize(Math.round(width * factor), Math.round(height * factor));
  }
}

async function decodeWithZxing(image: any): Promise<string | null> {
  const zxing: any = await import('@zxing/library');
  const { width, height, data } = image.bitmap;
  const reader = new zxing.MultiFormatReader();
  const hints = new Map();
  if (zxing.DecodeHintType?.POSSIBLE_FORMATS && zxing.BarcodeFormat?.QR_CODE) {
    hints.set(zxing.DecodeHintType.POSSIBLE_FORMATS, [zxing.BarcodeFormat.QR_CODE]);
  }
  if (zxing.DecodeHintType?.TRY_HARDER) hints.set(zxing.DecodeHintType.TRY_HARDER, true);
  if (reader.setHints) reader.setHints(hints);

  const rgba = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
  const rgb = rgbaToRgb(rgba);
  const candidates = [rgba, rgb];

  for (const bytes of candidates) {
    try {
      const source = new zxing.RGBLuminanceSource(bytes, width, height);
      const bitmap = new zxing.BinaryBitmap(new zxing.HybridBinarizer(source));
      const result = reader.decode(bitmap);
      const text = typeof result?.getText === 'function' ? result.getText() : String(result?.text || '');
      if (text) return text;
    } catch {
      // Try the next byte layout.
    } finally {
      if (typeof reader.reset === 'function') reader.reset();
    }
  }
  return null;
}

async function decodeWithJsQr(image: any): Promise<string | null> {
  const jsQR = (await import('jsqr')).default;
  const { width, height, data } = image.bitmap;
  const code = jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), width, height);
  return code?.data || null;
}

function rgbaToRgb(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const rgb = new Uint8ClampedArray((rgba.length / 4) * 3);
  let j = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    rgb[j++] = rgba[i];
    rgb[j++] = rgba[i + 1];
    rgb[j++] = rgba[i + 2];
  }
  return rgb;
}

export function parseInvoiceQrText(data: string): Partial<InvoiceFields> {
  const text = data.trim();
  if (!text) return {};

  const urlFields = parseDigitalInvoiceUrl(text);
  if (Object.keys(urlFields).length) return urlFields;

  return parseLegacyInvoiceQr(text);
}

function parseDigitalInvoiceUrl(text: string): Partial<InvoiceFields> {
  const fields: Partial<InvoiceFields> = {};
  try {
    if (!/^https?:\/\//i.test(text)) return fields;
    const url = new URL(text);
    const params = url.searchParams;
    const get = (...keys: string[]) => {
      for (const key of keys) {
        const value = params.get(key);
        if (value) return value;
      }
      return '';
    };

    fields.invoiceType = '全电发票';
    fields.invoiceNo = get('fphm', 'invoiceNo', 'fp_hm', 'number') || undefined;
    fields.invoiceCode = get('fpdm', 'invoiceCode', 'fp_dm', 'code') || undefined;
    fields.issueDate = normalizeQrDate(get('kprq', 'date', 'issueDate', 'rq'));
    fields.totalAmount = normalizeQrAmount(get('jshj', 'amount', 'je', 'hjje', 'totalAmount'));
    fields.checkCode = get('jym', 'checkCode', 'check_code') || undefined;
    fields.sellerName = get('xfmc', 'sellerName', 'seller') || undefined;
    fields.sellerTaxNo = get('xfsh', 'sellerTaxNo', 'sellerTax') || undefined;
    fields.buyerName = get('gfmc', 'buyerName', 'buyer') || undefined;
    fields.buyerTaxNo = get('gfsh', 'buyerTaxNo', 'buyerTax') || undefined;
    return compact(fields);
  } catch {
    return {};
  }
}

function parseLegacyInvoiceQr(text: string): Partial<InvoiceFields> {
  const fields: Partial<InvoiceFields> = {};
  const parts = text.split(',').map((part) => part.trim());
  // 国税旧票二维码常见格式：01,票种,发票代码,发票号码,金额,开票日期,校验码,...
  if (parts.length >= 6) {
    fields.invoiceCode = parts[2] || undefined;
    fields.invoiceNo = parts[3] || undefined;
    fields.totalAmount = normalizeQrAmount(parts[4]);
    fields.issueDate = normalizeQrDate(parts[5]);
    fields.checkCode = parts[6] ? parts[6].slice(-6) : undefined;
    fields.invoiceType = guessLegacyInvoiceType(parts[1]);
  }
  return compact(fields);
}

function guessLegacyInvoiceType(typeCode?: string): string | undefined {
  if (!typeCode) return undefined;
  // 发票种类编码参考：
  //   01 = 增值税专用发票      03 = 机动车销售统一发票
  //   04 = 增值税普通发票      08 = 增值税专用发票（电子）
  //   10 = 增值税电子普通发票  11 = 增值税电子普通发票（通行费）
  //   14 = 增值税电子普通发票（旅客运输服务）
  //   02/05/06/07/09/12/13/15+ = 其他票种（卷式、二手车、定额等）
  const special: Record<string, string> = { '01': '专用发票', '08': '专用发票', '03': '机动车销售发票' }
  if (special[typeCode]) return special[typeCode]
  if (['04', '10', '11', '14'].includes(typeCode)) return typeCode === '04' ? '普通发票' : '全电发票'
  // 其他票种按大类归
  if (/^\d{2}$/.test(typeCode)) return '增值税发票'
  return undefined
}

function normalizeQrDate(value?: string): string | undefined {
  if (!value) return undefined;
  const text = value.trim();
  const compactDate = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compactDate) return `${compactDate[1]}-${compactDate[2]}-${compactDate[3]}`;
  const dashed = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (dashed) return `${dashed[1]}-${dashed[2].padStart(2, '0')}-${dashed[3].padStart(2, '0')}`;
  return undefined;
}

function normalizeQrAmount(value?: string): string | undefined {
  if (!value) return undefined;
  const match = value.replace(/[￥¥,\s]/g, '').match(/-?\d+(?:\.\d{1,2})?/);
  if (!match) return undefined;
  return Number(match[0]).toFixed(2);
}

function calculateQrConfidence(fields: Partial<InvoiceFields>, raw: string): number {
  if (!Object.keys(fields).length) return 0.15;
  const base = calculateFieldConfidence(fields, 'qr');
  const hasCore = Boolean(fields.invoiceNo && fields.issueDate && fields.totalAmount);
  const formatBoost = /^https?:\/\//i.test(raw) ? 0.08 : raw.includes(',') ? 0.04 : 0;
  return Math.min(0.92, Number((base + (hasCore ? 0.08 : 0) + formatBoost).toFixed(2)));
}

function compact<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined && value !== null && value !== '')) as Partial<T>;
}
