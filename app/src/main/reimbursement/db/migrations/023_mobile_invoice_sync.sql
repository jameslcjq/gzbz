-- 手机扫码发票同步暂存表。
-- 云端完整返回先落到这里，用户确认后再写入正式 invoice 表。
CREATE TABLE IF NOT EXISTS mobile_invoice_captures (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  status TEXT,
  qr_raw TEXT,
  invoice_type TEXT,
  invoice_code TEXT,
  invoice_no TEXT,
  issue_date TEXT,
  check_code TEXT,
  total_amount REAL,
  amount_without_tax REAL,
  tax_amount REAL,
  seller_name TEXT,
  seller_tax_no TEXT,
  buyer_name TEXT,
  buyer_tax_no TEXT,
  remark TEXT,
  verify_status TEXT,
  verify_provider TEXT,
  verify_message TEXT,
  verify_result_json TEXT,
  raw_json TEXT NOT NULL,
  version INTEGER DEFAULT 1,
  sync_state TEXT NOT NULL DEFAULT 'pending',
  local_invoice_id INTEGER,
  imported_at TEXT,
  synced_at TEXT NOT NULL,
  created_at TEXT,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_mobile_invoice_captures_state
  ON mobile_invoice_captures(sync_state, created_at);

CREATE INDEX IF NOT EXISTS idx_mobile_invoice_captures_invoice_no
  ON mobile_invoice_captures(invoice_no);

ALTER TABLE invoice ADD COLUMN payee_type TEXT DEFAULT 'vendor';
ALTER TABLE invoice ADD COLUMN reimburser_name TEXT;
