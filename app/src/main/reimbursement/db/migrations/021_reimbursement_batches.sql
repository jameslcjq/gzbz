CREATE TABLE IF NOT EXISTS reimbursement_batch (
  batch_no TEXT PRIMARY KEY,
  reimbursement_date TEXT,
  package_path TEXT,
  import_path TEXT,
  report_json TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
