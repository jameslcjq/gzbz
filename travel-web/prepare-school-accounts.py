from pathlib import Path
import hashlib
import json
import shutil
import sys

root = Path(__file__).resolve().parent
snapshot, output = map(Path, sys.argv[1:3])
output.mkdir(parents=True, exist_ok=True)
local = (root / 'server.js').read_text(encoding='utf-8')
server = (snapshot / 'server.js').read_text(encoding='utf-8')
def replace_once(old, new):
    global server
    if server.count(old) != 1:
        raise RuntimeError('Live source anchor changed: ' + old[:80])
    server = server.replace(old, new)

replace_once('SELECT u.id, u.username, u.display_name, u.role\n', 'SELECT u.id, u.username, u.display_name, u.role, u.must_change_password\n')
replace_once('WHERE s.token = ? AND s.expires_at > ?', 'WHERE s.token = ? AND s.expires_at > ? AND u.disabled = 0')
old = "  return db.prepare('SELECT * FROM schools WHERE id = ?').get(schoolId)\n}\n\nfunction listApproverUsers"
start = local.index("  const school = db.prepare('SELECT * FROM schools WHERE id = ?').get(schoolId)", local.index('function createSchool'))
end = local.index('function listApproverUsers', start)
replace_once(old, local[start:end] + 'function listApproverUsers')
replace_once("    setSettingValue('authCenter.lastSyncAt', syncedAt)", "    schoolAccounts.ensureAll()\n    setSettingValue('authCenter.lastSyncAt', syncedAt)")
replace_once('display_name: user.display_name, role: user.role } })', 'display_name: user.display_name, role: user.role, must_change_password: Boolean(user.must_change_password) } })')
start = local.index("    if (req.method === 'POST' && pathname === '/api/auth/change-password')")
end = local.index('    const publicSchoolMatch', start)
replace_once('    const publicSchoolMatch', local[start:end] + '    const publicSchoolMatch')
start, end = server.index('const hrCollaboration = '), server.index('const server = http.createServer')
server = server[:start] + local[local.index('const hrDatabase = '):local.index('const server = http.createServer')] + server[end:]
start = local.index("  if ((url.pathname === '/' || url.pathname === '/index.html')")
end = local.index('  serveStatic(req, res, url.pathname)', start)
replace_once('  serveStatic(req, res, url.pathname)', local[start:end] + '  serveStatic(req, res, url.pathname)')
(output / 'server.js').write_text(server, encoding='utf-8')
for name in ['hr-collaboration.js','school-accounts.js','school-finance-codes.json','hr-evidence-rules.cjs','test-school-accounts.cjs','test-hr-collaboration.cjs']:
    shutil.copyfile(root / name, output / name)
(output / 'public').mkdir(exist_ok=True)
for name in ['hr.html','hr.js','hr.css']:
    shutil.copyfile(root / 'public' / name, output / 'public' / name)
before = {}
for name in ['server.js','hr-collaboration.js','public/hr.html','public/hr.js','public/hr.css']:
    before[name] = hashlib.sha256((snapshot / name).read_bytes()).hexdigest()
files = {str(p.relative_to(output)).replace('\\','/'): hashlib.sha256(p.read_bytes()).hexdigest() for p in output.rglob('*') if p.is_file() and p.name != 'manifest.json'}
(output / 'manifest.json').write_text(json.dumps({'before':before,'files':files},indent=2),encoding='utf-8')
print('Prepared account provisioning patch against production snapshot')
