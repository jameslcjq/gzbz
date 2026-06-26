-- 本地 QR 失败时，允许用百度 VAT OCR 做金额交叉验证。
INSERT OR IGNORE INTO app_settings (key, value) VALUES ('invoice_config.cross_validate_min_amount', '100');
INSERT OR IGNORE INTO app_settings (key, value) VALUES ('invoice_config.cross_validate_quota_reserve', '0.3');
INSERT OR IGNORE INTO app_settings (key, value) VALUES ('invoice_config.enable_cross_validate', 'true');
