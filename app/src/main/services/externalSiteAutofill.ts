// 通用启发式登录框自动填充脚本（在外部站点 webview 内执行，由主进程注入到顶层）。
// 原则：只填不点——填编码/账号/密码，登录按钮、验证码/短信/滑块一律留给用户。
// 只在字段“可见且为空”时写入，避免覆盖用户输入、避免误填隐藏的其它页签表单；
// 用元素所在 realm 的原生 setter + input/change 事件，适配 Vue/React/AntD 等受控组件。
//
// 站点实测（2026-07 采集真实 DOM）：
//   - 人社 rs.jshrss（AntD SPA，无 name/id）：个人登录与单位登录两套表单同时存在于顶层文档，
//     靠“可见性”区分当前页签。单位登录三项：编码 placeholder=统一社会信用代码/单位编号/机构编号、
//     账号 placeholder=证件号码/移动电话、密码。有编码时以“可见的编码框存在”作为单位登录的判定，
//     没编码框（还停在个人登录）就不填、继续等用户切到「单位登录 → 账号密码」。
//   - 公积金 wt.sqzfgjj（登录框在同源 iframe 里）：账号 id=dlyhm、密码 id=dlmm、验证码 id=dxyzm。
//     顶层没有登录框，必须下探同源子 frame 才能填到。
// 政务站点登录框常延迟渲染 / 需用户切页签，故轮询约 120 秒，命中即停。

export function buildExternalSiteAutofillScript(
  username: string,
  password: string,
  code = ''
): string {
  const userJson = JSON.stringify(username ?? '')
  const passJson = JSON.stringify(password ?? '')
  const codeJson = JSON.stringify(code ?? '')
  return `(() => {
  const CODE = ${codeJson};
  const USERNAME = ${userJson};
  const PASSWORD = ${passJson};
  let done = false;
  const setVal = (el, val) => {
    if (!el || !val || el.value) return;
    const win = el.ownerDocument.defaultView || window;
    const proto = el.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, val); else el.value = val;
    el.dispatchEvent(new win.Event('input', { bubbles: true }));
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
  };
  const isTexty = (el) => { const t = (el.type || 'text').toLowerCase(); return t === 'text' || t === 'tel' || t === 'email' || t === ''; };
  const visibleInputs = (doc) => {
    try {
      return Array.prototype.slice.call(doc.querySelectorAll('input')).filter((el) => {
        const r = el.getBoundingClientRect();
        return el.offsetParent !== null && r.width > 0 && r.height > 0 && !el.disabled && !el.readOnly;
      });
    } catch (e) { return []; }
  };
  const hint = (el) => ((el.placeholder || '') + ' ' + (el.name || '') + ' ' + (el.id || '')).toLowerCase();
  const findByHint = (list, re) => { for (const el of list) { if (re.test(hint(el))) return el; } return null; };
  const fillInDoc = (doc) => {
    const inputs = visibleInputs(doc);
    const pw = inputs.find((el) => (el.type || '').toLowerCase() === 'password');
    if (!pw) return false;
    if (pw.value) return true;
    if (CODE) {
      // 单位登录三字段：必须先认到“编码框”才算到了单位登录页，否则不填（避免误填个人登录）。
      const codeEl = findByHint(inputs, /统一社会信用代码|单位编号|机构编号|单位编码/);
      if (!codeEl) return false;
      let userEl = findByHint(inputs, /证件号码|移动电话|手机号|身份证/);
      if (!userEl) {
        const before = inputs.slice(0, inputs.indexOf(pw)).filter(isTexty);
        userEl = before[before.length - 1] || null;
      }
      setVal(codeEl, CODE);
      setVal(userEl, USERNAME);
      setVal(pw, PASSWORD);
      return true;
    }
    // 通用两字段：账号 = 密码框前最近的可见文本框（公积金即 dlyhm，验证码在密码之后不误填）。
    let user = null;
    for (let i = inputs.indexOf(pw) - 1; i >= 0; i--) { if (isTexty(inputs[i])) { user = inputs[i]; break; } }
    setVal(user, USERNAME);
    setVal(pw, PASSWORD);
    return true;
  };
  // 顶层文档 + 所有可访问的同源子 frame（每轮重取，兼容延迟挂载的登录 iframe）。
  const docs = () => {
    const list = [document];
    for (let i = 0; i < window.frames.length; i++) {
      try { const d = window.frames[i].document; if (d) list.push(d); } catch (e) {}
    }
    return list;
  };
  const tryFill = () => {
    if (done) return true;
    for (const d of docs()) { if (fillInDoc(d)) { done = true; return true; } }
    return false;
  };
  if (tryFill()) return 'filled';
  let n = 0;
  const timer = setInterval(() => { n += 1; if (tryFill() || n > 240) clearInterval(timer); }, 500);
  return 'pending';
})()`
}
