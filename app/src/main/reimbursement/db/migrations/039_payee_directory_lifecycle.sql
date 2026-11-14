ALTER TABLE bank_account ADD COLUMN directory_uid TEXT;
ALTER TABLE bank_account ADD COLUMN directory_state TEXT NOT NULL DEFAULT 'active' CHECK(directory_state IN ('active','disabled','deleted'));
ALTER TABLE bank_account ADD COLUMN directory_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bank_account ADD COLUMN directory_updated_at TEXT;
ALTER TABLE bank_account ADD COLUMN directory_conflict INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bank_account ADD COLUMN directory_snapshot_json TEXT;
CREATE TABLE payee_directory_outbox (
  request_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  account_sync_uid TEXT NOT NULL,
  cloud_uid TEXT NOT NULL,
  base_version INTEGER NOT NULL,
  operation TEXT NOT NULL,
  values_json TEXT NOT NULL,
  reason TEXT NOT NULL,
  original_actor TEXT NOT NULL,
  origin_node TEXT NOT NULL,
  receipt_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_payee_outbox_account ON payee_directory_outbox(account_sync_uid);
