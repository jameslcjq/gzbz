CREATE TABLE IF NOT EXISTS integrated_direct_payment_entry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  import_batch_id TEXT,
  source_file_name TEXT,
  source_file_path TEXT,
  source_row_no INTEGER,
  sync_key TEXT,
  sync_status TEXT DEFAULT 'active',
  last_synced_at TEXT,
  indicator_doc_no TEXT,
  fund_source TEXT,
  effective_time TEXT,
  project_name TEXT,
  indicator_amount REAL,
  indicator_frozen_amount REAL,
  special_fund_flag TEXT,
  plan_approved_amount REAL,
  plan_pending_decrease_amount REAL,
  paid_amount REAL,
  payable_balance REAL,
  paid_ratio TEXT,
  budget_unit TEXT,
  budget_unit_code TEXT,
  budget_unit_name TEXT,
  fund_nature TEXT,
  fund_nature_code TEXT,
  fund_nature_name TEXT,
  functional_subject TEXT,
  functional_subject_code TEXT,
  functional_subject_name TEXT,
  dept_economic_subject TEXT,
  dept_economic_code TEXT,
  dept_economic_name TEXT,
  gov_economic_subject TEXT,
  gov_economic_code TEXT,
  gov_economic_name TEXT,
  indicator_type TEXT,
  project_category TEXT,
  indicator_admin_dept TEXT,
  business_admin_dept TEXT,
  direct_fund_flag TEXT,
  is_procurement TEXT,
  is_salary TEXT,
  parent_indicator_doc_no TEXT,
  three_guarantees_flag TEXT,
  indicator_description TEXT,
  raw_json TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_entry_batch
  ON integrated_direct_payment_entry(import_batch_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_integrated_direct_payment_entry_sync_key
  ON integrated_direct_payment_entry(sync_key);
CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_entry_sync_status
  ON integrated_direct_payment_entry(sync_status);
CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_entry_indicator
  ON integrated_direct_payment_entry(indicator_doc_no);
CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_entry_budget_unit
  ON integrated_direct_payment_entry(budget_unit_code);
CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_entry_subjects
  ON integrated_direct_payment_entry(functional_subject_code, dept_economic_code, gov_economic_code);
CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_entry_balance
  ON integrated_direct_payment_entry(payable_balance);

CREATE TABLE IF NOT EXISTS integrated_direct_payment_notice (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  import_batch_id TEXT,
  source_file_name TEXT,
  source_file_path TEXT,
  source_row_no INTEGER,
  sync_key TEXT,
  sync_status TEXT DEFAULT 'active',
  last_synced_at TEXT,
  summary TEXT,
  payment_voucher_no TEXT,
  notice_no TEXT,
  voucher_date TEXT,
  pay_refund_amount REAL,
  budget_unit_code TEXT,
  budget_unit_name TEXT,
  budget_project TEXT,
  fund_nature TEXT,
  fund_nature_code TEXT,
  fund_nature_name TEXT,
  functional_subject TEXT,
  functional_subject_code TEXT,
  functional_subject_name TEXT,
  gov_economic_subject TEXT,
  gov_economic_code TEXT,
  gov_economic_name TEXT,
  dept_economic_subject TEXT,
  dept_economic_code TEXT,
  dept_economic_name TEXT,
  payee_account TEXT,
  payee_bank TEXT,
  payee_name TEXT,
  is_printed TEXT,
  apply_date TEXT,
  print_date TEXT,
  print_count INTEGER,
  purpose TEXT,
  raw_json TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_notice_batch
  ON integrated_direct_payment_notice(import_batch_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_integrated_direct_payment_notice_sync_key
  ON integrated_direct_payment_notice(sync_key);
CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_notice_sync_status
  ON integrated_direct_payment_notice(sync_status);
CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_notice_notice_no
  ON integrated_direct_payment_notice(notice_no);
CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_notice_voucher_no
  ON integrated_direct_payment_notice(payment_voucher_no);
CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_notice_budget_unit
  ON integrated_direct_payment_notice(budget_unit_code);
CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_notice_voucher_date
  ON integrated_direct_payment_notice(voucher_date);
CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_notice_payee_account
  ON integrated_direct_payment_notice(payee_account);
