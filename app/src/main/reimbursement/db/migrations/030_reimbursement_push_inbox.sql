-- 历史兼容表：旧报账推送收件箱功能已移除。
-- 迁移仍保留，确保升级库与全新库结构一致；程序不再向该表写入新业务。
CREATE TABLE IF NOT EXISTS reimbursement_push_inbox (
  batch_no TEXT PRIMARY KEY,
  unit_code TEXT,
  unit_name TEXT,
  record_count INTEGER NOT NULL DEFAULT 0,
  records_json TEXT NOT NULL,
  import_file_hash TEXT,
  source_package TEXT,
  push_status TEXT NOT NULL DEFAULT 'pending',
  pushed_at TEXT,
  imported_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
