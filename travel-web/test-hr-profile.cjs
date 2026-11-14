const assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite')
const {createProfileService}=require('./hr-profile-service.cjs'),{createProfileWorkflows}=require('./hr-profile-workflows.cjs')
const {fixture,options}=require('./test-hr-registration-import.cjs')
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON')
const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}
require('./hr-people').createHrPeople({db,transaction,fail:m=>{throw Error(m)}})
const service=createProfileService({db,transaction}),flow=createProfileWorkflows(service)
const hr={schoolId:1,schoolCode:options.schoolCode,schoolName:options.schoolName,id:1,username:'hr',roles:['hr']},academic={...hr,id:2,username:'jw',roles:['academic']},teacher={...hr,id:3,username:'teacher',roles:[]},admin={...hr,id:4,username:'admin',roles:[],canManage:true}
const plan=service.importPreview(hr,fixture(),options);assert.equal(plan.errors.length,0)
const receipt=service.importApply(hr,plan.batchUid,{});assert.equal(receipt.changed,1);assert.deepEqual(service.importApply(hr,plan.batchUid,{}),receipt)
const uid=service.listing(hr)[0].person_uid
service.assign(admin,{userId:teacher.id,role:'teacher',personUid:uid,active:true})
assert.equal(service.listing(teacher).length,1);assert.throws(()=>service.read({...teacher,schoolId:2},uid,'2026-10-01'),/不存在/)
assert.throws(()=>service.read(admin,uid,'2026-10-01'),/本人/)
assert.equal(service.read(academic,uid,'2026-10-01').identity,undefined)
const base=(kind,values,more={})=>({personUid:uid,baseRevision:0,kind,values,status:'confirmed',datePrecision:'day',validFrom:'2020-01-01',validTo:null,basis:'虚构依据',...more})
const education=service.save(hr,base('education',{'学习形式':'全日制','学历':'本科','毕业院校':'虚构大学','专业':'数学','取得状态':'已取得','核实状态':'已核实','毕业日期':'2020-01'}))
service.save(hr,base('education',{'学习形式':'非全日制','学历':'硕士研究生','毕业院校':'虚构大学','专业':'教育','取得状态':'已取得','核实状态':'已核实','毕业日期':'2022-01'}, {validFrom:'2022-01-01'}))
assert.equal(service.read(hr,uid,'2021-01-01').summary.highestEducation,'本科')
assert.equal(service.read(hr,uid,'2026-10-01').summary.highestEducation,'硕士研究生')
assert.equal(service.read(hr,uid,'2026-10-01').summary.highestFullTime,'本科')
assert.throws(()=>service.save(hr,base('education',education.values)),/已存在/)
assert.throws(()=>service.save(teacher,base('education',education.values)),/权限/)
const term=service.term(academic,{baseRevision:0,name:'秋季',year:'2026-2027',from:'2026-09-01',to:'2027-02-01'})
assert.equal(service.terms(academic,'2026-08-31')[0].status,'未开始');assert.equal(service.terms(academic,'2026-09-01')[0].status,'进行中');assert.equal(service.terms(academic,'2027-02-01')[0].status,'已结束')
assert.throws(()=>service.term(academic,{baseRevision:0,name:'秋季',year:'2026-2027',from:'2026-09-01',to:'2027-02-01'}),/已存在/)
const teaching=base('teaching',{'学期编号':term.termUid,'任教学校':'虚构学校','班级':'高一1班','学科':'数学','周课时':5,'是否班主任':'是','核实状态':'已核实','授课组':'合班甲','课时归属':'计入'},{validFrom:'2026-09-01',validTo:'2027-02-01'})
service.save(academic,teaching)
assert.throws(()=>service.save(academic,{...teaching,values:{...teaching.values,班级:'高一2班'}}),/重复/)
service.save(academic,{...teaching,values:{...teaching.values,班级:'高一2班',是否班主任:'否',课时归属:'不计入'}})
assert.equal(service.read(hr,uid,'2026-10-01',term.termUid).summary.weeklyHours,5)
assert.equal(service.read(hr,uid,'2027-02-01',term.termUid).summary.weeklyHours,0)
const cert=service.save(hr,base('credential',{学段:'高中',学科:'数学',证书号码:'0000123000',证书状态:'有效',核实状态:'已核实'}))
const reg=service.save(hr,base('registration',{资格记录号:cert.recordUid,注册结论:'合格'},{validFrom:'2020-01-01',validTo:'2025-01-01'}))
service.save(hr,base('registration',{资格记录号:cert.recordUid,注册结论:'合格'},{validFrom:'2025-01-01',validTo:'2030-01-01'}))
assert.equal(service.read(hr,uid,'2026-10-01').summary.validCredentials,1)
assert.throws(()=>service.save(hr,base('registration',{资格记录号:cert.recordUid,注册结论:'合格'},{validFrom:'2024-01-01',validTo:'2026-01-01'})),/重叠/)
assert.throws(()=>service.save(hr,{...cert,baseRevision:cert.revision,status:'voided'}),/先作废/)
assert.throws(()=>service.save(hr,teaching),/权限/)
const basic=service.records(1,uid).find(r=>r.kind==='basic')
const proposed={...basic,baseRevision:basic.revision,values:{...basic.values,联系电话:'新号码'}}
const d=flow.draft(teacher,{baseRevision:0,personUid:uid,items:[proposed],reason:'更正电话'}),req=flow.submit(teacher,{...d})
assert.equal(flow.submit(teacher,d).requestUid,req.requestUid)
const item=flow.requests(hr)[0].items[0]
assert.throws(()=>flow.review({...teacher,roles:['hr']},{itemUid:item.itemUid,revision:1,action:'approve',note:'审核'}),/自己/)
assert.throws(()=>flow.review(academic,{itemUid:item.itemUid,revision:1,action:'approve',note:'审核'}),/权限/)
assert.equal(flow.review(hr,{itemUid:item.itemUid,revision:1,action:'approve',note:'核实电话'}).status,'approved')
assert.equal(service.records(1,uid).find(r=>r.kind==='basic').values.联系电话,'新号码')
assert.throws(()=>db.exec("UPDATE profile_change_requests SET data_json='{}'"),/immutable/)
const staleDraft=flow.draft(teacher,{baseRevision:0,personUid:uid,items:[proposed],reason:'旧版本'});flow.submit(teacher,staleDraft)
const staleItem=flow.requests(hr).flatMap(r=>r.items).find(i=>i.status==='submitted')
assert.equal(flow.review(hr,{itemUid:staleItem.itemUid,revision:1,action:'approve',note:'核实'}).status,'stale')
const taskInput={title:'电话核对',asOf:'2026-10-01',deadline:'2099-12-31',people:[uid],fields:{basic:['姓名','联系电话']}}
const tp=flow.taskPreview(hr,taskInput),task=flow.publish(hr,{...taskInput,fingerprint:tp.fingerprint})
let form=flow.forms(teacher).find(f=>f.taskUid===task.taskUid)
assert.throws(()=>flow.respond(admin,{formUid:form.formUid,hash:form.hash,kind:'confirm'}),/本人/)
flow.respond(teacher,{formUid:form.formUid,hash:form.hash,kind:'pending',note:'稍后核实'})
flow.respond(teacher,{formUid:form.formUid,hash:form.hash,kind:'confirm'})
assert.equal(flow.forms(teacher)[0].responses.length,2,'暂不确认后可继续确认，两次响应都留存')
let current=service.records(1,uid).find(r=>r.kind==='basic')
service.save(hr,{...current,baseRevision:current.revision,values:{...current.values,现住址:'无关变更'}})
assert.equal(flow.forms(teacher)[0].stale,false)
current=service.records(1,uid).find(r=>r.kind==='basic')
service.save(hr,{...current,baseRevision:current.revision,values:{...current.values,联系电话:'再次更正'}})
assert.equal(flow.forms(teacher).find(f=>f.formUid===form.formUid).stale,true)
assert.equal(flow.forms(teacher).find(f=>f.version===2).responses.length,0)
assert.equal(flow.forms(teacher).find(f=>f.version===2).stale,false)
assert.equal(flow.forms(teacher).find(f=>f.formUid===form.formUid).responses.length,2)
assert.throws(()=>flow.respond(teacher,{formUid:form.formUid,hash:form.hash,kind:'confirm'}),/重新核对/)
assert.equal(flow.refresh(hr,{taskUid:task.taskUid}).renewed,0)
assert.equal(flow.forms(teacher).filter(f=>f.taskUid===task.taskUid).length,2)
const latestBasic=service.records(1,uid).find(r=>r.kind==='basic'),latestTeaching=service.records(1,uid).find(r=>r.kind==='teaching')
const multiDraft=flow.draft(teacher,{baseRevision:0,personUid:uid,reason:'分部门申请',items:[{...latestBasic,baseRevision:latestBasic.revision,values:{...latestBasic.values,现住址:'核对后的地址'}},{...latestTeaching,baseRevision:latestTeaching.revision,values:{...latestTeaching.values,周课时:6}}]})
const multi=flow.submit(teacher,multiDraft),hrItem=flow.requests(hr).find(r=>r.requestUid===multi.requestUid).items[0],academicItem=flow.requests(academic).find(r=>r.requestUid===multi.requestUid).items[0]
assert.equal(flow.review(hr,{itemUid:hrItem.itemUid,revision:1,action:'approve',note:'人事核实'}).status,'approved')
assert.equal(flow.requests(academic).find(r=>r.requestUid===multi.requestUid).items[0].status,'submitted')
assert.equal(flow.review(academic,{itemUid:academicItem.itemUid,revision:1,action:'approve',note:'教务核实'}).status,'approved')
const report=service.report(hr,{asOf:'2026-10-01'}),frozen=service.freeze(hr,{asOf:report.asOf,fingerprint:report.fingerprint})
assert.equal(service.reportHistory(hr,frozen.snapshotUid).file.sha256,frozen.file.sha256)
assert.equal(frozen.count,1);assert.throws(()=>db.exec('DELETE FROM hr_report_snapshots'),/immutable/)
const attachment=flow.attachment(teacher,{personUid:uid,mime:'application/pdf',name:'虚构.pdf',base64:Buffer.from('%PDF-fixture').toString('base64')})
assert.ok(flow.download(hr,attachment.attachmentUid).base64)
assert.throws(()=>flow.download(academic,attachment.attachmentUid),/无权/)

// Full-plan audit: report population is explicit; term-filtered detail matches its totals.
service.save(hr,base('employment',{'编制单位':'虚构学校','实际工作单位':'虚构学校','人员状态':'在职','是否在岗':'是','是否在编':'是'}));
assert.equal(service.report(hr,{asOf:'2026-10-01',population:'establishment'}).count,1);
assert.throws(()=>service.report(academic,{asOf:'2026-10-01',population:'establishment'}),/人事或财务/);
assert.equal(service.read(hr,uid,'2026-10-01','another-term').currentRecords.filter(r=>r.kind==='teaching').length,0);
assert.equal(service.read(hr,uid,'2026-10-01','another-term').summary.weeklyHours,0);
assert.throws(()=>flow.taskPreview(hr,{...taskInput,parentTaskUid:task.taskUid}),/已在原任务/);
db.prepare('INSERT INTO hr_people VALUES(?,?,?,?,?,?,?,?)').run(1,'supplement-person','320000199001010099','虚构补充教师',1,'fixture','2026-01-01','2026-01-01');
const supplementalInput={...taskInput,people:['supplement-person'],parentTaskUid:task.taskUid};
const supplementalPreview=flow.taskPreview(hr,supplementalInput),supplemental=flow.publish(hr,{...supplementalInput,fingerprint:supplementalPreview.fingerprint});
assert.equal(flow.forms(hr).find(f=>f.taskUid===supplemental.taskUid).task.parentTaskUid,task.taskUid);
assert.deepEqual(flow.forms(hr).find(f=>f.taskUid===task.taskUid).task.people,[uid]);
assert.throws(()=>flow.taskPreview(hr,supplementalInput),/已在原任务/);
assert.throws(()=>flow.taskPreview(hr,{...taskInput,parentTaskUid:task.taskUid,fields:{basic:['姓名']}}),/沿用/);
assert.throws(()=>flow.taskPreview({...hr,schoolId:2},{...taskInput,parentTaskUid:task.taskUid}),/不存在/);
const resendInput={...taskInput,parentTaskUid:task.taskUid,batchType:'reissue',deadline:'2100-01-01'};
const resendPreview=flow.taskPreview(hr,resendInput),resend=flow.publish(hr,{...resendInput,fingerprint:resendPreview.fingerprint});
assert.equal(flow.forms(teacher).find(f=>f.taskUid===resend.taskUid).responses.length,0);
assert.equal(flow.forms(teacher).find(f=>f.formUid===form.formUid).responses.length,2);
const revised=flow.draft(teacher,{baseRevision:0,personUid:uid,reason:'保留原申请的修订',previousRequest:multi.requestUid,items:[{...latestBasic,baseRevision:service.records(1,uid).find(r=>r.kind==='basic').revision}]});
assert.equal(flow.drafts(teacher).find(d=>d.draftUid===revised.draftUid).previousRequest,multi.requestUid);
assert.throws(()=>flow.draft(hr,{baseRevision:0,personUid:uid,reason:'不能冒用修订',previousRequest:multi.requestUid,items:[latestBasic]}),/不属于本人/);

// The user-approved import policy is append-only for people, including their detail sources.
const beforeImport=JSON.stringify(service.records(1,uid)),sourceCount=db.prepare('SELECT count(*) n FROM hr_profile_sources WHERE school_id=1').get().n;
const repeatPlan=service.importPreview(hr,fixture(sheet=>{sheet.C7.v='改名不应覆盖';sheet.AH7.v='19999999999';sheet.AA7.v='新任课不应覆盖'}),{...options,mode:'update'});
assert.equal(repeatPlan.rows[0].action,'skip');assert.equal(repeatPlan.rows[0].changes.length,0);
const repeatedImport=service.importApply(hr,repeatPlan.batchUid,{});assert.equal(repeatedImport.changed,0);assert.equal(repeatedImport.skipped,1);
assert.equal(JSON.stringify(service.records(1,uid)),beforeImport);assert.equal(db.prepare('SELECT count(*) n FROM hr_profile_sources WHERE school_id=1').get().n,sourceCount);
const newPlan=service.importPreview(hr,fixture(sheet=>{sheet.E7.v='001234567890123499';sheet.C7.v='新增测试乙'}),{...options,mode:'update'});
assert.equal(service.importApply(hr,newPlan.batchUid,{}).changed,1);
assert.equal(service.lookup(teacher,'001234567890123456','2026-10-01').personUid,uid);
assert.throws(()=>service.lookup(teacher,'001234567890123499','2026-10-01'),/未找到/);
assert.throws(()=>service.lookup({...hr,schoolId:99},'001234567890123456','2026-10-01'),/未找到/);
service.assign(admin,{userId:teacher.id,role:'teacher',personUid:uid,active:false})
assert.equal(service.listing(teacher).length,0);assert.throws(()=>flow.download(teacher,attachment.attachmentUid),/本人/)
assert.throws(()=>db.exec('DELETE FROM hr_record_versions'),/immutable/)
db.close();console.log('PASS profile structure, periods, deduplication, department isolation, teacher requests, frozen forms, history, reports and attachments')
