const { getInvoiceCapture, uploadCaptureAttachment } = require('../../utils/api')

const IMAGE_UPLOAD_QUALITY = 65

function formatAmount(item) {
  if (!item) return '-'
  return item.total_amount || item.amount_without_tax || '-'
}

function chooseImages() {
  return new Promise((resolve, reject) => {
    if (wx.chooseMedia) {
      wx.chooseMedia({
        count: 6,
        mediaType: ['image'],
        sourceType: ['camera', 'album'],
        sizeType: ['compressed'],
        success: (res) => resolve((res.tempFiles || []).map((file) => file.tempFilePath).filter(Boolean)),
        fail: reject
      })
      return
    }
    wx.chooseImage({
      count: 6,
      sourceType: ['camera', 'album'],
      sizeType: ['compressed'],
      success: (res) => resolve(res.tempFilePaths || []),
      fail: reject
    })
  })
}

function getFileSize(filePath) {
  return new Promise((resolve) => {
    if (!wx.getFileInfo) {
      resolve(0)
      return
    }
    wx.getFileInfo({
      filePath,
      success: (res) => resolve(Number(res.size || 0)),
      fail: () => resolve(0)
    })
  })
}

function compressImage(filePath) {
  return new Promise((resolve) => {
    if (!wx.compressImage) {
      resolve(filePath)
      return
    }
    wx.compressImage({
      src: filePath,
      quality: IMAGE_UPLOAD_QUALITY,
      success: (res) => resolve(res.tempFilePath || filePath),
      fail: () => resolve(filePath)
    })
  })
}

async function prepareUploadImage(filePath) {
  const originalSize = await getFileSize(filePath)
  const compressedPath = await compressImage(filePath)
  if (compressedPath === filePath) {
    return {
      filePath,
      originalSize,
      compressedSize: originalSize,
      compressed: false
    }
  }
  const compressedSize = await getFileSize(compressedPath)
  const shouldUseCompressed = !originalSize || (compressedSize > 0 && compressedSize < originalSize)
  return {
    filePath: shouldUseCompressed ? compressedPath : filePath,
    originalSize,
    compressedSize: compressedSize || originalSize,
    compressed: shouldUseCompressed
  }
}

function prepareUploadImages(paths) {
  return paths.reduce((chain, filePath) => {
    return chain.then((items) => prepareUploadImage(filePath).then((item) => items.concat(item)))
  }, Promise.resolve([]))
}

Page({
  data: {
    id: '',
    unitName: '未选择单位',
    loading: false,
    uploading: false,
    item: null,
    fields: [],
    attachments: [],
    displayAmount: '-',
    verifyText: '',
    statusLabel: '',
    uploadText: '',
    statusText: {
      pending: '待电脑端入库',
      buyer_mismatch: '购方不一致，电脑端不自动入库',
      pulled: '电脑端处理中',
      imported: '已导入电脑端',
      duplicate: '重复',
      rejected: '驳回',
      error: '异常'
    }
  },

  onLoad(options) {
    this.setData({ id: decodeURIComponent(options.id || '') })
  },

  onShow() {
    const app = getApp()
    const unit = app.globalData.currentUnit
    this.setData({
      unitName: unit && unit.name ? unit.name : '未选择单位'
    })
    if (this.data.id) this.loadDetail()
  },

  onPullDownRefresh() {
    this.loadDetail().finally(() => wx.stopPullDownRefresh())
  },

  buildFields(item) {
    return [
      ['销方名称', item.seller_name],
      ['销方税号', item.seller_tax_no],
      ['购方名称', item.buyer_name],
      ['购方税号', item.buyer_tax_no],
      ['发票类型', item.invoice_type],
      ['发票代码', item.invoice_code],
      ['发票号码', item.invoice_no],
      ['开票日期', item.issue_date],
      ['校验码', item.check_code],
      ['价税合计', item.total_amount],
      ['不含税金额', item.amount_without_tax],
      ['税额', item.tax_amount],
      ['记账科目', item.account_subject],
      ['代付款', item.reimburser_name],
      ['备注', item.remark],
      ['查验平台', item.verify_provider],
      ['查验时间', item.verified_at]
    ].map(([label, value]) => ({ label, value: value || '-' }))
  },

  loadDetail() {
    const app = getApp()
    const unit = app.globalData.currentUnit
    if (!unit || !unit.id) {
      wx.showToast({ title: '请选择单位', icon: 'none' })
      return Promise.resolve()
    }

    this.setData({ loading: true })
    return getInvoiceCapture(this.data.id, { tenant_id: unit.id })
      .then((item) => {
        const verifyText = item.verify_status === 'verified'
          ? '已查验'
          : item.verify_status
            ? `${item.verify_status}${item.verify_message ? `，${item.verify_message}` : ''}`
            : '未查验'
        this.setData({
          item,
          attachments: item.attachments || [],
          fields: this.buildFields(item),
          displayAmount: formatAmount(item),
          verifyText,
          statusLabel: this.data.statusText[item.status] || item.status || '未知'
        })
      })
      .catch((error) => {
        wx.showToast({ title: error.message || '加载失败', icon: 'none' })
      })
      .finally(() => {
        this.setData({ loading: false })
      })
  },

  addPhotos() {
    if (this._uploadingLock || this.data.uploading) return
    const app = getApp()
    const unit = app.globalData.currentUnit
    if (!this.data.id || !unit || !unit.id) return
    if (this.data.item && this.data.item.status === 'imported') {
      wx.showModal({
        title: '已导入电脑端',
        content: '该发票已导入电脑端，手机补传的附件不会自动覆盖电脑记录，请在电脑端“待报发票”列表中补传附件。',
        showCancel: false
      })
      return
    }

    this._uploadingLock = true
    let uploadedAny = false
    chooseImages()
      .then((paths) => {
        if (!paths.length) return null
        this.setData({ uploading: true, uploadText: '正在压缩图片' })
        return prepareUploadImages(paths)
      })
      .then((images) => {
        if (!images || !images.length) return null
        uploadedAny = true
        this.setData({ uploadText: '正在上传附件' })
        return images.reduce((chain, image) => chain.then(() => uploadCaptureAttachment(this.data.id, image.filePath, {
          tenant_id: unit.id,
          original_size: image.originalSize,
          compressed_size: image.compressedSize,
          compressed: image.compressed ? '1' : '0',
          compress_quality: IMAGE_UPLOAD_QUALITY
        })), Promise.resolve())
      })
      .then(() => (uploadedAny ? this.loadDetail() : null))
      .then(() => {
        if (uploadedAny) wx.showToast({ title: '附件已上传', icon: 'success' })
      })
      .catch((error) => {
        if (!String(error.errMsg || '').includes('cancel')) {
          wx.showModal({
            title: '上传失败',
            content: error.message || error.errMsg || String(error),
            showCancel: false
          })
        }
      })
      .finally(() => {
        this._uploadingLock = false
        this.setData({ uploading: false, uploadText: '' })
      })
  }
})
