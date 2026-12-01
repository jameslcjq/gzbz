import { developmentCheckedPath } from '../../config/developmentIsolation'
import { ipcMain, BrowserWindow, dialog } from 'electron'
import fs from 'fs'
import path from 'path'
import { buildArchiveName, hashFile, uniquePath } from '../services/invoiceFileUtils'
import { moveManagedFileToTrash } from '../services/invoiceTrash'
import { getDb } from '../db/client'
import { findHardDuplicate, listSoftDuplicates } from '../services/invoiceDedup'
import type { ItemResult, ProcessorProgress } from '../services/invoiceProcessor'
import { loadPendingFiles, removePendingFileRecord, savePendingFile } from '../services/pendingFileStore'
import { getInvoiceArchiveDir, getWatchDir } from '../paths'
import { assertUnderAnyRoot, getInvoiceManagedRoots, isInsideOrEqual, normalizePath } from '../security/paths'

// hashFile / sanitizeNameSeg / buildArchiveName / uniquePath 统一在 services/invoiceFileUtils 里，
// 避免本文件与后台处理服务各维护一份导致归档命名规则漂移。

// 发票导入目录取当前实例的固定导入根；setupInvoiceIpc() 再解析一次以确保目录已创建。
let WATCH_DIR = getWatchDir()
const SUPPORTED_EXT = ['.jpg', '.jpeg', '.png', '.bmp', '.webp', '.tif', '.tiff', '.pdf', '.ofd']
const SPREADSHEET_EXT = ['.xlsx', '.xls']
const IMPORT_SUCCEEDED_DIR_NAME = '已导入'
const IMPORT_FAILED_DIR_NAME = '导入失败'
let watcher: any = null

function getInvoiceDir(): string {
  const base = getInvoiceArchiveDir()
  if (!fs.existsSync(base)) {
    fs.mkdirSync(base, { recursive: true })
  }
  return base
}

function ensureWatchDir() {
  if (!fs.existsSync(WATCH_DIR)) {
    fs.mkdirSync(WATCH_DIR, { recursive: true })
  }
  fs.mkdirSync(path.join(WATCH_DIR, IMPORT_SUCCEEDED_DIR_NAME), { recursive: true })
  fs.mkdirSync(path.join(WATCH_DIR, IMPORT_FAILED_DIR_NAME), { recursive: true })
}

function isSpreadsheetFile(filePath: string): boolean {
  const name = path.basename(filePath)
  return !name.startsWith('~$') && SPREADSHEET_EXT.includes(path.extname(filePath).toLowerCase())
}

function moveWatchFileToResultFolder(filePath: string, result: 'imported' | 'failed'): string | null {
  const safePath = assertUnderAnyRoot(filePath, [WATCH_DIR], '监控目录表格')
  if (!fs.existsSync(safePath)) return null

  const targetDir = path.join(WATCH_DIR, result === 'imported' ? IMPORT_SUCCEEDED_DIR_NAME : IMPORT_FAILED_DIR_NAME)
  fs.mkdirSync(targetDir, { recursive: true })
  const destPath = uniquePath(targetDir, path.basename(safePath))
  fs.renameSync(developmentCheckedPath(safePath), developmentCheckedPath(destPath))
  return destPath
}

function isResultFolderPath(filePath: string): boolean {
  const normalized = normalizePath(filePath).toLowerCase()
  return [IMPORT_SUCCEEDED_DIR_NAME, IMPORT_FAILED_DIR_NAME].some((folderName) => {
    const root = normalizePath(path.join(WATCH_DIR, folderName)).toLowerCase()
    return normalized === root || normalized.startsWith(`${root}\\`) || normalized.startsWith(`${root}/`)
  })
}

function notifyRenderer(event: string, data: any) {
  const wins = BrowserWindow.getAllWindows()
  for (const win of wins) {
    win.webContents.send(event, data)
  }
}

const inFlightWatchWorkbooks = new Set<string>()

function isTransientFileLock(error: unknown): boolean {
  const code = String((error as NodeJS.ErrnoException | undefined)?.code || '').toUpperCase()
  const msg = String((error as Error | undefined)?.message || error || '')
  return (
    code === 'EBUSY' ||
    code === 'EPERM' ||
    code === 'EACCES' ||
    /EBUSY|EPERM|being used by another process|正由另一进程使用|被占用/i.test(msg)
  )
}

async function processInvoiceWorkbookFromWatch(filePath: string, retryOnLock = true) {
  const safePath = assertUnderAnyRoot(filePath, [WATCH_DIR], '发票登记工作簿')
  if (!fs.existsSync(safePath)) return
  const key = normalizePath(safePath).toLowerCase()
  if (inFlightWatchWorkbooks.has(key)) return
  inFlightWatchWorkbooks.add(key)

  try {
    const [{ assertBackgroundImportLicense }, { assertIpcInitialSyncReady }, { withBusinessOperation }] = await Promise.all([
      import('../../services/backgroundImportLicense'),
      import('../../services/sync/syncBusinessGuard'),
      import('../../services/businessOperationGate'),
    ])
    await assertBackgroundImportLicense()
    await assertIpcInitialSyncReady('invoice:watch')

    // 监控目录是各业务共用的固定导入根：工资表 / 税款 / 社保等月度源文件、一体化工资明细也落在这里。
    // 发票监控只认真正的“发票登记”工作簿；其他工作簿按内容判定后留给各自的流程（工资导入监控 / 月度专项处理），
    // 绝不能抢占并挪进“导入失败”。这与工资导入监控里 isReimbursementInvoiceWorkbookFile 的让路逻辑互为镜像。
    const { shouldRouteToInvoiceWorkbookFile, importInvoiceWorkbook } = await import(
      '../services/invoiceWorkbookImport'
    )
    if (!(await shouldRouteToInvoiceWorkbookFile(safePath))) return

    const result = await withBusinessOperation(() => importInvoiceWorkbook(safePath))
    const movedTo = moveWatchFileToResultFolder(
      safePath,
      result.importedCount > 0 ? 'imported' : 'failed'
    )
    notifyRenderer('invoice:processItemDone', {
      filePath: safePath,
      fileName: path.basename(safePath),
      status: result.importedCount > 0 ? 'excel-imported' : 'excel-skipped',
      importedCount: result.importedCount,
      skippedCount: result.skippedCount,
      missingDateCount: result.missingDateCount,
      dateIssues: result.dateIssues,
      sheetName: result.sheetName,
      reason: result.reason,
      movedTo,
    })
  } catch (error: any) {
    const { ImportDeferredError } = await import('../../services/importDeferred')
    if (error instanceof ImportDeferredError) {
      return
    }
    if (isTransientFileLock(error)) {
      if (retryOnLock) {
        const timer = setTimeout(() => {
          void processInvoiceWorkbookFromWatch(safePath, false)
        }, 1500)
        if (typeof timer.unref === 'function') timer.unref()
      }
      return
    }
    let movedTo: string | null = null
    try {
      movedTo = moveWatchFileToResultFolder(safePath, 'failed')
    } catch {
      movedTo = null
    }
    notifyRenderer('invoice:processItemDone', {
      filePath: safePath,
      fileName: path.basename(safePath),
      status: 'excel-error',
      reason: error?.message || '发票登记表格导入失败',
      movedTo,
    })
  } finally {
    inFlightWatchWorkbooks.delete(key)
  }
}

export function setupInvoiceIpc() {
  // 重新解析一次固定目录，确保目录已创建。
  WATCH_DIR = getWatchDir()
  ensureWatchDir()

  let processorPromise: Promise<any> | null = null
  async function getProcessor() {
    if (!processorPromise) {
      processorPromise = import('../services/invoiceProcessor').then(({ getInvoiceProcessor }) => {
        const processor = getInvoiceProcessor()
        processor.on('progress', (p: ProcessorProgress) => {
          for (const w of BrowserWindow.getAllWindows()) {
            w.webContents.send('invoice:processProgress', p)
          }
        })
        processor.on('itemDone', (r: ItemResult) => {
          for (const w of BrowserWindow.getAllWindows()) {
            w.webContents.send('invoice:processItemDone', r)
          }
        })
        return processor
      })
    }
    return processorPromise
  }

  ipcMain.handle('invoice:getWatchDir', async () => {
    return { success: true, data: WATCH_DIR }
  })

  ipcMain.handle('invoice:scanWatchDir', async () => {
    try {
      ensureWatchDir()
      const entries = fs.readdirSync(WATCH_DIR)
      for (const fileName of entries) {
        const filePath = path.join(WATCH_DIR, fileName)
        if (fs.statSync(filePath).isFile() && isSpreadsheetFile(filePath)) {
          await processInvoiceWorkbookFromWatch(filePath)
        }
      }
      const files = fs.readdirSync(WATCH_DIR)
        .filter(f => SUPPORTED_EXT.includes(path.extname(f).toLowerCase()))
        .map(f => ({
          name: f,
          path: path.join(WATCH_DIR, f),
          ext: path.extname(f).toLowerCase(),
          size: fs.statSync(path.join(WATCH_DIR, f)).size,
          mtime: fs.statSync(path.join(WATCH_DIR, f)).mtime.toISOString(),
        }))
        .sort((a, b) => b.mtime.localeCompare(a.mtime))
      return { success: true, data: files }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('invoice:startWatch', async () => {
    try {
      if (watcher) return { success: true, data: 'already watching' }
      ensureWatchDir()

      const chokidar = await import('chokidar')
      watcher = chokidar.watch(WATCH_DIR, {
        ignoreInitial: true,
        depth: 0,
        ignored: isResultFolderPath,
        awaitWriteFinish: { stabilityThreshold: 1000, pollInterval: 200 },
      })

      watcher.on('add', async (filePath: string) => {
        const ext = path.extname(filePath).toLowerCase()
        if (isSpreadsheetFile(filePath)) {
          void (await processInvoiceWorkbookFromWatch(filePath))
        } else if (SUPPORTED_EXT.includes(ext)) {
          notifyRenderer('invoice:fileDetected', {
            name: path.basename(filePath),
            path: filePath,
            ext,
          })
        }
      })

      return { success: true, data: 'watching' }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  /**
   * 按软查重三要素（收款人 + 开票日期 + 金额）查**全部**命中，见 invoiceDedup.ts。
   *
   * 两个地方用它：
   *   - 发票登记页点开 ⚠ 的详情弹窗——dup_warning_id 只存得下一个 id，
   *     一张票撞上历史里好几张时要在这里查全；
   *   - 批量录入弹窗逐行失焦时的实时提示。
   *
   * 只读，不改任何数据；三要素缺一就返回空数组（不查也不猜）。
   */
  ipcMain.handle('invoice:findSoftDuplicates', async (_event, input: {
    payeeName?: string | null
    invoiceDate?: string | null
    payAmount?: number | null
    excludeId?: number | null
  }) => {
    try {
      return { success: true, data: listSoftDuplicates(input ?? {}) }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('invoice:archiveFile', async (_event, sourcePath: string, ctx?: {
    qrRaw?: string; invoiceNo?: string; invoiceCode?: string
  }) => {
    try {
      const safeSourcePath = assertUnderAnyRoot(sourcePath, [WATCH_DIR], '待归档文件')
      const hash = await hashFile(safeSourcePath)
      // 归档前跑完整的硬挡（hash + qr + 票号）。
      // ctx 由前端在 OCR 完成后传入，能让 archiveFile 在归档阶段也兜住 OCR 后才知道的 QR/票号重复。
      const hit = findHardDuplicate({
        qrRaw: ctx?.qrRaw,
        fileHash: hash,
        invoiceNo: ctx?.invoiceNo,
        invoiceCode: ctx?.invoiceCode,
      })
      if (hit) {
        return { success: false, duplicate: true, layer: hit.layer, error: '已存在重复发票', existing: hit.existing }
      }

      const ext = path.extname(safeSourcePath).toLowerCase()
      const now = new Date()
      const yearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
      const subDir = path.join(getInvoiceDir(), yearMonth)
      if (!fs.existsSync(subDir)) {
        fs.mkdirSync(subDir, { recursive: true })
      }

      const baseName = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`
      const destPath = path.join(subDir, baseName)
      fs.copyFileSync(developmentCheckedPath(safeSourcePath), developmentCheckedPath(destPath))
      return { success: true, data: destPath, hash }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // 正常入库成功后调，把源文件从监控目录删掉。
  ipcMain.handle('invoice:removeFromWatch', async (_event, filePath: string) => {
    try {
      const safePath = assertUnderAnyRoot(filePath, [WATCH_DIR], '监控目录文件')
      if (fs.existsSync(safePath)) {
        fs.unlinkSync(developmentCheckedPath(safePath))
      }
      return { success: true }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // 系统检测到重复时调：在监控目录根部改名标记，用户能复核后再人工清理。
  ipcMain.handle('invoice:quarantineFromWatch', async (_event, filePath: string) => {
    try {
      const safePath = normalizePath(filePath)
      if (!fs.existsSync(safePath)) return { success: true, data: null }
      if (!isInsideOrEqual(safePath, WATCH_DIR)) {
        // 不在监控目录就别动它
        return { success: true, data: null }
      }
      const ext = path.extname(safePath)
      const stem = path.basename(safePath, ext)
      const destPath = uniquePath(WATCH_DIR, `${stem}_${Date.now()}${ext}.duplicate`)
      fs.renameSync(developmentCheckedPath(safePath), developmentCheckedPath(destPath))
      return { success: true, data: destPath }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('invoice:openFile', async (_event, filePath: string) => {
    try {
      const safePath = assertUnderAnyRoot(filePath, getInvoiceManagedRoots(), '发票文件')
      const ext = path.extname(safePath).toLowerCase()
      const allowedOpenExts = new Set(['.pdf', '.ofd', '.jpg', '.jpeg', '.png', '.webp', '.bmp', '.xlsx', '.xls', '.csv', '.xml', '.txt'])
      if (ext && !allowedOpenExts.has(ext)) {
        return { success: false, error: `出于安全限制，不允许直接打开「${ext}」类型文件` }
      }
      const { shell } = await import('electron')
      await shell.openPath(safePath)
      return { success: true }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('invoice:parseFile', async (_event, filePath: string) => {
    try {
      if (!filePath || typeof filePath !== 'string') {
        return { success: false, error: 'filePath 不能为空' }
      }
      const safePath = assertUnderAnyRoot(filePath, getInvoiceManagedRoots(), '发票文件')
      if (!fs.existsSync(safePath)) {
        return { success: false, error: `文件不存在：${safePath}` }
      }

      // 识别之前先用 hash 短路，已识别过的文件直接跳过。
      try {
        const hash = await hashFile(safePath)
        const hit = findHardDuplicate({ fileHash: hash })
        if (hit) {
          return { success: true, data: { duplicate: true, hash, layer: hit.layer, existing: hit.existing } }
        }
      } catch {
        // 哈希失败不阻塞识别
      }

      console.log('[parseFile] start:', safePath)
      const { parseInvoiceFileInBackground } = await import('../services/invoiceProcessor')
      const result = await parseInvoiceFileInBackground(safePath)
      console.log('[parseFile] result fields:', JSON.stringify(result.fields))
      console.log('[parseFile] verify_status:', result.verify_status, 'sources:', result.verify_source)
      console.log('[parseFile] mismatch count:', result.mismatch?.length || 0)
      console.log('[parseFile] sub-results:', result.results?.map((r: any) => ({ source: r.source, fieldCount: Object.keys(r.fields || {}).length, errors: r.errors })))
      return { success: true, data: result }
    } catch (error: any) {
      console.error('[parseFile] error:', error)
      return { success: false, error: error.message }
    }
  })

  // 软删：把已归档文件移到 invoice_files/_trash/<年-月>/ 而不是真正 unlink。
  // 原因：用户删 DB 记录时，文件仍应保留以便复核或恢复。彻底清理走另外的"清空回收站"动作。
  ipcMain.handle('invoice:deleteFile', async (_event, filePath: string) => {
    try {
      const movedTo = moveManagedFileToTrash(filePath)
      return movedTo ? { success: true, data: movedTo } : { success: true }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // 入库成功后调，把随机文件名改成业务可读的 {日期}_{票号}_{销方}.ext。
  ipcMain.handle('invoice:renameArchive', async (_event, payload: {
    filePath: string
    invoiceDate?: string
    invoiceNo?: string
    sellerName?: string
  }) => {
    try {
      const { filePath } = payload
      const safePath = assertUnderAnyRoot(filePath, [getInvoiceDir()], '归档文件')
      if (!safePath || !fs.existsSync(safePath)) {
        return { success: false, error: '原文件不存在' }
      }
      const ext = path.extname(safePath)
      const newName = buildArchiveName({
        invoiceDate: payload.invoiceDate,
        invoiceNo: payload.invoiceNo,
        sellerName: payload.sellerName,
        ext,
      })
      if (!newName) return { success: true, data: filePath, renamed: false }

      const dir = path.dirname(safePath)
      const destPath = uniquePath(dir, newName)
      if (destPath === safePath) return { success: true, data: safePath, renamed: false }

      fs.renameSync(developmentCheckedPath(safePath), developmentCheckedPath(destPath))
      return { success: true, data: destPath, renamed: true }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('invoice:attachFileToRecord', async (_event, payload: {
    invoiceId: number
    invoiceDate?: string
    invoiceNo?: string
    sellerName?: string
    currentFilePath?: string
  }) => {
    try {
      const invoiceId = Number(payload?.invoiceId)
      if (!Number.isFinite(invoiceId) || invoiceId <= 0) {
        return { success: false, error: '发票ID无效' }
      }

      const db = getDb()
      const { repos } = await import('../repositories')
      const original = db.prepare('SELECT * FROM invoice WHERE id = ?').get(invoiceId) as { file_path?: string | null; status?: string | null } | undefined
      if (!original) return { success: false, error: '发票记录已不存在，请刷新列表' }
      if (original.status === '已报销' && original.file_path) {
        return { success: false, error: '已报销发票原件已归档锁定，不能替换附件' }
      }

      const result = await dialog.showOpenDialog({
        title: payload.currentFilePath ? '选择新的发票图片或文件' : '选择发票图片或文件',
        properties: ['openFile'],
        filters: [
          { name: '发票文件', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'pdf', 'ofd'] },
        ],
      })
      if (result.canceled || !result.filePaths[0]) {
        return { success: true, data: { canceled: true } }
      }

      const sourcePath = path.resolve(result.filePaths[0])
      const ext = path.extname(sourcePath).toLowerCase()
      if (!SUPPORTED_EXT.includes(ext)) {
        return { success: false, error: '仅支持图片、PDF 或 OFD 发票文件' }
      }
      if (!fs.existsSync(sourcePath)) {
        return { success: false, error: '选择的文件不存在' }
      }

      const now = new Date()
      const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
      const subDir = path.join(getInvoiceDir(), 'mobile_uploads', ym)
      if (!fs.existsSync(subDir)) fs.mkdirSync(subDir, { recursive: true })
      const businessName = buildArchiveName({
        invoiceDate: payload.invoiceDate,
        invoiceNo: payload.invoiceNo,
        sellerName: payload.sellerName,
        ext,
      }) || `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`
      const destPath = uniquePath(subDir, businessName)
      let oldFileMovedTo: string | null = null
      let copied = false
      try {
        fs.copyFileSync(developmentCheckedPath(sourcePath), developmentCheckedPath(destPath), fs.constants.COPYFILE_EXCL)
        copied = true
        const fileHash = await hashFile(destPath)
        // R-GZ-20261014-44：等待选文件/计算哈希期间记录可能变化；只更新最初看到的那条记录。
        const row = db.transaction(() => {
          const current = db.prepare('SELECT * FROM invoice WHERE id = ?').get(invoiceId) as { status?: string | null; file_path?: string | null } | undefined
          if (JSON.stringify(current) !== JSON.stringify(original)) {
            throw new Error('发票记录已变化，请刷新后重新选择附件')
          }
          if (current?.status === '已报销' && current.file_path) {
            throw new Error('已报销发票原件已归档锁定，不能替换附件')
          }
          const dup = findHardDuplicate({ fileHash, excludeId: invoiceId })
          if (dup) {
            throw new Error(`所选文件与已有发票记录 #${dup.existing.id} 相同，不能重复绑定`)
          }
          db.prepare('UPDATE invoice SET file_path = ?, file_hash = ? WHERE id = ?')
            .run(destPath, fileHash, invoiceId)
          if (original.file_path && normalizePath(original.file_path) !== normalizePath(destPath)) {
            oldFileMovedTo = moveManagedFileToTrash(original.file_path)
          }
          return repos.invoice.findById(invoiceId) ?? db.prepare('SELECT * FROM invoice WHERE id = ?').get(invoiceId)
        })()
        return { success: true, data: { canceled: false, filePath: destPath, oldFileMovedTo, invoice: row } }
      } catch (error) {
        // 数据库事务回滚后，把已移动的旧附件放回；补偿失败时保留所有副本并明确报出位置。
        try {
          if (oldFileMovedTo && original.file_path) fs.renameSync(developmentCheckedPath(oldFileMovedTo), developmentCheckedPath(original.file_path))
          if (copied && fs.existsSync(destPath)) fs.unlinkSync(developmentCheckedPath(destPath))
        } catch (recoveryError) {
          throw new Error(`附件保存失败，自动还原未完成。旧附件备份：${oldFileMovedTo || original.file_path || '无'}；新附件：${destPath}。${String(error)}；${String(recoveryError)}`)
        }
        throw error
      }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('invoice:enqueueProcess', async (_event, filePath: string) => {
    try {
      const safePath = assertUnderAnyRoot(filePath, [WATCH_DIR], '待识别文件')
      const processor = await getProcessor()
      const r = processor.enqueue(safePath)
      return { success: r.accepted, data: r, error: r.accepted ? undefined : r.reason }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // 已处理未入库文件的持久化
  ipcMain.handle('invoice:getPendingFiles', async () => {
    return { success: true, data: loadPendingFiles() }
  })
  ipcMain.handle('invoice:removePendingFile', async (_event, filePath: string) => {
    removePendingFileRecord(filePath)
    return { success: true }
  })
  ipcMain.handle('invoice:savePendingFileState', async (_event, record: any) => {
    try {
      const filePath = String(record?.filePath || '')
      const safePath = assertUnderAnyRoot(filePath, [WATCH_DIR], '待处理文件')
      const fileExists = fs.existsSync(safePath)
      const stat = fileExists ? fs.statSync(safePath) : null
      const fileHash = fileExists ? await hashFile(safePath) : (record?.fileHash || '')
      savePendingFile({
        filePath: safePath,
        fileName: record?.fileName || (safePath ? path.basename(safePath) : ''),
        fileSize: stat?.size || record?.fileSize || 0,
        fileHash,
        ocrEngineVersion: record?.ocrEngineVersion,
        ruleVersion: record?.ruleVersion,
        parseType: record?.parseType,
        parseReason: record?.parseReason,
        parseDetail: record?.parseDetail,
        parsedData: record?.parsedData,
        mismatchFields: Array.isArray(record?.mismatchFields) ? record.mismatchFields : undefined,
      })
      return { success: true }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })
}
