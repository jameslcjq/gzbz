-- 登记接收后以本地为主。原件、打印设置和作废状态随本地修改一起参加统一同步。
-- 不清理旧缓存：首次读取时将旧缓存补入主本，保留已有 edited_json。
ALTER TABLE travel_application_edit ADD COLUMN registration_json TEXT;
ALTER TABLE travel_application_edit ADD COLUMN settings_json TEXT;
ALTER TABLE travel_application_edit ADD COLUMN voided_at TEXT;

-- 升级时就承接旧副本，保证用户尚未打开差旅列表便进行同步时也带齐原件。
UPDATE travel_application_edit
SET registration_json = (SELECT payload_json FROM travel_application_cache c WHERE c.server_id = travel_application_edit.server_id),
    settings_json = (SELECT settings_json FROM travel_application_cache c WHERE c.server_id = travel_application_edit.server_id);

INSERT INTO travel_application_edit
  (server_id, application_no, registration_json, settings_json, base_server_updated_at, edited_at, sync_uid)
SELECT c.server_id, COALESCE(c.application_no, ''), c.payload_json, c.settings_json,
       c.server_updated_at, c.pulled_at, '74726176656c65646974' || printf('%012x', c.server_id)
FROM travel_application_cache c
WHERE NOT EXISTS (SELECT 1 FROM travel_application_edit e WHERE e.server_id = c.server_id);
