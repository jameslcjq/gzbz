function getAppState() {
  const app = getApp()
  return app.globalData || {}
}

function buildUrl(path) {
  const state = getAppState()
  const apiBase = String(state.apiBase || '').replace(/\/+$/, '')
  if (!apiBase) throw new Error('请先配置服务地址')
  return `${apiBase}${path.startsWith('/') ? path : `/${path}`}`
}

function request(options) {
  const state = getAppState()
  return new Promise((resolve, reject) => {
    let url = ''
    try {
      url = buildUrl(options.url)
    } catch (error) {
      reject(error)
      return
    }

    const requestOptions = {
      url,
      method: options.method || 'GET',
      data: options.data || {},
      header: {
        'content-type': 'application/json',
        ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
        ...(options.header || {})
      },
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data)
          return
        }
        reject(new Error((res.data && (res.data.message || res.data.error)) || `请求失败：${res.statusCode}`))
      },
      fail(error) {
        const message = String(error.errMsg || error.message || '网络请求失败')
        if (/timeout/i.test(message)) {
          reject(new Error(options.timeoutMessage || '请求超时，请检查网络后重试'))
          return
        }
        reject(new Error(message))
      }
    }
    if (options.timeout) requestOptions.timeout = options.timeout
    wx.request(requestOptions)
  })
}

function loginWithWechatCode(code, credentials) {
  return request({
    url: '/api/fpgl/mp/session',
    method: 'POST',
    data: {
      code,
      account: credentials && credentials.account,
      password: credentials && credentials.password
    }
  })
}

function uploadInvoiceCapture(payload) {
  return request({
    url: '/api/fpgl/mp/invoice-captures',
    method: 'POST',
    data: payload
  })
}

function listInvoiceCaptures(params) {
  const query = Object.keys(params || {})
    .filter((key) => params[key] !== undefined && params[key] !== '')
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
    .join('&')
  return request({
    url: `/api/fpgl/mp/invoice-captures${query ? `?${query}` : ''}`
  })
}

function getInvoiceCapture(id, params) {
  const query = Object.keys(params || {})
    .filter((key) => params[key] !== undefined && params[key] !== '')
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
    .join('&')
  return request({
    url: `/api/fpgl/mp/invoice-captures/${encodeURIComponent(id)}${query ? `?${query}` : ''}`
  })
}

function listAccountSubjects(params) {
  const query = Object.keys(params || {})
    .filter((key) => params[key] !== undefined && params[key] !== '')
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
    .join('&')
  return request({
    url: `/api/fpgl/mp/account-subjects${query ? `?${query}` : ''}`,
    timeout: 8000,
    timeoutMessage: '记账科目加载超时，请点“刷新”重试'
  })
}

function uploadCaptureAttachment(captureId, filePath, formData) {
  const state = getAppState()
  return new Promise((resolve, reject) => {
    let url = ''
    try {
      url = buildUrl(`/api/fpgl/mp/invoice-captures/${encodeURIComponent(captureId)}/attachments`)
    } catch (error) {
      reject(error)
      return
    }

    wx.uploadFile({
      url,
      filePath,
      name: 'file',
      formData: formData || {},
      header: {
        ...(state.token ? { Authorization: `Bearer ${state.token}` } : {})
      },
      success(res) {
        let data = {}
        try {
          data = res.data ? JSON.parse(res.data) : {}
        } catch (error) {
          reject(new Error('上传返回格式异常'))
          return
        }
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(data)
          return
        }
        reject(new Error((data && (data.message || data.error)) || `上传失败：${res.statusCode}`))
      },
      fail(error) {
        reject(new Error(error.errMsg || '上传失败'))
      }
    })
  })
}

function changePassword(payload) {
  return request({
    url: '/api/fpgl/mp/password',
    method: 'POST',
    data: {
      old_password: payload && payload.old_password,
      new_password: payload && payload.new_password
    }
  })
}

module.exports = {
  loginWithWechatCode,
  uploadInvoiceCapture,
  listInvoiceCaptures,
  getInvoiceCapture,
  listAccountSubjects,
  uploadCaptureAttachment,
  changePassword
}
