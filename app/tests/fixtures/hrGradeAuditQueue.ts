export function auditTaskFixture(id: string, parent: string | null = null) {
  return {sync_uid:id,request_id:id,school_code:'999991',school_name:'虚构学校',person_identity:'TEST-A',period:'2026-11',source_fingerprint:'a'.repeat(64),rule_fingerprint:'b'.repeat(64),payload_json:'{"identity":"TEST-A","name":"虚构甲"}',origin_actor:'fixture-operator',origin_node:'fixture-A',created_at:'2026-11-14T00:00:00Z',state:'ready',receipt_json:null,last_error:'',supersedes_uid:parent}
}
