const { parentPort, workerData } = require('node:worker_threads')
const fs = require('node:fs')
const req = require('node:module').createRequire(workerData.requireFrom)
const XLSX = req('xlsx'), AdmZip = req('adm-zip')
;(async () => {
  const data = workerData
  const limits = data.limits
  let buffer
  if (data.filePath) {
    const fd = fs.openSync(data.filePath, 'r')
    try {
      const stat = fs.fstatSync(fd)
      if (!stat.isFile() || stat.size > limits.maxFileBytes) throw new Error('Excel 文件过大或不是普通文件')
      buffer = Buffer.alloc(stat.size)
      let offset = 0
      while (offset < buffer.length) {
        const count = fs.readSync(fd, buffer, offset, buffer.length - offset, offset)
        if (!count) throw new Error('Excel 文件在读取期间发生变化')
        offset += count
      }
      if (fs.fstatSync(fd).size !== stat.size) throw new Error('Excel 文件在读取期间发生变化')
    } finally { fs.closeSync(fd) }
  } else buffer = Buffer.from(data.buffer)
  if (buffer.length > limits.maxFileBytes) throw new Error('Excel 文件过大')
  if (buffer.length >= 4 && buffer.readUInt16LE(0) === 0x4b50) {
    const zip = new AdmZip(buffer)
    if (zip.getEntryCount() > limits.maxArchiveEntries) throw new Error('Excel 文件包含的压缩条目过多')
    let total = 0
    for (const entry of zip.getEntries()) {
      const size = entry.header.size
      if (entry.header.flags & 1) throw new Error('不支持加密的 Excel 文件')
      if (!Number.isFinite(size) || size < 0 || size > limits.maxArchiveEntryBytes) throw new Error('Excel 文件解压后过大')
      total += size
      if (total > limits.maxArchiveTotalBytes) throw new Error('Excel 文件解压后过大')
    }
  }
  if (data.exceljs) {
    const ExcelJS = req('exceljs'); const book = new ExcelJS.Workbook()
    await book.xlsx.load(buffer); parentPort.postMessage({ok:true, value:book.model})
  } else {
    const options = {...data.options, type:'buffer'}
    if (data.filePath && /\.csv$/i.test(data.filePath) && options.codepage == null) {
      const hasUtf8Bom = buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf
      try {
        new TextDecoder('utf-8', {fatal:true}).decode(buffer)
        if (!hasUtf8Bom) options.codepage = 65001
      } catch {
        options.codepage = 936
      }
    }
    parentPort.postMessage({ok:true, value:XLSX.read(buffer, options)})
  }
})().catch(error => parentPort.postMessage({ok:false, error:error.message}))
