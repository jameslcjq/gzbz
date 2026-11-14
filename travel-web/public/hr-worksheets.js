window.createHrWorksheetView = ({api,scoped,action,msg,el}) => {
  const $ = id => document.getElementById(id)
  let school, tables = [], current = '人事信息', offset = 0, editor = null, stage = null, loaded = []
  const oldBasic=name=>['人事信息','在编教职工基本信息'].includes(name)
  const profileLink=()=>{const link=el('a',`基本档案（${school.basicProfileCount}）`);link.href='hr-profile.html?school_id='+encodeURIComponent(school.id);return link}
  const download = (name,text,type='application/json') => {
    const url=URL.createObjectURL(new Blob([text],{type})), a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  function closeEditor(){editor=null;$('hr-editor').hidden=true;$('hr-fields').replaceChildren()}
  function edit(row) {
    editor=row;const t=tables.find(t=>t.name===current);$('hr-fields').replaceChildren()
    $('hr-editor-title').textContent=row?'查看 / 修改记录':'新增记录'
    for(const name of t.fields){
      const label=el('label',name),input=el('input');input.name=name;input.value=row?.values[name]??'';input.maxLength=4000
      input.readOnly=!t.editable.includes(name) || Boolean(row && [t.identity,'姓名'].includes(name))
      if(!row && name==='单位名称'){input.value=school.school_name;input.readOnly=true}
      input.required=[t.identity,'姓名'].includes(name);label.append(input);$('hr-fields').append(label)
    }
    $('hr-save').hidden=!t.editable.length;$('hr-editor').hidden=false;$('hr-editor').scrollIntoView({block:'nearest'})
  }
  async function load(){
    closeEditor();if(!school)return
    const data=await api(scoped(`rows?table=${encodeURIComponent(current)}&q=${encodeURIComponent($('hr-search').value)}&offset=${offset}`));loaded=data.rows
    const t=tables.find(t=>t.name===current);$('hr-title').textContent=`${current} · ${data.total} 条`;$('hr-grid').replaceChildren()
    const table=el('table'),head=el('tr');for(const name of ['操作',...t.fields])head.append(el('th',name));const thead=el('thead');thead.append(head);table.append(thead)
    const tbody=el('tbody');for(const row of data.rows){const tr=el('tr'),td=el('td'),b=el('button','查看 / 修改');b.onclick=()=>edit(row);td.append(b)
      const person=el('button','关联资料');person.className='secondary';person.onclick=()=>action(async()=>{
        $('hr-related').replaceChildren();if(school.profileEnabled)$('hr-related').append(profileLink());for(const child of tables.filter(t=>!school.profileEnabled||!oldBasic(t.name))){const linked=await api(scoped(`rows?table=${encodeURIComponent(child.name)}&person=${encodeURIComponent(row.values[t.identity])}`));const block=el('details'),summary=el('summary',`${child.name}（${linked.total}）`);block.append(summary);for(const r of linked.rows)block.append(el('pre',Object.entries(r.values).map(([k,v])=>`${k}：${v??''}`).join('\n')));$('hr-related').append(block)}
      });td.append(person);tr.append(td);for(const f of t.fields)tr.append(el('td',String(row.values[f]??'')));tbody.append(tr)}table.append(tbody);$('hr-grid').append(table)
    $('hr-page').textContent=`第 ${offset/100+1} 页，共 ${data.total} 条`;$('hr-prev').hidden=offset===0;$('hr-next').hidden=offset+100>=data.total
    $('hr-add').hidden=!(school.canManage||school.canSubmit);$('hr-import-label').hidden=!school.canManage;$('hr-export').hidden=!school.canManage
    if(!data.total)$('hr-grid').append(el('p','暂无资料。首次迁移需先从桌面导出，经管理员预览核对后导入；此处不会自动读取电脑数据。'))
  }
  async function refresh(nextSchool){
    school=nextSchool;stage=null;$('hr-import-preview').replaceChildren();$('hr-import-apply').hidden=true;$('hr-related').replaceChildren();$('hr-tabs').replaceChildren();$('hr-tables').hidden=!school;closeEditor()
    if(!school){$('hr-grid').replaceChildren();return}
    const statistics=await api(scoped('rows/statistics'))
    $('hr-statistics-body').replaceChildren()
    $('hr-statistics-body').append(el('p',`${statistics.schoolName} · ${statistics.people} 人 · 两主表重复关联 ${statistics.primaryOverlap} 人 · 姓名/性别/职称待核对 ${statistics.primaryConflicts} 人`))
    $('hr-statistics-body').append(el('p',`统计时间：${new Date(statistics.generatedAt).toLocaleString()}。人数按两张主表证件号去重；性别、职称优先人事信息，缺失时参考在编表；最高学历只取人事信息，是否在岗只取在编表。`))
    const summary=el('table'),head=el('tr');for(const title of ['表名','记录条数','涉及人数','主表人员未填写人数'])head.append(el('th',title));summary.append(head)
    for(const row of statistics.tables){const tr=el('tr');for(const value of [row.name,row.records,row.people,row.missingPeople])tr.append(el('td',String(value)));summary.append(tr)}
    const scroll=el('div');scroll.className='hr-scroll';scroll.append(summary);$('hr-statistics-body').append(scroll)
    for(const [field,items] of Object.entries(statistics.distributions)){const group=el('p',`${field}：${items.map(item=>`${item.label} ${item.count} 人`).join('；')||'暂无资料'}`);$('hr-statistics-body').append(group)}
    if(school.canReadBank===false)$('hr-statistics-body').append(el('p','当前岗位的工资卡只显示末四位；查询、导出和历史均按此权限展示。卡号由财务维护，编辑回导须保留遮蔽值。'))
    tables=await api(scoped('tables'));const visibleTables=tables.filter(t=>!school.profileEnabled||!oldBasic(t.name));if(school.profileEnabled)$('hr-tabs').append(profileLink());if(!visibleTables.some(t=>t.name===current))current=visibleTables[0].name;for(const t of visibleTables){const b=el('button',`${t.name}（${t.count}）`);b.className=t.name===current?'':'secondary';b.onclick=()=>action(async()=>{current=t.name;offset=0;$('hr-search').value='';await refresh(school)});$('hr-tabs').append(b)}
    offset=0;await load()
  }
  $('hr-add').onclick=()=>edit(null);$('hr-cancel').onclick=closeEditor
  $('hr-search-form').onsubmit=e=>{e.preventDefault();action(async()=>{offset=0;await load()})}
  $('hr-prev').onclick=()=>action(async()=>{offset=Math.max(0,offset-100);await load()});$('hr-next').onclick=()=>action(async()=>{offset+=100;await load()})
  $('hr-editor').onsubmit=e=>{e.preventDefault();const values=Object.fromEntries(new FormData(e.target));for(const k of Object.keys(values)){if(editor && String(editor.values[k]??'')===values[k])values[k]=editor.values[k];else if(values[k]==='')values[k]=null}
    action(async()=>{await api(scoped('rows'),{table:current,uid:editor?.uid,revision:editor?.revision,values});await refresh(school);msg('已保存网页人事资料，尚未写入桌面工资系统。')})}
  $('hr-excel-export').onclick=()=>action(async()=>{
    const snapshot=await api(scoped('rows/excel-export')),purpose=$('hr-excel-purpose').value
    download(`${snapshot.schoolCode}-人事七表-${purpose}-${new Date().toISOString().replace(/[:.]/g,'-')}.xlsx`,HrExcel.write(snapshot,tables,purpose),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  })
  $('hr-excel-import').onchange=e=>{const file=e.target.files[0];e.target.value='';if(!file)return;action(async()=>{
    stage=null;$('hr-import-apply').hidden=true;$('hr-import-preview').replaceChildren()
    const legacy=$('hr-excel-legacy').checked
    if(legacy&&!confirm(`按旧模板匹配 ${school.school_name}？旧文件没有版本，须逐项核对预览差异；不会删除原记录。`))return
    const snapshot=legacy?await api(scoped('rows/excel-export')):null
    const input=HrExcel.read(await file.arrayBuffer(),tables,snapshot?{schoolCode:snapshot.schoolCode,schoolName:snapshot.schoolName}:undefined)
    if(input.errors.length){$('hr-import-preview').append(...input.errors.map(error=>el('p',error)));return}
    const result=await api(scoped('rows/excel-preview'),input)
    if(result.errors.length){$('hr-import-preview').append(...result.errors.map(error=>el('p',`${error.table} · 第${error.row}条：${error.message}`)));return}
    stage=result;$('hr-import-preview').append(el('p',`Excel预览：新增 ${stage.inserted}，修改 ${stage.updated}，相同 ${stage.unchanged}。尚未写入。未列出的原记录不会删除。`))
    for(const row of stage.rows){const changes=Object.entries(row.values).filter(([field,value])=>value!==(row.base?.[field]??null)),block=el('details');block.append(el('summary',`${row.table} · ${row.values['姓名']} · ${changes.length}项变化`),el('pre',changes.map(([field,value])=>`${field}：${row.base?.[field]??'空'} → ${value??'空'}`).join('\n')));$('hr-import-preview').append(block)}
    $('hr-import-apply').hidden=false
  })}
  $('hr-export').onclick=()=>action(async()=>download(`${school.school_code}-人事交换.json`,JSON.stringify(await api(scoped('rows/export')),null,2)))
  $('hr-csv').onclick=()=>action(async()=>{const data=await api(scoped('rows/excel-export')),t=tables.find(t=>t.name===current);const cell=v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';download(`${current}.csv`,'\ufeff'+[t.fields,...data.rows.filter(r=>r.table===current).map(r=>t.fields.map(f=>r.values[f]))].map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8')})
  $('hr-import').onchange=e=>{const file=e.target.files[0];e.target.value='';if(!file)return;action(async()=>{stage=null;$('hr-import-apply').hidden=true;if(file.size>5*1024*1024)throw Error('交换文件不能超过5MB');const data=JSON.parse(await file.text());stage=await api(scoped('rows/import-preview'),data);$('hr-import-preview').replaceChildren(el('p',`预览：新增 ${stage.inserted}，更新 ${stage.updated}，相同 ${stage.unchanged}。尚未导入。`));for(const row of stage.rows){const d=el('details');d.append(el('summary',`${row.table} · ${row.values['姓名']}`),el('pre',JSON.stringify(row.values,null,2)));$('hr-import-preview').append(d)}$('hr-import-apply').hidden=false})}
  $('hr-import-apply').onclick=()=>action(async()=>{if(!stage||!confirm('确认按上述预览导入当前学校？'))return;await api(scoped('rows/import-apply'),{id:stage.id});await refresh(school);msg('已按预览导入，没有删除或整表覆盖原记录。')})
  $('hr-history').onclick=()=>action(async()=>{const events=await api(scoped('rows/history'));$('hr-related').replaceChildren(...events.map(r=>{const d=el('details');d.append(el('summary',`${r.created_at} · ${r.actor_name} · ${r.detail.table}`),el('pre',JSON.stringify(r.detail,null,2)));return d}))})
  return {refresh}
}
