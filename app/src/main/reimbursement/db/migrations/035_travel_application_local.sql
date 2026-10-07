-- 差旅登记本地副本与本地修改。
--
-- 主本仍在 travel-web；这里两张表分工不同，同步分类也不同：
--
-- travel_application_cache —— 服务器副本缓存（本机，不同步）。
--   每次从服务器拉到的登记原样存一份，服务器连不上时列表、查看、打印照常可用。
--   两台机器各自拉取、各自覆盖，做成同步表只会不停冲突；它随时能从服务器重建。
--
-- travel_application_edit —— 本地修改（两台机器同步）。
--   申请人扫码提交后自己改不了，填错了在这里改。只存改过的登记，不回写服务器。
--   sync_uid 由服务器登记 ID 固定算出：两台机器改同一条时是同一个 sync_uid，
--   同步走正常的冲突处理，而不是撞 server_id 唯一索引整包回滚。
--   「恢复服务器版本」只把 edited_json 清空、不删行：同步引擎默认 sync_uid 不会复用，
--   删了再用同一个 sync_uid 插回来，本机版本号从 1 重新数，对方会把它当冲突。
CREATE TABLE IF NOT EXISTS travel_application_cache (
  server_id INTEGER PRIMARY KEY,
  school_id INTEGER,
  application_no TEXT,
  server_updated_at TEXT,
  payload_json TEXT NOT NULL,
  settings_json TEXT,
  pulled_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS travel_application_edit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_id INTEGER NOT NULL,
  application_no TEXT NOT NULL,
  edited_json TEXT,
  base_server_updated_at TEXT,
  edited_at TEXT NOT NULL,
  sync_uid TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_travel_application_edit_server
  ON travel_application_edit(server_id);

-- sync_uid 列在这里就建好（新增行要立刻写入固定的 sync_uid），同步模块见到列已存在
-- 就不会再补唯一索引（syncSchema.ts ensureSyncUidColumns），所以索引也在这里建，名字与它一致。
CREATE UNIQUE INDEX IF NOT EXISTS uniq_sync_uid_travel_application_edit
  ON travel_application_edit(sync_uid)
  WHERE sync_uid IS NOT NULL;
