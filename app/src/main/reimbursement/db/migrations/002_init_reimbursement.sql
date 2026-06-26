CREATE TABLE IF NOT EXISTS account_subject (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE,
  sort_order INTEGER,
  budget_project TEXT,
  gov_eco_class TEXT,
  dept_eco_class TEXT,
  indicator_source TEXT
);



CREATE TABLE IF NOT EXISTS invoice (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payee_name TEXT,
  pay_amount REAL,
  payee_account TEXT,
  payee_bank TEXT,
  subject_id INTEGER,
  archived INTEGER DEFAULT 0,
  created_at TEXT,
  FOREIGN KEY(subject_id) REFERENCES account_subject(id)
);

CREATE TABLE IF NOT EXISTS balance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_name TEXT,
  dept_eco_class TEXT,
  indicator_source TEXT,
  plan_available REAL,
  reimbursed_this_time REAL DEFAULT 0,
  remaining REAL,
  is_public_fund INTEGER DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_balance_dept_eco_class ON balance(dept_eco_class);

CREATE TABLE IF NOT EXISTS integration (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pay_amount REAL,
  summary TEXT,
  budget_unit TEXT,
  budget_project TEXT,
  gov_eco_class TEXT,
  dept_eco_class TEXT,
  payee_name TEXT,
  payee_account TEXT,
  payee_bank TEXT,
  indicator_source TEXT,
  balance_id INTEGER,
  archived INTEGER DEFAULT 0,
  created_at TEXT,
  FOREIGN KEY(balance_id) REFERENCES balance(id)
);

CREATE TABLE IF NOT EXISTS bank_account (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payee_name TEXT,
  payee_account TEXT UNIQUE,
  payee_bank TEXT,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_bank_account_payee_name ON bank_account(payee_name);

CREATE TABLE IF NOT EXISTS school_ref (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_code TEXT UNIQUE,
  unit_name TEXT,
  budget_unit TEXT,
  school_short TEXT,
  school_code TEXT,
  stage TEXT
);

CREATE TABLE IF NOT EXISTS app_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT UNIQUE,
  value TEXT
);
