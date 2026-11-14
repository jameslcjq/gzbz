(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const form = $('submission-form'), field = name => form.elements.namedItem(name)
  let context, school, offset = 0, busy = false, requestId = crypto.randomUUID(), requestData = ''
  const labels = { professional:'专技',management:'管理',worker:'工勤',submitted:'待财务核对',returned:'已退回',approved:'已通过，待桌面采纳',admin:'学校管理员',hr:'人事填报',finance:'财务核对',hr_finance:'人事兼财务',none:'已撤销权限' }
  const msg = text => { $('message').textContent = text }
  const el = (tag, text) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; return e }
  async function api(path, body) {
    const response = await fetch(`api/hr/${path}`, { credentials:'same-origin', cache:'no-store', headers: body ? { 'Content-Type':'application/json','X-HR-Request':'1' } : {}, method:body?'POST':'GET', body:body?JSON.stringify(body):undefined })
    const result = await response.json()
    if (!response.ok || !result.success) throw new Error(result.error || '请求失败')
    return result.data
  }
  const scoped = path => `${path}${path.includes('?')?'&':'?'}school_id=${encodeURIComponent(school.id)}`
  const worksheets = window.createHrWorksheetView({api,scoped,action,msg,el})
  const coordination = window.createHrCoordinationView({api,scoped,action,msg,el})
  async function action(fn) {
    if (busy) return
    busy = true; msg('')
    document.querySelectorAll('button,fieldset,#school').forEach(e=>e.disabled=true)
    try { await fn() } catch(e) { msg(e.message) }
    finally { busy=false; document.querySelectorAll('button,fieldset,#school').forEach(e=>e.disabled=false); $('previous').disabled=offset===0 }
  }
  function resetForm() { form.reset(); $('appointment-fields').hidden=false; $('standard-fields').hidden=true; requestId=crypto.randomUUID();requestData='' }
  async function loadContext() {
    try { context=await api('context') } catch(e) { $('login').hidden=false;$('workspace').hidden=true;$('logout').hidden=true;throw e }
    $('login').hidden=true;$('logout').hidden=false;$('change-password').hidden=context.user.can_change_password===false
    if(context.user.must_change_password){$('workspace').hidden=true;$('password-section').hidden=false;$('cancel-password').hidden=true;$('records').replaceChildren();$('accounts').replaceChildren();return}
    $('password-section').hidden=true;$('cancel-password').hidden=false;$('workspace').hidden=false
    $('identity').textContent=`${context.user.display_name || context.user.username} · ${context.user.username}`
    $('school').replaceChildren(...context.schools.map(s=>{const o=el('option',`${s.school_name}（${s.school_code}）`);o.value=s.id;return o}))
    $('empty').hidden=context.schools.length>0
    if($('hr-profile-link'))$('hr-profile-link').hidden=!context.schools.some(s=>s.profileEnabled)
    school=context.schools.find(s=>String(s.id)===new URLSearchParams(location.search).get('school_id'))||context.schools[0];if(school)$('school').value=String(school.id);offset=0;await refresh()
  }
  function display(row) {
    const d=row.data, a=el('article'), title=row.kind==='appointment'?`${d.name_snapshot} · ${labels[d.post_category]}${d.post_level}级`:`${d.version_code} · ${d.version_name}`
    a.append(el('h3',`${title} — ${labels[row.status]}`),el('p',`编号 ${row.id} · 提交 ${row.submitted_name} · ${row.submitted_at}`))
    const details=row.kind==='appointment'?`证件号码：${d.identity_snapshot}\n岗位生效日：${d.effective_date}\n工资执行月：${d.salary_from_period||'未确认'} 至 ${d.salary_to_period||'未确定截止'}`:`单位编码：${d.applicable_scope}\n工资类别：${d.salary_category_code} ${d.salary_category_name}\n适用月份：${d.valid_from_period} 至 ${d.valid_to_period||'未确定截止'}\n${d.rates.map(r=>`${r.level}级 ${(r.amount_cents/100).toFixed(2)}元`).join('；')}`
    a.append(el('pre',`${details}\n依据：${d.basis_document}\n业务确认：${d.confirmed_by} ${d.confirmed_at}\n说明：${d.change_reason||'无'}`))
    if(row.reviewed_name)a.append(el('p',`财务核对：${row.reviewed_name} ${row.reviewed_at} · ${row.review_note}`))
    if(school.canReview&&row.status==='submitted') {
      const label=el('label','核对意见（通过或退回均须填写）'), note=el('textarea');note.maxLength=2000;label.append(note);a.append(label)
      for(const [key,text] of [['approve','核对通过'],['return','退回重填']]){const b=el('button',text);b.onclick=()=>action(async()=>{if(!note.value.trim())throw Error('请填写核对意见');if(!confirm(`${text}：${title}？通过后原申报不能直接修改。`))return;await api(scoped('review'),{id:row.id,revision:row.revision,action:key,note:note.value});await refresh();msg('核对结果已保存。')});a.append(b)}
    }
    if(school.canReview&&row.status==='approved'){const b=el('button','下载桌面采纳文件');b.onclick=()=>action(async()=>{const data=await api(scoped(`export?id=${encodeURIComponent(row.id)}`));const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const link=el('a');link.href=url;link.download=`岗位依据-${school.school_code}-${row.id}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);msg('文件已下载。请在桌面岗位核对页读取文件、核对单位和人员后确认保存；下载不代表已采纳。')});a.append(b)}
    return a
  }
  async function refresh() {
    $('hr-analysis-link').href='hr-analytics.html'+(school?'?school_id='+encodeURIComponent(school.id):'')
    if(school?.profileEnabled&&!school.canManage&&!['hr','finance','hr_finance'].includes(school.role)){location.href='hr-profile.html';return}
    const profileLink=$('hr-profile-link');profileLink.hidden=!school?.profileEnabled
    if(school?.profileEnabled){const profile=await api(scoped('profile/context'));school.basicProfileCount=profile.basicCount;profileLink.textContent=`基本档案（${profile.basicCount}）`;profileLink.href='hr-profile.html?school_id='+encodeURIComponent(school.id)}
    $('hr-statistics').hidden=Boolean(school?.profileCanonical)
    await worksheets.refresh(school?.profileCanonical?null:school)
    await coordination.refresh(school)
    $('records').replaceChildren();$('accounts').replaceChildren();$('submit-section').hidden=!school?.canSubmit;$('accounts-section').hidden=!school?.canManage
    if(!school)return
    if(school.account_setup_issue)msg(`本校默认账号尚未完整建立：${school.account_setup_issue}`)
    const rows=await api(scoped(`submissions?offset=${offset}`));$('records').append(...(rows.length?rows.map(display):[el('p','暂无记录')]))
    $('page').textContent=`第 ${offset/100+1} 页（本页 ${rows.length} 条）`
    if(school.canManage){const accounts=await api(scoped('accounts'));for(const account of accounts){const p=el('p',`${account.display_name} · ${account.username} · ${labels[account.role]}${account.must_change_password?' · 首次登录待改密':''} `);if(account.role==='admin'){$('accounts').append(p);continue}const select=el('select');for(const role of ['hr','finance','hr_finance','none']){const o=el('option',labels[role]);o.value=role;select.append(o)}select.value=account.role;const b=el('button','保存岗位');b.onclick=()=>action(async()=>{await api(scoped('accounts'),{user_id:account.user_id,role:select.value});await refresh();msg('账号岗位已更新。')});p.append(select,b);$('accounts').append(p)}}
  }
  $('login-form').onsubmit=e=>{e.preventDefault();action(async()=>{const f=new FormData(e.target);const r=await fetch('api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(f))});const data=await r.json();if(!data.success)throw Error(data.error);e.target.reset();await loadContext()})}
  $('logout').onclick=()=>action(async()=>{await fetch('api/auth/logout',{method:'POST'});context=null;school=null;resetForm();$('records').replaceChildren();$('accounts').replaceChildren();$('login').hidden=false;$('workspace').hidden=true;$('logout').hidden=true;$('change-password').hidden=true;$('password-section').hidden=true;$('password-form').reset();msg('已退出协作账号。')})
  $('change-password').onclick=()=>{ $('workspace').hidden=true;$('password-section').hidden=false;$('cancel-password').hidden=Boolean(context?.user.must_change_password);$('password-form').reset() }
  $('cancel-password').onclick=()=>{if(!context?.user.must_change_password){$('password-section').hidden=true;$('workspace').hidden=false;$('password-form').reset()}}
  $('password-form').onsubmit=e=>{e.preventDefault();action(async()=>{
    const values=Object.fromEntries(new FormData(e.target));if(values.new_password!==values.confirm_password)throw Error('两次输入的新密码不一致')
    const response=await fetch('api/auth/change-password',{method:'POST',headers:{'Content-Type':'application/json','X-HR-Request':'1'},body:JSON.stringify({current_password:values.current_password,new_password:values.new_password})})
    const data=await response.json();if(!response.ok||!data.success)throw Error(data.error||'改密失败')
    e.target.reset();context=null;school=null;$('password-section').hidden=true;$('workspace').hidden=true;$('logout').hidden=true;$('change-password').hidden=true;$('login').hidden=false;$('records').replaceChildren();$('accounts').replaceChildren();msg('密码已修改，原登录会话已失效，请用新密码重新登录。')
  })}
  $('school').onchange=()=>action(async()=>{school=context.schools.find(s=>String(s.id)===$('school').value);offset=0;resetForm();await refresh()})
  $('refresh').onclick=()=>action(refresh)
  $('previous').onclick=()=>action(async()=>{offset=Math.max(0,offset-100);await refresh()})
  $('next').onclick=()=>action(async()=>{offset+=100;await refresh()})
  field('kind').onchange=()=>{$('appointment-fields').hidden=field('kind').value!=='appointment';$('standard-fields').hidden=field('kind').value!=='standard'}
  form.onsubmit=e=>{e.preventDefault();const formValues=Object.fromEntries(new FormData(form));action(async()=>{
    const f=formValues,kind=f.kind
    const data={post_category:f.post_category,basis_document:f.basis_document,confirmed_by:f.confirmed_by,confirmed_at:f.confirmed_at,change_reason:f.change_reason,status:'confirmed'}
    if(kind==='appointment')Object.assign(data,{name_snapshot:f.name_snapshot,identity_snapshot:f.identity_snapshot,post_level:Number(f.post_level),effective_date:f.effective_date,salary_from_period:f.salary_from_period,salary_to_period:f.salary_to_period})
    else Object.assign(data,{version_code:f.version_code,version_name:f.version_name,salary_category_code:f.salary_category_code,salary_category_name:f.salary_category_name,applicable_scope:school.school_code,valid_from_period:f.valid_from_period,valid_to_period:f.valid_to_period,rates:f.rates.split(/\r?\n/).filter(v=>v.trim()).map(line=>{const m=line.trim().match(/^(\d{1,2})\s*=\s*(\d+(?:\.\d{1,2})?)$/);if(!m)throw Error('等级金额格式应为 7=3356.00');return {level:Number(m[1]),amount_cents:Math.round(Number(m[2])*100)}})})
    const serialized=JSON.stringify({kind,data});if(requestData&&requestData!==serialized)requestId=crypto.randomUUID();requestData=serialized
    await api(scoped('submissions'),{id:requestId,kind,data});resetForm();offset=0;await refresh();msg('已提交财务核对，正式工资未修改。')
  })}
  const jointRoleOption=el('option','人事兼财务');jointRoleOption.value='hr_finance';$('account-form').elements.namedItem('role').append(jointRoleOption)
  $('account-form').onsubmit=e=>{e.preventDefault();const values=Object.fromEntries(new FormData(e.target));action(async()=>{await api(scoped('accounts'),values);e.target.reset();await refresh();msg('协作账号已创建，请通过可信方式将账号密码交给本人。')})}
  action(loadContext)
})()
