// 经费年报「导出报表」注入脚本：在一体化门户已登录的 webview 里，复用会话，用 fetch 调门户接口，
// 一次性取回经费年报要的 4 张当年源表数据，交给宿主生成/落盘。全部同源 fetch，无需切换 frame。
//
// 数据来源（来自 F12 抓包分析）：
//  ① 三张财务报表（资产负债表101 / 收入费用表102 / 经费支出明细表199）——报表子系统：
//     getReportListForQueryNoModelData(period) 取报表实例(report_id) → getModuleAndReportData 取
//     modelData(模板+公式) + report_data(已解析值)。宿主合并生成 xlsx。
//     期间规则：调整期(13)优先，缺的用上年度12月。
//  ② 科目余额表——账簿子系统：creatNodeFile(带自造uuid+bookCondition模板) → 轮询 getProgressModel
//     到 100 → GET getPdfFile?uuid 下载 .xls（arraybuffer→base64 回传）。
//
// 返回：{ ok, unitName, year, reports:[门户 data 原样], balanceBase64, logs:[{message,type}] }

export type FundingReportExportResult = {
  ok: boolean
  error?: string
  unitName?: string
  year?: number
  reports?: unknown[]
  balanceBase64?: string | null
  logs?: Array<{ message: string; type: 'log' | 'success' | 'warn' | 'error' }>
}

export type FundingReportYearSwitchResult = {
  ok: boolean
  targetYear: number
  currentYear?: number | null
  switched?: boolean
  reloadRequired?: boolean
  error?: string
  logs?: Array<{ message: string; type: 'log' | 'success' | 'warn' | 'error' }>
}

type BuildOptions = {
  /** 目标会计年度（经费年报所属年度，一般为上年度） */
  year: number
  /** 本机单位（系统设置）：多账套时据此切到目标校账套；单账套时忽略 */
  unit?: { unitImportCode?: string; unitFullName?: string }
  /** 报表子系统 menuid / menu_parameter（默认取自抓包，单校稳定） */
  reportMenuid?: string
  reportMenuParam?: string
  /** 账簿子系统 menuid / menu_parameter */
  bookMenuid?: string
  bookMenuParam?: string
  /** 科目余额表 creatNodeFile 请求模板（bookCondition 含会话+科目树，已去掉 uuid）；为空则跳过余额表 */
  balanceTemplate?: unknown
}

export function buildFundingReportYearSwitchScript(options: { year: number }): string {
  const cfg = { year: options.year }
  return `
;(async function switchFundingReportYear() {
  const CFG = ${JSON.stringify(cfg)};
  const logs = [];
  const t0 = Date.now();
  const log = (message, type) => {
    const line = '+' + ((Date.now() - t0) / 1000).toFixed(1) + 's ' + String(message);
    logs.push({ message: line, type: type || 'log' });
    try { console.log('[funding-report-year-switch]', line); } catch (e) {}
  };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const clip = (value, limit) => {
    const text = String(value == null ? '' : value).replace(/\\s+/g, ' ').trim();
    return text.length > limit ? text.slice(0, limit) + '…' : text;
  };
  async function requestText(label, url, options) {
    try {
      const res = await fetch(url, options || { credentials: 'include' });
      const raw = await res.text();
      log(label + '：HTTP ' + (res.status || 0) + ' ok=' + res.ok + ' chars=' + raw.length + (raw ? '；片段=' + clip(raw, 180) : ''));
      return raw;
    } catch (e) {
      log(label + '：请求异常 ' + (e && e.message || e), 'warn');
      return '';
    }
  }
  async function getJson(label, url) {
    const raw = await requestText(label, url, { credentials: 'include' });
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  function yearOf(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 1900 ? n : null;
  }
  function storageGet(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function storageSet(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value || {})); return true; } catch (e) { return false; }
  }
  async function readSession(base, label) {
    const j = await getJson(label, base + '/userSession/user?time=' + Date.now());
    const d = j && String(j.status_code) === '0000' ? j.data : null;
    if (!d) return null;
    log(label + '：busiYear=' + (d.busiYear || '-') + '；acctSetId=' + (d.acctSetId || '-') + '；acctSetName=' + (d.acctSetName || '-'));
    return d;
  }
  async function readYearList(base, label) {
    const j = await getJson(label, base + '/v1/year/years?time=' + Date.now());
    const rows = j && Array.isArray(j.data) ? j.data : [];
    const d = rows.find((x) => Number(x && x.isdefault) === 1);
    log(label + '默认年=' + (d ? d.year : '-') + (rows.length ? '；可选=' + rows.map((x) => x.year).join(',') : ''));
    return d ? yearOf(d.year) : null;
  }
  async function readCurrentContext() {
    const newSession = await readSession('/new-framework-engin2', '读取当前会话(new)');
    const oldSession = await readSession('/framework-engin2', '读取当前会话(old)');
    const users = storageGet('users');
    if (users) log('localStorage.users：busiYear=' + (users.busiYear || '-') + '；acctSetId=' + (users.acctSetId || '-') + '；acctSetName=' + (users.acctSetName || '-'));
    const newDefaultYear = await readYearList('/new-framework-engin2', '读取年度列表(new)');
    const oldDefaultYear = await readYearList('/framework-engin2', '读取年度列表(old)');
    const candidates = [
      { year: yearOf(oldSession && oldSession.busiYear), source: 'old会话.busiYear', strong: true },
      { year: yearOf(newSession && newSession.busiYear), source: 'new会话.busiYear', strong: true },
      { year: yearOf(users && users.busiYear), source: 'localStorage.users.busiYear', strong: true },
      { year: newDefaultYear, source: 'new年度列表默认', strong: false },
      { year: oldDefaultYear, source: 'old年度列表默认', strong: false }
    ];
    const picked = candidates.find((x) => x.year);
    log('年度判断：当前=' + (picked ? picked.year : '-') + '；来源=' + (picked ? picked.source : '-') + '；强确认=' + (picked && picked.strong ? 'yes' : 'no'));
    return { currentYear: picked ? picked.year : null, strong: !!(picked && picked.strong), newSession, oldSession, users };
  }
  function preserveYearStorage(ctx) {
    const session = ctx.newSession || ctx.oldSession || ctx.users || {};
    const userId = session.userId || (ctx.users && ctx.users.userId);
    if (!userId) { log('年度缓存未写入：userId为空', 'warn'); return; }
    if (ctx.currentYear) storageSet('users-' + userId + '-' + ctx.currentYear, ctx.users || session);
    const targetKey = 'users-' + userId + '-' + CFG.year;
    const existing = storageGet(targetKey) || {};
    const targetInfo = Object.assign({}, ctx.users || session, existing, {
      busiYear: CFG.year,
      acctSetId: session.acctSetId || existing.acctSetId,
      acctSetName: session.acctSetName || existing.acctSetName
    });
    storageSet(targetKey, targetInfo);
    log('已准备目标年度缓存：' + targetKey + '；acctSetId=' + (targetInfo.acctSetId || '-') + '；acctSetName=' + (targetInfo.acctSetName || '-'));
  }
  function scheduleReload(reason) {
    log('准备刷新门户页面以应用年度切换：' + reason, 'warn');
    setTimeout(() => {
      try { window.location.reload(); } catch (e) {
        try { location.reload(); } catch (e2) {}
      }
    }, 150);
  }
  function tryNativeCombobox() {
    try {
      const jq = window.jQuery || window.$;
      if (!jq) return false;
      const el = jq('.curYear-select');
      if (!el || !el.length || typeof el.combobox !== 'function') return false;
      const before = el.combobox('getValue');
      log('发现门户年度下拉 .curYear-select，当前值=' + before + '，选择=' + CFG.year);
      el.combobox('select', CFG.year);
      return true;
    } catch (e) {
      log('门户年度下拉切换失败：' + (e && e.message || e), 'warn');
      return false;
    }
  }
  function portalIp() {
    try {
      const m = String(location.href || '').match(/\\d{1,3}(?:\\.\\d{1,3}){3}/);
      return m ? m[0] : '';
    } catch (e) { return ''; }
  }
  function portalToken(session) {
    const values = [];
    try { values.push(window.tokenId, window.authorization, window.token_id, window.Authorization); } catch (e) {}
    if (session) values.push(session.tokenId, session.authorization, session.access_token, session.token_id);
    return values.map((x) => String(x || '').trim()).find(Boolean) || '';
  }
  async function switchByEndpoint(ctx) {
    const param = await getJson('读取年度切换标记 GAP_SetYear_Mark', '/new-framework-engin2/parameterView/loadParamValueByCode?code=GAP_SetYear_Mark&time=' + Date.now());
    const mark = param && String(param.status_code) === '0000' ? String(param.data || '') : '';
    log('年度切换标记：' + (mark || '(空/未知)'));
    const token = portalToken(ctx.newSession || ctx.oldSession || ctx.users);
    const ip = portalIp();
    if (mark && mark !== 'ctjsoft' && token && ip) {
      const raw = await requestText('切换年度 fasp tokenids/change ' + CFG.year, 'http://' + ip + '/fasp/restapi/v1/sec/tokenids/' + encodeURIComponent(token) + '/change/' + CFG.year, { credentials: 'include' });
      let j = null; try { j = JSON.parse(raw); } catch (e) {}
      if (j && j.success === true && j.data && j.data.year) {
        await requestText('切换年度 /sso/changeYear ' + j.data.year, '/sso/changeYear/' + encodeURIComponent(j.data.year), { credentials: 'include' });
        return true;
      }
    }
    let success = false;
    const rawNew = await requestText('切换年度 /new-sso/changeYear ' + CFG.year, '/new-sso/changeYear/' + CFG.year, { credentials: 'include' });
    if (rawNew) success = true;
    const rawOld = await requestText('切换年度 /sso/changeYear ' + CFG.year, '/sso/changeYear/' + CFG.year, { credentials: 'include' });
    if (rawOld) success = true;
    const body = { busiYear: CFG.year };
    const session = ctx.newSession || ctx.oldSession || ctx.users || {};
    if (session.acctSetId) body.acctSetId = session.acctSetId;
    if (session.acctSetName) body.acctSetName = session.acctSetName;
    const rawChange = await requestText('切换年度 /changeUserInfo', '/changeUserInfo', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (rawChange) success = true;
    return success;
  }
  try {
    log('开始自动切换门户年度：target=' + CFG.year + '；href=' + location.href + '；title=' + (document.title || ''));
    const before = await readCurrentContext();
    if (Number(before.currentYear) === Number(CFG.year) && before.strong) {
      return { ok: true, targetYear: CFG.year, currentYear: before.currentYear, switched: false, reloadRequired: false, logs };
    }
    preserveYearStorage(before);
    if (tryNativeCombobox()) {
      scheduleReload('门户年度下拉控件');
      return { ok: false, targetYear: CFG.year, currentYear: before.currentYear, switched: true, reloadRequired: true, logs };
    }
    const switched = await switchByEndpoint(before);
    if (!switched) return { ok: false, targetYear: CFG.year, currentYear: before.currentYear, switched: false, reloadRequired: false, error: '门户年度切换接口没有返回有效结果', logs };
    scheduleReload('门户年度接口');
    await sleep(60);
    return { ok: false, targetYear: CFG.year, currentYear: before.currentYear, switched: true, reloadRequired: true, logs };
  } catch (e) {
    return { ok: false, targetYear: CFG.year, error: (e && (e.stack || e.message)) || String(e), logs };
  }
})();
`
}

export function buildFundingReportExportScript(options: BuildOptions): string {
  const cfg = {
    year: options.year,
    unit: {
      unitImportCode: (options.unit?.unitImportCode ?? '').trim(),
      unitFullName: (options.unit?.unitFullName ?? '').trim()
    },
    reportMenuid: options.reportMenuid ?? '2ce9113205174ea786bab0daca6794bb',
    reportMenuParam: options.reportMenuParam ?? '2;0',
    bookMenuid: options.bookMenuid ?? 'eb140b8e27464d06872c8c504d9d57f0',
    bookMenuParam: options.bookMenuParam ?? '2',
    balanceTemplate: options.balanceTemplate ?? null
  }

  return `
;(async function runFundingReportExport() {
  const CFG = ${JSON.stringify(cfg)};
  const logs = [];
  const TRACE_T0 = Date.now();
  const log = (message, type) => {
    const line = '+' + ((Date.now() - TRACE_T0) / 1000).toFixed(1) + 's ' + String(message);
    logs.push({ message: line, type: type || 'log' });
    try { console.log('[funding-report-export]', line); } catch (e) {}
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function clip(value, limit) {
    const text = String(value == null ? '' : value).replace(/\\s+/g, ' ').trim();
    return text.length > limit ? text.slice(0, limit) + '…' : text;
  }
  function shapeOf(value) {
    if (value == null) return String(value);
    if (Array.isArray(value)) return 'array(' + value.length + ')';
    if (typeof value === 'object') return 'object{' + Object.keys(value).slice(0, 12).join(',') + '}';
    return typeof value + '(' + clip(value, 80) + ')';
  }
  async function requestText(label, url, options) {
    const started = Date.now();
    try {
      const res = await fetch(url, options || {});
      const raw = await res.text();
      const status = res && res.status != null ? res.status : 200;
      const ok = res && res.ok === false ? false : true;
      const contentType = res && res.headers && res.headers.get ? String(res.headers.get('content-type') || '') : '';
      log(label + '：HTTP ' + status + ' ok=' + ok + ' content-type=' + (contentType || '-') + ' chars=' + raw.length + ' 用时=' + (Date.now() - started) + 'ms' + (raw ? '；片段=' + clip(raw, 260) : '；空响应'), ok ? 'log' : 'warn');
      return raw;
    } catch (e) {
      log(label + '：请求异常 ' + (e && e.message || e), 'error');
      throw e;
    }
  }

  const reportSuffix = '?menuid=' + CFG.reportMenuid + '&menu_parameter=' + CFG.reportMenuParam;
  const bookSuffix = '?menuid=' + CFG.bookMenuid + '&menu_parameter=' + CFG.bookMenuParam;
  const REPORT_BASE = '/gld-data-server/reportData';

  const postForm = (u, b, label) => requestText(label || ('POST form ' + u), u, { method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: b });
  const postJson = (u, o, label) => requestText(label || ('POST json ' + u), u, { method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });

  try {
    let topHref = '';
    try { topHref = window.top && window.top.location ? window.top.location.href : ''; } catch (e) { topHref = '(跨域不可读)'; }
    log('执行页：href=' + location.href + '；title=' + (document.title || '') + '；topHref=' + topHref);
  } catch (e) {}
  log('目标配置：year=' + CFG.year + '；unitCode=' + (CFG.unit.unitImportCode || '-') + '；unitName=' + (CFG.unit.unitFullName || '-') + '；reportMenuid=' + CFG.reportMenuid + '；reportMenuParam=' + CFG.reportMenuParam + '；balanceTemplate=' + (CFG.balanceTemplate ? 'yes' : 'no'));

  // 账套（学校）切换：复用凭证推送 pushVoucherScript 的成熟范式——多账套才按系统设置单位匹配并切，
  // 单账套沿用当前会话。接口：userSession/user(当前+userId) / userAcctSets(列表) / changeAcctSet(切换)。
  const getJson = async (u, label) => {
    try {
      const raw = await requestText(label || ('GET ' + u), u, { credentials: 'include' });
      try {
        const parsed = JSON.parse(raw);
        log((label || 'GET JSON') + '：JSON形状 root=' + shapeOf(parsed) + ' data=' + shapeOf(parsed && parsed.data));
        return parsed;
      } catch (e) {
        log((label || 'GET JSON') + '：JSON解析失败 ' + (e && e.message || e), 'warn');
        return null;
      }
    } catch (e2) { return null; }
  };
  function normalizeCode(value) { return String(value || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase(); }
  function accountName(set) { return String((set && (set.text || set.agency_name || set.name)) || '').trim(); }
  function accountLabel(set) { return [set && (set.agency_code || set.code) || '', accountName(set)].filter(Boolean).join(' '); }
  async function readSessionFrom(base, label) {
    const j = await getJson(base + '/userSession/user?time=' + Date.now(), label);
    const d = j && String(j.status_code) === '0000' ? j.data : null;
    if (!d) { log(label + '无有效 data', 'warn'); return null; }
    const sess = {
      userId: d.userId != null ? String(d.userId) : '',
      userCode: d.userCode != null ? String(d.userCode) : '',
      acctSetId: d.acctSetId != null ? String(d.acctSetId) : '',
      acctSetName: String(d.acctSetName || ''),
      busiYear: d.busiYear != null && Number.isFinite(Number(d.busiYear)) ? Number(d.busiYear) : null,
      raw: d
    };
    log(label + '账套：' + (sess.acctSetName || '(无名称)') + '；acctSetId=' + (sess.acctSetId || '-') + '；busiYear=' + (sess.busiYear || '-') + '；userId=' + (sess.userId ? '有' : '空'));
    return sess;
  }
  async function readSession() {
    return readSessionFrom('/new-framework-engin2', '读取当前会话(new)');
  }
  function matchesUnit(set) {
    const code = normalizeCode(set.agency_code || set.code || '');
    const name = accountName(set);
    const uc = normalizeCode(CFG.unit.unitImportCode), un = CFG.unit.unitFullName;
    if (uc && (code === uc || code.endsWith(uc) || uc.endsWith(code) || code.replace(/^0+/, '') === uc.replace(/^0+/, ''))) return true;
    if (un && (name === un || name.indexOf(un) >= 0 || un.indexOf(name) >= 0)) return true;
    return false;
  }
  // 返回 { originalId } 供还原；失败/单账套时静默沿用当前。
  async function ensureTargetAcctSet() {
    const listJson = await getJson('/new-framework-engin2/userAcctSets?time=' + Date.now(), '读取账套列表');
    const sets = listJson && Array.isArray(listJson.data) ? listJson.data : [];
    const sess = await readSession();
    const originalId = sess ? sess.acctSetId : '';
    log('账套列表数量：' + sets.length + (sets.length ? '；前几项=' + sets.slice(0, 8).map(accountLabel).join('、') : ''));
    if (sets.length <= 1) { log('账套列表<=1，按当前会话继续'); return { originalId: originalId, ok: true, switched: false, targetId: sess ? sess.acctSetId : '', targetName: sess ? sess.acctSetName : '', userId: sess ? sess.userId : '', targetSet: null }; }
    if (!CFG.unit.unitImportCode && !CFG.unit.unitFullName) { return { originalId: originalId, ok: false, error: '账号有多个账套，但系统设置中的单位编码/名称为空，无法确定导出报表的目标账套' }; }
    const target = sets.find(matchesUnit);
    if (!target) { return { originalId: originalId, ok: false, error: '账套列表未匹配到本单位（' + [CFG.unit.unitImportCode, CFG.unit.unitFullName].filter(Boolean).join(' ') + '）；可选：' + sets.map(accountLabel).filter(Boolean).join('、') }; }
    const targetId = String(target.id);
    log('匹配目标账套：' + accountLabel(target) + '；targetId=' + targetId);
    if (!sess || !sess.userId) { return { originalId: originalId, ok: false, error: '读取会话失败，无法自动切换到导出报表目标账套' }; }
    if (sess.acctSetId === targetId) { log('当前会话已是目标账套'); return { originalId: originalId, ok: true, switched: false, targetId: targetId, targetName: accountName(target), userId: sess.userId, targetSet: target }; }
    log('切换账套 ' + (sess.acctSetName || sess.acctSetId) + ' → ' + accountLabel(target) + ' …');
    const changeRaw = await requestText('切换账套 changeAcctSet', '/new-framework-engin2/changeAcctSet?userId=' + encodeURIComponent(sess.userId) + '&acctSetId=' + encodeURIComponent(targetId) + '&time=' + Date.now(), { credentials: 'include' }).catch(() => '');
    let changeJson = null; try { changeJson = JSON.parse(changeRaw); } catch (e) {}
    if (!changeJson || String(changeJson.status_code) !== '0000') {
      return { originalId: originalId, ok: false, error: '切换账套失败：' + (changeJson && (changeJson.reason || changeJson.message) || changeRaw || '门户未返回成功') };
    }
    let ok = false;
    for (let k = 0; k < 14; k++) { await sleep(700); const v = await readSession(); if (v && v.acctSetId === targetId) { ok = true; break; } }
    if (!ok) return { originalId: originalId, ok: false, error: '切账套后回读未确认，当前会话仍不是目标账套' };
    log('已切到目标校账套', 'success');
    return { originalId: originalId, ok: true, switched: true, targetId: targetId, targetName: accountName(target), userId: sess.userId, targetSet: target };
  }

  // 年度切换：门户存在新旧两套年度接口；只看 v1/year/years 的 isdefault 容易误判。
  // 这里同时记录 userSession.busiYear、本地 users-用户-年度缓存、年度列表和实际接口调用结果。
  function toYear(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 1900 ? n : null;
  }
  function storageGetJson(key) {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      log('localStorage[' + key + '] JSON解析失败：' + (e && e.message || e), 'warn');
      return null;
    }
  }
  function storageSetJson(key, value) {
    try {
      if (typeof localStorage === 'undefined') return false;
      localStorage.setItem(key, JSON.stringify(value || {}));
      return true;
    } catch (e) {
      log('写入localStorage[' + key + ']失败：' + (e && e.message || e), 'warn');
      return false;
    }
  }
  function inspectYearStorage(userId, targetYear, currentYear) {
    const out = { usersYear: null, usersAcctSetId: '', target: null, current: null };
    try {
      if (typeof localStorage === 'undefined') { log('localStorage 不可用，跳过年度缓存诊断', 'warn'); return out; }
      const users = storageGetJson('users');
      if (users) {
        out.usersYear = toYear(users.busiYear);
        out.usersAcctSetId = users.acctSetId != null ? String(users.acctSetId) : '';
        log('localStorage.users：busiYear=' + (out.usersYear || '-') + '；acctSetId=' + (out.usersAcctSetId || '-') + '；acctSetName=' + (users.acctSetName || '-'));
      } else {
        log('localStorage.users：空');
      }
      if (userId) {
        const targetKey = 'users-' + userId + '-' + targetYear;
        const currentKey = currentYear ? 'users-' + userId + '-' + currentYear : '';
        out.target = storageGetJson(targetKey);
        out.current = currentKey ? storageGetJson(currentKey) : null;
        log('年度缓存键：target=' + targetKey + ' ' + (out.target ? ('acctSetId=' + (out.target.acctSetId || '-') + ' acctSetName=' + (out.target.acctSetName || '-')) : '(空)') + (currentKey ? '；current=' + currentKey + ' ' + (out.current ? ('acctSetId=' + (out.current.acctSetId || '-') + ' acctSetName=' + (out.current.acctSetName || '-')) : '(空)') : ''));
      }
      const samples = [];
      for (let i = 0; i < localStorage.length && samples.length < 8; i++) {
        const key = localStorage.key(i);
        if (key && /^users($|-)/.test(key)) samples.push(key);
      }
      log('localStorage年度相关键样例：' + (samples.length ? samples.join('、') : '(无)'));
    } catch (e2) {
      log('localStorage年度诊断异常：' + (e2 && e2.message || e2), 'warn');
    }
    return out;
  }
  async function readYearList(base, label) {
    const j = await getJson(base + '/v1/year/years?time=' + Date.now(), label).catch(function () { return null; });
    const rows = j && Array.isArray(j.data) ? j.data : [];
    const d = rows.find(function (x) { return Number(x && x.isdefault) === 1; });
    log(label + '结果：data=' + shapeOf(rows) + '；默认年=' + (d ? d.year : '(未找到)') + (rows.length ? '；可选=' + rows.map(function (x) { return x.year; }).filter(Boolean).join(',') : ''));
    return { rows: rows, defaultYear: d ? toYear(d.year) : null };
  }
  function pickPortalToken(session) {
    const candidates = [];
    try { candidates.push(window.tokenId, window.authorization, window.token_id, window.Authorization); } catch (e) {}
    try {
      if (session && session.raw) candidates.push(session.raw.tokenId, session.raw.authorization, session.raw.access_token, session.raw.token_id);
    } catch (e2) {}
    for (let i = 0; i < candidates.length; i++) {
      const v = candidates[i];
      if (v != null && String(v).trim()) return String(v).trim();
    }
    return '';
  }
  function currentIpFromLocation() {
    try {
      const m = String(location.href || '').match(/\\d{1,3}(?:\\.\\d{1,3}){3}/);
      return m ? m[0] : '';
    } catch (e) { return ''; }
  }
  async function readYearContext(reason) {
    if (reason) log(reason);
    const newSession = await readSession();
    const oldSession = await readSessionFrom('/framework-engin2', '读取当前会话(old)').catch(function () { return null; });
    const userId = (newSession && newSession.userId) || (oldSession && oldSession.userId) || '';
    const rawCurrentYear = (oldSession && oldSession.busiYear) || (newSession && newSession.busiYear) || null;
    const storage = inspectYearStorage(userId, CFG.year, rawCurrentYear);
    const newYears = await readYearList('/new-framework-engin2', '读取年度列表(new)');
    const oldYears = await readYearList('/framework-engin2', '读取年度列表(old)');
    const candidates = [
      { value: oldSession && oldSession.busiYear, source: 'old会话.busiYear', strong: true },
      { value: newSession && newSession.busiYear, source: 'new会话.busiYear', strong: true },
      { value: storage.usersYear, source: 'localStorage.users.busiYear', strong: true },
      { value: newYears.defaultYear, source: 'new年度列表默认', strong: false },
      { value: oldYears.defaultYear, source: 'old年度列表默认', strong: false }
    ];
    let picked = null;
    for (let i = 0; i < candidates.length; i++) {
      const y = toYear(candidates[i].value);
      if (y) { picked = { year: y, source: candidates[i].source, strong: candidates[i].strong }; break; }
    }
    log('年度上下文判断：当前年=' + (picked ? picked.year : '(未知)') + '；来源=' + (picked ? picked.source : '-') + '；强确认=' + (picked && picked.strong ? 'yes' : 'no'));
    return { currentYear: picked ? picked.year : null, source: picked ? picked.source : '', strong: !!(picked && picked.strong), newSession: newSession, oldSession: oldSession, userId: userId, storage: storage };
  }
  async function preserveYearStorage(ctx, targetYear, acct) {
    const session = ctx.newSession || ctx.oldSession || null;
    const userId = ctx.userId || (session && session.userId) || (acct && acct.userId) || '';
    if (!userId) { log('无法写年度账套缓存：userId为空', 'warn'); return; }
    const currentYear = ctx.currentYear;
    const currentUser = storageGetJson('users') || (session && session.raw) || {};
    if (currentYear) {
      const currentKey = 'users-' + userId + '-' + currentYear;
      if (storageSetJson(currentKey, currentUser)) log('已保存当前年度账套缓存：' + currentKey);
    }
    const targetKey = 'users-' + userId + '-' + targetYear;
    const existing = storageGetJson(targetKey) || {};
    const targetInfo = Object.assign({}, currentUser, existing, {
      busiYear: targetYear,
      acctSetId: (acct && acct.targetId) || (session && session.acctSetId) || existing.acctSetId,
      acctSetName: (acct && acct.targetName) || (session && session.acctSetName) || existing.acctSetName
    });
    if (storageSetJson(targetKey, targetInfo)) log('已准备目标年度账套缓存：' + targetKey + '；acctSetId=' + (targetInfo.acctSetId || '-') + '；acctSetName=' + (targetInfo.acctSetName || '-'));
  }
  async function keepTargetAcctSet(acct) {
    if (!acct || !acct.targetId) return;
    const cur = await readSession();
    if (!cur || cur.acctSetId === acct.targetId) return;
    const uid = cur.userId || acct.userId;
    if (!uid) { log('年度切换后账套偏离，但 userId 为空，无法切回目标账套', 'warn'); return; }
    log('年度切换后账套偏离目标：当前=' + (cur.acctSetId || '-') + '，目标=' + acct.targetId + '，尝试切回目标账套…', 'warn');
    await requestText('年度切换后重设目标账套 changeAcctSet', '/new-framework-engin2/changeAcctSet?userId=' + encodeURIComponent(uid) + '&acctSetId=' + encodeURIComponent(acct.targetId) + '&time=' + Date.now(), { credentials: 'include' }).catch(function () { return ''; });
    await sleep(600);
    await readSession();
  }
  async function confirmYearAfterAttempt(label, targetYear, acct) {
    await sleep(800);
    await keepTargetAcctSet(acct);
    const ctx = await readYearContext('年度切换后确认：' + label);
    const matched = Number(ctx.currentYear) === Number(targetYear);
    if (matched && ctx.strong) log('年度已强确认切到 ' + targetYear + '（' + ctx.source + '）', 'success');
    else if (matched) log('年度显示为 ' + targetYear + '，但来源不是强确认（' + ctx.source + '）', 'warn');
    else log('年度仍未确认到 ' + targetYear + '：当前=' + (ctx.currentYear || '-') + '；来源=' + (ctx.source || '-') + '；强确认=' + (ctx.strong ? 'yes' : 'no'), 'warn');
    return { ctx: ctx, confirmed: matched && ctx.strong, weakMatched: matched };
  }
  async function switchYearIfNeeded(targetYear, acct) {
    const before = await readYearContext('年度切换前诊断');
    if (Number(before.currentYear) === Number(targetYear) && before.strong) {
      log('门户当前已强确认是 ' + targetYear + ' 年');
      return { originalYear: before.currentYear, currentYear: before.currentYear, confirmed: true, source: before.source };
    }
    if (Number(before.currentYear) === Number(targetYear)) {
      log('门户当前显示为 ' + targetYear + ' 年，但来源不是强确认（' + before.source + '）', 'warn');
      return { originalYear: before.currentYear, currentYear: before.currentYear, confirmed: false, source: before.source };
    }

    log('切换年度 ' + (before.currentYear || '(未知)') + ' → ' + targetYear + ' …');
    await preserveYearStorage(before, targetYear, acct);
    let last = { ctx: before, confirmed: false, weakMatched: false };

    const param = await getJson('/new-framework-engin2/parameterView/loadParamValueByCode?code=GAP_SetYear_Mark&time=' + Date.now(), '读取年度切换标记 GAP_SetYear_Mark').catch(function () { return null; });
    const setYearMark = param && String(param.status_code) === '0000' ? String(param.data || '') : '';
    log('年度切换标记：' + (setYearMark || '(空/未知)'));

    const sessionForToken = before.newSession || before.oldSession || null;
    const tokenId = pickPortalToken(sessionForToken);
    const ip = currentIpFromLocation();
    if (setYearMark && setYearMark !== 'ctjsoft' && tokenId && ip) {
      const tokenRaw = await requestText('切换年度 fasp tokenids/change ' + targetYear, 'http://' + ip + '/fasp/restapi/v1/sec/tokenids/' + encodeURIComponent(tokenId) + '/change/' + targetYear, { credentials: 'include' }).catch(function () { return ''; });
      let tokenJson = null; try { tokenJson = JSON.parse(tokenRaw); } catch (e) {}
      if (tokenJson && tokenJson.success === true && tokenJson.data && tokenJson.data.year) {
        await requestText('切换年度 /sso/changeYear ' + tokenJson.data.year, '/sso/changeYear/' + encodeURIComponent(tokenJson.data.year), { credentials: 'include' }).catch(function () { return ''; });
        last = await confirmYearAfterAttempt('fasp tokenids/change + /sso/changeYear', targetYear, acct);
        if (last.confirmed) return { originalYear: before.currentYear, currentYear: last.ctx.currentYear, confirmed: true, source: last.ctx.source };
      } else {
        log('fasp tokenids/change 未成功：' + clip(tokenRaw, 180), 'warn');
      }
    } else if (setYearMark && setYearMark !== 'ctjsoft') {
      log('需要 fasp tokenids/change 但 tokenId/ip 不完整：tokenId=' + (tokenId ? '有' : '空') + '；ip=' + (ip || '空'), 'warn');
    }

    await requestText('切换年度 /sso/changeYear ' + targetYear, '/sso/changeYear/' + targetYear, { credentials: 'include' }).catch(function () { return ''; });
    last = await confirmYearAfterAttempt('/sso/changeYear', targetYear, acct);
    if (last.confirmed) return { originalYear: before.currentYear, currentYear: last.ctx.currentYear, confirmed: true, source: last.ctx.source };

    await requestText('切换年度 /new-sso/changeYear ' + targetYear, '/new-sso/changeYear/' + targetYear, { credentials: 'include' }).catch(function () { return ''; });
    last = await confirmYearAfterAttempt('/new-sso/changeYear', targetYear, acct);
    if (last.confirmed) return { originalYear: before.currentYear, currentYear: last.ctx.currentYear, confirmed: true, source: last.ctx.source };

    const map = { busiYear: targetYear };
    if (acct && acct.targetId) { map.acctSetId = acct.targetId; map.acctSetName = acct.targetName || ''; }
    await postJson('/changeUserInfo', map, '切换年度 /changeUserInfo').catch(function () { return ''; });
    last = await confirmYearAfterAttempt('/changeUserInfo', targetYear, acct);
    return { originalYear: before.currentYear, currentYear: last.ctx.currentYear, confirmed: last.confirmed, weakMatched: last.weakMatched, source: last.ctx.source };
  }

  const TARGETS = [
    { code: '101', name: '资产负债表', hints: ['资产负债'] },
    { code: '102', name: '收入费用表', hints: ['收入费用'] },
    { code: '199', name: '经费支出明细表', hints: ['经费支出明细', '支出明细'] }
  ];

  let yearState = null;
  let originalAcctSetId = '';
  try {
    // ===== 自动切到本机配置的学校账套（多账套时），再切年度 =====
    const acct = await ensureTargetAcctSet();
    originalAcctSetId = acct.originalId || '';
    if (acct.ok === false) return { ok: false, error: acct.error || '自动切换账套失败', logs: logs };

    // ===== 自动切到目标年度（经费年报所属年，一般上年） =====
    yearState = await switchYearIfNeeded(CFG.year, acct);
    if (!yearState.confirmed) {
      log('年度没有得到强确认：currentYear=' + (yearState.currentYear || '-') + '；source=' + (yearState.source || '-') + '。继续读取报表清单，后续会结合报表数据年度判断。', 'warn');
    }

    // ===== ① 三张财务报表 =====
    function firstValue(row, keys) {
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        if (row && row[key] != null && row[key] !== '') return row[key];
      }
      return null;
    }
    function compactText(value) {
      return String(value == null ? '' : value).replace(/\\s+/g, '').trim();
    }
    function rowName(row) {
      return [
        firstValue(row, ['module_name', 'moduleName', 'moduel_name', 'moduelName', 'report_name', 'reportName', 'reportTitle']),
        firstValue(row, ['name', 'text', 'label', 'title', 'caption', 'model_name', 'modelName', 'report_model_name', 'reportModelName'])
      ].filter(function (v) { return v != null && v !== ''; }).join(' ');
    }
    function codeTokens(value) {
      var matches = String(value == null ? '' : value).match(/\\d+/g) || [];
      return matches.map(function (x) {
        var trimmed = x.replace(/^0+/, '');
        return trimmed || '0';
      });
    }
    function rowCodes(row) {
      var keys = [
        'code', 'report_code', 'reportCode', 'module_code', 'moduleCode', 'moduel_code', 'moduelCode',
        'model_code', 'modelCode', 'report_model_code', 'reportModelCode', 'module_no', 'moduleNo',
        'report_no', 'reportNo'
      ];
      var out = [];
      for (var i = 0; i < keys.length; i++) out = out.concat(codeTokens(row && row[keys[i]]));
      return out;
    }
    function matchesTarget(row, target) {
      var codes = rowCodes(row);
      if (codes.indexOf(target.code) >= 0) return true;
      var name = compactText(rowName(row));
      return target.hints.some(function (hint) { return name.indexOf(hint) >= 0; });
    }
    function reportIds(row) {
      return {
        moduleId: firstValue(row, ['moduel_id', 'moduelId', 'moduelID', 'module_id', 'moduleId', 'moduleID', 'moduleid', 'report_model_id', 'reportModelID', 'reportModelId', 'model_id', 'modelId', 'modelID', 'modelid']),
        reportId: firstValue(row, ['report_id', 'reportId', 'reportID', 'reportid', 'id'])
      };
    }
    function looksLikeReportRow(row) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
      var ids = reportIds(row);
      return ids.moduleId != null || ids.reportId != null || rowName(row) || rowCodes(row).length > 0;
    }
    function collectRows(value, depth) {
      if (value == null || depth > 5) return [];
      if (Array.isArray(value)) {
        var arr = [];
        for (var i = 0; i < value.length; i++) arr = arr.concat(collectRows(value[i], depth + 1));
        return arr;
      }
      if (typeof value !== 'object') return [];
      if (looksLikeReportRow(value)) {
        var nested = [value];
        nested = nested.concat(collectRows(value.children, depth + 1));
        nested = nested.concat(collectRows(value.childList, depth + 1));
        nested = nested.concat(collectRows(value.nodes, depth + 1));
        return nested;
      }
      var keys = ['data', 'rows', 'records', 'list', 'items', 'result', 'children'];
      var out = [];
      for (var k = 0; k < keys.length; k++) out = out.concat(collectRows(value[keys[k]], depth + 1));
      return out;
    }
    function rowSummary(row) {
      var ids = reportIds(row);
      var codes = rowCodes(row);
      var code = codes.length ? codes[0] : '';
      var name = rowName(row) || JSON.stringify(row).slice(0, 80);
      return [code, name, ids.moduleId != null ? 'module=' + ids.moduleId : '', ids.reportId != null ? 'report=' + ids.reportId : '']
        .filter(function (x) { return x; }).join(' ');
    }
    function listSummary(rows) {
      if (!rows || !rows.length) return '空清单';
      return rows.slice(0, 8).map(rowSummary).join('；');
    }
    function periodLabel(period) {
      if (String(period) === '13') return '调整期';
      if (String(period) === '12') return '12月';
      if (String(period) === '0') return '全部期间';
      if (period === '') return '默认期间';
      return String(period) + '期';
    }
    function logPageSnapshot() {
      try {
        const frames = [];
        const visit = function (win, depth, name) {
          if (!win || depth > 2 || frames.length >= 12) return;
          let href = '', title = '', len = 0;
          try { href = win.location ? String(win.location.href || '') : ''; } catch (e) { href = '(跨域不可读)'; }
          try { title = win.document ? String(win.document.title || '') : ''; } catch (e2) { title = '(跨域不可读)'; }
          try { len = win.frames ? win.frames.length : 0; } catch (e3) { len = 0; }
          frames.push(name + ': title=' + clip(title, 40) + ' href=' + clip(href, 120) + ' frames=' + len);
          for (let i = 0; i < len; i++) {
            try { visit(win.frames[i], depth + 1, name + '.' + i); } catch (e4) {}
          }
        };
        visit(window, 0, 'window');
        log('页面frame快照：' + frames.join(' || '));
      } catch (e) {
        log('页面frame快照失败：' + (e && e.message || e), 'warn');
      }
      try {
        if (typeof document === 'undefined') return;
        const nodes = Array.prototype.slice.call(document.querySelectorAll('[moduleUrl],[moduleurl],[text],a,li,span')).filter(function (el) {
          const text = String((el.getAttribute && (el.getAttribute('text') || el.getAttribute('title') || el.getAttribute('moduleUrl') || el.getAttribute('moduleurl'))) || el.textContent || '');
          return /报表|report|资产负债|收入费用|经费支出/i.test(text);
        }).slice(0, 12).map(function (el) {
          const text = String((el.getAttribute && (el.getAttribute('text') || el.getAttribute('title'))) || el.textContent || '').replace(/\\s+/g, ' ').trim();
          const url = el.getAttribute ? (el.getAttribute('moduleUrl') || el.getAttribute('moduleurl') || el.getAttribute('href') || '') : '';
          return clip(text, 50) + (url ? ' -> ' + clip(url, 100) : '');
        });
        log('页面报表菜单线索：' + (nodes.length ? nodes.join('；') : '(未找到)'));
      } catch (e2) {
        log('页面报表菜单线索读取失败：' + (e2 && e2.message || e2), 'warn');
      }
    }
    async function preheatReportContext(reason) {
      if (reason) log(reason + '，预热报表子系统…');
      const pages = [
        '/gld-web/gl/html/reportQuery/reportQueryNoModelData.html',
        '/gld-web/reportData/html/reportQuery/reportQueryNoModelData.html'
      ];
      for (let i = 0; i < pages.length; i++) {
        try {
          await requestText('预热报表页面 ' + pages[i], pages[i] + reportSuffix + '&_=' + Date.now(), {
            credentials: 'include',
            cache: 'no-store'
          }).catch(function () { return ''; });
        } catch (e) {}
      }
      try {
        await postForm(REPORT_BASE + '/getReportListForQueryNoModelData' + reportSuffix, 'reportModelID=0&period=13', '预热报表清单 period=13');
      } catch (e2) {}
      await sleep(900);
    }
    async function getList(period, reportModelID) {
      const model = reportModelID == null ? '0' : String(reportModelID);
      const raw = await postForm(REPORT_BASE + '/getReportListForQueryNoModelData' + reportSuffix, 'reportModelID=' + encodeURIComponent(model) + '&period=' + encodeURIComponent(period), '读取报表清单 model=' + model + ' period=' + (period === '' ? '(空)' : period));
      let j = null; try { j = JSON.parse(raw); } catch (e) { log(periodLabel(period) + '清单JSON解析失败：' + (e && e.message || e), 'warn'); }
      if (j && j.status_code && String(j.status_code) !== '0000') log(periodLabel(period) + '清单接口返回：' + (j.reason || j.message || j.status_code), 'warn');
      log(periodLabel(period) + '清单JSON形状(model=' + model + ')：root=' + shapeOf(j) + '；data=' + shapeOf(j && j.data));
      const rows = collectRows(j && j.data != null ? j.data : j, 0);
      log(periodLabel(period) + '报表清单(model=' + model + ') ' + rows.length + ' 条' + (rows.length ? '；摘要=' + listSummary(rows) : ''));
      if (!rows.length && raw) log(periodLabel(period) + '清单返回为空：' + raw.slice(0, 160), 'warn');
      return rows;
    }
    function pickOne(target, periodItems) {
      for (var i = 0; i < periodItems.length; i++) {
        var item = periodItems[i];
        var matches = item.rows.filter(function (row) { return matchesTarget(row, target); });
        for (var j = 0; j < matches.length; j++) {
          var row = matches[j];
          var ids = reportIds(row);
          if (ids.moduleId != null && ids.reportId != null) {
            return {
              code: target.code,
              name: target.name,
              moduel_id: ids.moduleId,
              report_id: ids.reportId,
              period: item.period,
              periodLabel: periodLabel(item.period)
            };
          }
          log('匹配到' + target.name + '但缺少报表ID：' + rowSummary(row), 'warn');
        }
      }
      return null;
    }
    log('读取报表清单（调整期优先）…');
    logPageSnapshot();
    await preheatReportContext('读取报表前');
    let list13 = await getList(13);
    let list12 = await getList(12);
    if (!list13.length && !list12.length) {
      log('调整期/12月报表清单均为空，重新预热后再试一次', 'warn');
      await preheatReportContext('报表清单为空');
      list13 = await getList(13);
      list12 = await getList(12);
    }
    const periodItems = [
      { period: 13, rows: list13 },
      { period: 12, rows: list12 }
    ];
    const picks = [];
    for (const target of TARGETS) {
      const pick = pickOne(target, periodItems);
      if (pick) picks.push(pick);
    }
    if (picks.length < TARGETS.length) {
      log('调整期/12月未取齐，尝试读取门户全部期间清单…', 'warn');
      periodItems.push({ period: 0, rows: await getList(0) });
      log('跳过 period=(空) 探测：该接口要求 period 为 int，空值会触发门户 MethodArgumentTypeMismatchException', 'warn');
      picks.length = 0;
      for (const target of TARGETS) {
        const pick = pickOne(target, periodItems);
        if (pick) picks.push(pick);
        else { log('全部期间仍未找到报表：' + target.code + ' ' + target.name, 'warn'); }
      }
    }
    if (picks.length < TARGETS.length) {
      log('继续诊断 reportModelID 参数：分别用 101/102/199 探测 13/12/0 期清单…', 'warn');
      for (const target of TARGETS) {
        for (const period of [13, 12, 0]) {
          const rows = await getList(period, target.code);
          if (rows.length) periodItems.push({ period: period, rows: rows });
        }
      }
      picks.length = 0;
      for (const target of TARGETS) {
        const pick = pickOne(target, periodItems);
        if (pick) picks.push(pick);
        else { log('未找到报表：' + target.code + ' ' + target.name, 'warn'); }
      }
    }
    if (!picks.length) {
      const allRows = periodItems.reduce(function (acc, item) { return acc.concat(item.rows); }, []);
      const yearNote = yearState && !yearState.confirmed ? ('年度切换未强确认（当前=' + (yearState.currentYear || '-') + '；来源=' + (yearState.source || '-') + '）；') : '';
      return { ok: false, error: yearNote + '未取到任何财务报表，请确认已在门户生成报表。门户清单摘要：' + listSummary(allRows), logs: logs };
    }
    picks.forEach((p) => log('· ' + p.name + '（' + p.periodLabel + '）'));

    log('拉取报表数据…');
    const modRaw = await postJson(REPORT_BASE + '/getModuleAndReportData' + reportSuffix,
      { type: 2, moduel_id: picks.map((p) => p.moduel_id), report_id: picks.map((p) => p.report_id) }, '拉取报表数据 getModuleAndReportData');
    let modJson = null; try { modJson = JSON.parse(modRaw); } catch (e) { log('getModuleAndReportData JSON解析失败：' + (e && e.message || e), 'warn'); }
    log('getModuleAndReportData JSON形状：root=' + shapeOf(modJson) + '；data=' + shapeOf(modJson && modJson.data));
    const reports = (modJson && modJson.data) || [];
    if (!reports.length) { return { ok: false, error: 'getModuleAndReportData 返回为空', logs: logs }; }
    log('已获取 ' + reports.length + ' 张报表数据', 'success');

    function parseMaybeJson(value) {
      if (value == null) return null;
      if (typeof value === 'string') {
        try { return JSON.parse(value); } catch (e) { return null; }
      }
      return value;
    }
    function collectReportText(entry) {
      const out = [];
      const push = function (value) {
        if (value == null) return;
        const text = String(value).trim();
        if (text) out.push(text);
      };
      push(entry && entry.module_name);
      const reportData = parseMaybeJson(entry && entry.report_data) || [];
      if (Array.isArray(reportData)) {
        for (const item of reportData) push(item && item.data_value);
      }
      const model = parseMaybeJson(entry && entry.modelData);
      const sheets = model && model.sheets ? model.sheets : {};
      for (const sheetKey of Object.keys(sheets)) {
        push(sheetKey);
        const dataTable = sheets[sheetKey] && sheets[sheetKey].data && sheets[sheetKey].data.dataTable ? sheets[sheetKey].data.dataTable : {};
        for (const rKey of Object.keys(dataTable)) {
          const row = dataTable[rKey] || {};
          for (const cKey of Object.keys(row)) push(row[cKey] && row[cKey].value);
        }
      }
      return out;
    }
    function inferReportYear(reports) {
      const counts = {};
      const samples = {};
      for (const report of reports || []) {
        const texts = collectReportText(report);
        for (const text of texts) {
          const re = /(20\\d{2})\\s*(?:年|[-\\/.])\\s*(?:0?[1-9]|1[0-2])?/g;
          let m = null;
          while ((m = re.exec(text))) {
            const y = Number(m[1]);
            if (Number.isFinite(y)) {
              counts[y] = (counts[y] || 0) + 1;
              if (!samples[y]) samples[y] = text;
            }
          }
        }
      }
      const years = Object.keys(counts).map(function (y) { return Number(y); }).sort(function (a, b) { return counts[b] - counts[a]; });
      if (years.length) log('报表文本年度线索：' + years.map(function (y) { return y + '(' + counts[y] + '，如：' + clip(samples[y], 60) + ')'; }).join('；'));
      return years.length ? years[0] : null;
    }
    function applyTargetAcctToBalanceBody(body, year, acct) {
      const bc = body.bookCondition || (body.bookCondition = {});
      const sess = bc.session || (bc.session = {});
      const set = (acct && acct.targetSet) || {};
      const targetId = (acct && acct.targetId) || sess.acctSetId || bc.setID || '';
      const targetName = (acct && acct.targetName) || accountName(set) || sess.acctSetName || sess.agency_name || sess.bookset_name || '';
      const targetCode = set.agency_code || '';
      const fullCode = set.code || (targetCode ? String(sess.admDivCode || '') + String(targetCode) : sess.acctSetICode);
      if (targetId) {
        const numericId = Number(targetId);
        sess.acctSetId = Number.isFinite(numericId) ? numericId : targetId;
        bc.setID = Number.isFinite(numericId) ? numericId : targetId;
      }
      if (set.model_set_id != null) sess.model_set_id = set.model_set_id;
      if (set.tenant_id != null) sess.tenantId = set.tenant_id;
      if (targetCode) sess.agency_code = targetCode;
      if (fullCode) sess.acctSetICode = fullCode;
      if (targetName) {
        sess.acctSetName = targetName;
        sess.agency_name = targetName;
        sess.bookset_name = targetName;
        sess.acctSetIName = targetName;
      }
      sess.busiYear = year;
      log('余额表请求账套：acctSetId=' + (sess.acctSetId || '-') + '；agency=' + (sess.agency_code || '-') + '；name=' + (sess.agency_name || sess.bookset_name || '-'));
    }

    // 从 report_data 里取单位名（row2/col1）和实际年度（报表接口不带年度参数，取自门户当前账套数据）
    let unitName = '';
    let dataYear = CFG.year;
    try {
      const rd0 = reports[0].report_data;
      const rd = typeof rd0 === 'string' ? JSON.parse(rd0) : rd0;
      const uc = (rd || []).find((it) => Number(it.row_no) === 2 && Number(it.col_no) === 1);
      if (uc) unitName = String(uc.data_value || '').trim();
      const yc = (rd || []).find((it) => it.year != null);
      if (yc && Number(yc.year)) dataYear = Number(yc.year);
    } catch (e) {}
    const inferredYear = inferReportYear(reports);
    if (inferredYear) dataYear = inferredYear;
    log('单位：' + (unitName || '(未识别)') + '，数据年度：' + dataYear);
    if (Number(dataYear) !== Number(CFG.year)) {
      const msg = '实际报表日期年度为 ' + dataYear + '，目标导出年度为 ' + CFG.year + '。已取消保存，避免把错误年度报表写入经费年报源文件；请在门户内确认年度已切到 ' + CFG.year + ' 年后重试。';
      log(msg, 'error');
      return { ok: false, error: msg, logs: logs };
    }

    // ===== ② 科目余额表 =====
    let balanceBase64 = null;
    if (CFG.balanceTemplate) {
      try {
        log('生成科目余额表（账簿导出）…');
        const uuid = (crypto && crypto.randomUUID) ? crypto.randomUUID()
          : ('xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16); }));
        const body = JSON.parse(JSON.stringify(CFG.balanceTemplate));
        const Y = dataYear; // 与报表年度一致
        const bc = body.bookCondition || (body.bookCondition = {});
        bc.year = Y; bc.strYear = String(Y);
        bc.startDate = Y + '-01-01'; bc.endDate = Y + '-12-31';
        bc.startMonth = 1; bc.endMonth = 13; // 含调整期
        applyTargetAcctToBalanceBody(body, Y, acct);
        body.uuid = uuid;

        const createRaw = await postJson('/gld-data-batch-server/BookView/creatNodeFile' + bookSuffix, body, '生成科目余额表 creatNodeFile');
        let createJson = null; try { createJson = JSON.parse(createRaw); } catch (e) {}
        if (!createJson || createJson.status_code !== '0000') { throw new Error('creatNodeFile 失败：' + (createJson && createJson.reason || createRaw).toString().slice(0, 120)); }

        // 轮询进度到 100
        let done = false;
        for (let i = 0; i < 60; i++) {
          const progRaw = await postForm('/gld-data-server/bookPrintingCotroller/getProgressModel' + bookSuffix, 'uuid=' + uuid, '查询科目余额表进度 ' + (i + 1));
          let pj = null; try { pj = JSON.parse(progRaw); } catch (e) {}
          if (pj && String(pj.data) === '100') { done = true; break; }
          await sleep(500);
        }
        if (!done) throw new Error('科目余额表生成超时（getProgressModel 未到 100）');

        const fileResp = await fetch('/gld-data-server/bookPrintingCotroller/getPdfFile?uuid=' + uuid, { method: 'GET', credentials: 'include' });
        const buf = await fileResp.arrayBuffer();
        log('下载科目余额表 getPdfFile：HTTP ' + fileResp.status + ' ok=' + fileResp.ok + ' bytes=' + (buf ? buf.byteLength : 0));
        if (!buf || buf.byteLength < 128) throw new Error('科目余额表下载为空（' + (buf ? buf.byteLength : 0) + ' 字节）');
        // arraybuffer → base64（分块，避免大文件爆栈）
        const bytes = new Uint8Array(buf); let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) { binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); }
        balanceBase64 = btoa(binary);
        log('科目余额表已生成（' + buf.byteLength + ' 字节）', 'success');
      } catch (e) {
        log('科目余额表失败：' + (e && e.message || e), 'error');
      }
    } else {
      log('未提供余额表请求模板，跳过科目余额表', 'warn');
    }

    return { ok: true, unitName: unitName, year: dataYear, reports: reports, balanceBase64: balanceBase64, logs: logs };
  } catch (e) {
    return { ok: false, error: (e && (e.stack || e.message)) || String(e), logs: logs };
  } finally {
    // 不再自动还原年度：实测 /new-sso/changeYear 还原会把 acctSetId 置 0。
    // 这里只在会话有效时恢复原账套，避免影响用户后续操作。
    try {
      if (originalAcctSetId) {
        const cur = await readSession();
        if (cur && cur.userId && cur.acctSetId && cur.acctSetId !== originalAcctSetId) {
          log('恢复原账套：' + cur.acctSetId + ' → ' + originalAcctSetId);
          await fetch('/new-framework-engin2/changeAcctSet?userId=' + encodeURIComponent(cur.userId) + '&acctSetId=' + encodeURIComponent(originalAcctSetId) + '&time=' + Date.now(), { credentials: 'include' }).then((r) => r.text()).catch(() => {});
        }
      }
    } catch (e2) {}
  }
})();
`
}
