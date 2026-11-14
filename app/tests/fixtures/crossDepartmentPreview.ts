export function crossDepartmentPreview(emptyMaster = false) {
  return {
    masterRows: emptyMaster ? 0 : 1, updatableRows: 1,
    insertRows: emptyMaster ? 1 : 0, updateRows: emptyMaster ? 0 : 1,
    missingIdCardRows: 0, missingLookupRows: 0, missingMasterRows: 0,
    diffs: [{
      idCard: 'FICTIONAL-CROSS-001', name: '虚构核对甲', sourceRecordId: 11,
      townshipRecordId: 11, masterRecordId: emptyMaster ? undefined : 21,
      action: emptyMaster ? 'insert' : 'update',
      changes: [{ fieldName: '单位名称', currentValue: emptyMaster ? '' : '虚构原单位', nextValue: '虚构新单位' }]
    }]
  }
}
