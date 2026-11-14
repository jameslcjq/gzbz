import type { AppointmentData, StandardData } from '../../src/shared/hrSalaryGradeEvidence'

export const appointmentFixture = (): AppointmentData => ({
  personnel_id: 1, identity_snapshot: 'FICTIONAL-A', name_snapshot: '虚构甲', post_category: 'professional', post_level: 7,
  effective_date: '2026-09-15', salary_from_period: '202610', salary_to_period: '', basis_document: '虚构聘任文件',
  confirmed_by: '虚构确认人', confirmed_at: '2026-09-20', status: 'confirmed', change_reason: ''
})
export const standardFixture = (): StandardData => ({
  version_code: 'TEST-2026', version_name: '虚构标准', post_category: 'professional', salary_category_code: 'TEST-C',
  salary_category_name: '虚构工资类别', applicable_scope: 'TEST-U', valid_from_period: '202601', valid_to_period: '',
  rates: [{ level: 7, amount_cents: 335600 }, { level: 8, amount_cents: 293500 }], basis_document: '虚构标准文件',
  confirmed_by: '虚构确认人', confirmed_at: '2026-01-01', status: 'confirmed', change_reason: ''
})
export const evidenceMeta = (sync_uid: string) => ({ sync_uid, fingerprint: 'test-fingerprint', recorded_by: 'test-admin', created_at: '2026-11-13', updated_at: '2026-11-13', supersedes_uid: '', voided_by: '', voided_at: '', void_reason: '' })
export function webAppointmentFixture() {
  const { personnel_id, ...data } = appointmentFixture()
  return { format: 'gongzi.hr-submission' as const, version: 1 as const, id: '12345678-1234-4567-8901-123456789012', schoolCode: 'TEST-U', schoolName: '虚构学校', kind: 'appointment' as const, data, submittedBy: 'fixture-hr', reviewedBy: 'fixture-finance', reviewedAt: '2026-11-13T00:00:00.000Z', reviewNote: '虚构核对通过' }
}
