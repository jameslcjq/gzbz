-- 报账批次号（格式：YYYYMMDD + 3位序号，如 20260517001）
-- 同一次"执行报账"勾选的所有发票共享同一个 batch_no
ALTER TABLE invoice ADD COLUMN batch_no TEXT;
CREATE INDEX IF NOT EXISTS idx_invoice_batch_no ON invoice(batch_no);
CREATE INDEX IF NOT EXISTS idx_invoice_reimbursement_date ON invoice(reimbursement_date);
