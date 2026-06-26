-- 数电票常见的"大写金额"和"开票人"字段。
ALTER TABLE invoice ADD COLUMN total_amount_cn TEXT;
ALTER TABLE invoice ADD COLUMN drawer TEXT;
