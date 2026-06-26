-- 给发票加文件哈希列，用于"同一文件多次导入"的去重。
-- 使用 SHA-256（hex，64 字符）。

ALTER TABLE invoice ADD COLUMN file_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_invoice_file_hash ON invoice(file_hash);
