const { listInvoiceCaptures } = require('../../utils/api')

Page({
  data: {
    unitName: '未选择单位',
    loading: false,
    items: [],
    statusText: {
      pending: '待处理',
      buyer_mismatch: '购方不一致',
      pulled: '处理中',
      imported: '已导入',
      duplicate: '重复',
      rejected: '驳回',
      error: '异常'
    }
  },

  onShow() {
    const app = getApp()
    const unit = app.globalData.currentUnit
    this.setData({
      unitName: unit && unit.name ? unit.name : '未选择单位'
    })
    if (unit && unit.id) this.loadRecords()
  },

  onPullDownRefresh() {
    this.loadRecords().finally(() => wx.stopPullDownRefresh())
  },

  loadRecords() {
    const app = getApp()
    const unit = app.globalData.currentUnit
    if (!unit || !unit.id) {
      this.setData({ items: [] })
      return Promise.resolve()
    }

    this.setData({ loading: true })
    return listInvoiceCaptures({ tenant_id: unit.id })
      .then((res) => {
        const statusText = this.data.statusText
        const items = (res.items || []).map((item) => ({
          ...item,
          display_amount: item.total_amount || item.amount_without_tax || '-',
          amount_label: item.total_amount ? '价税合计' : item.amount_without_tax ? '不含税金额' : '金额',
          seller_label: item.seller_name || '等待查验返回销方',
          verify_label: item.verify_status === 'verified'
            ? '已查验'
            : item.verify_status === 'failed'
              ? '查验失败'
              : item.verify_status === 'error'
                ? '查验异常'
                : '',
          verify_text: item.verify_status
            ? `${item.verify_status === 'verified' ? '已查验' : item.verify_status === 'failed' ? '查验失败' : item.verify_status === 'error' ? '查验异常' : item.verify_status}${item.verify_message ? `，${item.verify_message}` : ''}`
            : '',
          status_label: statusText[item.status] || item.status || '未知',
          status_class: item.status === 'buyer_mismatch' || item.status === 'error' || item.status === 'rejected' || item.verify_status === 'failed' || item.verify_status === 'error'
            ? 'error'
            : ''
        }))
        this.setData({ items })
      })
      .catch((error) => {
        wx.showToast({ title: error.message || '加载失败', icon: 'none' })
      })
      .finally(() => {
        this.setData({ loading: false })
      })
  },

  openDetail(event) {
    const id = event.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({ url: `/pages/records/detail?id=${encodeURIComponent(id)}` })
  }
})
