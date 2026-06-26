Page({
  data: {
    units: []
  },

  onShow() {
    this.setData({
      units: wx.getStorageSync('units') || []
    })
  },

  selectUnit(event) {
    const index = Number(event.currentTarget.dataset.index)
    const unit = this.data.units[index]
    if (!unit) return
    getApp().setCurrentUnit(unit)
    wx.showToast({ title: '已切换', icon: 'success' })
    setTimeout(() => wx.switchTab({ url: '/pages/capture/index' }), 300)
  }
})
