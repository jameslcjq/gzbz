import type { SalaryPrintPaper } from '@shared/types'
import { reportFontCss, type ReportPrintProfile } from '@shared/reportPrintSettings'

export type ReimbursementReportLayout = ReportPrintProfile & {
  paper: SalaryPrintPaper
  marginTopBottomMm: number
  marginSideMm: number
}
export type ReimbursementReportPreviewResult = { pageCount: number; error: string }
export type ReimbursementReportPreviewController = {
  refresh(): Promise<ReimbursementReportPreviewResult>
  dispose(): void
}

const PAPER_WIDTH_MM = 210
const PAPER_HEIGHT_MM = 297
const PIXEL_TOLERANCE = 1

function copyScope(source: Element, target: Element): void {
  for (const attribute of source.attributes) {
    if (attribute.name.startsWith('data-v-')) target.setAttribute(attribute.name, attribute.value)
  }
}
function div(source: Element, className: string): HTMLDivElement {
  const element = document.createElement('div')
  element.className = className
  copyScope(source, element)
  return element
}
function cloneForPaper<T extends Element>(element: T): T {
  const clone = element.cloneNode(true) as T
  clone.removeAttribute('id')
  // 归档备注属于查询信息；纸张预览与正式输出同样保留既有四列。
  clone.querySelectorAll('.note-col, .reimburse-no-print').forEach((node) => node.remove())
  return clone
}

/**
 * 只排现有报账明细/导入表的 DOM，不读取数据库、不改变金额。
 * 每页使用实际字体与唯一的 CSS zoom 实测；打印复用这些页面，驱动固定 100%。
 * A4 供纸不变，small 的有效区域是每张纸顶部 210×130 mm。
 */
export function createReimbursementReportPreview(
  root: HTMLElement, getLayout: () => ReimbursementReportLayout,
): ReimbursementReportPreviewController {
  const source = root.querySelector<HTMLElement>(':scope > .print-sheet')
  if (!source) throw new Error('未找到报账打印模板')
  const output = div(source, 'reimbursement-generated-pages')
  const warning = div(source, 'reimbursement-preview-error')
  warning.setAttribute('role', 'alert')
  warning.hidden = true
  root.append(warning, output)
  source.classList.add('reimbursement-preview-source')
  root.classList.add('has-print-preview')
  let disposed = false
  let lastSignature = ''
  let lastResult: ReimbursementReportPreviewResult = { pageCount: 0, error: '' }
  let building: Promise<ReimbursementReportPreviewResult> | undefined
  let rerun = false
  let scheduled = 0

  function build(): ReimbursementReportPreviewResult {
    if (disposed || !root.isConnected || !root.getClientRects().length) return lastResult
    const layout = { ...getLayout() }
    const signature = source!.innerHTML + JSON.stringify(layout)
    if (signature === lastSignature) return lastResult
    const scale = layout.scalePercent / 100
    const areaHeightMm = layout.paper === 'small' ? 130 : PAPER_HEIGHT_MM
    const availableWidthMm = PAPER_WIDTH_MM - 2 * layout.marginSideMm
    if (!(scale > 0) || !(availableWidthMm > 0)) throw new Error('报表缩放或页边距无效')
    const originalTable = source!.querySelector<HTMLTableElement>('table')
    if (!originalTable) throw new Error('未找到报表明细')
    const originalBody = originalTable.tBodies[0]
    if (!originalBody) throw new Error('未找到报表数据行')

    const measuring = div(source!, 'reimbursement-preview-measuring')
    Object.assign(measuring.style, { position: 'fixed', left: '-100000px', top: '0', visibility: 'hidden', width: '210mm' })
    root.appendChild(measuring)
    const pages: HTMLElement[] = []
    try {
      function newPage() {
        const page = source!.cloneNode(false) as HTMLElement
        page.removeAttribute('id')
        page.classList.remove('reimbursement-preview-source')
        page.classList.add('print-preview-page')
        page.dataset.paper = layout.paper
        Object.assign(page.style, {
          width: `${PAPER_WIDTH_MM}mm`, height: `${PAPER_HEIGHT_MM}mm`, minHeight: '0',
          boxSizing: 'border-box', padding: '0', margin: '0', border: '0', position: 'relative',
        })
        const area = div(source!, 'print-report-area')
        Object.assign(area.style, { position: 'relative', width: `${PAPER_WIDTH_MM}mm`, height: `${areaHeightMm}mm` })
        const position = div(source!, 'print-report-position')
        Object.assign(position.style, {
          position: 'absolute', left: `${layout.marginSideMm + layout.offsetXmm}mm`,
          top: `${layout.marginTopBottomMm + layout.offsetYmm}mm`, width: `${availableWidthMm}mm`,
        })
        const content = div(source!, 'print-report-content')
        Object.assign(content.style, {
          width: `${availableWidthMm / scale}mm`, zoom: String(scale),
          fontFamily: reportFontCss(layout.fontFamily, 'SimSun, "宋体", serif'),
        })
        for (const child of source!.children) {
          if (child === originalTable) break
          content.appendChild(cloneForPaper(child))
        }
        const table = originalTable!.cloneNode(false) as HTMLTableElement
        for (const child of originalTable!.children) {
          if (child.tagName !== 'TBODY' && child.tagName !== 'TFOOT') table.appendChild(cloneForPaper(child))
        }
        const body = originalBody!.cloneNode(false) as HTMLTableSectionElement
        table.appendChild(body)
        content.appendChild(table)
        position.appendChild(content)
        area.appendChild(position)
        page.appendChild(area)
        measuring.appendChild(page)
        pages.push(page)
        return { page, area, content, table, body }
      }
      let current = newPage()
      const rows = [...originalBody.rows]
      const groups: HTMLTableRowElement[][] = rows.map((row) => [row])
      if (rows.length > 1 && rows.at(-1)!.classList.contains('report-total-row')) {
        groups.splice(-2, 2, [rows.at(-2)!, rows.at(-1)!])
      }
      function assertWidthAndTop(): void {
        const bounds = current.area.getBoundingClientRect()
        const contentBounds = current.content.getBoundingClientRect()
        const tableBounds = current.table.getBoundingClientRect()
        if (contentBounds.left < bounds.left - PIXEL_TOLERANCE || contentBounds.top < bounds.top - PIXEL_TOLERANCE ||
          Math.max(contentBounds.right, tableBounds.right) > bounds.right + PIXEL_TOLERANCE ||
          current.content.scrollWidth > current.content.clientWidth + PIXEL_TOLERANCE) {
          throw new Error('报表内容超出纸张宽度或上边界，请调整缩放、字体或偏移；不会截断文字和金额打印')
        }
      }
      function fitsHeight(): boolean {
        const bounds = current.area.getBoundingClientRect()
        const pixelsPerMm = bounds.width / PAPER_WIDTH_MM
        const bottom = bounds.top + (areaHeightMm - layout.marginTopBottomMm) * pixelsPerMm
        return current.content.getBoundingClientRect().bottom <= bottom + PIXEL_TOLERANCE
      }
      assertWidthAndTop()
      for (const group of groups) {
        const clones = group.map((row) => cloneForPaper(row))
        current.body.append(...clones)
        assertWidthAndTop()
        if (fitsHeight()) continue
        clones.forEach((row) => row.remove())
        if (!current.body.rows.length) throw new Error('单行内容或末行与合计超出当前纸张有效高度，请选择整张 A4 或调整字号、缩放')
        current = newPage()
        current.body.append(...clones)
        assertWidthAndTop()
        if (!fitsHeight()) throw new Error('单行内容或末行与合计超出当前纸张有效高度，请选择整张 A4 或调整字号、缩放')
      }
      if (!fitsHeight()) throw new Error('报表标题或表头超出当前纸张有效高度，请调整设置')
      pages.forEach((page, index) => {
        page.setAttribute('aria-label', `第 ${index + 1} 页，共 ${pages.length} 页`)
        const label = div(source!, 'report-preview-page-label')
        label.textContent = `第 ${index + 1} / ${pages.length} 页${layout.paper === 'small' ? ' · 顶部 210×130 mm 裁剪' : ' · A4'} · ${layout.scalePercent}%`
        page.appendChild(label)
      })
      output.replaceChildren(...pages)
      warning.hidden = true
      warning.textContent = ''
      lastSignature = signature
      lastResult = { pageCount: pages.length, error: '' }
      root.dataset.previewPages = String(pages.length)
      return lastResult
    } finally { measuring.remove() }
  }

  async function refresh(): Promise<ReimbursementReportPreviewResult> {
    if (disposed) return { pageCount: 0, error: '报表预览已关闭' }
    if (building) { rerun = true; return building }
    building = (async () => {
      do {
        rerun = false
        await document.fonts.ready
        try { build() }
        catch (error) {
          lastSignature = ''
          lastResult = { pageCount: 0, error: (error as Error).message }
          output.replaceChildren()
          warning.hidden = false
          warning.textContent = lastResult.error
          root.dataset.previewPages = '0'
        }
      } while (rerun && !disposed)
      return lastResult
    })()
    try { return await building } finally { building = undefined }
  }
  function schedule(): void {
    if (scheduled || disposed) return
    scheduled = requestAnimationFrame(() => { scheduled = 0; void refresh() })
  }
  const mutation = new MutationObserver(schedule)
  mutation.observe(source, { childList: true, subtree: true, characterData: true, attributes: true })
  const resize = new ResizeObserver(schedule)
  resize.observe(root)
  function fontLoaded(): void { lastSignature = ''; schedule() }
  document.fonts.addEventListener('loadingdone', fontLoaded)
  return {
    refresh,
    dispose() {
      disposed = true
      if (scheduled) cancelAnimationFrame(scheduled)
      mutation.disconnect(); resize.disconnect()
      document.fonts.removeEventListener('loadingdone', fontLoaded)
      output.remove(); warning.remove()
      source.classList.remove('reimbursement-preview-source')
      root.classList.remove('has-print-preview')
    },
  }
}
