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
  const log = (message, type) => { logs.push({ message: String(message), type: type || 'log' }); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const reportSuffix = '?menuid=' + CFG.reportMenuid + '&menu_parameter=' + CFG.reportMenuParam;
  const bookSuffix = '?menuid=' + CFG.bookMenuid + '&menu_parameter=' + CFG.bookMenuParam;
  const REPORT_BASE = '/gld-data-server/reportData';

  const postForm = (u, b) => fetch(u, { method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: b }).then((r) => r.text());
  const postJson = (u, o) => fetch(u, { method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) }).then((r) => r.text());

  // 账套（学校）切换：复用凭证推送 pushVoucherScript 的成熟范式——多账套才按系统设置单位匹配并切，
  // 单账套沿用当前会话。接口：userSession/user(当前+userId) / userAcctSets(列表) / changeAcctSet(切换)。
  const getJson = async (u) => { try { return JSON.parse(await fetch(u, { credentials: 'include' }).then((r) => r.text())); } catch (e) { return null; } };
  async function readSession() {
    const j = await getJson('/new-framework-engin2/userSession/user?time=' + Date.now());
    const d = j && String(j.status_code) === '0000' ? j.data : null;
    if (!d) return null;
    return { userId: d.userId != null ? String(d.userId) : '', acctSetId: d.acctSetId != null ? String(d.acctSetId) : '', acctSetName: String(d.acctSetName || '') };
  }
  function matchesUnit(set) {
    const code = String(set.agency_code || set.code || '').trim();
    const name = String(set.text || set.agency_name || '').trim();
    const uc = CFG.unit.unitImportCode, un = CFG.unit.unitFullName;
    if (uc && (code === uc || String(set.code || '') === uc || code.replace(/^0+/, '') === uc.replace(/^0+/, ''))) return true;
    if (un && (name === un || name.indexOf(un) >= 0 || un.indexOf(name) >= 0)) return true;
    return false;
  }
  // 返回 { originalId } 供还原；失败/单账套时静默沿用当前。
  async function ensureTargetAcctSet() {
    const listJson = await getJson('/new-framework-engin2/userAcctSets?time=' + Date.now());
    const sets = listJson && Array.isArray(listJson.data) ? listJson.data : [];
    const sess = await readSession();
    const originalId = sess ? sess.acctSetId : '';
    if (sets.length <= 1) return { originalId: originalId };
    if (!CFG.unit.unitImportCode && !CFG.unit.unitFullName) { log('账号有多个账套但系统设置单位为空，按当前账套继续', 'warn'); return { originalId: originalId }; }
    const target = sets.find(matchesUnit);
    if (!target) { log('账套列表未匹配到本单位，按当前账套继续', 'warn'); return { originalId: originalId }; }
    const targetId = String(target.id);
    if (!sess || !sess.userId) { log('读取会话失败，无法切账套，按当前继续', 'warn'); return { originalId: originalId }; }
    if (sess.acctSetId === targetId) return { originalId: originalId };
    log('切换账套 ' + (sess.acctSetName || sess.acctSetId) + ' → ' + (target.text || target.agency_name) + ' …');
    await fetch('/new-framework-engin2/changeAcctSet?userId=' + encodeURIComponent(sess.userId) + '&acctSetId=' + encodeURIComponent(targetId) + '&time=' + Date.now(), { credentials: 'include' }).then((r) => r.text()).catch(() => '');
    let ok = false;
    for (let k = 0; k < 10; k++) { await sleep(600); const v = await readSession(); if (v && v.acctSetId === targetId) { ok = true; break; } }
    if (!ok) log('切账套后回读未确认，继续尝试导出', 'warn'); else log('已切到目标校账套', 'success');
    return { originalId: originalId };
  }

  // 年度切换：GET /new-sso/changeYear/<year>；当前默认年从 v1/year/years 的 isdefault=1 读。
  const changeYear = (y) => fetch('/new-sso/changeYear/' + y, { credentials: 'include' }).then((r) => r.text()).catch(() => '');
  async function currentDefaultYear() {
    try {
      const raw = await fetch('/new-framework-engin2/v1/year/years?time=' + Date.now(), { credentials: 'include' }).then((r) => r.text());
      const j = JSON.parse(raw);
      const d = (j.data || []).find((x) => Number(x.isdefault) === 1);
      return d ? Number(d.year) : null;
    } catch (e) { return null; }
  }

  const TARGETS = { '101': '资产负债表', '102': '收入费用表', '199': '经费支出明细表' };

  let originalYear = null;
  let originalAcctSetId = '';
  try {
    // ===== 自动切到本机配置的学校账套（多账套时），再切年度 =====
    const acct = await ensureTargetAcctSet();
    originalAcctSetId = acct.originalId || '';

    // ===== 自动切到目标年度（经费年报所属年，一般上年） =====
    originalYear = await currentDefaultYear();
    if (originalYear && Number(originalYear) !== Number(CFG.year)) {
      log('切换年度 ' + originalYear + ' → ' + CFG.year + ' …');
      await changeYear(CFG.year);
      await sleep(1200);
      const nowY = await currentDefaultYear();
      if (Number(nowY) !== Number(CFG.year)) { log('年度切换后当前默认年=' + nowY + '，可能未生效（请在门户内确认已切到' + CFG.year + '年）', 'warn'); }
      else { log('已切到 ' + CFG.year + ' 年', 'success'); }
    } else if (originalYear) {
      log('门户当前已是 ' + CFG.year + ' 年');
    }

    // ===== ① 三张财务报表 =====
    async function getList(period) {
      const raw = await postForm(REPORT_BASE + '/getReportListForQueryNoModelData' + reportSuffix, 'reportModelID=0&period=' + period);
      let j = null; try { j = JSON.parse(raw); } catch (e) {}
      return (j && j.data) || [];
    }
    log('读取报表清单（调整期优先）…');
    const list13 = await getList(13);
    const list12 = await getList(12);
    const picks = [];
    for (const code of Object.keys(TARGETS)) {
      let row = list13.find((x) => String(x.code) === code); let period = 13;
      if (!row) { row = list12.find((x) => String(x.code) === code); period = 12; }
      if (row) { picks.push({ code: code, name: TARGETS[code], moduel_id: row.moduel_id, report_id: row.report_id, period: period }); }
      else { log('未找到报表：' + code + ' ' + TARGETS[code], 'warn'); }
    }
    if (!picks.length) { return { ok: false, error: '未取到任何财务报表，请确认已在门户生成报表', logs: logs }; }
    picks.forEach((p) => log('· ' + p.name + '（' + (p.period === 13 ? '调整期' : '12月') + '）'));

    log('拉取报表数据…');
    const modRaw = await postJson(REPORT_BASE + '/getModuleAndReportData' + reportSuffix,
      { type: 2, moduel_id: picks.map((p) => p.moduel_id), report_id: picks.map((p) => p.report_id) });
    let modJson = null; try { modJson = JSON.parse(modRaw); } catch (e) {}
    const reports = (modJson && modJson.data) || [];
    if (!reports.length) { return { ok: false, error: 'getModuleAndReportData 返回为空', logs: logs }; }
    log('已获取 ' + reports.length + ' 张报表数据', 'success');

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
    log('单位：' + (unitName || '(未识别)') + '，数据年度：' + dataYear);
    if (Number(dataYear) !== Number(CFG.year)) {
      log('⚠ 实际数据年度(' + dataYear + ')与目标(' + CFG.year + ')不一致：年度切换可能未在数据接口生效，请在门户内手动切到' + CFG.year + '年后重试', 'warn');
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
        if (bc.session) { bc.session.busiYear = Y; }
        body.uuid = uuid;

        const createRaw = await postJson('/gld-data-batch-server/BookView/creatNodeFile' + bookSuffix, body);
        let createJson = null; try { createJson = JSON.parse(createRaw); } catch (e) {}
        if (!createJson || createJson.status_code !== '0000') { throw new Error('creatNodeFile 失败：' + (createJson && createJson.reason || createRaw).toString().slice(0, 120)); }

        // 轮询进度到 100
        let done = false;
        for (let i = 0; i < 60; i++) {
          const progRaw = await postForm('/gld-data-server/bookPrintingCotroller/getProgressModel' + bookSuffix, 'uuid=' + uuid);
          let pj = null; try { pj = JSON.parse(progRaw); } catch (e) {}
          if (pj && String(pj.data) === '100') { done = true; break; }
          await sleep(500);
        }
        if (!done) throw new Error('科目余额表生成超时（getProgressModel 未到 100）');

        const fileResp = await fetch('/gld-data-server/bookPrintingCotroller/getPdfFile?uuid=' + uuid, { method: 'GET', credentials: 'include' });
        const buf = await fileResp.arrayBuffer();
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
    // 还原门户年度 + 账套，避免影响用户后续操作
    try {
      if (originalYear && Number(originalYear) !== Number(CFG.year)) { await changeYear(originalYear); await sleep(600); }
      if (originalAcctSetId) {
        const cur = await readSession();
        if (cur && cur.userId && cur.acctSetId && cur.acctSetId !== originalAcctSetId) {
          await fetch('/new-framework-engin2/changeAcctSet?userId=' + encodeURIComponent(cur.userId) + '&acctSetId=' + encodeURIComponent(originalAcctSetId) + '&time=' + Date.now(), { credentials: 'include' }).then((r) => r.text()).catch(() => {});
        }
      }
    } catch (e2) {}
  }
})();
`
}
