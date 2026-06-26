-- P3 百度 OCR 等设置项使用。旧版本 002 已经创建过 app_settings，这里只保证表存在。
CREATE TABLE IF NOT EXISTS app_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT UNIQUE,
  value TEXT
);
