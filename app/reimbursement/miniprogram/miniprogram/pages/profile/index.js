const { loginWithWechatCode, changePassword } = require('../../utils/api')

Page({
  data: {
    apiBase: '',
    account: '',
    password: '',
    currentAccount: '',
    oldPassword: '',
    newPassword: '',
    confirmPassword: '',
    unitName: '未选择单位',
    loggingIn: false,
    changingPassword: false
  },

  onShow() {
    const app = getApp()
    const unit = app.globalData.currentUnit
    const user = app.globalData.currentUser
    this.setData({
      apiBase: app.globalData.apiBase || '',
      account: wx.getStorageSync('mpLoginAccount') || '',
      currentAccount: user && user.account ? user.account : '',
      unitName: unit && unit.name ? unit.name : '未选择单位'
    })
  },

  onApiBaseInput(event) {
    this.setData({ apiBase: event.detail.value })
  },

  onAccountInput(event) {
    this.setData({ account: event.detail.value })
  },

  onPasswordInput(event) {
    this.setData({ password: event.detail.value })
  },

  onOldPasswordInput(event) {
    this.setData({ oldPassword: event.detail.value })
  },

  onNewPasswordInput(event) {
    this.setData({ newPassword: event.detail.value })
  },

  onConfirmPasswordInput(event) {
    this.setData({ confirmPassword: event.detail.value })
  },

  saveApiBase() {
    getApp().setApiBase(this.data.apiBase)
    wx.setStorageSync('mpLoginAccount', this.data.account)
    wx.showToast({ title: '已保存', icon: 'success' })
  },

  login() {
    getApp().setApiBase(this.data.apiBase)
    wx.setStorageSync('mpLoginAccount', this.data.account)
    if (!this.data.account || !this.data.password) {
      wx.showToast({ title: '请输入账号密码', icon: 'none' })
      return
    }
    if (!/^1\d{10}$/.test(this.data.account)) {
      wx.showToast({ title: '请输入手机号', icon: 'none' })
      return
    }
    this.setData({ loggingIn: true })
    wx.login({
      success: ({ code }) => {
        loginWithWechatCode(code, {
          account: this.data.account,
          password: this.data.password
        })
          .then((res) => {
            const units = res.units || []
            getApp().setSession(res.token, units, res.user)
            const unit = getApp().globalData.currentUnit
            this.setData({
              password: '',
              currentAccount: res.user && res.user.account ? res.user.account : this.data.account,
              unitName: unit && unit.name ? unit.name : '未选择单位'
            })
            if (!units.length) {
              wx.showModal({
                title: '暂无单位',
                content: '当前账号还没有绑定单位。',
                showCancel: false
              })
              return
            }
            wx.showToast({ title: '已登录', icon: 'success' })
          })
          .catch((error) => {
            wx.showModal({
              title: '登录失败',
              content: error.message || String(error),
              showCancel: false
            })
          })
          .finally(() => this.setData({ loggingIn: false }))
      },
      fail: (error) => {
        this.setData({ loggingIn: false })
        wx.showModal({
          title: '登录失败',
          content: error.errMsg || '微信登录失败',
          showCancel: false
        })
      }
    })
  },

  submitPasswordChange() {
    if (!getApp().globalData.token) {
      wx.showToast({ title: '请先登录', icon: 'none' })
      return
    }
    if (!this.data.oldPassword || !this.data.newPassword) {
      wx.showToast({ title: '请输入密码', icon: 'none' })
      return
    }
    if (this.data.newPassword.length < 6) {
      wx.showToast({ title: '新密码至少6位', icon: 'none' })
      return
    }
    if (this.data.newPassword !== this.data.confirmPassword) {
      wx.showToast({ title: '两次密码不一致', icon: 'none' })
      return
    }
    this.setData({ changingPassword: true })
    changePassword({
      old_password: this.data.oldPassword,
      new_password: this.data.newPassword
    })
      .then(() => {
        this.setData({
          oldPassword: '',
          newPassword: '',
          confirmPassword: ''
        })
        wx.showToast({ title: '已修改', icon: 'success' })
      })
      .catch((error) => {
        wx.showModal({
          title: '修改失败',
          content: error.message || String(error),
          showCancel: false
        })
      })
      .finally(() => this.setData({ changingPassword: false }))
  },

  goUnit() {
    wx.navigateTo({ url: '/pages/unit/index' })
  }
})
