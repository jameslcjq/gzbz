import { ipcMain } from 'electron'

type PrintRequest = {
  printerName?: string
  landscape?: boolean
  scaleFactor?: number
  pageRanges?: Array<{ from: number; to: number }>
  pageSize?: { width: number; height: number }
}

function printCurrentView(event: Electron.IpcMainInvokeEvent, request: PrintRequest = {}) {
  const printerName = String(request.printerName || '').trim()
  const options: any = {
    silent: Boolean(printerName),
    printBackground: true,
    margins: { marginType: 'none' },
  }
  if (printerName) options.deviceName = printerName
  if (typeof request.landscape === 'boolean') options.landscape = request.landscape
  if (typeof request.scaleFactor === 'number') options.scaleFactor = request.scaleFactor
  if (Array.isArray(request.pageRanges)) options.pageRanges = request.pageRanges
  if (request.pageSize) options.pageSize = request.pageSize

  return new Promise((resolve) => {
    event.sender.print(options, (success, failureReason) => {
      if (success) {
        resolve({ success: true })
      } else {
        resolve({ success: false, error: failureReason || '打印失败' })
      }
    })
  })
}

export function setupPrintIpc() {
  ipcMain.handle('print:listPrinters', async (event) => {
    const printers = await event.sender.getPrintersAsync()
    return {
      success: true,
      data: printers.map((printer) => {
        const raw = printer as any
        return {
          name: printer.name,
          displayName: printer.displayName || printer.name,
          isDefault: Boolean(raw.isDefault),
          status: String(raw.status ?? ''),
        }
      }),
    }
  })

  ipcMain.handle('print:currentView', async (event, request: PrintRequest = {}) => {
    return printCurrentView(event, request)
  })

  ipcMain.handle('print:execute', async (event) => {
    return printCurrentView(event, { scaleFactor: 100 })
  })
}
