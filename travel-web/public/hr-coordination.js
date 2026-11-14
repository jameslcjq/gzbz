window.createHrCoordinationView=({api,scoped,action,msg,el})=>{
  const root=document.getElementById('hr-coordination');let school,people=[]
  const input=(form,label,name,type='text')=>{const l=el('label',label),i=el('input');i.name=name;i.type=type;i.required=true;l.append(i);form.append(l);return i}
  function form(title,submit){const f=el('form'),d=el('details');d.append(el('summary',title));d.append(f);root.append(d);f.onsubmit=e=>{e.preventDefault();action(()=>submit(Object.fromEntries(new FormData(f)),f))};return f}
  const button=(f,text)=>f.append(el('button',text))
  function personSelect(f){const l=el('label','人员'),s=el('select');s.name='person_uid';s.required=true;for(const p of people){const o=el('option',`${p.current_name} · ${p.current_identity}`);o.value=p.person_uid;s.append(o)}l.append(s);f.append(l)}
  async function refresh(s){school=s;root.replaceChildren();root.hidden=!s;if(!s)return
    root.append(el('h2','人员状态与差异协调'),el('p','来源是留存快照，并非实时工资。协调决定、部门落实和复核分别留痕，不自动改写工资。'))
    people=await api(scoped('people'))
    if(s.canReview){
      const receipts=await api(scoped('differences/receipts'))
      if(receipts.length){
        const section=el('details');section.append(el('summary','下载已接收任务回执（本人最近50批）'))
        for(const receipt of receipts){
          const download=el('button',`下载接收回执 · ${receipt.applied_at}`)
          download.onclick=()=>action(async()=>{
            const data=await api(scoped(`differences/receipt?id=${encodeURIComponent(receipt.id)}`)),url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),link=el('a')
            link.href=url;link.download=`${s.school_code}-岗位核对接收回执-${receipt.id}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
            msg('请将回执导入本地岗位核对页，再按现有同步流程传给另一台电脑；网页已接收不等于差异已解决。')
          });section.append(download)
        }
        root.append(section)
      }
    }
    if(s.canReview){const label=el('label','导入桌面岗位差异核对文件（先预览）'),file=el('input'),preview=el('div');file.type='file';file.accept='.json';label.append(file);root.append(label,preview);file.onchange=()=>action(async()=>{const chosen=file.files[0];file.value='';if(!chosen)return;if(chosen.size>5*1024*1024)throw Error('核对文件不能超过5MB');const plan=await api(scoped('differences/import-preview'),JSON.parse(await chosen.text()));preview.replaceChildren(el('p',plan.notice));for(const row of plan.entries)preview.append(el('p',`${row.name} · ${row.identity} · ${row.entry.period} · 来源 ${row.entry.source_generated_at} · ${row.entry.description}`));for(const error of plan.errors)preview.append(el('p',`第${error.row}行：${error.message}`));if(!plan.errors.length){const save=el('button','确认登记这些差异快照');save.onclick=()=>action(async()=>{await api(scoped('differences/import-apply'),{id:plan.id});await refresh(s);msg('差异来源已登记，工资与人事原值未修改。')});preview.append(save)}})}
    if(s.canSubmit){const f=form('关联七表人员',async b=>{await api(scoped('people/link'),b);await refresh(s)});input(f,'七表中的证件号码','identity');button(f,'建立稳定人员编号')}
    for(const p of people){const d=el('details');d.append(el('summary',`${p.current_name} · ${p.current_identity}`));const b=el('button','查看变更记录');b.onclick=()=>action(async()=>{const rows=await api(scoped(`people/events?person_uid=${encodeURIComponent(p.person_uid)}`));const list=el('div');for(const r of rows)list.append(el('p',`${r.effective_date} · ${r.kind==='status'?'任职状态':'身份更正'} · ${r.after_json} · ${r.basis} · ${r.actor_name}`));if(!rows.length)list.append(el('p','暂无变更记录'));b.replaceWith(list)});d.append(b);root.append(d)}
    if(people.length){const f=form('历史期间追溯（只读）',async b=>{
      const r=await api(scoped(`people/retrospective?person_uid=${encodeURIComponent(b.person_uid)}`));f.querySelector('.retrospective-result')?.remove()
      const box=el('div');box.className='retrospective-result';box.append(el('p',r.notice),el('p',`来源生成：${r.sourceGeneratedAt||'未知'}；网页接收：${r.receivedAt||'未知'}${r.stale?'；人事已变化，请重新交换核对资料':''}`))
      if(r.status!=='available')box.append(el('p',r.status==='ambiguous'?'历史身份存在歧义，不能自动关联':'尚未收到可用历史来源，涉及月份未知'))
      if(!r.events.length)box.append(el('p','暂无人事变更事件'))
      for(const e of r.events){box.append(el('h4',`${e.effectiveDate} · ${{status:'任职状态',identity:'身份更正',appointment:'岗位聘任'}[e.kind]} · ${e.basis} · ${e.processing}`));if(!e.periods.length)box.append(el('p','没有已确认的涉及月份，不表示无需处理'));for(const p of e.periods)box.append(el('p',`${p.period} · ${p.sealed?'已封存':'未封存'} · ${p.source} · 来源时间 ${p.updatedAt} · 批次 ${p.batch||'未提供'}`))}
      f.append(box)
    });personSelect(f);button(f,'查询历史期间')}
    if(s.canSubmit&&people.length){const f=form('记录独立任职状态',async b=>{b.kind='status';b.revision=people.find(p=>p.person_uid===b.person_uid).revision;const r=await api(scoped('people/change'),b);await refresh(s);msg(r.notice)});personSelect(f);const l=el('label','任职状态'),select=el('select');select.name='status';for(const v of ['在职','调出','退休','离职','停薪','复职']){const o=el('option',v);o.value=v;select.append(o)}l.append(select);f.append(l);input(f,'生效日期','effective_date','date');input(f,'文件依据与说明','basis');button(f,'保存状态事件')}
    if(s.canManage&&people.length){const f=form('身份更正（先预览七表影响）',async b=>{b.revision=people.find(p=>p.person_uid===b.person_uid).revision;const plan=await api(scoped('people/identity-preview'),b);const old=f.querySelector('.identity-preview');old?.remove();const box=el('div');box.className='identity-preview';box.append(el('p',plan.notice));for(const r of plan.affected)box.append(el('p',`${r.table} · ${r.uid} · 版本 ${r.revision}`));const save=el('button','确认本次身份更正');save.type='button';save.onclick=()=>action(async()=>{await api(scoped('people/change'),{...b,kind:'identity',fingerprint:plan.fingerprint});await refresh(s);msg('身份更正已保存，原身份和关联记录保留在事件中。')});box.append(save);f.append(box)});personSelect(f);input(f,'更正后证件号码','identity');input(f,'更正后姓名','name');input(f,'生效日期','effective_date','date');input(f,'更正依据','basis');button(f,'预览关联影响')}
    if(s.canReview&&people.length){const f=form('登记工资差异快照',async b=>{b.source=Object.fromEntries(['hrValue','salaryValue','hrVersion','salaryVersion','effectivePeriod','standardBasis'].map(k=>[k,b[k]]));b.source_generated_at=new Date(b.source_generated_at).toISOString();await api(scoped('differences'),b);await refresh(s)});personSelect(f);input(f,'所属月份','period','month');input(f,'核对项目','item_key');input(f,'来源生成时间','source_generated_at','datetime-local');for(const [key,label] of Object.entries({hrValue:'人事值',salaryValue:'工资值',hrVersion:'人事来源版本',salaryVersion:'工资来源版本',effectivePeriod:'生效期间',standardBasis:'标准依据',description:'差异说明'}))input(f,label,key);button(f,'留存来源并登记差异')}
    const differences=await api(scoped('differences'))
    root.append(el('p','页面显示最近500条差异；导出包含本校全部差异和协调事件。'))
    for(const format of ['xlsx','json']){
      const exportButton=el('button',format==='xlsx'?'导出差异与协调 Excel':'导出差异与协调 JSON')
      exportButton.onclick=()=>action(async()=>{
        const records=await api(scoped('differences?export=all')),currentPeople=await api(scoped('people'))
        const snapshot={format:'gongzi.hr-coordination-report',version:1,schoolCode:s.school_code,schoolName:s.school_name,generatedAt:new Date().toISOString(),notice:'本校全部差异及协调留痕，仅供查询，不是实时工资或编辑回导文件。',people:currentPeople,records}
        const blob=new Blob([format==='xlsx'?HrExcel.writeCoordination(snapshot):JSON.stringify(snapshot,null,2)],{type:format==='xlsx'?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'application/json'})
        const url=URL.createObjectURL(blob),link=el('a');link.href=url;link.download=`人事差异协调-${s.school_code}-${Date.now()}.${format}`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
        msg(`已导出本校全部 ${records.length} 条差异，包含来源、版本、协调决定与落实记录。`)
      });root.append(exportButton)
    }
    for(const r of differences){const card=el('article');root.append(card);card.append(el('h3',`${people.find(p=>p.person_uid===r.person_uid)?.current_name||r.person_uid} · ${r.period} · ${r.item_key} · ${r.state}`),el('p',`人事：${r.source.hrValue}；工资：${r.source.salaryValue}；来源时间：${r.source_generated_at}`),el('p',`依据：${r.source.standardBasis}；生效期：${r.source.effectivePeriod}`),el('p',r.result.description));for(const e of r.history)card.append(el('p',`${e.created_at} · ${e.actor_name} · ${({note:'补充说明',decision:'协调决定',implemented:'部门落实',review:'管理员复核'})[e.kind]} · ${e.reason}${e.valid_until?' · 有效至 '+e.valid_until:''}`))
      if(r.state==='须重新核对'){card.append(el('p',r.evidenceChanged?'岗位、工资标准或核对规则已变化，或旧快照未记录依据摘要。请重新核对并导入最新结果；原记录保留。':'请重新登记最新来源快照后协调，原记录保留。'));continue}
      const f=el('form'),kind=el('select');kind.name='kind';for(const [v,label] of [['note','补充说明'],...(s.canManage?[['decision','确认协调决定'],['review','管理员复核']]:[]),...(!s.canManage?[['implemented','记录本部门落实']]:[])]){const o=el('option',label);o.value=v;kind.append(o)}const kindLabel=el('label','办理事项');kindLabel.append(kind);f.append(kindLabel);input(f,'说明／依据','reason');const choice=el('select');choice.name='decision';for(const [v,label] of [['correct','按部门修正'],['reasonable','合理差异（有期限）']]){const o=el('option',label);o.value=v;choice.append(o)}const choiceLabel=el('label','协调结论');choiceLabel.append(choice);f.append(choiceLabel);const dept=el('select');dept.name='responsible_department';for(const [v,label] of [['both','人事及财务'],['hr','人事'],['finance','财务']]){const o=el('option',label);o.value=v;dept.append(o)}const deptLabel=el('label','责任部门');deptLabel.append(dept);f.append(deptLabel);const execution=input(f,'落实月份','execution_period','month'),expiry=input(f,'合理差异有效截止日','valid_until','date');execution.required=false;expiry.required=false;const updateFields=()=>{choiceLabel.hidden=kind.value!=='decision';deptLabel.hidden=!(kind.value==='decision'&&choice.value==='correct'||kind.value==='implemented'&&s.role==='hr_finance');execution.parentElement.hidden=!(kind.value==='implemented'||kind.value==='decision'&&choice.value==='correct');expiry.parentElement.hidden=kind.value!=='decision'||choice.value!=='reasonable'};kind.onchange=updateFields;choice.onchange=updateFields;updateFields();button(f,'保存协调事件');f.onsubmit=e=>{e.preventDefault();action(async()=>{await api(scoped('coordination'),{...Object.fromEntries(new FormData(f)),difference_id:r.id,base_fingerprint:r.fingerprint,expected_events:r.history.length});await refresh(s)})};card.append(f)
    }
  }
  return {refresh}
}
