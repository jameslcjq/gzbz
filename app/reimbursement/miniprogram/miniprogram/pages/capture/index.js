const { parseInvoiceQrText } = require('../../utils/invoiceQr')
const { uploadInvoiceCapture, listAccountSubjects } = require('../../utils/api')
const { randomId } = require('../../utils/id')

const COMMON_SUBJECT_LIMIT = 8
const SUBJECT_ACTION_MORE = '__more_subjects__'
const SUBJECT_ACTION_LESS = '__less_subjects__'

const emptyForm = {
  invoice_type: '',
  invoice_code: '',
  invoice_no: '',
  issue_date: '',
  check_code: '',
  total_amount: '',
  amount_without_tax: '',
  tax_amount: '',
  seller_name: '',
  seller_tax_no: '',
  buyer_name: '',
  buyer_tax_no: ''
}

function todayText() {
  const date = new Date()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function configuredCommonSubjects(subjects) {
  return subjects.filter((item) => Number(item && item.is_common || 0) === 1)
}

function commonSubjects(subjects) {
  const configured = configuredCommonSubjects(subjects)
  return configured.length ? configured : subjects.slice(0, COMMON_SUBJECT_LIMIT)
}

function subjectOptionsForSelection(subjects, selectedName, showAll) {
  if (!Array.isArray(subjects) || !subjects.length) return []
  const common = commonSubjects(subjects)
  const hasMore = subjects.length > common.length
  if (showAll || !hasMore) return subjects
  const selected = String(selectedName || '').trim()
  if (!selected || common.some((item) => item.name === selected)) return common
  const selectedSubject = subjects.find((item) => item.name === selected)
  return selectedSubject ? common.concat(selectedSubject) : common
}

function buildSubjectState(subjects, selectedName, showAll) {
  const list = Array.isArray(subjects) ? subjects : []
  const common = commonSubjects(list)
  const hasMore = list.length > common.length
  const visible = subjectOptionsForSelection(list, selectedName, showAll)
  const visibleNames = visible.map((item) => item.name)
  const moreCount = Math.max(0, list.length - common.length)
  const actualShowAll = Boolean(showAll && hasMore)
  const actionLabel = actualShowAll ? '收起常用科目' : `更多科目（${moreCount}）`
  const subjectNames = hasMore ? visibleNames.concat(actionLabel) : visibleNames
  const subjectOptionActions = visibleNames.map(() => '').concat(hasMore ? [actualShowAll ? SUBJECT_ACTION_LESS : SUBJECT_ACTION_MORE] : [])
  const selectedIndex = visibleNames.indexOf(selectedName)
  return {
    subjectNames,
    subjectOptionActions,
    subjectIndex: selectedIndex,
    subjectPickerIndex: selectedIndex >= 0 ? selectedIndex : 0,
    showAllSubjects: actualShowAll,
    subjectPlaceholder: subjectNames.length
      ? (actualShowAll ? '点击选择记账科目' : '点击选择常用科目')
      : '暂无可选科目',
    subjectsStatusText: list.length
      ? (actualShowAll ? `已显示全部 ${list.length} 个科目` : `常用科目 ${common.length} 个`)
      : '暂无可选科目'
  }
}

function shouldWarnCaptureResult(result) {
  const status = String(result && result.status || '')
  const verifyStatus = String(result && result.verify_status || '')
  return status === 'buyer_mismatch'
    || status === 'error'
    || status === 'rejected'
    || verifyStatus === 'failed'
    || verifyStatus === 'error'
    || verifyStatus === 'skipped'
}

function captureWarningTitle(result) {
  const status = String(result && result.status || '')
  const verifyStatus = String(result && result.verify_status || '')
  if (status === 'buyer_mismatch') return '购方不一致'
  if (verifyStatus === 'failed') return '查验失败'
  if (verifyStatus === 'error') return '查验异常'
  if (verifyStatus === 'skipped') return '未能查验'
  return '保存提醒'
}

function captureWarningContent(result, subject) {
  const amount = result.total_amount || result.amount_without_tax || '-'
  const seller = result.seller_name || '未返回销方'
  const message = result.verify_message || result.message || ''
  const lines = [
    message || '发票已保存，请后续核对。',
    `记账科目：${subject || '未选择'}`,
    `销方：${seller}`,
    `购方：${result.buyer_name || '-'}`,
    `金额：${amount}`
  ]
  if (result.status === 'buyer_mismatch') {
    lines.push('', '提示：发票购方与当前登录单位不一致，电脑端会同步提醒但不自动入库。')
  }
  return lines.join('\n')
}

Page({
  data: {
    unitName: '未选择单位',
    qrRaw: '',
    form: { ...emptyForm },
    manualMode: false,
    manualPayeeName: '',
    manualAmount: '',
    remark: '',
    reimburserName: '',
    subjects: [],
    subjectNames: [],
    subjectOptionActions: [],
    subjectIndex: -1,
    subjectPickerIndex: 0,
    accountSubject: '',
    showAllSubjects: false,
    subjectPlaceholder: '暂无可选科目',
    subjectsLoading: false,
    subjectsStatusText: '请先登录并选择单位',
    editorOpen: false,
    submitting: false
  },

  onShow() {
    const app = getApp()
    const unit = app.globalData.currentUnit
    this.setData({
      unitName: unit && unit.name ? unit.name : '未选择单位'
    })
    this.loadSubjects()
  },

  loadSubjects() {
    const app = getApp()
    const unit = app.globalData.currentUnit
    if (!unit || !unit.id) {
      this._subjectsTenantId = ''
      this.setData({
        subjects: [],
        subjectNames: [],
        subjectOptionActions: [],
        subjectIndex: -1,
        subjectPickerIndex: 0,
        showAllSubjects: false,
        subjectPlaceholder: '暂无可选科目',
        subjectsLoading: false,
        subjectsStatusText: '请先登录并选择单位'
      })
      return
    }
    const tenantId = unit.id
    this._subjectsTenantId = tenantId
    this.setData({
      subjectsLoading: true,
      subjectsStatusText: '正在加载记账科目...'
    })
    listAccountSubjects({ tenant_id: unit.id })
      .then((res) => {
        if (this._subjectsTenantId !== tenantId) return
        const subjects = (res && Array.isArray(res.subjects)) ? res.subjects : []
        this.setData({
          subjects,
          ...buildSubjectState(subjects, this.data.accountSubject, this.data.showAllSubjects)
        })
      })
      .catch((error) => {
        if (this._subjectsTenantId !== tenantId) return
        // 科目拉取失败不阻断扫码，但要把原因显示出来，避免误以为控件丢了。
        this.setData({
          subjects: [],
          subjectNames: [],
          subjectOptionActions: [],
          subjectIndex: -1,
          subjectPickerIndex: 0,
          showAllSubjects: false,
          subjectPlaceholder: '暂无可选科目',
          subjectsStatusText: `记账科目加载失败：${error.message || '请稍后重试'}`
        })
        console.warn('[capture] load account subjects failed: ' + (error.message || String(error)))
      })
      .finally(() => {
        if (this._subjectsTenantId === tenantId) {
          this.setData({ subjectsLoading: false })
        }
      })
  },

  reloadSubjects() {
    this.loadSubjects()
  },

  onSubjectChange(event) {
    const index = Number(event.detail.value)
    const action = this.data.subjectOptionActions[index]
    if (action === SUBJECT_ACTION_MORE) {
      this.setData(buildSubjectState(this.data.subjects, this.data.accountSubject, true))
      return
    }
    if (action === SUBJECT_ACTION_LESS) {
      this.setData(buildSubjectState(this.data.subjects, this.data.accountSubject, false))
      return
    }
    const name = this.data.subjectNames[index] || ''
    this.setData({
      accountSubject: name,
      ...buildSubjectState(this.data.subjects, name, false)
    })
  },

  clearSubject() {
    this.setData({
      accountSubject: '',
      ...buildSubjectState(this.data.subjects, '', false)
    })
  },

  scanInvoice() {
    if (this._submittingLock || this.data.submitting) return
    wx.scanCode({
      scanType: ['qrCode'],
      success: (res) => {
        const qrRaw = res.result || ''
        const fields = parseInvoiceQrText(qrRaw)
        if (!Object.keys(fields).length) {
          wx.showToast({ title: '未识别发票二维码', icon: 'none' })
        }
        this._draftRequestId = randomId('cap')
        this.setData({
          qrRaw,
          form: { ...emptyForm, ...fields },
          manualMode: false,
          editorOpen: !Object.keys(fields).length
        })
      }
    })
  },

  openManualAdd() {
    if (this._submittingLock || this.data.submitting) return
    this._draftRequestId = randomId('manual')
    this.setData({
      manualMode: true,
      qrRaw: '',
      form: { ...emptyForm },
      manualPayeeName: '',
      manualAmount: '',
      reimburserName: '',
      remark: '',
      editorOpen: false
    })
  },

  closeManualAdd() {
    if (this._submittingLock || this.data.submitting) return
    this._draftRequestId = ''
    this.setData({
      manualMode: false,
      manualPayeeName: '',
      manualAmount: '',
      remark: ''
    })
  },

  toggleEditor() {
    this.setData({ editorOpen: !this.data.editorOpen })
  },

  onInput(event) {
    const field = event.currentTarget.dataset.field
    this.setData({
      [`form.${field}`]: event.detail.value
    })
  },

  onRemarkInput(event) {
    this.setData({ remark: event.detail.value })
  },

  onReimburserInput(event) {
    this.setData({ reimburserName: event.detail.value })
  },

  onManualPayeeInput(event) {
    this.setData({ manualPayeeName: event.detail.value })
  },

  onManualAmountInput(event) {
    this.setData({ manualAmount: event.detail.value })
  },

  clearForm() {
    if (this._submittingLock || this.data.submitting) return
    this._draftRequestId = ''
    this.setData({
      qrRaw: '',
      form: { ...emptyForm },
      manualMode: false,
      manualPayeeName: '',
      manualAmount: '',
      remark: '',
      reimburserName: '',
      subjectIndex: -1,
      subjectPickerIndex: 0,
      accountSubject: '',
      ...buildSubjectState(this.data.subjects, '', false),
      editorOpen: false
    })
  },

  resetForNextScan() {
    this._draftRequestId = ''
    const accountSubject = this.data.accountSubject
    this.setData({
      qrRaw: '',
      form: { ...emptyForm },
      manualMode: false,
      manualPayeeName: '',
      manualAmount: '',
      remark: '',
      reimburserName: '',
      accountSubject,
      ...buildSubjectState(this.data.subjects, accountSubject, false),
      editorOpen: false
    })
  },

  submitManualCapture() {
    if (this._submittingLock || this.data.submitting) return
    const app = getApp()
    const unit = app.globalData.currentUnit
    if (!unit || !unit.id) {
      wx.showModal({
        title: '请选择单位',
        content: '新增前需要先选择或绑定单位。',
        showCancel: false,
        success: () => wx.switchTab({ url: '/pages/profile/index' })
      })
      return
    }

    const payeeName = String(this.data.manualPayeeName || '').trim()
    const amountText = String(this.data.manualAmount || '').trim()
    const amount = Number(amountText.replace(/,/g, ''))
    if (!payeeName) {
      wx.showToast({ title: '请输入收款人', icon: 'none' })
      return
    }
    if (!this.data.accountSubject) {
      wx.showToast({ title: '请选择记账科目', icon: 'none' })
      return
    }
    if (!amountText || !Number.isFinite(amount) || amount <= 0) {
      wx.showToast({ title: '请输入金额', icon: 'none' })
      return
    }

    if (!this._draftRequestId) {
      this._draftRequestId = randomId('manual')
    }
    const clientRequestId = this._draftRequestId
    const remark = String(this.data.remark || '').trim()
    this._submittingLock = true
    this.setData({ submitting: true })
    uploadInvoiceCapture({
      tenant_id: unit.id,
      client_request_id: clientRequestId,
      qr_raw: `MANUAL:${clientRequestId}`,
      fields: {
        ...emptyForm,
        invoice_type: '手工录入',
        issue_date: todayText(),
        total_amount: amountText,
        amount_without_tax: amountText,
        seller_name: payeeName
      },
      account_subject: this.data.accountSubject,
      remark: remark ? `手机手工新增：${remark}` : '手机手工新增'
    })
      .then((res) => {
        this._draftRequestId = randomId('manual')
        wx.showModal({
          title: '已保存',
          content: `收款人：${payeeName}\n记账科目：${this.data.accountSubject}\n金额：${res.total_amount || amountText}`,
          cancelText: '继续新增',
          confirmText: '查看记录',
          success: (modalRes) => {
            if (modalRes.confirm && res.id) {
              wx.navigateTo({ url: `/pages/records/detail?id=${encodeURIComponent(res.id)}` })
            } else {
              this.openManualAdd()
            }
          }
        })
        if (!this.data.manualMode) return
        this.setData({
          manualPayeeName: '',
          manualAmount: '',
          remark: ''
        })
      })
      .catch((error) => {
        wx.showModal({
          title: '保存失败',
          content: error.message || String(error),
          showCancel: false
        })
      })
      .finally(() => {
        this._submittingLock = false
        this.setData({ submitting: false })
      })
  },

  submitCapture() {
    if (this._submittingLock || this.data.submitting) return
    const app = getApp()
    const unit = app.globalData.currentUnit
    if (!unit || !unit.id) {
      wx.showModal({
        title: '请选择单位',
        content: '上传前需要先选择或绑定单位。',
        showCancel: false,
        success: () => wx.switchTab({ url: '/pages/profile/index' })
      })
      return
    }

    if (!this.data.qrRaw) {
      wx.showToast({ title: '请先扫码', icon: 'none' })
      return
    }

    if (!this._draftRequestId) {
      this._draftRequestId = randomId('cap')
    }
    const clientRequestId = this._draftRequestId
    this._submittingLock = true
    this.setData({ submitting: true })
    uploadInvoiceCapture({
      tenant_id: unit.id,
      client_request_id: clientRequestId,
      qr_raw: this.data.qrRaw,
      fields: this.data.form,
      reimburser_name: this.data.reimburserName,
      account_subject: this.data.accountSubject,
      remark: this.data.remark
    })
      .then((res) => {
        this._draftRequestId = ''
        const subject = this.data.accountSubject || '未选择'
        if (shouldWarnCaptureResult(res)) {
          wx.showModal({
            title: captureWarningTitle(res),
            content: captureWarningContent(res, subject),
            showCancel: false,
            confirmText: '继续扫码',
            success: () => {
              this.resetForNextScan()
            }
          })
          return
        }
        this.resetForNextScan()
        wx.showToast({
          title: '已保存',
          icon: 'success',
          duration: 800
        })
      })
      .catch((error) => {
        wx.showModal({
          title: '上传失败',
          content: error.message || String(error),
          showCancel: false
        })
      })
      .finally(() => {
        this._submittingLock = false
        this.setData({ submitting: false })
      })
  }
})
