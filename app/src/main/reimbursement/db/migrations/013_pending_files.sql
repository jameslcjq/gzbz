-- 持久化已处理但未入库的发票文件状态
-- 重启应用后不再重新走 OCR 流程
CREATE TABLE IF NOT EXISTS pending_files (
  file_path TEXT PRIMARY KEY,
  file_name TEXT NOT NULL,
  file_size INTEGER DEFAULT 0,
  parse_type TEXT DEFAULT 'warning',      -- danger / warning / info
  parse_reason TEXT,                       -- 未入库原因
  parse_detail TEXT,                       -- HTML 识别详情
  parsed_data TEXT,                        -- JSON: 已识别的 invoiceData
  mismatch_fields TEXT,                    -- JSON: 冲突字段列表
  processed_at TEXT DEFAULT (datetime('now', 'localtime')),
  updated_at TEXT DEFAULT (datetime('now', 'localtime'))
);
