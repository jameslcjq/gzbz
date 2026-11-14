import type {DatabaseConnection} from './connection'
export function ensureHrProfileAdoptionSchema(db:DatabaseConnection):void {
 db.exec(`CREATE TABLE IF NOT EXISTS hr_profile_adoptions(
 sync_uid TEXT PRIMARY KEY NOT NULL,school_code TEXT NOT NULL,school_name TEXT NOT NULL,
 source_hash TEXT NOT NULL,package_hash TEXT NOT NULL,receipt_json TEXT NOT NULL,origin_actor TEXT NOT NULL,adopted_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS hr_profile_links(
 sync_uid TEXT PRIMARY KEY NOT NULL,school_code TEXT NOT NULL,person_uid TEXT NOT NULL,worksheet_uid TEXT NOT NULL,
 source_fingerprint TEXT NOT NULL,source_revision INTEGER NOT NULL,adoption_uid TEXT NOT NULL,
 UNIQUE(school_code,person_uid),FOREIGN KEY(adoption_uid) REFERENCES hr_profile_adoptions(sync_uid));`)
}
