CREATE TABLE IF NOT EXISTS payment_voucher (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seq_no INTEGER,
  budget_unit TEXT,
  voucher_no TEXT,
  fund_source TEXT,
  func_subject TEXT,
  dept_eco_class TEXT,
  gov_eco_class TEXT,
  project_name TEXT,
  pay_amount REAL,
  pay_date TEXT,
  settle_date TEXT,
  pay_method TEXT,
  settle_method TEXT,
  voucher_status TEXT,
  payee_name TEXT,
  payee_account TEXT,
  payee_bank TEXT,
  summary TEXT,
  is_gov_procurement INTEGER,
  created_date TEXT,
  operator TEXT,
  indicator_no TEXT,
  indicator_summary TEXT,
  fund_nature TEXT,
  year_month TEXT,
  budget_unit_short TEXT
);

CREATE INDEX IF NOT EXISTS idx_payment_voucher_no ON payment_voucher(voucher_no);
CREATE INDEX IF NOT EXISTS idx_payment_func_subject ON payment_voucher(func_subject);
CREATE INDEX IF NOT EXISTS idx_payment_settle_date ON payment_voucher(settle_date);
CREATE INDEX IF NOT EXISTS idx_payment_fund_nature ON payment_voucher(fund_nature);
CREATE INDEX IF NOT EXISTS idx_payment_year_month ON payment_voucher(year_month);

CREATE TABLE IF NOT EXISTS voucher_detail (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  budget_unit TEXT,
  voucher_type TEXT,
  voucher_no TEXT,
  subject_code TEXT,
  subject_name TEXT,
  debit REAL,
  credit REAL,
  summary TEXT,
  attachment_count INTEGER,
  voucher_month TEXT
);

CREATE INDEX IF NOT EXISTS idx_detail_budget_unit ON voucher_detail(budget_unit);
CREATE INDEX IF NOT EXISTS idx_detail_voucher_no ON voucher_detail(voucher_no);
CREATE INDEX IF NOT EXISTS idx_detail_subject_code ON voucher_detail(subject_code);
CREATE INDEX IF NOT EXISTS idx_detail_voucher_month ON voucher_detail(voucher_month);

CREATE TABLE IF NOT EXISTS comparison (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year_month TEXT,
  budget_unit TEXT,
  func_subject TEXT,
  pay_amount REAL,
  fund_nature TEXT,
  voucher_debit REAL,
  voucher_credit REAL,
  formula TEXT
);
