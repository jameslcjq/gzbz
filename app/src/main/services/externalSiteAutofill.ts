// 通用启发式登录框自动填充脚本（在外部站点 webview 内执行，由主进程注入）。
// 原则：只填不点——填账号/密码，登录按钮、验证码/短信/滑块一律留给用户。
// 只在字段为空时填写，避免覆盖用户正在输入的内容；用原生 setter + input/change 事件，
// 适配 Vue/React 等受控组件。政务站点多为 SPA，登录框可能延迟渲染，故内置最长约 6 秒轮询。

export function buildExternalSiteAutofillScript(username: string, password: string): string {
  const userJson = JSON.stringify(username ?? '')
  const passJson = JSON.stringify(password ?? '')
  return `(() => {
  const USERNAME = ${userJson};
  const PASSWORD = ${passJson};
  let done = false;
  const setVal = (el, val) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, val); else el.value = val;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const tryFill = () => {
    if (done) return true;
    const pw = document.querySelector('input[type="password"]');
    if (!pw) return false;
    if (pw.value) { done = true; return true; }
    const inputs = Array.prototype.slice.call(document.querySelectorAll('input'))
      .filter((el) => el.offsetParent !== null && !el.disabled && !el.readOnly);
    const idx = inputs.indexOf(pw);
    let user = null;
    for (let i = idx - 1; i >= 0; i--) {
      const t = (inputs[i].type || 'text').toLowerCase();
      if (t === 'text' || t === 'tel' || t === 'email' || t === '') { user = inputs[i]; break; }
    }
    if (user && USERNAME && !user.value) setVal(user, USERNAME);
    if (PASSWORD) setVal(pw, PASSWORD);
    done = true;
    return true;
  };
  if (tryFill()) return 'filled';
  let n = 0;
  const timer = setInterval(() => { n += 1; if (tryFill() || n > 20) clearInterval(timer); }, 300);
  return 'pending';
})()`
}
