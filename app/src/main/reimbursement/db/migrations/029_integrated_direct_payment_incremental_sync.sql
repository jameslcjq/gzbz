ALTER TABLE integrated_direct_payment_entry ADD COLUMN sync_key TEXT;
ALTER TABLE integrated_direct_payment_entry ADD COLUMN sync_status TEXT DEFAULT 'active';
ALTER TABLE integrated_direct_payment_entry ADD COLUMN last_synced_at TEXT;

ALTER TABLE integrated_direct_payment_notice ADD COLUMN sync_key TEXT;
ALTER TABLE integrated_direct_payment_notice ADD COLUMN sync_status TEXT DEFAULT 'active';
ALTER TABLE integrated_direct_payment_notice ADD COLUMN last_synced_at TEXT;

UPDATE integrated_direct_payment_entry
SET sync_status = COALESCE(NULLIF(sync_status, ''), 'active')
WHERE sync_status IS NULL OR sync_status = '';

UPDATE integrated_direct_payment_notice
SET sync_status = COALESCE(NULLIF(sync_status, ''), 'active')
WHERE sync_status IS NULL OR sync_status = '';

CREATE UNIQUE INDEX IF NOT EXISTS ux_integrated_direct_payment_entry_sync_key
  ON integrated_direct_payment_entry(sync_key);
CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_entry_sync_status
  ON integrated_direct_payment_entry(sync_status);

CREATE UNIQUE INDEX IF NOT EXISTS ux_integrated_direct_payment_notice_sync_key
  ON integrated_direct_payment_notice(sync_key);
CREATE INDEX IF NOT EXISTS idx_integrated_direct_payment_notice_sync_status
  ON integrated_direct_payment_notice(sync_status);
