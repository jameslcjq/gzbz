-- 缓存版本化：OCR 引擎版本控制是否需要重识别，规则版本控制是否只需重新分类。
ALTER TABLE pending_files ADD COLUMN ocr_engine_version TEXT;
ALTER TABLE pending_files ADD COLUMN rule_version TEXT;

ALTER TABLE ocr_result_cache ADD COLUMN ocr_engine_version TEXT;
ALTER TABLE ocr_result_cache ADD COLUMN rule_version TEXT;
ALTER TABLE ocr_result_cache ADD COLUMN ocr_raw TEXT;
