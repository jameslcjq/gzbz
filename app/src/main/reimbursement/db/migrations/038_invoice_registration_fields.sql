ALTER TABLE mobile_invoice_captures ADD COLUMN payee_type TEXT;
ALTER TABLE mobile_invoice_captures ADD COLUMN payee_name TEXT;
ALTER TABLE mobile_invoice_captures ADD COLUMN payee_bank TEXT;
ALTER TABLE mobile_invoice_captures ADD COLUMN payee_account TEXT;
ALTER TABLE mobile_invoice_captures ADD COLUMN pay_amount REAL;
ALTER TABLE mobile_invoice_captures ADD COLUMN summary TEXT;
ALTER TABLE mobile_invoice_captures ADD COLUMN notes TEXT;
