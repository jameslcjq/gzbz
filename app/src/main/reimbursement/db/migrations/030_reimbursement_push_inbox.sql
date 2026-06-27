-- 内网执行端：报账推送收件箱。
-- 外网把已报销批次的"直接支付推送数据"封成独立报账交换包(.ljbzpkg)，
-- 内网导入后落到这张表，供内网执行端 cockpit 列出并推送到一体化"直接支付外部数据"。
-- 详见 docs/runner-executor-redesign-2026-06.md §4.5 / §5.1。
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
