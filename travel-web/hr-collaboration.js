const crypto = require('node:crypto')
const { parseAppointmentData, parseStandardData } = require('./hr-evidence-rules.cjs')

function createHrCollaboration(context) {
  const { db, authDb, getUser, isSuperAdmin, schoolRole, getSchool, isSchoolEligible, readJson, sendJson, createAccount, schoolAccounts } = context
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS hr_roles(user_id INTEGER NOT NULL,school_id INTEGER NOT NULL,role TEXT NOT NULL CHECK(role IN ('hr','finance','hr_finance','none')),created_by TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(user_id,school_id));
    CREATE TABLE IF NOT EXISTS hr_submissions(id TEXT PRIMARY KEY,school_id INTEGER NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('appointment','standard')),data_json TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('submitted','returned','approved')),revision INTEGER NOT NULL,submitted_by INTEGER NOT NULL,submitted_name TEXT NOT NULL,submitted_at TEXT NOT NULL,reviewed_by INTEGER,reviewed_name TEXT,reviewed_at TEXT,review_note TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS hr_submission_school ON hr_submissions(school_id,submitted_at);
    CREATE TABLE IF NOT EXISTS hr_events(id INTEGER PRIMARY KEY,school_id INTEGER NOT NULL,submission_id TEXT,actor_id INTEGER NOT NULL,actor_name TEXT NOT NULL,action TEXT NOT NULL,detail_json TEXT NOT NULL,created_at TEXT NOT NULL);
  `)
  const roleSchema=db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='hr_roles'").get().sql
  if(!roleSchema.includes("'hr_finance'"))transaction(()=>{
    db.exec(`CREATE TABLE hr_roles_joint_migration(user_id INTEGER NOT NULL,school_id INTEGER NOT NULL,role TEXT NOT NULL CHECK(role IN ('hr','finance','hr_finance','none')),created_by TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(user_id,school_id));
      INSERT INTO hr_roles_joint_migration SELECT user_id,school_id,role,created_by,created_at FROM hr_roles;
      DROP TABLE hr_roles;
      ALTER TABLE hr_roles_joint_migration RENAME TO hr_roles;`)
  })
  const now = () => new Date().toISOString()
  const worksheets = require('./hr-worksheets').createHrWorksheets({db,event,transaction,fail,schoolAccounts})
  const people = require('./hr-people').createHrPeople({db,transaction,fail})
  const coordination = require('./hr-coordination').createHrCoordination({db,transaction,fail,people,schoolAccounts})
  const profile = context.profileEnabled ? require('./hr-profile-api.cjs').createProfileApi(context,{db,transaction,coordination}) : null
  const analytics = require('./hr-analytics').createHrAnalytics({db,transaction,fail,event,profileSnapshot:(a,user)=>profile&&db.prepare('SELECT 1 FROM hr_profile_cutovers WHERE school_id=?').get(a.school.id)?require('./hr-profile-analytics.cjs').profileAnalyticsRows(profile.service,profile.actor(user,a),new Date().toLocaleDateString('en-CA')):null})
  function fail(message, status = 400) { const error = new Error(message); error.status = status; throw error }
  function positive(value) { const id = Number(value); if (!Number.isSafeInteger(id) || id <= 0) fail('单位或账号编号无效'); return id }
  function str(value, max = 2000) { if (typeof value !== 'string' || !value.trim() || value.length > max) fail('必填字段为空或过长'); return value.trim() }
  function admin(user, school) { return isSuperAdmin(user) || schoolRole(user, school) === 'school_admin' }
  function access(user, schoolId) {
    const school = getSchool(positive(schoolId))
    if (!school || !isSchoolEligible(school)) fail('单位未开通、已停用或授权已到期', 403)
    const role = db.prepare('SELECT role FROM hr_roles WHERE user_id=? AND school_id=?').get(user.id, school.id)?.role ?? schoolAccounts.roleFor(user.id, school.id)
    const manager = admin(user, school.id)
    if (!manager && !['hr','finance','hr_finance'].includes(role) && !profile?.extraRoles(user,school.id).length) fail('无权访问该单位', 403)
    return { school, role, canManage: manager, canSubmit: manager || ['hr','hr_finance'].includes(role), canReview: manager || ['finance','hr_finance'].includes(role) }
  }
  function schoolPayload(user, school) {
    const a = access(user, school.id)
    return { id: school.id, school_code: school.school_code, school_name: school.school_name, role:a.role, profileEnabled:Boolean(profile),profileCanonical:Boolean(profile&&db.prepare('SELECT 1 FROM hr_profile_cutovers WHERE school_id=?').get(school.id)), canReadBank:a.canManage||['finance','hr_finance'].includes(a.role), canManage: a.canManage, canSubmit: a.canSubmit, canReview: a.canReview, ...(a.canManage ? { account_setup_issue: schoolAccounts.issueFor(school.id) } : {}) }
  }
  function event(user, school, id, action, detail) {
    db.prepare('INSERT INTO hr_events(school_id,submission_id,actor_id,actor_name,action,detail_json,created_at) VALUES(?,?,?,?,?,?,?)').run(school, id, user.id, user.username, action, JSON.stringify(detail), now())
  }
  function transaction(fn) { db.exec('BEGIN IMMEDIATE'); try { const result = fn(); db.exec('COMMIT'); return result } catch (error) { db.exec('ROLLBACK'); throw error } }
  function data(kind, value, school) {
    // 网页没有桌面本地整数ID；文件进入桌面时按身份唯一关联。
    if (kind === 'appointment') {
      const parsed = parseAppointmentData({ ...value, personnel_id: 1, status: 'confirmed' })
      const { personnel_id, ...result } = parsed
      return result
    }
    if (kind === 'standard') {
      const parsed = parseStandardData({ ...value, status: 'confirmed' })
      if (parsed.applicable_scope !== school.school_code) fail('标准适用单位必须与当前单位编码相同')
      return parsed
    }
    fail('依据类别无效')
  }
  function payload(row) { const { data_json, ...rest } = row; return { ...rest, data: JSON.parse(data_json) } }
  function visible(user, row, a) { if (!a.canReview && !a.canManage && row.submitted_by !== user.id) fail('无权查看他人的申报', 403) }
  async function handle(req, res, url) {
    if (!url.pathname.startsWith('/api/hr/')) return false
    res.setHeader('Cache-Control', 'no-store')
    try {
      const user = getUser(req)
      if (!user || authDb.prepare('SELECT disabled FROM users WHERE id=?').get(user.id)?.disabled !== 0) fail('请先登录', 401)
      if (user.must_change_password) {
        if (req.method === 'GET' && url.pathname === '/api/hr/context') { sendJson(res, 200, { success: true, data: { user: { username: user.username, must_change_password: true }, schools: [] } }); return true }
        fail('首次登录须先修改初始密码', 403)
      }
      if (req.method !== 'GET') {
        const origin = req.headers.origin
        const expected = context.publicOrigin || `http://${req.headers.host}`
        if (origin !== expected || req.headers['x-hr-request'] !== '1' || !String(req.headers['content-type']).startsWith('application/json')) fail('请求来源无效，请从本站页面操作', 403)
        const length = Number(req.headers['content-length'])
        if (!Number.isSafeInteger(length) || length < 0 || length > (url.pathname.startsWith('/api/hr/profile/') ? 8*1024*1024 : ['/api/hr/rows/import-preview','/api/hr/rows/excel-preview','/api/hr/differences/import-preview'].includes(url.pathname) ? 5 * 1024 * 1024 : 65536)) fail('请求内容过大或缺少长度', 413)
      }
      const path = url.pathname
      let result
      if (path === '/api/hr/context' && req.method === 'GET') {
        const schools = authDb.prepare('SELECT * FROM schools WHERE enabled=1 ORDER BY school_code').all().filter(s => isSchoolEligible(s) && (admin(user, s.id) || profile?.extraRoles(user,s.id).length || ['hr','finance','hr_finance'].includes(db.prepare('SELECT role FROM hr_roles WHERE user_id=? AND school_id=?').get(user.id, s.id)?.role ?? schoolAccounts.roleFor(user.id, s.id))))
        result = { user: { username: user.username, display_name: user.display_name, can_change_password: !isSuperAdmin(user) }, schools: schools.map(s => schoolPayload(user, s)) }
      } else {
        const body = req.method === 'GET' ? null : await readJson(req)
        const schoolId = positive(url.searchParams.get('school_id'))
        const a = access(user, schoolId)
        if(!path.startsWith('/api/hr/profile/')&&!a.canManage&&!['hr','finance','hr_finance'].includes(a.role)&&!(path.startsWith('/api/hr/analysis/')&&profile?.extraRoles(user,schoolId).some(r=>['hr','finance'].includes(r))))fail('当前岗位仅可访问统一档案',403)
        if(profile&&req.method!=='GET'&&!path.startsWith('/api/hr/profile/')&&db.prepare('SELECT 1 FROM hr_profile_cutovers WHERE school_id=?').get(schoolId)&&(/^\/api\/hr\/rows/.test(path)||path==='/api/hr/people/change'))fail('已切换统一档案，旧七表仅供查询；请使用统一档案办理',409)
        if(path.startsWith('/api/hr/profile/')){
          if(!profile)fail('统一档案隔离功能尚未启用',404)
          result=await profile.handle(path,req.method,body,url,user,a)
        } else if (path.startsWith('/api/hr/analysis/')) {
          result = await analytics.handle(path,req.method,body,url,user,a)
        } else if (path === '/api/hr/people' || path.startsWith('/api/hr/people/')) {
          result = people.handle(path,req.method,body,url,user,a)
        } else if (path === '/api/hr/differences' || path.startsWith('/api/hr/differences/') || path === '/api/hr/coordination') {
          result = coordination.handle(path,req.method,body,url,user,a)
        } else if (path === '/api/hr/tables' || path === '/api/hr/rows' || path.startsWith('/api/hr/rows/')) {
          result = worksheets.handle(path,req.method,body,url,user,a)
        } else if (path === '/api/hr/submissions' && req.method === 'GET') {
          const offset = Number(url.searchParams.get('offset') || 0)
          if (!Number.isSafeInteger(offset) || offset < 0) fail('分页参数无效')
          const clause = a.canReview || a.canManage ? '' : ' AND submitted_by=?'
          const params = clause ? [schoolId, user.id] : [schoolId]
          result = db.prepare(`SELECT * FROM hr_submissions WHERE school_id=?${clause} ORDER BY submitted_at DESC,id LIMIT 100 OFFSET ?`).all(...params, offset).map(payload)
        } else if (path === '/api/hr/submissions' && req.method === 'POST') {
          if (!a.canSubmit) fail('当前账号没有人事填报权限', 403)
          const id = str(body.id, 80)
          if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id)) fail('申报编号无效')
          const values = data(body.kind, body.data, a.school)
          result = transaction(() => {
            const existing = db.prepare('SELECT * FROM hr_submissions WHERE id=?').get(id)
            if (existing) {
              if (existing.school_id !== schoolId || existing.submitted_by !== user.id || existing.kind !== body.kind || existing.data_json !== JSON.stringify(values)) fail('申报编号已使用，请刷新后核对', 409)
              return payload(existing)
            }
            db.prepare("INSERT INTO hr_submissions(id,school_id,kind,data_json,status,revision,submitted_by,submitted_name,submitted_at) VALUES(?,?,?,?,'submitted',1,?,?,?)").run(id, schoolId, body.kind, JSON.stringify(values), user.id, user.username, now())
            event(user, schoolId, id, 'submit', { kind: body.kind })
            return payload(db.prepare('SELECT * FROM hr_submissions WHERE id=?').get(id))
          })
        } else if (path === '/api/hr/review' && req.method === 'POST') {
          if (!a.canReview) fail('当前账号没有财务核对权限', 403)
          result = transaction(() => {
            const row = db.prepare('SELECT * FROM hr_submissions WHERE id=? AND school_id=?').get(str(body.id, 80), schoolId)
            if (!row || row.status !== 'submitted' || row.revision !== body.revision) fail('申报已变化，请刷新后核对', 409)
            if (row.submitted_by === user.id) fail('填报人与财务核对人须为不同账号')
            if (!['approve','return'].includes(body.action)) fail('核对动作无效')
            const note = str(body.note)
            const status = body.action === 'approve' ? 'approved' : 'returned'
            db.prepare('UPDATE hr_submissions SET status=?,revision=revision+1,reviewed_by=?,reviewed_name=?,reviewed_at=?,review_note=? WHERE id=?').run(status, user.id, user.username, now(), note, row.id)
            event(user, schoolId, row.id, body.action, { note })
            return payload(db.prepare('SELECT * FROM hr_submissions WHERE id=?').get(row.id))
          })
        } else if (path === '/api/hr/export' && req.method === 'GET') {
          if (!a.canReview) fail('仅财务可下载采纳文件', 403)
          const row = db.prepare('SELECT * FROM hr_submissions WHERE id=? AND school_id=?').get(url.searchParams.get('id'), schoolId)
          if (!row || row.status !== 'approved') fail('仅可导出已核对通过的记录')
          result = { format: 'gongzi.hr-submission', version: 1, id: row.id, schoolCode: a.school.school_code, schoolName: a.school.school_name, kind: row.kind, data: JSON.parse(row.data_json), submittedBy: row.submitted_name, reviewedBy: row.reviewed_name, reviewedAt: row.reviewed_at, reviewNote: row.review_note }
        } else if (path === '/api/hr/accounts' && req.method === 'GET') {
          if (!a.canManage) fail('仅单位管理员可管理协作账号', 403)
          const defaults = schoolAccounts.list(schoolId)
          const overrides = db.prepare('SELECT user_id,role FROM hr_roles WHERE school_id=?').all(schoolId)
          const combined = new Map(defaults.map(row => [row.user_id, row]))
          for (const row of overrides) combined.set(row.user_id, { ...combined.get(row.user_id), ...row })
          result = [...combined.values()].map(row => {
            const account = authDb.prepare('SELECT username,display_name,disabled,must_change_password FROM users WHERE id=?').get(row.user_id)
            return { ...row, ...account }
          })
        } else if (path === '/api/hr/accounts' && req.method === 'POST') {
          if (!a.canManage) fail('仅单位管理员可管理协作账号', 403)
          if (!['hr','finance','hr_finance','none'].includes(body.role)) fail('协作岗位无效')
          let id
          if (body.user_id !== undefined) {
            id = positive(body.user_id)
            if (schoolAccounts.roleFor(id, schoolId) === 'admin') fail('学校管理员不能在操作员岗位列表中变更', 403)
            if (!db.prepare('SELECT 1 FROM hr_roles WHERE user_id=? AND school_id=?').get(id, schoolId) && !schoolAccounts.roleFor(id, schoolId)) fail('账号不属于当前单位', 403)
          } else {
            if (body.role === 'none') fail('新增账号须选择岗位')
            const username = str(body.username, 64), displayName = str(body.display_name, 100), password = str(body.password, 128)
            if (!/^[A-Za-z0-9_.@-]{3,64}$/.test(username) || password.length < 12) fail('账号至少3位，密码至少12位')
            id = createAccount(username, displayName, password)
          }
          transaction(() => {
            const previousRole=db.prepare('SELECT role FROM hr_roles WHERE user_id=? AND school_id=?').get(id,schoolId)?.role??schoolAccounts.roleFor(id,schoolId)??null
            db.prepare('INSERT INTO hr_roles(user_id,school_id,role,created_by,created_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id,school_id) DO UPDATE SET role=excluded.role').run(id, schoolId, body.role, user.username, now())
            event(user, schoolId, null, 'account-role', { userId: id, previousRole, role: body.role })
          })
          result = { user_id: id }
        } else fail('接口不存在', 404)
      }
      sendJson(res, 200, { success: true, data: result })
    } catch (error) { sendJson(res, error.status || 400, { success: false, error: error.message || '协作处理失败' }) }
    return true
  }
  return { handle }
}
module.exports = { createHrCollaboration }
