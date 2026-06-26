-- 第4层"软去重"配套字段+查重索引。
-- 业务唯一性靠 invoice_no / qr_raw / file_hash 三层硬挡，
-- 同销方+同日+同金额的"疑似重复"走 dup_warning_id 软提醒。

ALTER TABLE invoice ADD COLUMN dup_warning_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_invoice_dup_warning ON invoice(dup_warning_id);

-- qr_raw 用于第1层硬挡。空值规范成 NULL（SQLite 多 NULL 视为不等）。
CREATE INDEX IF NOT EXISTS idx_invoice_qr_raw ON invoice(qr_raw);

-- 第4层用：销方+日期+金额 复合查询索引。
CREATE INDEX IF NOT EXISTS idx_invoice_seller_date_amount
  ON invoice(seller_name, invoice_date, total_amount);

-- 把已有的 '' 规范成 NULL，避免多张未识别票号的发票互相 UNIQUE 冲突。
UPDATE invoice SET invoice_no = NULL WHERE invoice_no = '';
UPDATE invoice SET qr_raw = NULL WHERE qr_raw = '';
UPDATE invoice SET file_hash = NULL WHERE file_hash = '';
