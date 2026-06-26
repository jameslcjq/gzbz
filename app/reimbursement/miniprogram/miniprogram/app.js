App({
  globalData: {
    apiBase: 'https://jyj.yunbg.vip',
    token: '',
    currentUser: null,
    currentUnit: null
  },

  onLaunch() {
    this.globalData.apiBase = wx.getStorageSync('apiBase') || this.globalData.apiBase
    this.globalData.token = wx.getStorageSync('token') || ''
    this.globalData.currentUser = wx.getStorageSync('currentUser') || null
    this.globalData.currentUnit = wx.getStorageSync('currentUnit') || null
  },

  setSession(token, units, user) {
    this.globalData.token = token || ''
    wx.setStorageSync('token', this.globalData.token)
    this.globalData.currentUser = user || null
    wx.setStorageSync('currentUser', this.globalData.currentUser)
    if (Array.isArray(units)) {
      wx.setStorageSync('units', units)
      const current = this.globalData.currentUnit
      const next = units.find((unit) => current && unit.id === current.id) || units[0] || null
      this.setCurrentUnit(next)
    }
  },

  setCurrentUnit(unit) {
    this.globalData.currentUnit = unit || null
    wx.setStorageSync('currentUnit', this.globalData.currentUnit)
  },

  setApiBase(apiBase) {
    this.globalData.apiBase = String(apiBase || '').replace(/\/+$/, '')
    wx.setStorageSync('apiBase', this.globalData.apiBase)
  }
})
