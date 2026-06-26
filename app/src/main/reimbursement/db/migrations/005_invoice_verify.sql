-- 发票解析/校验状态字段。
-- SQLite 低版本不支持 IF NOT EXISTS for ADD COLUMN，实际项目中请按你的 migration runner 做重复字段保护。

ALTER TABLE invoice ADD COLUMN verify_status TEXT;     -- pending/auto/manual/conflict
ALTER TABLE invoice ADD COLUMN verify_source TEXT;     -- pdf,ofd,qr,ocr,api
ALTER TABLE invoice ADD COLUMN mismatch_fields TEXT;   -- JSON array
ALTER TABLE invoice ADD COLUMN confidence REAL;
