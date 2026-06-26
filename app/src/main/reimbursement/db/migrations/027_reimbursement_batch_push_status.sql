ALTER TABLE reimbursement_batch ADD COLUMN import_file_hash TEXT;
ALTER TABLE reimbursement_batch ADD COLUMN import_status TEXT DEFAULT 'not_generated';
ALTER TABLE reimbursement_batch ADD COLUMN push_status TEXT DEFAULT 'pending';
ALTER TABLE reimbursement_batch ADD COLUMN push_started_at TEXT;
ALTER TABLE reimbursement_batch ADD COLUMN push_finished_at TEXT;
ALTER TABLE reimbursement_batch ADD COLUMN push_message TEXT;
ALTER TABLE reimbursement_batch ADD COLUMN push_result_json TEXT;
ALTER TABLE reimbursement_batch ADD COLUMN push_log_path TEXT;
ALTER TABLE reimbursement_batch ADD COLUMN last_error TEXT;

UPDATE reimbursement_batch
SET import_status = CASE
  WHEN COALESCE(import_path, '') <> '' THEN 'ready'
  ELSE 'not_generated'
END
WHERE import_status IS NULL OR import_status = '';

UPDATE reimbursement_batch
SET push_status = 'pending'
WHERE push_status IS NULL OR push_status = '';

CREATE INDEX IF NOT EXISTS idx_reimbursement_batch_import_status
  ON reimbursement_batch(import_status);

CREATE INDEX IF NOT EXISTS idx_reimbursement_batch_push_status
  ON reimbursement_batch(push_status);
