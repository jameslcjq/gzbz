-- 发票识别配置默认值（不覆盖已有设置）
INSERT OR IGNORE INTO app_settings (key, value) VALUES ('invoice_config.auto_verify_amount_tolerance', '0.01');
INSERT OR IGNORE INTO app_settings (key, value) VALUES ('invoice_config.large_amount_threshold', '5000');
INSERT OR IGNORE INTO app_settings (key, value) VALUES ('invoice_config.local_ocr_confidence_threshold', '0.85');
INSERT OR IGNORE INTO app_settings (key, value) VALUES ('invoice_config.baidu_monthly_quota', '1000');
INSERT OR IGNORE INTO app_settings (key, value) VALUES ('invoice_config.random_audit_rate', '0.01');
