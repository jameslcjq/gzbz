import type { DatabaseConnection } from './connection'

export function ensureGradeEvidenceSchema(database: DatabaseConnection): void {
  // 两张新增表在同一保存点内创建；失败不留下半套结构，重复启动不改旧数据。
  database.exec('SAVEPOINT grade_evidence_schema')
  try {
    database.exec(`
      CREATE TABLE IF NOT EXISTS hr_post_appointments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sync_uid TEXT NOT NULL UNIQUE,
        personnel_id INTEGER NOT NULL REFERENCES "人事信息"(id) ON DELETE RESTRICT,
        identity_snapshot TEXT NOT NULL,
        name_snapshot TEXT NOT NULL,
        post_category TEXT NOT NULL CHECK(post_category IN ('professional','management','worker')),
        post_level INTEGER NOT NULL CHECK(post_level BETWEEN 1 AND 13),
        effective_date TEXT NOT NULL,
        salary_from_period TEXT NOT NULL,
        salary_to_period TEXT NOT NULL,
        basis_document TEXT NOT NULL,
        confirmed_by TEXT NOT NULL,
        confirmed_at TEXT NOT NULL,
        recorded_by TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('draft','confirmed','void')),
        supersedes_uid TEXT NOT NULL DEFAULT '',
        change_reason TEXT NOT NULL,
        voided_by TEXT NOT NULL DEFAULT '',
        voided_at TEXT NOT NULL DEFAULT '',
        void_reason TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_hr_post_person_period ON hr_post_appointments(personnel_id,salary_from_period,salary_to_period);
      CREATE TABLE IF NOT EXISTS salary_post_standard_versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sync_uid TEXT NOT NULL UNIQUE,
        version_code TEXT NOT NULL,
        version_name TEXT NOT NULL,
        salary_category_code TEXT NOT NULL,
        salary_category_name TEXT NOT NULL,
        post_category TEXT NOT NULL CHECK(post_category IN ('professional','management','worker')),
        applicable_scope TEXT NOT NULL,
        valid_from_period TEXT NOT NULL,
        valid_to_period TEXT NOT NULL,
        rates_json TEXT NOT NULL,
        basis_document TEXT NOT NULL,
        confirmed_by TEXT NOT NULL,
        confirmed_at TEXT NOT NULL,
        recorded_by TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('draft','confirmed','void')),
        supersedes_uid TEXT NOT NULL DEFAULT '',
        change_reason TEXT NOT NULL,
        voided_by TEXT NOT NULL DEFAULT '',
        voided_at TEXT NOT NULL DEFAULT '',
        void_reason TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_salary_post_standard_scope ON salary_post_standard_versions(applicable_scope,salary_category_code,post_category,valid_from_period);
    `)
    database.exec('RELEASE grade_evidence_schema')
  } catch (error) {
    database.exec('ROLLBACK TO grade_evidence_schema; RELEASE grade_evidence_schema')
    throw error
  }
}
