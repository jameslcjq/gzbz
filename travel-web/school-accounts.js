const codes = require('./school-finance-codes.json')
const INITIAL_PASSWORD = 'admin123'
const roles = [{ role: 'admin', suffix: 'admin', title: '学校管理员' }, { role: 'hr', suffix: 'rs', title: '人事' }, { role: 'finance', suffix: 'cw', title: '财务' }]

function createSchoolAccounts({ db, hrDb, hashPassword, verifyPassword, nowText }) {
  const issues = new Map()
  if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'must_change_password')) db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0')
  db.exec(`CREATE TABLE IF NOT EXISTS school_default_accounts (
    school_id INTEGER NOT NULL REFERENCES schools(id), account_role TEXT NOT NULL CHECK(account_role IN ('admin','hr','finance')),
    fiscal_code TEXT NOT NULL, user_id INTEGER NOT NULL UNIQUE REFERENCES users(id), created_at TEXT NOT NULL,
    PRIMARY KEY(school_id,account_role));`)
  function fiscalCode(school) {
    const byName = codes.filter(c => c.name === school.school_name)
    const supplied = String(school.school_code || '')
    if (/^\d{6}$/.test(supplied)) {
      if (byName.length && !byName.some(c => c.code === supplied)) throw Error('学校名称与财政编码对照不一致')
      return supplied
    }
    const unique = [...new Set(byName.map(c => c.code))]
    if (unique.length !== 1) throw Error('缺少可确认的六位财政编码')
    return unique[0]
  }
  function ensureOne(school) {
    if (!school || !school.enabled) return { schoolId: school?.id, skipped: '学校已停用' }
    try {
      const code = fiscalCode(school)
      const same = db.prepare('SELECT id,school_code,school_name FROM schools WHERE enabled=1 AND id<>?').all(school.id).filter(other => {
        try { return fiscalCode(other) === code } catch { return false }
      })
      if (same.length) throw Error('多个学校记录对应同一财政编码，需先核实归属')
      db.exec('SAVEPOINT school_accounts')
      let created = 0, reused = 0
      try {
        for (const role of roles) {
          const mapped = db.prepare('SELECT * FROM school_default_accounts WHERE school_id=? AND account_role=?').get(school.id, role.role)
          if (mapped) {
            if (mapped.fiscal_code !== code) throw Error('已有默认账号的财政编码发生变化，未改名或转移账号')
            const account = db.prepare('SELECT username FROM users WHERE id=?').get(mapped.user_id)
            if (account?.username === `${code}_${role.suffix}`) {
              const username = `${code}${role.suffix}`
              if (db.prepare('SELECT id FROM users WHERE username=?').get(username)) throw Error(`用户名${username}已存在，未改名或合并账号`)
              db.prepare('UPDATE users SET username=? WHERE id=?').run(username, mapped.user_id)
            }
            continue
          }
          const existing = role.role === 'admin'
            ? db.prepare("SELECT u.id,u.role FROM users u JOIN user_schools us ON us.user_id=u.id WHERE us.school_id=? AND us.role='school_admin' AND u.role='school_admin'").all(school.id)
            : hrDb.prepare('SELECT user_id AS id FROM hr_roles WHERE school_id=? AND role=?').all(school.id, role.role)
          if (existing.length > 1) throw Error(`本校已有多个${role.title}账号，未自动指定默认账号`)
          let id
          if (existing.length === 1) {
            id = existing[0].id
            const account = db.prepare('SELECT role FROM users WHERE id=?').get(id)
            if (!account || account.role !== (role.role === 'admin' ? 'school_admin' : 'hr_collab')) throw Error('已有账号角色不匹配，未提升权限')
            if (db.prepare('SELECT 1 FROM user_schools WHERE user_id=? AND school_id<>?').get(id, school.id) || hrDb.prepare('SELECT 1 FROM hr_roles WHERE user_id=? AND school_id<>?').get(id, school.id)) throw Error('已有账号关联多个学校，未自动指定默认账号')
            reused++
          } else {
            const username = `${code}${role.suffix}`
            if (db.prepare('SELECT id FROM users WHERE username=?').get(username)) throw Error(`用户名${username}已存在且归属未确认，未覆盖`)
            id = Number(db.prepare('INSERT INTO users(username,display_name,password_hash,role,disabled,created_at,must_change_password) VALUES(?,?,?,?,0,?,1)').run(username, `${school.school_name}${role.title}`, hashPassword(INITIAL_PASSWORD), role.role === 'admin' ? 'school_admin' : 'hr_collab', nowText()).lastInsertRowid)
            if (role.role === 'admin') db.prepare("INSERT INTO user_schools(user_id,school_id,role,created_at) VALUES(?,?,'school_admin',?)").run(id, school.id, nowText())
            created++
          }
          db.prepare('INSERT INTO school_default_accounts(school_id,account_role,fiscal_code,user_id,created_at) VALUES(?,?,?,?,?)').run(school.id, role.role, code, id, nowText())
        }
        db.exec('RELEASE school_accounts')
        issues.delete(school.id)
        return { schoolId: school.id, fiscalCode: code, created, reused }
      } catch (error) { db.exec('ROLLBACK TO school_accounts; RELEASE school_accounts'); throw error }
    } catch (error) { issues.set(school.id, error.message); return { schoolId: school.id, issue: error.message } }
  }
  function ensureAll() { return db.prepare('SELECT * FROM schools WHERE enabled=1 ORDER BY id').all().map(ensureOne) }
  function list(schoolId) {
    return db.prepare('SELECT a.account_role AS role,a.fiscal_code,a.user_id,u.username,u.display_name,u.disabled,u.must_change_password FROM school_default_accounts a JOIN users u ON u.id=a.user_id WHERE a.school_id=? ORDER BY a.account_role').all(schoolId)
  }
  function roleFor(userId, schoolId) { return db.prepare('SELECT account_role FROM school_default_accounts WHERE user_id=? AND school_id=?').get(userId, schoolId)?.account_role || '' }
  function changePassword(user, currentPassword, newPassword) {
    const account = db.prepare('SELECT password_hash,disabled FROM users WHERE id=?').get(user.id)
    if (!account || account.disabled || typeof currentPassword !== 'string' || !verifyPassword(currentPassword, account.password_hash)) throw Error('当前密码不正确')
    if (typeof newPassword !== 'string' || newPassword.length < 12 || newPassword.length > 128 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) throw Error('新密码须为12至128位，并包含字母和数字')
    if (verifyPassword(newPassword, account.password_hash) || newPassword === INITIAL_PASSWORD) throw Error('新密码不能与初始密码或当前密码相同')
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('UPDATE users SET password_hash=?,must_change_password=0 WHERE id=?').run(hashPassword(newPassword), user.id)
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id)
      db.exec('COMMIT')
    } catch (error) { db.exec('ROLLBACK'); throw error }
  }
  return { ensureOne, ensureAll, list, roleFor, fiscalCode, changePassword, issueFor: id => issues.get(id) || '' }
}
module.exports = { createSchoolAccounts }
