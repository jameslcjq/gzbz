-- 三级识别 + 字段级状态 + 配额节流

-- 发票表新增字段：识别层级、金额来源、收款人匹配状态、入库状态
ALTER TABLE invoice ADD COLUMN ocr_level TEXT;            -- L1/L2/L3: 最终使用的识别层级
ALTER TABLE invoice ADD COLUMN amount_source TEXT;        -- qr/ocr_local/ocr_baidu/ocr_cross/platform/manual
ALTER TABLE invoice ADD COLUMN amount_kind TEXT;          -- with_tax/without_tax: QR金额类型
ALTER TABLE invoice ADD COLUMN payee_match_status TEXT;   -- exact/fuzzy/none/unknown
ALTER TABLE invoice ADD COLUMN import_status TEXT;        -- AUTO_LOCAL_VERIFIED/PENDING_PAYEE/PENDING_AMOUNT/NEED_PLATFORM_VERIFY/PLATFORM_VERIFIED/MANUAL_REVIEW

-- 百度云 OCR 配额追踪表
CREATE TABLE IF NOT EXISTS ocr_quota_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  log_date TEXT NOT NULL,               -- YYYY-MM-DD
  provider TEXT NOT NULL DEFAULT 'baidu',
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now', 'localtime')),
  UNIQUE(log_date, provider)
);
CREATE INDEX IF NOT EXISTS idx_ocr_quota_date ON ocr_quota_log(log_date);

-- 银行账号表新增来源标记（cloud回写时标记）
ALTER TABLE bank_account ADD COLUMN source TEXT DEFAULT 'manual';  -- manual/cloud/ocr
