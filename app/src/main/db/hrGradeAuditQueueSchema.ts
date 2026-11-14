import type { DatabaseConnection } from './connection'

export function ensureHrGradeAuditQueueSchema(db: DatabaseConnection): void {
  db.exec(`CREATE TABLE IF NOT EXISTS hr_grade_audit_outbox (
    sync_uid TEXT PRIMARY KEY NOT NULL, request_id TEXT NOT NULL UNIQUE,
    school_code TEXT NOT NULL, school_name TEXT NOT NULL, person_identity TEXT NOT NULL, period TEXT NOT NULL,
    source_fingerprint TEXT NOT NULL, rule_fingerprint TEXT NOT NULL, payload_json TEXT NOT NULL,
    origin_actor TEXT NOT NULL, origin_node TEXT NOT NULL, created_at TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('ready','exported','received','blocked','superseded')),
    receipt_json TEXT, last_error TEXT NOT NULL DEFAULT '', supersedes_uid TEXT);
    CREATE INDEX IF NOT EXISTS hr_grade_audit_person ON hr_grade_audit_outbox(school_code,period,person_identity);
    CREATE TABLE IF NOT EXISTS hr_grade_audit_cursor (
      cursor_key TEXT PRIMARY KEY, node_id TEXT NOT NULL, last_sequence INTEGER NOT NULL,
      source_signature TEXT NOT NULL, rule_fingerprint TEXT NOT NULL, last_checked_at TEXT NOT NULL);`)
}
