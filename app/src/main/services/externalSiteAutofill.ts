// 通用启发式登录框自动填充脚本（在外部站点 webview 内执行，由主进程注入）。
// 原则：只填不点——填编码/账号/密码，登录按钮、验证码/短信/滑块一律留给用户。
// 只在字段为空时填写，避免覆盖用户正在输入的内容；用原生 setter + input/change 事件，
// 适配 Vue/React 等受控组件。政务站点多为 SPA，登录框可能延迟渲染，故内置最长约 6 秒轮询。
//
// 两种站点：
//   - 公积金（无编码）：账号 = 密码框前最近的文本框，只填账号 + 密码。
//   - 人社（有编码）：单位登录三项——编码（统一社会信用代码/单位编号/机构编号）+ 账号（证件号码/
//     移动电话）+ 密码。优先按 placeholder 认字段，认不到再按“密码框前两个文本框”位置回退。
//     用户需先切到「单位登录 → 账号密码」页签，登录框渲染出来后即被填入。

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
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, val); else el.value = val;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const visibleInputs = () => Array.prototype.slice.call(document.querySelectorAll('input'))
    .filter((el) => el.offsetParent !== null && !el.disabled && !el.readOnly);
  const hint = (el) => ((el.placeholder || '') + ' ' + (el.name || '') + ' ' + (el.id || '')).toLowerCase();
  const findByHint = (list, re) => { for (const el of list) { if (re.test(hint(el))) return el; } return null; };
  const isTexty = (el) => { const t = (el.type || 'text').toLowerCase(); return t === 'text' || t === 'tel' || t === 'email' || t === ''; };
  const tryFill = () => {
    if (done) return true;
    const pw = document.querySelector('input[type="password"]');
    if (!pw) return false;
    if (pw.value) { done = true; return true; }
    const inputs = visibleInputs();
    if (CODE) {
      // 人社三字段：先按 placeholder 认，认不到再按位置回退。
      let codeEl = findByHint(inputs, /统一社会信用代码|单位编号|机构编号|单位编码/);
      let userEl = findByHint(inputs, /证件号码|移动电话|手机号|身份证/);
      if (!codeEl || !userEl) {
        const before = inputs.slice(0, inputs.indexOf(pw)).filter(isTexty);
        if (!userEl) userEl = before[before.length - 1] || null;
        if (!codeEl) codeEl = before[before.length - 2] || null;
      }
      setVal(codeEl, CODE);
      setVal(userEl, USERNAME);
      setVal(pw, PASSWORD);
      done = true;
      return true;
    }
    // 通用两字段：账号 = 密码框前最近的文本框。
    const idx = inputs.indexOf(pw);
    let user = null;
    for (let i = idx - 1; i >= 0; i--) { if (isTexty(inputs[i])) { user = inputs[i]; break; } }
    setVal(user, USERNAME);
    setVal(pw, PASSWORD);
    done = true;
    return true;
  };
  if (tryFill()) return 'filled';
  let n = 0;
  const timer = setInterval(() => { n += 1; if (tryFill() || n > 20) clearInterval(timer); }, 300);
  return 'pending';
})()`
}
