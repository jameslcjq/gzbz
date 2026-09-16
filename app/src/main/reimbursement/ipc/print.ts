import { ipcMain } from 'electron'

type PrintRequest = {
  printerName?: string
  landscape?: boolean
  scaleFactor?: number
  pageRanges?: Array<{ from: number; to: number }>
  pageSize?: { width: number; height: number }
}

type PageSizeMm = { widthMm: number; heightMm: number }

// Electron 的自定义 pageSize 使用微米。差旅套打页面会临时挂一个
// #travel-print-page 样式，其中 @page 已经写入实际印刷单据尺寸（例如
// 230mm×140mm / 225mm×135mm）。这里把同一个尺寸直接交给打印任务，避免
// 静默打印时再依赖 Windows 默认纸型或要求用户预先创建“自定义表单”。
// 仅识别差旅打印专用的 style id，不影响 A4、工资表、凭证等其他打印路径。
async function resolveTravelPageSize(event: Electron.IpcMainInvokeEvent): Promise<{ width: number; height: number } | undefined> {
  try {
    const size = await event.sender.executeJavaScript(`
      (() => {
        const text = document.getElementById('travel-print-page')?.textContent || ''
        const match = text.match(/size:\\s*([0-9.]+)mm\\s+([0-9.]+)mm/i)
        if (!match) return null
        return { widthMm: Number(match[1]), heightMm: Number(match[2]) }
      })()
    `) as PageSizeMm | null
    if (!size) return undefined
    const widthMm = Number(size.widthMm)
    const heightMm = Number(size.heightMm)
    if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm) || widthMm <= 0 || heightMm <= 0) {
      return undefined
    }
    return {
      width: Math.round(widthMm * 1000),
      height: Math.round(heightMm * 1000)
    }
  } catch {
    // 读取不到页面尺寸时保持原打印行为；打印机驱动仍可按 CSS @page/默认纸型处理。
    return undefined
  }
}

async function printCurrentView(event: Electron.IpcMainInvokeEvent, request: PrintRequest = {}) {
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
  if (request.pageSize) {
    options.pageSize = request.pageSize
  } else {
    const travelPageSize = await resolveTravelPageSize(event)
    if (travelPageSize) options.pageSize = travelPageSize
  }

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
