import { describe, expect, it } from 'vitest'
import { buildAutoVoucherEntryScript as buildSharedAutoVoucherEntryScript } from '../../src/renderer/src/integration/autoVoucherEntryScript'
import { buildAutoVoucherGenerateScript } from '../../src/renderer/src/reimbursement/modules/integration/scripts/autoVoucherGenerateScript'
import { buildAutoVoucherEntryScript as buildReimbursementAutoVoucherEntryScript } from '../../src/renderer/src/reimbursement/modules/integration/scripts/autoVoucherEntryScript'
import { buildVoucherMergeScript } from '../../src/renderer/src/reimbursement/modules/integration/scripts/voucherMergeScript'

describe('automation script reuse', () => {
  it('报账自动录入脚本复用公共入口，避免复制分叉', () => {
    const options = {
      autoStart: true,
      autoStartTargetOnly: true,
      showPageButton: false,
      requireRows: true,
      maxWaitTime: 12000
    }

    expect(buildReimbursementAutoVoucherEntryScript(options)).toBe(
      buildSharedAutoVoucherEntryScript(options)
    )
  })

  it('自动生成凭证先排除支付退款及匹配的直接支付原单，再生成分组', () => {
    const script = buildAutoVoucherGenerateScript()
    const filterIndex = script.indexOf('filterRefundPaymentRows(gridInfo.rows)')
    const groupingIndex = script.indexOf('buildGroups(filteredRows.included)')

    expect(script).toContain('支付退款')
    expect(filterIndex).toBeGreaterThan(0)
    expect(groupingIndex).toBeGreaterThan(filterIndex)
  })

  it('凭证合并重复注入先命中版本短路，再解析 PDFLib 运行时', () => {
    const script = buildVoucherMergeScript({ autoStart: false })
    const versionGuardIndex = script.indexOf(
      'window.__salaryVoucherMerge && window.__salaryVoucherMerge.version === SCRIPT_VERSION'
    )
    const pdfLibIndex = script.indexOf('!function(t,e){"object"==typeof exports')

    expect(() => new Function(script)).not.toThrow()
    expect(versionGuardIndex).toBeGreaterThan(0)
    expect(pdfLibIndex).toBeGreaterThan(versionGuardIndex)
  })

  it('挂按钮的轮询只在最顶层可达 frame 起定时器，不按 frame 数放大', () => {
    // 三个脚本的 injectButton 本来就从 window.top 扫全树；每个 frame 各起一个定时器
    // 会变成 N 帧 × N 篇文档的重复扫描，是 webview 卡顿的主因之一。
    const scripts = [
      buildVoucherMergeScript({ autoStart: false }),
      buildAutoVoucherGenerateScript(),
      buildSharedAutoVoucherEntryScript({ autoStart: false })
    ]

    for (const script of scripts) {
      const guardIndex = script.indexOf('function shouldRunInjectTimer()')
      const timerIndex = script.indexOf('setInterval(injectButton')

      expect(guardIndex).toBeGreaterThan(0)
      expect(timerIndex).toBeGreaterThan(guardIndex)
      expect(script.slice(guardIndex, timerIndex)).toContain('if (shouldRunInjectTimer())')
    }
  })

  it('入账通知书内容帧跨整棵 frame 树评分选取，不会停在外层壳帧', () => {
    // 按钮挂在外层壳帧，点按钮时代码就跑在壳帧里；壳帧自己也能通过文字判断，
    // 老写法 findNoticeListDoc(window) 一命中就返回，导致后续等记录/点凭证全落空。
    const script = buildVoucherMergeScript({ autoStart: false })

    expect(script).toContain('function collectNoticeListDocs()')
    expect(script).toContain('noticeDocScore(doc) + (rowCount > 0 ? 10 : 0)')
    expect(script).not.toContain('findNoticeListDoc(window)')
    expect(script).not.toContain('findNoticeListDoc(window.top)')
  })

  it('每秒级的挂载点探测不使用 innerText，避免强制整篇重排', () => {
    const merge = buildVoucherMergeScript({ autoStart: false })
    const generate = buildAutoVoucherGenerateScript()
    const entry = buildSharedAutoVoucherEntryScript({ autoStart: false })

    expect(merge).toContain('rawText(doc.body).indexOf')
    expect(generate).toContain('normalize(doc.body && doc.body.textContent)')
    expect(entry).toContain('normalizeText(doc.body ? doc.body.textContent : ')
  })
})
