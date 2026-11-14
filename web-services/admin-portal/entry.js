(()=>{
 const base='/admin-portal/',isEntry=location.pathname==='/'||location.pathname==='/admin-portal/',$=id=>document.getElementById(id)
 const protectedPage=/^\/travel\/(?:hr\.html|invoices\.html|index\.html)?$/.test(location.pathname)||/^\/(?:screen|status|schools|reports|settings)(?:\/|$)/.test(location.pathname)||location.pathname.startsWith('/collect/admin')||location.pathname.startsWith('/api/license/admin/')
 if(!isEntry&&!protectedPage)return
 const allowedNext=value=>{try{const u=new URL(value,location.origin);return u.origin===location.origin&&(/^\/travel\/(?:hr\.html|invoices\.html|index\.html)?$/.test(u.pathname)||/^\/admin-portal\/(?:sso\/(?:bureau|travel|collect)|manage|license)$/.test(u.pathname))?u.pathname+u.search:''}catch{return ''}}
 if(new URLSearchParams(location.search).has('next'))sessionStorage.setItem('entry-next',allowedNext(new URLSearchParams(location.search).get('next')))
 const channel='BroadcastChannel'in window?new BroadcastChannel('school-entry-session'):null
 channel?.addEventListener('message',()=>location.replace('/'))
 document.addEventListener('click',e=>{const button=e.target.closest('button');if(e.target.closest('#logout,#logoutBtn,a[href$="/logout"]')||button&&['退出','退出登录'].includes(button.textContent.trim())){e.preventDefault();e.stopImmediatePropagation();sessionStorage.removeItem('entry-next');localStorage.removeItem('bureau_token');channel?.postMessage('logout');location.assign(base+'logout')}},true)
 async function context(){const r=await fetch(base+'entry-context',{cache:'no-store'});if(r.status===401)return null;if(!r.ok)throw Error('统一入口暂时不可用，请稍后重试');return r.json()}
 async function check(){const c=await context();if(!c){if(!isEntry)location.replace('/?next='+encodeURIComponent(location.pathname+location.search));return null}if(!isEntry&&(c.mustChangePassword||(!c.modules.length&&!c.schools.some(s=>s.modules.some(m=>new URL(m.url,location.origin).pathname===location.pathname))))){location.replace('/');return null}return c}
 if(!isEntry){
  const bar=document.createElement('div');bar.style.cssText='padding:8px 16px;background:#fff;border-bottom:1px solid #e5e7eb;display:flex;gap:20px;align-items:center;flex-wrap:wrap';const home=document.createElement('a');home.href='/';home.textContent='统一工作台';const logout=document.createElement('a');logout.href=base+'logout';logout.textContent='退出登录';const status=document.createElement('span');bar.append(home,status,logout);document.body.prepend(bar)
  const refresh=()=>check().then(c=>{if(c)status.textContent=c.user.display_name||c.user.username}).catch(e=>{status.textContent=e.message})
  refresh();window.addEventListener('focus',refresh);return
 }
 function cards(container,modules){container.replaceChildren();for(const m of modules){const card=document.createElement('section'),a=document.createElement('a');a.href=m.url;a.textContent=m.label;card.append(a);if(m.role){const p=document.createElement('p');p.textContent=({hr:'人事',finance:'财务',hr_finance:'人事兼财务',registrar:'登记员',admin:'学校管理员',school_admin:'学校管理员',approver:'审批人员',teacher:'登记人员'})[m.role]||m.role;card.append(p)}container.append(card)}}
 function password(){ $('work').hidden=true;$('password').hidden=false }
 const loginUsername=$('entry-login').elements.username
 loginUsername.value=sessionStorage.getItem('entry-login-name')||''
 $('entry-login').addEventListener('submit',()=>{sessionStorage.setItem('entry-login-name',loginUsername.value);localStorage.removeItem('bureau_token');channel?.postMessage('account-change')})
 $('password-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{const r=await fetch('/travel/api/auth/change-password',{method:'POST',headers:{'content-type':'application/json','x-hr-request':'1'},body:JSON.stringify(Object.fromEntries(new FormData(e.target)))}),data=await r.json();if(!r.ok||!data.success)throw Error(data.error||'修改失败');channel?.postMessage('password');location.replace('/admin-portal/logout')}catch(error){$('message').textContent=error.message}finally{b.disabled=false}}
 check().then(c=>{
  if(!c){$('login').hidden=false;if(location.search.includes('login=failed'))$('message').textContent='用户名或密码错误';return}
  if(c.mustChangePassword){password();return}
  $('work').hidden=false;$('identity').textContent=c.user.display_name||c.user.username
  const admin=c.modules.length>0;$('change-password').onclick=password
  for(const s of c.schools){const o=document.createElement('option');o.value=s.id;o.textContent=`${s.name}（${s.code}）`;$('school').append(o)}
  const saved=sessionStorage.getItem('entry-school');if(c.schools.some(s=>String(s.id)===saved))$('school').value=saved
  const render=()=>{const school=c.schools.find(s=>String(s.id)===$('school').value);sessionStorage.setItem('entry-school',$('school').value);cards($('modules'),school?.modules||[])}
  $('school').onchange=render;$('school-label').hidden=!c.schools.length;$('empty').hidden=c.schools.length>0||admin;render();cards($('system'),c.modules)
  const next=allowedNext(sessionStorage.getItem('entry-next'));sessionStorage.removeItem('entry-next')
  if(next){const target=new URL(next,location.origin),all=[...c.modules,...c.schools.flatMap(s=>s.modules)],match=all.find(m=>{const u=new URL(m.url,location.origin);return u.pathname===target.pathname&&(!target.searchParams.has('school_id')||u.searchParams.get('school_id')===target.searchParams.get('school_id'))});if(match)location.replace(target.searchParams.has('school_id')?next:match.url)}
 }).catch(error=>{$('message').textContent=error.message})
})()
