export type ParseSource = 'pdf' | 'ofd' | 'qr' | 'ocr' | 'api' | 'manual';

export type InvoiceVerifyStatus = 'pending' | 'auto' | 'manual' | 'conflict';

export interface InvoiceItem {
  name?: string;
  spec?: string;
  unit?: string;
  quantity?: string;
  unitPrice?: string;
  amount?: string;
  taxRate?: string;
  taxAmount?: string;
}

export interface InvoiceFields {
  invoiceType?: string;
  invoiceCode?: string;
  invoiceNo?: string;
  issueDate?: string;
  checkCode?: string;
  machineCode?: string;

  buyerName?: string;
  buyerTaxNo?: string;
  buyerAddressPhone?: string;
  buyerBankAccount?: string;

  sellerName?: string;
  sellerTaxNo?: string;
  sellerAddressPhone?: string;
  sellerBankAccount?: string;

  amountWithoutTax?: string;
  taxAmount?: string;
  totalAmount?: string;
  totalAmountCn?: string;

  payee?: string;
  reviewer?: string;
  drawer?: string;
  remarks?: string;

  items?: InvoiceItem[];
}

export interface ParseResult {
  source: ParseSource;
  fields: Partial<InvoiceFields>;
  confidence: number;
  rawText?: string;
  errors?: string[];
  meta?: Record<string, unknown>;
}

export interface FieldMismatch {
  field: keyof InvoiceFields | string;
  values: Array<{
    source: ParseSource;
    value: unknown;
    confidence: number;
  }>;
}

export type ConfidenceTier = 'A+' | 'A' | 'B' | 'C' | 'D';

export interface MergedResult {
  fields: Partial<InvoiceFields>;
  results: ParseResult[];
  confidence: number;
  mismatch: FieldMismatch[];
  verify_status: InvoiceVerifyStatus;
  verify_source: string;
  isComplete: boolean;
  missingRequiredFields: string[];
  meta?: { tier?: ConfidenceTier; fieldSources?: Record<string, ParseSource> };
}

// 目前没有可调的解析选项：自动识别只剩 PDF / OFD 结构化解析。
// 原先的 enableQrDecode 随照片二维码识别一并移除（2026-09-22）。
export interface ParseInvoiceOptions {
  [key: string]: never;
}


export interface ParserAdapter {
  canParse(filePath: string, sniff?: FileSniffResult): boolean;
  parse(filePath: string, options?: ParseInvoiceOptions): Promise<ParseResult>;
}

export interface FileSniffResult {
  ext: string;
  magicHex: string;
  isPdf: boolean;
  isZipLike: boolean;
  isOfd: boolean;
  isImage: boolean;
}
