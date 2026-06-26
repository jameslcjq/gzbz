-- 添加 notes 字段作为人工备注（银行账号核对提醒等）
-- 原有的 remark 字段改为"发票内容"用途（存储 OCR 识别的发票明细行）
ALTER TABLE invoice ADD COLUMN notes TEXT DEFAULT '';
