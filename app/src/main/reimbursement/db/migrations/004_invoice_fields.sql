-- 补齐发票登记字段：预算、经济分类、学校、报账信息
ALTER TABLE invoice ADD COLUMN budget_project TEXT;
ALTER TABLE invoice ADD COLUMN gov_eco_class TEXT;
ALTER TABLE invoice ADD COLUMN dept_eco_class TEXT;
ALTER TABLE invoice ADD COLUMN indicator_source TEXT;
ALTER TABLE invoice ADD COLUMN school TEXT;
ALTER TABLE invoice ADD COLUMN school_short TEXT;
ALTER TABLE invoice ADD COLUMN school_code TEXT;
ALTER TABLE invoice ADD COLUMN budget_unit TEXT;
ALTER TABLE invoice ADD COLUMN reimbursement_date TEXT;
ALTER TABLE invoice ADD COLUMN reimbursement_subject TEXT;
ALTER TABLE invoice ADD COLUMN summary TEXT;
ALTER TABLE invoice ADD COLUMN qr_raw TEXT;

CREATE INDEX IF NOT EXISTS idx_invoice_school ON invoice(school);
CREATE INDEX IF NOT EXISTS idx_invoice_reimb_date ON invoice(reimbursement_date);
