-- Business requests and cloud receipts travel through the existing paired-client sync.
-- invoice_sync_uid and parent_request_id are globally stable, never machine-local integer IDs.
CREATE TABLE IF NOT EXISTS invoice_collaboration_outbox (
 id TEXT PRIMARY KEY,
 tenant_id TEXT NOT NULL,
 capture_id TEXT NOT NULL,
 invoice_sync_uid TEXT NOT NULL,
 base_version INTEGER NOT NULL,
 parent_request_id TEXT,
 operation TEXT NOT NULL,
 values_json TEXT NOT NULL,
 original_actor TEXT NOT NULL,
 origin_node TEXT NOT NULL,
 created_at TEXT NOT NULL,
 receipt_json TEXT,
 sync_uid TEXT
);
CREATE INDEX IF NOT EXISTS idx_invoice_collaboration_capture ON invoice_collaboration_outbox(capture_id,created_at);
