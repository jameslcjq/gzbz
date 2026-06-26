-- 重建 invoice 表：从付款登记转为发票管理
-- 保留原有字段兼容，新增发票核心字段

-- 备份旧表
ALTER TABLE invoice RENAME TO invoice_old;

-- 创建新表
CREATE TABLE invoice (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_code TEXT,
  invoice_no TEXT,
  invoice_date TEXT,
  check_code TEXT,
  amount REAL,
  tax_amount REAL,
  total_amount REAL,
  seller_name TEXT,
  seller_tax_no TEXT,
  buyer_name TEXT,
  buyer_tax_no TEXT,
  invoice_type TEXT DEFAULT '普通发票',
  status TEXT DEFAULT '待报销',
  remark TEXT,
  file_path TEXT,
  payee_name TEXT,
  pay_amount REAL,
  payee_account TEXT,
  payee_bank TEXT,
  subject_id INTEGER,
  archived INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now', 'localtime')),
  FOREIGN KEY(subject_id) REFERENCES account_subject(id)
);

-- 迁移旧数据
INSERT INTO invoice (id, payee_name, pay_amount, payee_account, payee_bank, subject_id, archived, created_at)
SELECT id, payee_name, pay_amount, payee_account, payee_bank, subject_id, archived, created_at
FROM invoice_old;

-- 删除旧表
DROP TABLE invoice_old;

-- 发票号码唯一索引（防重报账核心）
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoice_no ON invoice(invoice_code, invoice_no) WHERE invoice_no IS NOT NULL;

-- 常用查询索引
CREATE INDEX IF NOT EXISTS idx_invoice_date ON invoice(invoice_date);
CREATE INDEX IF NOT EXISTS idx_invoice_status ON invoice(status);
CREATE INDEX IF NOT EXISTS idx_invoice_seller ON invoice(seller_name);
