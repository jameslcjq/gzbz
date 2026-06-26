-- 存储 OCR 识别到的所有原始字段（JSON），用于人工核对提炼规则
ALTER TABLE invoice ADD COLUMN ocr_raw TEXT DEFAULT '';
