-- 全局 OCR 结果缓存：识别结果按文件 SHA-256 保留，和监控目录路径解耦。
-- 这样待处理照片被移走/删除后，识别到的信息仍可保留；同一照片再次出现也能复用结果。
ALTER TABLE pending_files ADD COLUMN file_hash TEXT;

CREATE TABLE IF NOT EXISTS ocr_result_cache (
  file_hash TEXT PRIMARY KEY,
  file_name TEXT,
  file_size INTEGER DEFAULT 0,
  parse_type TEXT DEFAULT 'warning',
  parse_reason TEXT,
  parse_detail TEXT,
  parsed_data TEXT,
  mismatch_fields TEXT,
  created_at TEXT DEFAULT (datetime('now', 'localtime')),
  updated_at TEXT DEFAULT (datetime('now', 'localtime'))
);
