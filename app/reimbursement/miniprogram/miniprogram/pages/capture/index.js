const { parseInvoiceQrText } = require('../../utils/invoiceQr')
const { uploadInvoiceCapture, listAccountSubjects } = require('../../utils/api')
const { randomId } = require('../../utils/id')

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

Page({
  data: {
    unitName: '未选择单位',
    qrRaw: '',
    form: { ...emptyForm },
    remark: '',
    reimburserName: '',
    subjects: [],
    subjectNames: [],
    subjectIndex: -1,
    accountSubject: '',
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
      this.setData({ subjects: [], subjectNames: [] })
      return
    }
    this._subjectsTenantId = unit.id
    listAccountSubjects({ tenant_id: unit.id })
      .then((res) => {
        const subjects = (res && Array.isArray(res.subjects)) ? res.subjects : []
        const subjectNames = subjects.map((item) => item.name)
        const index = subjectNames.indexOf(this.data.accountSubject)
        this.setData({
          subjects,
          subjectNames,
          subjectIndex: index
        })
      })
      .catch(() => {
        // 科目拉取失败不阻断扫码，仅清空可选项。
        this.setData({ subjects: [], subjectNames: [], subjectIndex: -1 })
      })
  },

  onSubjectChange(event) {
    const index = Number(event.detail.value)
    const name = this.data.subjectNames[index] || ''
    this.setData({ subjectIndex: index, accountSubject: name })
  },

  clearSubject() {
    this.setData({ subjectIndex: -1, accountSubject: '' })
  },

  scanInvoice() {
    wx.scanCode({
      scanType: ['qrCode'],
      success: (res) => {
        const qrRaw = res.result || ''
        const fields = parseInvoiceQrText(qrRaw)
        if (!Object.keys(fields).length) {
          wx.showToast({ title: '未识别发票二维码', icon: 'none' })
        }
        this.setData({
          qrRaw,
          form: { ...emptyForm, ...fields },
          editorOpen: !Object.keys(fields).length
        })
      }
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

  clearForm() {
    this.setData({
      qrRaw: '',
      form: { ...emptyForm },
      remark: '',
      reimburserName: '',
      subjectIndex: -1,
      accountSubject: '',
      editorOpen: false
    })
  },

  submitCapture() {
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

    this.setData({ submitting: true })
    uploadInvoiceCapture({
      tenant_id: unit.id,
      client_request_id: randomId('cap'),
      qr_raw: this.data.qrRaw,
      fields: this.data.form,
      reimburser_name: this.data.reimburserName,
      account_subject: this.data.accountSubject,
      remark: this.data.remark
    })
      .then((res) => {
        const amount = res.total_amount || res.amount_without_tax || '-'
        const seller = res.seller_name || '未返回销方'
        const verifyText = res.verify_status === 'verified'
          ? '查验成功'
          : res.verify_message || '已上传'
        const statusText = res.status === 'buyer_mismatch'
          ? '\n\n提示：发票购方与当前登录单位不一致，电脑端会同步提醒但不自动入库。'
          : ''
        wx.showModal({
          title: res.status === 'buyer_mismatch' ? '购方不一致' : verifyText,
          content: `销方：${seller}\n购方：${res.buyer_name || '-'}\n金额：${amount}${statusText}`,
          cancelText: '继续扫码',
          confirmText: '查看记录',
          success: (modalRes) => {
            if (modalRes.confirm && res.id) {
              wx.navigateTo({ url: `/pages/records/detail?id=${encodeURIComponent(res.id)}` })
            }
          }
        })
        this.clearForm()
      })
      .catch((error) => {
        wx.showModal({
          title: '上传失败',
          content: error.message || String(error),
          showCancel: false
        })
      })
      .finally(() => {
        this.setData({ submitting: false })
      })
  }
})
