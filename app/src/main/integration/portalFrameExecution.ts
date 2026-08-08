import type { PortalFrameExecutionResult } from '../../shared/portalAutomationInstall'

export interface ExecutablePortalFrame {
  framesInSubtree?: ExecutablePortalFrame[]
  executeJavaScript: (code: string, userGesture?: boolean) => Promise<unknown>
}

export interface PortalWebContentsLike {
  mainFrame: ExecutablePortalFrame
}

export async function executeInAllPortalFrames(
  webContents: PortalWebContentsLike,
  code: string
): Promise<PortalFrameExecutionResult> {
  const mainFrame = webContents.mainFrame
  const subtreeFrames = mainFrame.framesInSubtree ?? []
  const frames = Array.from(new Set<ExecutablePortalFrame>([mainFrame, ...subtreeFrames]))
  let count = 0
  let mainFrameOk = false

  const results = await Promise.all(
    frames.map(async (frame) => {
      try {
        await frame.executeJavaScript(code, false)
        count += 1
        if (frame === mainFrame) mainFrameOk = true
        return true
      } catch {
        return false
      }
    })
  )

  const failedCount = results.filter((ok) => !ok).length
  const ok = count > 0
  return {
    ok,
    count,
    totalCount: frames.length,
    failedCount,
    mainFrameOk,
    ...(ok ? {} : { reason: frames.length ? '所有 frame 注入均失败' : '未发现可注入的 frame' })
  }
}
