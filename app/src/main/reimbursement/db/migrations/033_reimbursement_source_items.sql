CREATE TABLE IF NOT EXISTS reimbursement_source_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_no TEXT NOT NULL,
  reimbursement_date TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id INTEGER NOT NULL,
  source_no TEXT,
  payee_name TEXT NOT NULL,
  amount REAL NOT NULL,
  payee_bank TEXT NOT NULL,
  payee_account TEXT NOT NULL,
  reimbursement_subject TEXT NOT NULL,
  summary TEXT NOT NULL,
  dept_eco_class TEXT NOT NULL,
  remark TEXT,
  cancelled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  cancelled_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_reimbursement_source_active
  ON reimbursement_source_item(source_type, source_id)
  WHERE cancelled = 0;

CREATE INDEX IF NOT EXISTS idx_reimbursement_source_batch
  ON reimbursement_source_item(batch_no, cancelled);
