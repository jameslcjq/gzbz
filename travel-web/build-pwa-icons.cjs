const path = require('node:path'), fs = require('node:fs'), os = require('node:os')
if (!process.versions.electron) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
  const result = require('node:child_process').spawnSync(require('../app/node_modules/electron'), [__filename], { env, windowsHide: true, stdio: 'inherit' })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} else {
  const { app, BrowserWindow } = require('electron')
  app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'school-pwa-icons-')))
  app.disableHardwareAcceleration()
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } })
    await win.loadURL('about:blank')
    const svg = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(__dirname, 'public/pwa-icon.svg')).toString('base64')
    for (const size of [192, 512]) {
      const data = await win.webContents.executeJavaScript(`(async()=>{const image=new Image();image.src=${JSON.stringify(svg)};await image.decode();const canvas=document.createElement('canvas');canvas.width=canvas.height=${size};canvas.getContext('2d').drawImage(image,0,0,${size},${size});return canvas.toDataURL('image/png').split(',')[1]})()`)
      fs.writeFileSync(path.join(__dirname, `public/pwa-icon-${size}.png`), Buffer.from(data, 'base64'))
    }
    win.destroy(); app.quit()
  }).catch(error => { console.error(error); app.exit(1) })
}
