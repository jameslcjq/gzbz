import type { DatabaseSync } from 'node:sqlite'
export function seedAuditHistory(db: DatabaseSync) {
  db.prepare(`INSERT INTO history_salary_periods(id,unit_key,unit_code,unit_name,year,month,row_count,salary_categories,snapshot_source,sealed,synced_at)
    VALUES(1,'999991|虚构学校','999991','虚构学校',2026,9,1,'[]','local',1,'2026-10-01 08:00:00'),
    (2,'999991|虚构学校','999991','虚构学校',2026,10,1,'[]','integrated',0,'2026-11-01 08:00:00'),
    (3,'999992|虚构其他学校','999992','虚构其他学校',2026,8,1,'[]','local',1,'2026-09-01 08:00:00')`).run()
  for(const [id,unit,batch] of [[1,'999991','正常工资'],[2,'999991','补发批次（待核实）'],[3,'999992','他校工资']] as const)
    db.prepare(`INSERT INTO history_salary_records(period_id,salary_type_id,salary_category,batch_id,batch_name,unit_code,name,id_card,row_index,values_json)
      VALUES(?,'local-active','在职','001',?,?,'虚构甲','TEST-A',1,'{}')`).run(id,batch,unit)
}
