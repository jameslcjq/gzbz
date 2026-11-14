import { DatabaseSync } from 'node:sqlite'
import { beforeEach,afterEach,it,expect,vi } from 'vitest'
import { hrExchangeFixture,hrProfileFixture } from '../fixtures/hrWorksheets'
import {ensureHrProfileAdoptionSchema} from '../../src/main/db/hrProfileAdoptionSchema'
vi.mock('../../src/main/core/auth/authService',()=>({getCurrentAuthSession:()=>({authenticated:true,username:'fixture-original-actor'})}))
import metadata from '../../../docs/data/worksheets-retained.json'
import {hrTables} from '../../src/shared/hrWorksheets'
const state=vi.hoisted(()=>({db:undefined as DatabaseSync|undefined,admin:true}))
vi.mock('../../src/main/db/connection',()=>({getDatabase:async()=>state.db,run:async(db:DatabaseSync,sql:string,args:unknown[]=[])=>db.prepare(sql).run(...args as never[]),runWithLastId:async(db:DatabaseSync,sql:string,args:unknown[]=[])=>({lastId:Number(db.prepare(sql).run(...args as never[]).lastInsertRowid)})}))
vi.mock('../../src/main/db/metadata',()=>({readWorksheetMetadata:()=>metadata}))
vi.mock('../../src/main/config/paths',()=>({getUniqueDataOutputPath:()=>{throw Error('本测试不写导出文件')}}))
vi.mock('../../src/main/core/permissions/permissions',()=>({assertPermission:()=>{if(!state.admin)throw Error('权限不足')}}))
import {exportHrWorksheets,previewHrWorksheets,applyHrWorksheets} from '../../src/main/services/hrWorksheetExchange'
import {getWorksheetLocalColumns,quoteIdentifier} from '../../src/main/db/schema'
beforeEach(()=>{
 state.admin=true;state.db=new DatabaseSync(':memory:');state.db.exec(`CREATE TABLE app_settings(key TEXT,value TEXT);INSERT INTO app_settings VALUES('unit','{"unitImportCode":"999991","unitFullName":"虚构学校"}');CREATE TABLE sync_conflicts(status TEXT,table_name TEXT);
 CREATE TABLE operation_batches(id INTEGER PRIMARY KEY,kind TEXT,target_type TEXT,target_name TEXT,reason TEXT,meta_json TEXT);
 CREATE TABLE record_change_logs(id INTEGER PRIMARY KEY,batch_id INTEGER,table_name TEXT,worksheet_name TEXT,record_id INTEGER,action TEXT,before_values TEXT,after_values TEXT);`)
 for(const t of hrTables){const m=metadata.find(s=>s.name===t.name)!;state.db.exec(`CREATE TABLE ${quoteIdentifier(t.name)}(id INTEGER PRIMARY KEY,sync_uid TEXT UNIQUE,raw_json TEXT,md_created_at TEXT,md_updated_at TEXT,${getWorksheetLocalColumns(m).map(c=>quoteIdentifier(c.columnName)).join(',')})`)}
})
afterEach(()=>state.db?.close())
it('统一档案版本3采纳、回执幂等、旧包与倒退来源拦截，回执写入失败回滚',async()=>{
 ensureHrProfileAdoptionSchema(state.db! as never)
 const pkg=hrProfileFixture(),plan=await previewHrWorksheets(pkg)
 state.db!.exec("CREATE TRIGGER fail_receipt BEFORE INSERT ON hr_profile_adoptions BEGIN SELECT RAISE(ABORT,'receipt failure');END")
 await expect(applyHrWorksheets(pkg,plan.fingerprint)).rejects.toThrow('receipt failure')
 expect(state.db!.prepare('SELECT COUNT(*) n FROM 人事信息').get()?.n).toBe(0)
 state.db!.exec('DROP TRIGGER fail_receipt')
 expect(await applyHrWorksheets(pkg,plan.fingerprint)).toEqual({changed:1})
 expect(await applyHrWorksheets(pkg,plan.fingerprint)).toEqual({changed:0})
 const receipt=JSON.parse(String(state.db!.prepare('SELECT receipt_json FROM hr_profile_adoptions').get()?.receipt_json))
 expect(receipt.actor).toBe('fixture-original-actor');expect(receipt.people[0].personUid).toBe('fixture-stable-person')
 const changed=structuredClone(pkg);changed.rows[0].values.备注='不同内容'
 await expect(applyHrWorksheets(changed,plan.fingerprint)).rejects.toThrow('编号')
 const legacy=await exportHrWorksheets();legacy.rows[0].values.备注='旧表覆盖'
 expect((await previewHrWorksheets(legacy)).changes[0].reason).toContain('旧七表')
 const next=structuredClone(pkg);next.profile!.exchangeUid='fixture-profile-2';next.profile!.people[0].revision=2;next.rows[0].base={...pkg.rows[0].values};next.rows[0].values.备注='新版'
 await applyHrWorksheets(next,(await previewHrWorksheets(next)).fingerprint)
 const stale=structuredClone(pkg);stale.profile!.exchangeUid='fixture-profile-3';stale.rows[0].base={...next.rows[0].values}
 expect((await previewHrWorksheets(stale)).changes[0].reason).toContain('来源版本')
 const financial=structuredClone(next);financial.rows[0].values.薪级=10
 await expect(previewHrWorksheets(financial)).rejects.toThrow('财务')
 const bad=structuredClone(pkg);bad.profile!.capabilities.push('unknown')
 await expect(previewHrWorksheets(bad)).rejects.toThrow('能力')
})
it('真实七表写入、重复采纳幂等、raw_json留存、导出及后续更新',async()=>{
 const pkg=hrExchangeFixture(),p=await previewHrWorksheets(pkg);expect(p.changes.every(c=>c.action==='insert')).toBe(true)
 expect(await applyHrWorksheets(pkg,p.fingerprint)).toEqual({changed:7})
 const same=await previewHrWorksheets(pkg);expect(await applyHrWorksheets(pkg,same.fingerprint)).toEqual({changed:0})
 const exported=await exportHrWorksheets();expect(exported.rows).toHaveLength(7)
 exported.rows[0].values={...exported.rows[0].values,备注:'核对后修改'}
 const update=await previewHrWorksheets(exported);expect(update.changes[0].action).toBe('update');await applyHrWorksheets(exported,update.fingerprint)
 expect((await exportHrWorksheets()).rows[0].values.备注).toBe('核对后修改')
 expect(state.db!.prepare('SELECT COUNT(*) n FROM record_change_logs').get()?.n).toBe(8)
 expect(String(state.db!.prepare('SELECT raw_json FROM 人事信息').get()?.raw_json)).toContain('核对后修改')
})
it('预览后变更、跨校、未解决同步冲突与非管理员拦截',async()=>{
 const pkg=hrExchangeFixture(),p=await previewHrWorksheets(pkg);await applyHrWorksheets(pkg,p.fingerprint)
 await expect(applyHrWorksheets(pkg,p.fingerprint)).rejects.toThrow('变化')
 await expect(previewHrWorksheets({...pkg,schoolCode:'999992'})).rejects.toThrow('学校')
 state.db!.exec("INSERT INTO sync_conflicts VALUES('open','教职工学历')");await expect(previewHrWorksheets(pkg)).rejects.toThrow('同步冲突')
 state.admin=false;await expect(exportHrWorksheets()).rejects.toThrow('权限')
})
it('缺少主表关联拒绝，写入失败全包回滚',async()=>{
 const pkg=hrExchangeFixture();const child={...pkg,rows:pkg.rows.slice(2)};expect((await previewHrWorksheets(child)).changes.every(c=>c.action==='conflict')).toBe(true)
 const p=await previewHrWorksheets(pkg);state.db!.exec("CREATE TRIGGER fail_fixture BEFORE INSERT ON 教职工学历 BEGIN SELECT RAISE(ABORT,'fixture failure');END")
 await expect(applyHrWorksheets(pkg,p.fingerprint)).rejects.toThrow('fixture failure');expect(state.db!.prepare('SELECT COUNT(*) n FROM 人事信息').get()?.n).toBe(0)
 expect(state.db!.prepare('SELECT COUNT(*) n FROM record_change_logs').get()?.n).toBe(0)
})

it('身份更正须完整事件、七表关联及工资冲突核对，采纳不改工资',async()=>{
  const initial=hrExchangeFixture(),plan=await previewHrWorksheets(initial);await applyHrWorksheets(initial,plan.fingerprint)
  const pkg=await exportHrWorksheets();pkg.version=2
  pkg.identityCorrections=[{id:'fixture-correction',personUid:'fixture-person',beforeIdentity:'FICTIONAL-A',beforeName:'虚构甲',identity:'FICTIONAL-B',name:'虚构更正甲',basis:'虚构身份更正依据',actor:'fixture-admin',effectiveDate:'2026-01-01',affected:pkg.rows.map(r=>({table:r.table,uid:r.uid}))}]
  for(const r of pkg.rows){r.values={...r.values,[hrTables.find(t=>t.name===r.table)!.identity]:'FICTIONAL-B',姓名:'虚构更正甲'}}
  for(const name of ['在职工资','退休工资','其他工资']){
    const m=metadata.find(s=>s.name===name)!;state.db!.exec(`CREATE TABLE ${quoteIdentifier(name)}(id INTEGER PRIMARY KEY,${getWorksheetLocalColumns(m).map(c=>quoteIdentifier(c.columnName)).join(',')})`)
  }
  const salary=metadata.find(s=>s.name==='在职工资')!,column=getWorksheetLocalColumns(salary).find(c=>c.field.name==='证件号码')!.columnName
  state.db!.prepare(`INSERT INTO "在职工资" (${quoteIdentifier(column)}) VALUES(?)`).run('FICTIONAL-B')
  const blocked=await previewHrWorksheets(pkg);expect(blocked.changes.every(c=>c.action==='conflict')).toBe(true)
  await expect(applyHrWorksheets(pkg,blocked.fingerprint)).rejects.toThrow('冲突')
  state.db!.exec('DELETE FROM 在职工资')
  await expect(previewHrWorksheets({...pkg,version:1,identityCorrections:undefined})).rejects.toThrow('身份')
  await expect(previewHrWorksheets({...pkg,rows:pkg.rows.slice(1)})).rejects.toThrow('不完整')
  const safe=await previewHrWorksheets(pkg);expect(safe.identityCorrections).toHaveLength(1)
  const before=state.db!.prepare('SELECT * FROM 在职工资').all();expect(await applyHrWorksheets(pkg,safe.fingerprint)).toEqual({changed:7})
  expect(state.db!.prepare('SELECT * FROM 在职工资').all()).toEqual(before)
  expect((await exportHrWorksheets()).rows.every(r=>r.values.姓名==='虚构更正甲')).toBe(true)
  expect(JSON.parse(String(state.db!.prepare('SELECT meta_json FROM operation_batches ORDER BY id DESC LIMIT 1').get()!.meta_json)).identityCorrections[0].basis).toBe('虚构身份更正依据')
  expect((await previewHrWorksheets(pkg)).changes.every(c=>c.action==='same')).toBe(true)
})
